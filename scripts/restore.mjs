import {DatabaseSync} from 'node:sqlite'
import {join} from 'node:path'
import {createWriteStream,renameSync,existsSync,rmSync} from 'node:fs'
import {pipeline} from 'node:stream/promises'
import {randomUUID} from 'node:crypto'
import {validId} from '../src/chat.mjs'

const {QQ_APP_ID,DATA_DIR,FIREFLY_DEMO}=process.env
if(!validId(QQ_APP_ID)||!DATA_DIR||FIREFLY_DEMO==='1')throw Error('无法确认正式机器人身份')
const instance='qq-'+QQ_APP_ID
const ledger=process.argv[2]==='billing'
const file=join(DATA_DIR,ledger?'billing.sqlite':instance+'.sqlite')
if(ledger && existsSync(file))throw Error('已有账本，拒绝覆盖')
const temp=join(DATA_DIR,'.restore-'+randomUUID())
const old=file+'.previous-'+Date.now()
try{
  await pipeline(process.stdin,createWriteStream(temp,{flags:'wx',mode:0o600}))
  const db=new DatabaseSync(temp,{readOnly:true})
  try {
    db.exec('PRAGMA trusted_schema=OFF')
    const result=db.prepare('PRAGMA quick_check').all()
    if(result.length!==1 || result[0].quick_check!=='ok')throw Error('备份损坏')
    if(ledger) {
      db.prepare('SELECT day,v FROM totals LIMIT 1').get()
    } else {
      const row=db.prepare('SELECT v FROM kv WHERE kind=? AND k=?').get('meta','instance')
      if(row?.v!==JSON.stringify(instance))throw Error('备份对应的 AppID 与当前实例不匹配')
    }
  }finally{db.close()}
  const moved=[]
  try{
    for(const suffix of ['','-wal','-shm','-journal']){
      if(!existsSync(file+suffix))continue
      renameSync(file+suffix,old+suffix)
      moved.push(suffix)
    }
    renameSync(temp,file)
  }catch(error){
    for(const suffix of moved.reverse())renameSync(old+suffix,file+suffix)
    throw error
  }
  console.info('数据库已恢复，原有数据库保留在数据卷内。')
}finally{
  for(const suffix of ['','-wal','-shm'])rmSync(temp+suffix,{force:true})
}

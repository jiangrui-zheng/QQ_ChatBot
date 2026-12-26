import {DatabaseSync,backup} from 'node:sqlite'
import {join} from 'node:path'
import {createReadStream,rmSync} from 'node:fs'
import {pipeline} from 'node:stream/promises'
import {randomUUID} from 'node:crypto'

const e=process.env
const ledger=process.argv[2]==='billing'
if(ledger && e.FIREFLY_DEMO==='1')process.exit(0)
const file=join(e.DATA_DIR,ledger?'billing.sqlite':e.FIREFLY_DEMO==='1'?'demo.sqlite':'qq-'+e.QQ_APP_ID+'.sqlite')
const temp=join(e.DATA_DIR,'.backup-'+randomUUID()+'.sqlite')
const db=new DatabaseSync(file,{readOnly:true})
try{
  await backup(db,temp)
  await pipeline(createReadStream(temp),process.stdout)
}finally{
  db.close()
  rmSync(temp,{force:true})
}

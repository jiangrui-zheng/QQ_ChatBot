
import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,mkdirSync} from 'node:fs'
import {spawnSync} from 'node:child_process'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {openStore} from '../src/storage.mjs'

test('cold restore checks instance identity and avoids replacing a live budget ledger',t=>{
  const root=mkdtempSync(join(tmpdir(),'ff-restore-'))
  t.after(()=>rmSync(root,{recursive:true,force:true}))
  const source=join(root,'src'),destination=join(root,'dst')
  mkdirSync(source);mkdirSync(destination)
  const store=dir=>openStore(join(dir,'qq-1234.sqlite'),join(dir,'billing.sqlite'))
  const a=store(source)
  a.put('meta','instance','qq-1234')
  a.put('config','value',{test:'yes'})
  a.put('usage','2026-12-25',{day:'2026-12-25',calls:3,usd:1})
  const command=(action,dir,ledger=false,input,id='1234')=>{
    return spawnSync(process.execPath,['scripts/'+action+'.mjs',...(ledger?['billing']:[])],{
      env:{DATA_DIR:dir,QQ_APP_ID:id,FIREFLY_DEMO:'0'},input,timeout:15000})
  }
  const chat=command('backup',source),bill=command('backup',source,true)
  a.close()
  for(const r of [chat,bill]){
    assert.equal(r.status,0,r.stderr.toString())
    assert.equal(r.stdout.subarray(0,15).toString(),'SQLite format 3')
  }
  assert.notEqual(command('restore',destination,false,chat.stdout,'9876').status,0)
  assert.equal(command('restore',destination,false,chat.stdout).status,0)
  assert.equal(command('restore',destination,true,bill.stdout).status,0)
  assert.notEqual(command('restore',destination,true,bill.stdout).status,0)
  assert.notEqual(command('restore',destination,false,Buffer.from('not a sqlite database')).status,0)
  const b=store(destination)
  assert.equal(b.get('config','value').test,'yes')
  assert.equal(b.get('usage','2026-12-25').calls,3)
  b.close()
})

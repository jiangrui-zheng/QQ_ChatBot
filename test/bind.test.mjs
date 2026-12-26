import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,readFileSync,readdirSync,rmSync,statSync,symlinkSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {bind,saveBinding} from '../scripts/bind.mjs'

const fake={appId:'123456',appSecret:'demo-only+123=',userOpenid:'openid_A'}
function scratch(t){
  const dir=mkdtempSync(join(tmpdir(),'firefly-bind-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  return dir
}

test('mock QR callback updates only QQ fields and sets private file mode',async t=>{
  const dir=scratch(t),file=join(dir,'.env')
  const input='# keep\nOPENAI_API_KEY=placeholder\nADMIN_TOKEN=fake-admin\nMONTHLY_BUDGET_USD=2\n'
  writeFileSync(file,input+'export QQ_APP_ID = old\nQQ_APP_SECRET=old\nQQ_OWNER_OPENID=old\n')
  let signal
  await bind({directory:dir,connect:(callbacks,options)=>{
    signal=options.signal
    assert.equal(options.displayQrCodeToConsole,true)
    callbacks.onSuccess([fake])
  }})
  assert.ok(signal.aborted)
  assert.equal(readFileSync(file,'utf8'),input+'QQ_APP_ID=123456\nQQ_APP_SECRET=demo-only+123=\nQQ_OWNER_OPENID=openid_A\n')
  assert.equal(statSync(file).mode & 0o777,0o600)
  assert.deepEqual(readdirSync(dir),['.env'])
})

test('fresh local binding provisions a token but never an OpenAI key',t=>{
  const dir=scratch(t)
  saveBinding({...fake,userOpenid:undefined},dir)
  const body=readFileSync(join(dir,'.env'),'utf8')
  assert.match(body,/^ADMIN_TOKEN=[\da-f]{64}$/m)
  assert.match(body,/^OPENAI_API_KEY=$/m)
  assert.match(body,/^QQ_OWNER_OPENID=$/m)
})

test('container binding writes only an exclusive QQ fragment',t=>{
  const dir=scratch(t)
  saveBinding(fake,dir,true)
  assert.deepEqual(readdirSync(dir),['qq.env'])
  assert.equal(readFileSync(join(dir,'qq.env'),'utf8'),'QQ_APP_ID=123456\nQQ_APP_SECRET=demo-only+123=\nQQ_OWNER_OPENID=openid_A\n')
  assert.throws(()=>saveBinding(fake,dir,true))
})

test('failed QR, unsafe fields and symlinks do not replace configuration',async t=>{
  const dir=scratch(t),file=join(dir,'.env'),marker=join(dir,'marker')
  writeFileSync(marker,'unchanged')
  symlinkSync(marker,file)
  assert.throws(()=>saveBinding(fake,dir))
  assert.throws(()=>saveBinding({...fake,appSecret:'bad\nEXTRA=value'},dir,true))
  await assert.rejects(bind({directory:dir,connect:cb=>cb.onSuccess([])}))
  await assert.rejects(bind({directory:dir,connect:cb=>cb.onFailure(new Error('failed'))}))
  assert.equal(readFileSync(marker,'utf8'),'unchanged')
  assert.deepEqual(readdirSync(dir).sort(),['.env','marker'])
})

test('template configuration gets one admin token and preserves unrelated settings',t=>{
  const dir=scratch(t),file=join(dir,'.env')
  writeFileSync(file,'ADMIN_TOKEN=\nOPENAI_API_KEY=\nMONTHLY_BUDGET_USD=1.5\n')
  saveBinding(fake,dir)
  const text=readFileSync(file,'utf8')
  assert.equal(text.match(/^ADMIN_TOKEN=/gm).length,1)
  assert.match(text,/^ADMIN_TOKEN=[\da-f]{64}$/m)
  assert.match(text,/^MONTHLY_BUDGET_USD=1\.5$/m)
})

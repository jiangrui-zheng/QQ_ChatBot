import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,readFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {once} from 'node:events'
import {openStore} from '../src/storage.mjs'
import {createState,dayKey} from '../src/state.mjs'
import {webServer} from '../src/http.mjs'
import {admin} from '../src/admin.mjs'
import {offline} from '../src/runtime.mjs'
import {readImage} from '../src/media.mjs'
import {fixture,allow,event} from './fixtures.mjs'

const png='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII='
const pass='local-test-only-abcdefghijklmnopqrstuvwxyz'
test('SQLite WAL persistence, rollback, deduplication and daily counts across restart',async()=>{
  const dir=mkdtempSync(join(tmpdir(),'firefly-'))
  const file=join(dir,'test.sqlite')
  let db=openStore(file)
  try{
    const a=fixture({},db)
    a.state.policy('group:A',{...allow,limit:1})
    assert.equal(await a.receive(event()),'sent')
    assert.throws(()=>db.atomic(()=>{db.put('k','x',123);throw Error('cancel')}))
    assert.equal(db.get('k','x'),undefined)
    db.close()
    db=openStore(file)
    const b=fixture({},db)
    assert.equal(await b.receive(event()),'duplicate')
    assert.equal(b.state.usage(dayKey(b.now())).chatCalls,1)
    assert.equal(await b.receive(event('2')),'sent')
    assert.equal(b.state.usage(dayKey(b.now())).chatCalls,2)
    assert.equal(b.state.memory('group:A').people[0].nick,'小宇')
  }finally{db.close();rmSync(dir,{recursive:true,force:true})}
})

test('admin HTTP login, cross-origin denial, demo, upload / delete, logout',async()=>{
  const db=openStore(':memory:')
  const state=createState(db,{character:'流萤',world:'格拉默',examples:'你好'})
  const runtime={demo:true}
  const srv=webServer({token:pass,healthy:()=>true,action:admin({state,runtime,demo:offline(state,runtime)})})
  srv.listen(0,'127.0.0.1')
  await once(srv,'listening')
  try{
    const url='http://127.0.0.1:'+srv.address().port
    let key='wrong'
    const post=(p,data={},headers={})=>fetch(url+'/api/'+p,{method:'POST',
      headers:{'Content-Type':'application/json',Authorization:'Bearer '+key,...headers},
      body:JSON.stringify(data)})
    assert.equal((await fetch(url+'/healthz')).status,200)
    assert.equal((await fetch(url+'/.env')).status,404)
    assert.equal((await post('status')).status,401)
    assert.equal((await post('login')).status,401)
    key=pass
    assert.equal((await post('login',{}, {Origin:'https://example.invalid'})).status,403)
    key=(await (await post('login')).json()).session
    assert.ok(key)
    const snap=await (await post('status')).json()
    assert.ok(snap.runtime.demo)
    assert.ok(!JSON.stringify(snap).includes(pass))
    assert.equal(snap.config.monthlyBudget,100)
    assert.deepEqual(snap.budget.day,{spent:0,held:0})
    assert.equal((await post('config',{...snap.config,monthlyBudget:101})).status,400)
    assert.equal((await post('policy',{...allow,scope:'group:abc',cooldown:-1})).status,400)
    assert.equal((await post('demo',{text:'叫我小雪'})).status,200)
    assert.ok(JSON.stringify(await (await post('demo',{text:'嗨'})).json()).includes('小雪'))
    assert.equal((await post('sticker',{mood:'坏图',image:'ZmFrZQ=='})).status,400)
    assert.equal((await post('sticker',{mood:'开心',image:png})).status,200)
    const item=(await (await post('status')).json()).stickers[0]
    assert.equal((await (await post('image',{id:item.id})).json()).src,'data:image/png;base64,'+png)
    await post('sticker',{id:item.id,action:'delete'})
    assert.equal((await post('image',{id:item.id})).status,400)
    await post('logout')
    assert.equal((await post('status')).status,401)
  }finally{srv.closeAllConnections();srv.close();db.close()}
})
test('QQ attachment validated locally and never redirected',async()=>{
  const image=await readImage('https://multimedia.nt.qq.com.cn/image',async(_url,opt)=>{
    assert.equal(opt.redirect,'error')
    return new Response(Buffer.from(png,'base64'))
  })
  assert.equal(image,'data:image/png;base64,'+png)
  await assert.rejects(()=>readImage('https://gchat.qpic.cn/1',async()=>new Response('junk')))
})
test('admin DOM references and module resources exist',()=>{
  const file=name=>readFileSync(new URL('../web/'+name,import.meta.url),'utf8')
  const html=file('index.html'),script=file('app.js')
  const ids=[...html.matchAll(/ id="([^"]+)"/g)].map(m=>m[1])
  assert.equal(new Set(ids).size,ids.length)
  for(const [,id] of script.matchAll(/\$\('([^']+)'\)/g))assert.ok(ids.includes(id),id)
  assert.ok(file('pack.js') && file('style.css'))
  assert.ok(!script.includes('innerHTML'))
})
test('installed Tencent SDK and QR helper match public interface',async()=>{
  const {QQBot,GatewayErrorCode}=await import('@tencent-connect/qqbot-nodejs')
  const {startQrConnect}=await import('@tencent-connect/qqbot-connector')
  assert.equal(typeof startQrConnect,'function')
  assert.ok(GatewayErrorCode.FATAL_CLOSE)
  for(const name of ['start','on','sendText','sendImage'])assert.equal(typeof QQBot.prototype[name],'function')
})

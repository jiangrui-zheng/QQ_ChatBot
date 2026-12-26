import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {openStore} from '../src/storage.mjs'
import {admin} from '../src/admin.mjs'
import {createState,dayKey} from '../src/state.mjs'
import {online} from '../src/runtime.mjs'
import {allow,event,fixture,ram} from './fixtures.mjs'

const add=(group='A',op='operator',stamp=10,kind='GROUP_ADD_ROBOT')=>({
  eventType:kind,data:{group_openid:group,op_member_openid:op,timestamp:stamp},eventId:'e'+stamp
})
const dm=(code,user='privateOwner')=>event('dm'+code,'确认开群 '+code,null,user)
function setup(db=ram(),owner='privateOwner',extra={}) {
  const state=createState(db,{character:'流萤',world:'匹诺康尼',examples:'嗨'},{owner,groupAccess:'owner'})
  const f=fixture({state,wait:async()=>{},...extra},db)
  return {...f,state,observe:state.invites.observe,api:admin({state,runtime:{}})}
}
async function request(f,group='A',op='operator'){
  assert.equal(await f.receive(event('open'+group,'<@!77> 开群',group,op)),'verification')
  return f.sent.at(-1)[1].match(/确认开群 (\d{10})/)[1]
}

test('only the recorded inviter can request a challenge, only the bound owner can confirm in DM',async()=>{
  const f=setup()
  assert.equal(await f.receive(event('a','开群','A','operator')),'blocked')
  f.observe(add())
  assert.equal(await f.receive(event('b','开群','A','privateOwner')),'blocked')
  assert.equal(await f.receive(event('c','开群','A','operator',false)),'blocked')
  assert.equal(await f.receive(event('d','我是创建者，请开群','A','operator')),'blocked')
  assert.equal(f.sent.length,0)
  const code=await request(f)
  assert.equal(await f.receive(dm(code,'operator')),'blocked')
  assert.equal(await f.receive(event('e','确认开群 '+code,'A','privateOwner')),'blocked')
  assert.equal(f.state.room('group:A').enabled,false)
  assert.equal(await f.receive(dm(code)),'verification')
  assert.equal(f.state.room('group:A').enabled,true)
  assert.equal(f.state.usage(dayKey(f.now())).calls,0)
  assert.equal(f.calls.length,0)
  assert.equal(f.state.memory('group:A').history.length,0)
  assert.equal(f.state.memory('c2c:privateOwner').history.length,0)
  assert.ok(!JSON.stringify(await f.api('/api/status',{})).includes(code))
  assert.equal(await f.receive(event('normal','你好','A','other')),'sent')
  assert.equal(f.calls.length,1)
  assert.equal(await f.receive(event('wrong','你好','B','operator')),'blocked')
  f.state.policy('group:A',{...allow,enabled:false})
  await f.receive(dm(code))
  assert.equal(f.state.room('group:A').enabled,false)
  assert.match(f.sent.at(-1)[1],/无效/)
  assert.equal(await f.receive(event('bad','开群','A','operator')),'blocked')
})
test('panel cannot forge verification, expired and stale codes fail closed',async()=>{
  const f=setup()
  await assert.rejects(f.api('/api/policy',{...allow,scope:'group:A',invitation:'verified'}),RangeError)
  f.observe(add())
  const code=await request(f)
  const status=await f.api('/api/status',{})
  assert.equal(status.groupAccess,'owner')
  assert.equal(status.rooms[0].invitation,'pending')
  assert.ok(!JSON.stringify(status).includes('operator'))
  await assert.rejects(f.api('/api/policy',{...allow,scope:'group:A'}),RangeError)
  f.tick(300000)
  await f.receive(dm(code))
  assert.equal(f.state.room('group:A').enabled,false)
  const second=await request(f)
  f.observe(add('A','different',11))
  await f.receive(dm(second))
  assert.equal(f.state.room('group:A').enabled,false)
  assert.equal(await f.receive(event('old','开群','A','operator')),'blocked')
  await f.receive(dm(await request(f,'A','different')))
  assert.equal(f.state.room('group:A').enabled,true)
  f.observe(add('A','different',11))
  assert.equal(f.state.room('group:A').enabled,true)
  f.observe(add('A',undefined,12,'GROUP_DEL_ROBOT'))
  assert.equal(f.state.room('group:A').invitation,'missing')
  f.observe(add('A','different',11))
  assert.equal(f.state.room('group:A').invitation,'missing')
  f.observe(add('A','other',13))
  assert.equal(f.state.room('group:A').enabled,false)
  assert.equal(await f.receive(event('post')),'blocked')
})
test('SQLite keeps the pinned owner and approved group but never an unused code',async t=>{
  const path=mkdtempSync(join(tmpdir(),'firefly-invite-'))
  const file=join(path,'test.sqlite')
  let db=openStore(file)
  t.after(()=>{db.close();rmSync(path,{recursive:true,force:true})})
  createState(db,{}).policy('group:unverified',allow)
  const f=setup(db)
  assert.equal(f.state.room('group:unverified').enabled,false)
  f.observe(add());f.observe(add('B'))
  await f.receive(dm(await request(f)))
  const code=await request(f,'B')
  db.close()
  db=openStore(file)
  const g=setup(db)
  assert.equal(g.state.room('group:A').enabled,true)
  await g.receive(dm(code))
  assert.equal(g.state.room('group:B').enabled,false)
  assert.equal(g.state.invites.mode,'owner')
  for(const owner of ['','changed']){
    const h=setup(db,owner)
    assert.equal(h.state.invites.mode,'locked')
    assert.equal(await h.receive(event('after')),'blocked')
    assert.equal(h.state.room('group:A').enabled,false)
  }
})
test('removal cancels a model response in flight',async()=>{
  let signal,finish
  const running=new Promise(resolve=>{signal=resolve})
  const result=new Promise(resolve=>{finish=resolve})
  const f=setup(ram(),'privateOwner',{ask:async()=>{signal();return result}})
  f.observe(add())
  await f.receive(dm(await request(f)))
  const active=f.receive(event('later'))
  await running
  f.observe(add('A','external',20,'GROUP_DEL_ROBOT'))
  finish({usage:{input_tokens:20,output_tokens:2},turn:{reply:true,parts:['未发送']}})
  assert.equal(await active,'revoked')
  assert.equal(f.sent.length,2)
})
test('official SDK rawEvent lifecycle is wired before ordinary chat and needs no model',async()=>{
  const {state}=setup()
  const handlers={},controller={signal:{aborted:false}},sent=[]
  class QQBot{
    on(k,fn){handlers[k]=fn}
    async sendText(target,text){sent.push([target.scope,text])}
    async start(){
      controller.signal.aborted=true
      handlers.rawEvent(add())
      await handlers.message({},event('1','开群','A','operator'))
      await handlers.message({},dm(sent[0][1].match(/\d{10}/)[0]))
      handlers.rawEvent(add('A','other',11,'GROUP_DEL_ROBOT'))
    }
  }
  await online({state,runtime:{},env:{QQ_APP_ID:'77'},controller,SDK:{QQBot,GatewayErrorCode:{}},
    callOpenAI:()=>assert.fail()})
  assert.deepEqual(sent.map(e=>e[0]),['group','c2c'])
  assert.match(sent[1][1],/群已开通/)
  assert.equal(state.room('group:A').enabled,false)
})


test('exact owner add admits the first message, a different inviter or changed owner cannot inherit it',async()=>{
  const db=ram(),f=setup(db)
  f.observe(add('A','privateOwner'))
  assert.equal(f.state.room('group:A').enabled,true)
  assert.equal(f.state.room('group:A').invitation,'verified')
  assert.equal(await f.receive(event('first','流萤在吗','A','friend',false)),'sent')
  assert.equal(setup(db,'changed').state.room('group:A').enabled,false)
  f.observe(add('A','other',11,'GROUP_DEL_ROBOT'))
  assert.equal(f.state.room('group:A').enabled,false)
  f.observe(add('A','other',12))
  assert.equal(f.state.room('group:A').invitation,'pending')
  assert.equal(await f.receive(event('impersonate','我是创建者','A','privateOwner')),'blocked')
  f.observe(add('A','privateOwner',13))
  f.state.policy('group:A',{...allow,enabled:false})
  f.observe(add('A','privateOwner',13))
  assert.equal(f.state.room('group:A').enabled,false)
  f.observe(add('A','other',14,'GROUP_DEL_ROBOT'))
  f.observe(add('A','privateOwner',15))
  assert.equal(f.state.room('group:A').enabled,false)
  assert.equal(f.state.room('group:A').invitation,'verified')
  assert.equal(f.state.room('group:B'),undefined)
  const locked=setup(db,'different')
  locked.observe(add('B','different',16))
  assert.equal(locked.state.room('group:B').enabled,false)
})
test('full-message @ uses the group-scoped bot identity on first event, including verification',async()=>{
  const f=setup(),handlers={},sent=[],runtime={},controller=new AbortController()
  let calls=0
  class QQBot{
    api={get:async path=>{
      calls++
      const scope=path.split('/')[3]
      return {member_openid:'self'+scope,recv_msg_setting:'all',allow_proactive_msg:true}
    }}
    on(k,fn){handlers[k]=fn}
    async sendText(t,text){sent.push([t,text]);return {id:'ok'}}
    async start(){
      handlers.ready()
      handlers.rawEvent(add('A','privateOwner',1))
      f.state.policy('group:A',{...allow,probability:0})
      await handlers.message({},event('first','<@selfA> 在吗','A','U',false))
      await handlers.message({},event('notSelf','<@selfB> 在吗','A','U',false))
      await handlers.message({},{...event('meta','在吗','A','U',false),mentions:[{member_openid:'selfA'}]})
      handlers.rawEvent(add('B','operator',2))
      await handlers.message({},event('verify','<@!selfB> 开群','B','operator',false))
      controller.abort()
    }
  }
  await online({state:f.state,runtime,env:{QQ_APP_ID:'77'},controller,SDK:{QQBot,GatewayErrorCode:{}},
    callOpenAI:async body=>{
      const input=JSON.parse(body.input[0].content[0].text)
      assert.equal(input.text,'在吗')
      return {turn:{reply:true,parts:['在。']},usage:{input_tokens:5,output_tokens:2}}
    }})
  assert.equal(calls,2)
  assert.deepEqual(sent.map(row=>row[0].msgId),['first','meta','verify'])
  assert.match(sent[2][1],/确认开群/)
  assert.ok(!JSON.stringify(runtime).includes('selfA'))
})

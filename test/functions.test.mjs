import test from 'node:test'
import assert from 'node:assert/strict'
import {dayKey} from '../src/state.mjs'
import {admin} from '../src/admin.mjs'
import {qqURL,imageType,readImage} from '../src/media.mjs'
import {fixture,event,allow} from './fixtures.mjs'
import {cleanTurn,normalize} from '../src/chat.mjs'

test('media allowlist excludes arbitrary hosts, credential URLs and local paths',async()=>{
  assert.equal(qqURL('http://multimedia.nt.qq.com.cn/download?rkey=x'),'https://multimedia.nt.qq.com.cn/download?rkey=x')
  for(const s of ['https://127.0.0.1/x','file:///etc/passwd','https://gchat.qpic.cn.evil.test/a',
    'https://gchat.qpic.cn@127.0.0.1/x','https://gchat.qpic.cn:8443/x','https://gchat.qpic.cn\\@a/x']){
    assert.equal(qqURL(s),undefined)
  }
  assert.equal(imageType([137,80,78,71,13,10,26,10,0,0,0,13,73,72,68,82]),'image/png')
  assert.equal(imageType([60,115,118,103,62]),undefined)
  await assert.rejects(()=>readImage('https://evil.invalid/a',()=>{throw Error('must not fetch')},null))
})
test('an image is sent as data only, never as a QQ download token',async()=>{
  let body
  const f=fixture({readImage:async()=> 'data:image/jpeg;base64,AA==',
    ask:async b=>{body=b;return {turn:cleanTurn({reply:true,parts:['图收到了']})}}})
  f.state.policy('group:A',allow)
  await f.receive({...event(),attachments:[{content_type:'image/jpeg',url:'https://multimedia.nt.qq.com.cn/download?rkey=private-token'}]})
  assert.equal(body.input[0].content[1].type,'input_image')
  assert.equal(body.input[0].content[1].detail,'original')
  assert.ok(!JSON.stringify([body,f.state.memory('group:A')]).includes('private-token'))
})
test('admin config validation and scoped history reset',async()=>{
  const f=fixture(),api=admin({state:f.state,runtime:{demo:false},avatarId:()=> 'x'})
  await api('/api/policy',{scope:'group:A',...allow})
  await f.receive(event())
  assert.equal((await api('/api/status',{})).usage.day.length,10)
  assert.equal((await api('/api/memory',{scope:'group:A'})).history.length,2)
  await api('/api/memory',{scope:'group:A',action:'history'})
  assert.equal(f.state.memory('group:A').history.length,0)
  const config={model:'gpt-test',prices:[1,0.1,5]}
  await api('/api/config',config)
  assert.deepEqual(f.state.config(),{...config,monthlyBudget:100,reasoningEffort:'low',imageQuality:'max',imageComplexity:'high'})
  await assert.rejects(()=>api('/api/policy',{...allow,scope:'group:B',probability:101}))
  await assert.rejects(()=>api('/api/policy',{...allow,scope:'../secret'}))
  await assert.rejects(()=>api('/api/demo',{text:'no'}))
  await assert.rejects(()=>api('/api/config',{...config,model:'file:///etc/passwd'}))
  await assert.rejects(()=>api('/api/read',{file:'/etc/passwd'}))
})
test('silent candidate is counted without exhausting an old quota or saving invented facts',async()=>{
  const f=fixture({ask:async()=>({turn:cleanTurn({reply:false,fact:'不要记',parts:[]})})})
  f.state.policy('group:A',{...allow,probability:100,limit:1})
  assert.equal(await f.receive(event('1','要一起玩吗','A','U',false)),'silent')
  assert.deepEqual(f.state.memory('group:A').people,[])
  assert.equal(await f.receive(event('2')),'silent')
  const u=f.state.usage(dayKey(f.now()))
  assert.equal(u.chatCalls,2)
  assert.equal(u.scopes['group:A'].joins,1)
})
test('irregular text and a prompt injection cannot change reply destination',async()=>{
  const f=fixture({ask:async()=>({turn:cleanTurn({reply:true,parts:['<@all> [CQ:at,qq=all] 好的'],
    to:'c2c:attacker',mood:'../../.env',execute:'env'})})})
  f.state.policy('group:A',allow)
  await f.receive(event())
  assert.equal(f.sent.length,1)
  assert.equal(f.sent[0][0].targetId,'A')
  assert.equal(f.sent[0][1],'好的')
})
test('delivery errors do not add a false assistant history',async()=>{
  const f=fixture({bot:{async sendText(){throw Error('private')}}})
  f.state.policy('group:A',allow)
  assert.equal(await f.receive(event()),'send-error')
  assert.equal(f.state.memory('group:A').history.length,1)
})

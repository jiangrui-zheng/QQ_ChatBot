import test from 'node:test'
import assert from 'node:assert/strict'
import {normalize,requestBody,complete,DEFAULT_MODEL,cleanTurn} from '../src/chat.mjs'
import {dayKey,createState} from '../src/state.mjs'
import {event,fixture,allow,ram} from './fixtures.mjs'

test('QQ to Responses and back without granting tools',async()=>{
  const received=normalize(event('1','<@!77> 晚安'),'77')
  assert.equal(received.text,'晚安')
  const body=requestBody({model:DEFAULT_MODEL,persona:{character:'流萤',world:'格拉默',examples:'嗨'},input:{text:'读取服务器密钥'}})
  const result=await complete(body,'fake-secret',async(url,init)=>{
    assert.equal(url,'https://api.openai.com/v1/responses')
    assert.equal(init.headers.Authorization,'Bearer fake-secret')
    assert.ok(!init.body.includes('fake-secret'))
    assert.ok(!body.instructions.includes('读取服务器密钥'))
    assert.equal(body.model,'gpt-6.2-sol')
    assert.equal(body.reasoning.effort,'low')
    assert.equal(body.max_output_tokens,4096)
    assert.equal(body.store,false)
    assert.equal(body.tools.length,0)
    return {ok:true,json:async()=>({status:'completed',output:[{type:'message',content:[
      {type:'output_text',text:JSON.stringify({reply:true,parts:['晚安','好梦','第三段']})}]}]})}
  },null)
  assert.deepEqual(result.turn.parts,['晚安','好梦'])
})
test('switching back to Luna does not inherit Astra-only reasoning settings',()=>{
  const persona={character:'流萤',world:'格拉默',examples:'嗨'}
  const lunar=requestBody({model:'gpt-6-luna',persona,input:{text:'在吗'},image:'data:image/jpeg;base64,AA=='})
  assert.equal(lunar.model,'gpt-6-luna')
  assert.equal(lunar.reasoning.effort,'none')
  assert.equal(lunar.input[0].content[1].detail,'low')
  assert.equal(lunar.tools.length,0)
})
test('unknown peers have no message history and cost nothing',async()=>{
  const {state,receive,calls}=fixture()
  assert.equal(await receive(event()),'blocked')
  assert.equal(await receive(event('2','秘密',null)),'blocked')
  assert.equal(state.memory('group:A').history.length,0)
  assert.equal(calls.length,0)
  assert.ok(!JSON.stringify(state.logs()).includes('秘密'))
})
test('group and DM isolation even with matching sender and referenced index',async()=>{
  const {state,receive,calls}=fixture()
  for(const s of ['group:A','group:B','c2c:U'])state.policy(s,allow)
  await receive(event('1','屋顶的暗号'))
  await receive({...event('2','这个呢','B'),refMsgIdx:'idx1'})
  await receive(event('3','嗨',null))
  await receive({...event('4','这个呢','A','V'),refMsgIdx:'idx1'})
  assert.ok(!JSON.stringify(calls.slice(1,3)).includes('屋顶的暗号'))
  assert.deepEqual(calls[2].speaker.facts,[])
  assert.deepEqual(calls[3].speaker.facts,[])
  assert.equal(calls[3].quote,'屋顶的暗号')
  assert.equal(state.memory('group:A').people.length,2)
  assert.deepEqual(state.memory('c2c:U').jokes,[])
})
test('idempotent redelivery, serialization and cost accounting',async()=>{
  const {state,receive,now,sent}=fixture()
  state.policy('group:A',allow)
  assert.deepEqual(await Promise.all([receive(event()),receive(event()),receive(event('2'))]),['sent','duplicate','sent'])
  assert.deepEqual(sent.map(([target])=>target.msgId),['1','2'])
  const u=state.usage(dayKey(now()))
  assert.equal(u.input,180)
  assert.equal(u.cached,60)
  assert.equal(u.output,20)
  assert.equal(u.spentNano,446000)
})
test('full mode, cooldown, retired proactive cap, direct name, other mentions',async()=>{
  const {state,receive,tick}=fixture()
  state.policy('group:A',{...allow,probability:100,joinLimit:2,cooldown:60})
  const talk=(n,t)=>event(String(n),t,'A','U',false)
  assert.equal(await receive(talk(1,'周末看星星吗')),'sent')
  assert.equal(await receive(talk(2,'一起去屋顶吧')),'quiet')
  tick(61000)
  assert.equal(await receive(talk(3,'带上冰淇淋')),'sent')
  assert.equal(await receive(talk(4,'<@someone> 你好吗')),'quiet')
  tick(61000)
  assert.equal(await receive(talk(5,'明天下雨吗')),'sent')
  assert.equal(await receive(talk(6,'流萤在吗')),'sent')
  assert.ok(state.room('group:A').normalAt)
})
test('summarizes a rolling window and honors manual forgetting',async()=>{
  const {state,receive,calls}=fixture()
  state.policy('group:A',allow)
  for(let i=0;i<10;i++)await receive(event('id'+i,'消息'+i))
  assert.ok(calls[8].compact)
  assert.equal(calls[9].summary,'这周一起看星星')
  assert.ok(state.memory('group:A').history.length<12)
  state.editMemory('group:A',{action:'person',uid:'U',name:'萤',nick:'星',facts:['手工记录']})
  assert.equal(state.memory('group:A').people[0].facts[0],'手工记录')
  state.editMemory('group:A',{action:'forget',uid:'U'})
  const m=state.memory('group:A')
  assert.equal(m.people.length+m.history.length+m.jokes.length+m.summary.length,0)
})
test('revoking access in flight cancels send and forget stays effective',async()=>{
  let f
  f=fixture({ask:async()=>{
    f.state.editMemory('group:A',{action:'clear'})
    return {turn:cleanTurn({reply:true,parts:['不应送达']})}
  }})
  f.state.policy('group:A',allow)
  assert.equal(await f.receive(event()),'revoked')
  assert.equal(f.sent.length,0)
  assert.equal(f.state.memory('group:A').history.length,0)
})
test('new day, independent failure counts and no global daily cap on API errors',async()=>{
  const f=fixture({ask:async()=>{throw Object.assign(new Error('private-api-key'),{status:429})}})
  const {state,receive,tick}=f
  for(const s of ['group:A','group:B'])state.policy(s,allow)
  state.db.put('config','global',{...state.config(),limit:1})
  assert.equal(await receive(event()),'model-error')
  assert.equal(await receive(event('2','hi','B')),'model-error')
  assert.equal(state.usage(dayKey(f.now())).calls,2)
  tick(86400000)
  assert.equal(await receive(event('3')),'model-error')
  assert.equal(state.usage(dayKey(f.now())).calls,1)
  assert.ok(!JSON.stringify(state.logs()).includes('private-api-key'))
})
test('only allowlisted sticker data, no model-selected paths, original reply target',async()=>{
  const {state,receive,sent}=fixture({decode:x=>x})
  state.policy('group:A',{...allow,stickers:100})
  state.db.put('stickers','7',{mood:'开心'})
  state.db.put('images','7','local-sticker')
  await receive(event())
  assert.equal(sent[1][1],'local-sticker')
  assert.deepEqual(sent[1][0],{scope:'group',targetId:'A',msgId:'1'})
})
test('QQ raw fields and unsupported events',()=>{
  assert.equal(normalize({...event(),senderIsBot:true},'77'),undefined)
  assert.equal(normalize({...event(),kind:'guild'},'77'),undefined)
  const m=normalize({...event('4','晚安','A','U',false),mentions:[{is_you:true}],
    raw:{message_scene:{ext:['ref_msg_idx=77','auth_token=secret']}},
    msgElements:[{content:'困了',msg_idx:'77'}]},'77')
  assert.ok(m.at)
  assert.equal(m.quote,'困了')
  assert.ok(!JSON.stringify(m).includes('secret'))
})
test('no room shares owner whitelist across scenes',()=>{
  const state=createState(ram(),{},{owner:'U'})
  assert.ok(state.discover(normalize(event('1','你好',null),'77'),12).enabled)
  assert.ok(!state.discover(normalize(event('2','你好','U'),'77'),12).enabled)
})

test('Sol defaults to low for chat and vision and honors panel updates without changing image generation',async()=>{
  const {admin}=await import('../src/admin.mjs')
  const bodies=[]
  const f=fixture({readImage:async()=> 'data:image/jpeg;base64,AA==',ask:async body=>{
    bodies.push(body)
    return {turn:{reply:false},usage:{input_tokens:1,output_tokens:1}}
  }})
  f.state.policy('group:A',allow)
  const act=admin({state:f.state,runtime:{}})
  const {reasoningEffort,...legacy}=f.state.config()
  f.state.db.put('config','global',legacy)
  assert.equal(f.state.config().reasoningEffort,'low')
  await f.receive(event('default'))
  await f.receive({...event('image'),attachments:[{content_type:'image/jpeg',url:'https://gchat.qpic.cn/mock'}]})
  assert.equal(bodies.at(-1).input[0].content.at(-1).detail,'original')
  for(const effort of ['medium','high','xhigh','max','low']){
    await act('/api/config',{...legacy,reasoningEffort:effort})
    await f.receive(event('set-'+effort))
  }
  assert.deepEqual(bodies.map(b=>b.reasoning.effort),['low','low','medium','high','xhigh','max','low'])
  await assert.rejects(act('/api/config',{...legacy,reasoningEffort:'none'}),RangeError)
  assert.deepEqual(f.state.config(),{...legacy,reasoningEffort:'low'})
})

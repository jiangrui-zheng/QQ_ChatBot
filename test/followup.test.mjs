import test from 'node:test'
import assert from 'node:assert/strict'
import {allow,event,fixture} from './fixtures.mjs'
import {checkPolicy,dayKey} from '../src/state.mjs'

const ordinary=(id,text,user='U',room='A')=>event(id,text,room,user,false)
const draw=(id,user,room)=>ordinary(id,'画一张末光',user,room)
const options={...allow,probability:0}
function setup(extra={}) {
  const pictures=[]
  const f=fixture({media:{drawing:async description=>{
    pictures.push(description)
    return {image:Buffer.from('mock'),usage:{input_tokens:10,output_tokens:7024}}
  }},...extra})
  for(const scope of ['group:A','group:B'])f.state.policy(scope,options)
  return {...f,pictures,usage:()=>f.state.usage(dayKey(f.now()))}
}

test('a bare mention lets the same sender chat and draw without touching other rooms or speakers',async()=>{
  const f=setup()
  const at=f.now()
  assert.equal(await f.receive(event('a','<@!77>')),'sent')
  f.tick(500)
  assert.equal(await f.receive(draw('b','V')),'quiet')
  assert.equal(await f.receive(ordinary('b2','在吗','V')),'quiet')
  assert.equal(await f.receive(draw('c','U','B')),'quiet')
  assert.equal(await f.receive(ordinary('next','你呢')),'sent')
  assert.equal(f.calls.at(-1).trigger,'direct')
  assert.equal(await f.receive(draw('d')),'sent')
  assert.equal(await f.receive(draw('d')),'duplicate')
  assert.deepEqual(f.pictures,['末光'])
  assert.deepEqual(f.sent.at(-1)[0],{scope:'group',targetId:'A',msgId:'d'})
  assert.equal(f.state.room('group:A').mentionAt,at)
  assert.equal(f.state.room('group:A').normalAt,f.now())
  assert.equal(f.usage().scopes['group:A'].joins,0)
  assert.equal(f.usage().calls,3)
})

test('active conversation renews for three minutes per turn, not on replays or casual name drops',async()=>{
  const f=setup()
  const first={...ordinary('1','嗨'),mentions:[{member_openid:'selfA'}]}
  assert.equal(await f.receive(first,'selfA'),'sent')
  f.tick(95000)
  const reply=ordinary('continue','那后来呢')
  assert.equal(await f.receive(reply),'sent')
  f.tick(179999)
  assert.equal(await f.receive(draw('2')),'sent')
  f.tick(179999)
  assert.equal(await f.receive(first,'selfA'),'duplicate')
  assert.equal(await f.receive(reply),'duplicate')
  f.tick(1)
  assert.equal(await f.receive(draw('3')),'quiet')
  assert.equal(await f.receive(ordinary('4','嗨')),'quiet')
  assert.equal(await f.receive(ordinary('5','流萤在吗')),'sent')
  assert.equal(await f.receive(draw('6')),'quiet')
  assert.equal(await f.receive(event('7','在吗')),'sent')
  f.tick(59000)
  assert.equal(await f.receive(event('8','继续')),'sent')
  f.tick(2000)
  assert.equal(await f.receive(draw('9')),'sent')
  assert.equal(f.pictures.length,2)
})

test('overlapping senders have independent timers and other mentions or third-party quotes never start drawing',async()=>{
  const f=setup()
  await f.receive(event('one','在吗'))
  f.tick(30000)
  await f.receive(event('two','在吗','A','V'))
  const messages=[
    {...draw('p'),mentions:[{id:'V'}]}, {...draw('q'),mentions:[{scope:'all'}]},
    ordinary('raw','画图 <@!V> 小猫'),ordinary('typed','画图 @别人 小猫'),
    {...draw('x'),refMsgIdx:'idxtwo'}, {...draw('y'),refMsgIdx:'unknown'},
    {...draw('z'),raw:{message_type:103}}
  ]
  for(const m of messages)assert.equal(await f.receive(m),'quiet')
  assert.equal(await f.receive(ordinary('t','<@V> 你呢')),'quiet')
  assert.equal(f.usage().calls,2)
  assert.equal(await f.receive({...draw('quote'),refMsgIdx:'reply1'}),'sent')
  f.tick(160000)
  assert.equal(await f.receive(draw('u')),'sent')
  assert.equal(await f.receive(draw('v','V')),'sent')
  f.tick(150000)
  assert.equal(await f.receive(ordinary('still','然后呢')),'sent')
  f.tick(30000)
  assert.equal(await f.receive(draw('expired','V')),'quiet')
  assert.equal(f.pictures.length,3)
})

test('a follow-up can draw immediately even when the first chat is still waiting', {timeout:3500},async()=>{
  const release=Promise.withResolvers()
  const f=setup({ask:async()=>{
    await release.promise
    return {turn:{reply:true,parts:['嗯']},usage:{input_tokens:12,output_tokens:2}}
  }})
  const intro=event('first','<@77> 在吗')
  const initial=f.receive(intro)
  const picture=f.receive(draw('second'))
  try{
    assert.equal(await f.receive(intro),'duplicate')
    assert.equal(await picture,'sent')
    assert.equal(f.sent[0][0].msgId,'second')
  }finally{release.resolve()}
  assert.equal(await initial,'sent')
  assert.equal(f.usage().heldNano,0)
})

test('queue time never changes eligibility and revocation invalidates queued requests', {timeout:3500},async()=>{
  const started=Promise.withResolvers(),release=Promise.withResolvers()
  const f=setup({media:{drawing:async()=>{
    started.resolve()
    await release.promise
    return {image:Buffer.from('mock'),usage:{input_tokens:10,output_tokens:7024}}
  }}})
  const first=f.receive(event('one','画图 云朵'))
  await started.promise
  f.tick(179000)
  const next=f.receive(draw('two'))
  f.tick(190000)
  release.resolve()
  assert.deepEqual(await Promise.all([first,next]),['sent','sent'])
  f.tick(170000)
  assert.equal(await f.receive(draw('three')),'sent')
  f.tick(180000)
  assert.equal(await f.receive(draw('four')),'quiet')
  const g=setup()
  const cancelled=g.receive(event('a','在吗'))
  const queued=g.receive(draw('b'))
  g.state.policy('group:A',{...options,enabled:false})
  g.state.policy('group:A',options)
  assert.deepEqual(await Promise.all([cancelled,queued]),['revoked','revoked'])
  assert.equal(await g.receive(draw('c')),'quiet')
  assert.equal(g.usage().calls,0)
})

test('ending one conversation is immediate and a late acknowledgement cannot reopen it',async()=>{
  const started=Promise.withResolvers(), finish=Promise.withResolvers()
  const f=setup({ask:async()=>{
    started.resolve()
    await finish.promise
    return {turn:{reply:true,parts:['我在呢']},usage:{input_tokens:5,output_tokens:6}}
  }})
  const intro=f.receive(event('i','最近怎么样'))
  await started.promise
  const stop=f.receive(ordinary('s','结束续聊'))
  finish.resolve()
  assert.equal(await intro,'sent')
  assert.equal(await stop,'quiet')
  assert.equal(await f.receive(ordinary('q','今天天气真好')),'quiet')
  assert.equal(await f.receive(event('restart','能继续吗')),'sent')
  assert.equal(await f.receive(ordinary('again','那你呢')),'sent')
  assert.equal(await f.receive(ordinary('done','不用回了。')),'quiet')
  assert.equal(await f.receive(draw('no')),'quiet')
})

test('per-group opt-out, memory reset, disabled drawing and budgets apply to follow-ups',async()=>{
  const f=setup()
  f.state.policy('group:A',{...options,followup:false})
  await f.receive(event('a','嗨'))
  assert.equal(await f.receive(draw('b')),'quiet')
  assert.equal(await f.receive(ordinary('c','在吗')),'quiet')
  f.state.policy('group:A',options)
  await f.receive(event('d','嗨'))
  f.state.editMemory('group:A',{action:'clear'})
  assert.equal(await f.receive(draw('e')),'quiet')
  f.state.policy('group:A',{...options,drawing:false})
  await f.receive(event('f','嗨'))
  assert.equal(await f.receive(draw('g')),'disabled')
  f.state.policy('group:A',options)
  await f.receive(event('h','嗨'))
  f.state.db.put('config','global',{...f.state.config(),monthlyBudget:0})
  assert.equal(await f.receive(draw('i')),'budget')
  assert.equal(f.pictures.length,0)
  assert.throws(()=>checkPolicy({...options,followup:'yes'}))
  const {followup,...legacy}=options
  assert.equal(checkPolicy(legacy).followup,true)
})

test('QQ full-message adapter routes a split drawing to the second message with one image request',async t=>{
  const {online}=await import('../src/runtime.mjs')
  const {state}=setup()
  const handlers={},controller=new AbortController(),runtime={},requests=[],outputs=[]
  class QQBot {
    api={get:async()=>({member_openid:'firefly_member',recv_msg_setting:'all'})}
    on(name,handler){handlers[name]=handler}
    async start(){
      handlers.ready()
      await handlers.message({},ordinary('mention','<@!firefly_member> 在吗'))
      await handlers.message({},ordinary('image','画图 流萤·末光在看日出'))
      await handlers.message({},ordinary('image','画图 流萤·末光在看日出'))
      controller.abort()
    }
    async sendText(target){outputs.push(['text',target.msgId]);return {id:'answer'}}
    async sendImage(target){outputs.push(['image',target.msgId]);return {id:'picture'}}
  }
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    const body=JSON.parse(options.body)
    requests.push({url,model:body.model,afterflare:body.prompt.includes('沙漏')})
    const jpeg=Buffer.from([255,216,255,...Array(15).fill(0),255,217])
    return Response.json({data:[{b64_json:jpeg.toString('base64')}],usage:{input_tokens:100,output_tokens:7024}})
  })
  await online({state,controller,runtime,env:{QQ_APP_ID:'77',OPENAI_API_KEY:'mock'},
    SDK:{QQBot,GatewayErrorCode:{}},callOpenAI:async()=>({turn:{reply:true,parts:['我在呀']},usage:{input_tokens:3,output_tokens:3}})})
  assert.deepEqual(outputs,[['text','mention'],['image','image']])
  assert.deepEqual(requests,[{url:'https://api.openai.com/v1/images/generations',model:'gpt-image-2.6-sunburst',afterflare:true}])
  assert.equal(runtime.pending,0)
  assert.equal(runtime.lastGroupEvent.result,'duplicate')
})

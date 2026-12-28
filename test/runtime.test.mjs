import test from 'node:test'
import assert from 'node:assert/strict'
import {online,offline} from '../src/runtime.mjs'
import {complete} from '../src/chat.mjs'
import {dayKey} from '../src/state.mjs'
import {fixture,allow,event} from './fixtures.mjs'

test('offline demo retains personal preferences and consumes no tokens', async()=>{
  const {state}=fixture(),runtime={demo:true}
  const demo=offline(state,runtime)
  assert.equal((await demo('叫我小宇')).result,'sent')
  assert.ok((await demo('你好')).parts.join('').includes('小宇'))
  await demo('我喜欢面包')
  assert.ok((await demo('我喜欢什么')).parts.join('').includes('面包'))
  assert.equal(state.usage(dayKey(Date.now())).input,0)
})

test('full adapter from gateway event to official Responses wire shape to QQ ack',async()=>{
  const {state}=fixture()
  state.policy('group:A',allow)
  const sent=[],handlers={},runtime={},controller={signal:{aborted:false}}
  class QQBot {
    constructor(cfg){assert.equal(cfg.intents,1<<25);assert.equal(cfg.appId,'77')}
    on(event,fn){handlers[event]=fn}
    async start(){
      handlers.ready()
      await handlers.message({},event('11','<@77>周末见'))
      handlers.disconnected({willReconnect:true})
      handlers.resumed()
      controller.signal.aborted=true
    }
    async sendText(target,body){sent.push([target,body]);return {id:'qq'+sent.length}}
  }
  const env={QQ_APP_ID:'77',QQ_APP_SECRET:'qq-fake',OPENAI_API_KEY:'openai-fake'}
  const callOpenAI=(body,key)=>complete(body,key,async(url,req)=>{
    assert.equal(url,'https://api.openai.com/v1/responses')
    assert.equal(req.headers.Authorization,'Bearer openai-fake')
    assert.ok(!req.body.includes('qq-fake'))
    assert.ok(!req.body.includes('openai-fake'))
    assert.equal(JSON.parse(body.input[0].content[0].text).text,'周末见')
    const text=JSON.stringify({reply:true,parts:['好呀。','到时候见。']})
    return {ok:true,json:async()=>({status:'completed',usage:{input_tokens:15,output_tokens:8},
      output:[{type:'message',content:[{type:'output_text',text}]}]})}
  },null)
  await online({state,runtime,env,controller,SDK:{QQBot,GatewayErrorCode:{FATAL_CLOSE:'FATAL'}},callOpenAI})
  assert.equal(sent.length,2)
  assert.deepEqual(sent[0],[{scope:'group',targetId:'A',msgId:'11'},'好呀。'])
  assert.equal(runtime.connection,'QQ 已恢复')
})
test('incomplete structured outputs are billed but never sent',async()=>{
  const f=fixture({ask:body=>complete(body,'test',async()=>({ok:true,json:async()=>({
    status:'incomplete',usage:{input_tokens:43,output_tokens:7},output:[]})}),null)})
  f.state.policy('group:A',allow)
  assert.equal(await f.receive(event()),'invalid')
  assert.equal(f.sent.length,0)
  assert.equal(f.state.usage(dayKey(f.now())).output,7)
})
test('day counter rolls over at Shanghai midnight',()=>{
  assert.equal(dayKey(Date.parse('2026-01-01T15:59:59Z')),'2026-01-01')
  assert.equal(dayKey(Date.parse('2026-01-01T16:00:00Z')),'2026-01-02')
})
test('a reply to an indexed bot message is a direct turn',async()=>{
  const f=fixture()
  f.state.policy('group:A',{...allow,probability:0})
  await f.receive(event('9'))
  assert.equal(await f.receive({...event('10','再来一个','A','U',false),refMsgIdx:'reply1'}),'sent')
  assert.equal(f.calls[1].trigger,'direct')
})

test('full group messages match a direct name even with random participation turned off',async()=>{
  const f=fixture()
  f.state.policy('group:A',{...allow,probability:0})
  assert.equal(await f.receive(event('hello','流萤在吗','A','U',false)),'sent')
  assert.equal(f.calls[0].trigger,'direct')
  assert.equal(f.sent.length,1)
  assert.ok(f.state.room('group:A').normalAt)
  assert.equal(await f.receive(event('quiet','别人聊周末安排','A','U',false)),'quiet')
})
test('ordinary receipts work independently in two groups without models, transcripts or follow-up authority',async()=>{
  const f=fixture()
  const testMessage=(group,id='probe')=>event(id,'流萤收件测试',group,'U',false)
  for(const group of ['A','B']){
    const s='group:'+group
    f.state.policy(s,{...allow,probability:0})
    assert.equal(await f.receive(testMessage(group)),'sent')
    assert.equal(await f.receive(testMessage(group)),'duplicate')
    assert.equal(f.state.room(s).normalAt,f.now())
    assert.equal(f.state.room(s).mentionAt,undefined)
    assert.deepEqual(f.state.memory(s).history,[])
    assert.equal(await f.receive(event('next','画图 星星',group,'U',false)),'quiet')
  }
  assert.deepEqual(f.sent.map(([target,text])=>[target.targetId,text]),[
    ['A','收到啦，这条没有 @ 我。'],['B','收到啦，这条没有 @ 我。']])
  assert.equal(await f.receive(event('at','<@77> 收件测试')),'sent')
  assert.match(f.sent.at(-1)[1],/收到的是 @ 消息/)
  assert.equal(await f.receive(event('cost','画图 星空','A','U',false)),'quiet')
  f.state.policy('group:A',{...allow,names:false})
  assert.equal(await f.receive(testMessage('A','no-names')),'quiet')
  f.state.policy('group:B',{...allow,enabled:false})
  assert.equal(await f.receive(testMessage('B','disabled')),'blocked')
  assert.equal(f.sent.length,3)
  assert.equal(f.calls.length,0)
})

test('per-group full-stream diagnostics distinguish filtered messages, never store text and ignore unknown groups',async()=>{
  const {admin}=await import('../src/admin.mjs')
  const {state}=fixture(),runtime={},handlers={},controller=new AbortController()
  for(const s of ['group:A','group:B'])state.policy(s,{...allow,probability:0})
  class QQBot {
    on(k,v){handlers[k]=v}
    async start(){
      handlers.ready()
      await handlers.message({},event('one','私密测试正文','A','PERSON',false))
      await handlers.message({},{...event('two','测试正文','B','PERSON',false),senderIsBot:true})
      await handlers.message({},event('three','测试正文','C','PERSON',false))
      controller.abort()
    }
  }
  await online({state,runtime,controller,env:{QQ_APP_ID:'77'},SDK:{QQBot,GatewayErrorCode:{}}})
  const {groupIngress}=runtime
  assert.equal(groupIngress['group:A'].result,'quiet')
  assert.equal(groupIngress['group:B'].result,'ignored')
  assert.equal(groupIngress['group:C'],undefined)
  assert.doesNotMatch(JSON.stringify(groupIngress),/测试正文|PERSON/)
  const meter=await admin({state,runtime})('/api/meter',{})
  const activity=meter.activity
  assert.equal(activity.find(x=>x.id==='group:A').normalAt,Date.parse(groupIngress['group:A'].at))
  assert.equal(activity.find(x=>x.id==='group:B').normalAt,undefined)
  assert.doesNotMatch(JSON.stringify(activity),/测试正文|PERSON/)
  handlers.rawEvent({eventType:'GROUP_DEL_ROBOT',data:{group_openid:'A'}})
  assert.equal(groupIngress['group:A'],undefined)
  assert.equal(groupIngress['group:B'].result,'ignored')
})

test('shutdown keeps the SDK alive until an accepted group reply finishes, even during delivery',async()=>{
  const {state}=fixture()
  state.policy('group:A',allow)
  const handlers={},controller=new AbortController(),runtime={},steps=[]
  let open,started,transport
  const wait=new Promise(resolve=>{open=resolve})
  const sending=new Promise(resolve=>{started=resolve})
  class QQBot{
    on(k,v){handlers[k]=v}
    async start(signal){
      transport=signal
      handlers.ready()
      const stopped=new Promise(resolve=>signal.addEventListener('abort',()=>{steps.push('stopped');resolve()}))
      void handlers.message({},event('in','流萤在吗','A','U',false))
      await stopped
    }
    async sendText(){
      started()
      await wait
      steps.push('sent')
      return {id:'reply'}
    }
  }
  const app=online({state,runtime,controller,env:{QQ_APP_ID:'77'},SDK:{QQBot,GatewayErrorCode:{}},
    callOpenAI:async()=>({turn:{reply:true,parts:['在呀。']},usage:{input_tokens:10,output_tokens:4}})})
  await sending
  assert.equal(runtime.pending,1)
  controller.abort()
  assert.equal(transport.aborted,false)
  await handlers.message({},event('extra'))
  assert.equal(runtime.pending,1)
  open()
  await app
  assert.deepEqual(steps,['sent','stopped'])
  assert.equal(runtime.pending,0)
  assert.equal(runtime.lastGroupEvent.result,'sent')
  assert.equal(runtime.lastGroupEvent.type,'群全量事件')
  assert.ok(!JSON.stringify(runtime).includes('流萤在吗'))
})

test('QQ scope diagnostics do not leak identifiers or conflate push with reception',async()=>{
  const {groupStates}=await import('../src/group-states.mjs')
  const f=fixture()
  f.state.policy('group:A',allow)
  f.state.policy('group:B',{...allow,enabled:false})
  f.state.policy('c2c:C',allow)
  const runtime={},paths=[]
  const groups=groupStates({api:{async get(path){
    paths.push(path)
    return {recv_msg_setting:'',allow_proactive_msg:false,member_openid:'unsafe',joined_at:'2026-01-01'}
  }}},f.state,runtime)
  await groups.refreshAll()
  assert.deepEqual(paths,['/v2/groups/A/bot_state'])
  const current=()=>runtime.groupStates['group:A']
  assert.equal(current().scope,'unknown')
  assert.equal(current().proactive,false)
  groups.observe({eventType:'GROUP_BOT_RECV_SCOPE_CHANGE',data:{group_openid:'A',recv_msg_setting:'all'}})
  assert.equal(current().scope,'all')
  assert.equal(current().proactive,false)
  assert.equal(JSON.stringify(runtime).includes('unsafe'),false)
  assert.equal(f.state.room('group:A').enabled,true)
  groups.observe({eventType:'GROUP_DEL_ROBOT',data:{group_openid:'A'}})
  assert.equal(current(),undefined)
})

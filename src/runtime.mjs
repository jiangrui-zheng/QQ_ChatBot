import {groupStates} from './group-states.mjs'
import {complete,cleanTurn} from './chat.mjs'
import {engine} from './engine.mjs'
import {mediaServices} from './media-actions.mjs'
import {readImage,readAvatar} from './media.mjs'
import {defaults} from './state.mjs'
import {randomUUID} from 'node:crypto'

export function offline(state,runtime) {
  const scope='group:DEMO'
  if(!state.room(scope))state.policy(scope,{...defaults,enabled:true,label:'离线体验群',delay:false,stickers:100})
  runtime.connection='离线演示'
  const outputs=new Map()
  const bot={
    async sendText(target,part){outputs.get(target.msgId)?.push(part);return {id:randomUUID()}},
    async sendImage(target){outputs.get(target.msgId)?.push('［表情］')}
  }
  const ask=async body=>{
    const input=JSON.parse(body.input[0].content[0].text)
    const name=input.text.match(/叫我([\p{L}\d]{1,8})/u)?.[1]||''
    const fact=input.text.includes('喜欢什么')?'':input.text.match(/我喜欢([^，。！？\s]{1,20})/)?.[1]||''
    const parts=name?['好呀，'+name+'。我记住了。']:
      fact?['原来你喜欢'+fact+'。']:input.text.includes('喜欢什么')&&input.speaker.facts.length?
      ['我记得，'+input.speaker.facts.at(-1)+'。']:input.text.includes('累')?
      ['今天辛苦了。','屋顶的风刚好，坐一会儿吧。']:
      ['嗨，'+input.speaker.name+'。','今天的蛋糕卷，分你一半。']
    return {turn:cleanTurn({reply:true,parts,nickname:name,fact:fact?'你喜欢'+fact:'',
      mood:input.text.includes('累')?'安慰':'开心',summary:input.compact?'聊了近况和喜欢的事物。':''}),
      usage:{input_tokens:0,output_tokens:0}}
  }
  const receive=engine({state,appId:'demo',ask,bot})
  return async text=>{
    const messageId=randomUUID(), parts=[]
    outputs.set(messageId,parts)
    try {
      const result=await receive({kind:'group',rawEventType:'GROUP_AT_MESSAGE_CREATE',messageId,
        groupOpenid:'DEMO',author:{id:'visitor',name:'开拓者'},content:text})
      return {result,parts}
    } finally {outputs.delete(messageId)}
  }
}

export async function online({state,runtime,env,controller,SDK,callOpenAI=complete}) {
  const {QQBot,GatewayErrorCode}=SDK
  const appId=env.QQ_APP_ID
  const bot=new QQBot({appId,appSecret:env.QQ_APP_SECRET,intents:1<<25})
  const receive=engine({state,appId,bot,readImage,readAvatar:peer=>readAvatar(appId,peer),media:mediaServices(env.OPENAI_API_KEY),ask:body=>callOpenAI(body,env.OPENAI_API_KEY)})
  const status=label=>{runtime.connection=label;state.log(label);console.info(label)}
  const groups=groupStates(bot,state,runtime)
  function connected(label){
    status(label)
    void groups.refreshAll().catch(()=>{})
  }
  bot.on('ready',()=>connected('QQ 已连接'))
  bot.on('resumed',()=>connected('QQ 已恢复'))
  bot.on('disconnected',e=>status(e.willReconnect?'QQ 正在重连':'QQ 连接已关闭'))
  bot.on('error',()=>state.log('QQ SDK 异常'))
  bot.on('rawEvent',ctx=>{
    state.invites.observe(ctx)
    groups.observe(ctx)
  })
  // Keep the SDK and token manager alive while accepted messages finish.
  // A shutdown signal stops admission immediately but cannot discard an upload.
  const transport=new AbortController()
  const active=new Set()
  let draining=false
  runtime.pending=0
  function shutdown(){
    draining=true
    if(!active.size)transport.abort()
  }
  controller.signal.addEventListener?.('abort',shutdown,{once:true})
  bot.on('message',async(_ctx,msg)=>{
    if(draining)return
    const group=msg.kind==='group'
    const receivedAt=Date.now()
    const event={at:new Date(receivedAt).toISOString(),type:group?
      (msg.rawEventType==='GROUP_AT_MESSAGE_CREATE'?'群 @ 事件':'群全量事件'):'私聊事件',result:'processing'}
    if(group){
      runtime.lastGroupEvent=event
      groups.track(msg,event)
    }else if(msg.kind==='c2c')runtime.lastPrivateEvent=event
    const task=group?
      groups.identity(msg.groupOpenid).then(id=>receive(msg,id,receivedAt)):receive(msg,undefined,receivedAt)
    active.add(task)
    runtime.pending=active.size
    try{
      event.result=await task
    }finally{
      active.delete(task)
      runtime.pending=active.size
      if(draining && !active.size)transport.abort()
    }
  })
  let backoff=5
  while(!controller.signal.aborted) {
    try {
      status('QQ 连接中')
      await bot.start(transport.signal)
      if(controller.signal.aborted)break
    } catch(e) {
      if(controller.signal.aborted)break
      if(e?.code===GatewayErrorCode.FATAL_CLOSE) {
        status('QQ 拒绝接入，请检查平台状态和沙箱权限')
        break
      }
      status('QQ 接入失败，请检查凭据和网络，稍后重试')
    }
    await new Promise(resolve=>{
      const done=()=>{clearTimeout(timer);controller.signal.removeEventListener('abort',done);resolve()}
      const timer=setTimeout(done,backoff*1000)
      controller.signal.addEventListener('abort',done,{once:true})
    })
    backoff=Math.min(backoff*2,300)
  }
  controller.signal.removeEventListener?.('abort',shutdown)
  await Promise.allSettled([...active])
}

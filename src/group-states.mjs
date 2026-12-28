import {validId} from './chat.mjs'

// Receiving messages and sending proactive pushes are independent QQ settings.
// Never change admission based on a remote flag. Keep member IDs off the admin API.
const scopes=new Set(['all','mention_and_context','only_mention'])
export function groupStates(bot,state,runtime){
  const records=runtime.groupStates=Object.create(null)
  // Keep only the latest full-stream event per admitted group, before chat filters.
  const ingress=runtime.groupIngress=Object.create(null)
  const members=new Map(),pending=new Map(),retryAt=new Map()
  const known=s=>{
    if(!/^group:[a-zA-Z0-9_-]{1,128}$/.test(s))return false
    const r=state.room(s)
    return r?.enabled || r?.invitation==='pending'
  }
  function refresh(s){
    if(!known(s)||!bot.api?.get)return
    if(pending.has(s))return pending.get(s)
    const previous=records[s]
    const task=Promise.resolve().then(async()=>{
      const response=await bot.api.get('/v2/groups/'+s.slice(6)+'/bot_state')
      const data=response?.data??response
      if(pending.get(s)!==task || !known(s))return
      if(validId(data?.member_openid))members.set(s,data.member_openid)
      const newer=records[s]!==previous?records[s]:null
      records[s]={
        scope:scopes.has(data?.recv_msg_setting)?data.recv_msg_setting:'unknown',
        proactive:typeof data?.allow_proactive_msg==='boolean'?data.allow_proactive_msg:null,
        joined:data?.joined_at?true:null,at:Date.now(),...newer
      }
    }).catch(()=>{
      if(pending.get(s)===task && records[s]===previous)delete records[s]
    }).finally(()=>{
      if(pending.get(s)===task){
        pending.delete(s)
        retryAt.set(s,Date.now()+60000)
      }
    })
    pending.set(s,task)
    return task
  }
  async function identity(groupId){
    if(!validId(groupId))return
    const s='group:'+groupId
    if(!members.has(s) && (retryAt.get(s)||0)<=Date.now())await refresh(s)
    return members.get(s)
  }
  async function refreshAll(){
    for(const [s] of state.db.list('rooms')){
      if(s.startsWith('group:'))await refresh(s)
    }
  }
  function track(msg,event){
    if(msg.rawEventType!=='GROUP_MESSAGE_CREATE' || !validId(msg.groupOpenid))return
    const s='group:'+msg.groupOpenid
    if(state.room(s)?.enabled)ingress[s]=event
  }
  function observe({eventType,data}){
    if(!['GROUP_BOT_RECV_SCOPE_CHANGE','GROUP_MSG_REJECT','GROUP_MSG_RECEIVE','GROUP_ADD_ROBOT','GROUP_DEL_ROBOT'].includes(eventType))return
    if(!validId(data?.group_openid))return
    const s='group:'+data.group_openid
    if(!known(s)||eventType==='GROUP_DEL_ROBOT'||eventType==='GROUP_ADD_ROBOT'){
      delete records[s]
      delete ingress[s]
      members.delete(s)
      pending.delete(s)
      retryAt.delete(s)
      if(eventType==='GROUP_ADD_ROBOT')void refresh(s)
      return
    }
    const next={scope:'unknown',proactive:null,...records[s],at:Date.now()}
    if(eventType==='GROUP_BOT_RECV_SCOPE_CHANGE'){
      next.scope=scopes.has(data?.recv_msg_setting)?data.recv_msg_setting:'unknown'
      state.log('QQ 群消息接收范围变更',s,next.scope)
    }else next.proactive=eventType==='GROUP_MSG_RECEIVE'
    records[s]=next
  }
  return {observe,track,refreshAll,identity}
}

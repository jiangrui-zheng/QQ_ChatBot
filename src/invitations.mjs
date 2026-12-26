import {createHash,randomInt} from 'node:crypto'
import {validId} from './chat.mjs'

// Tencent sometimes supplies the exact bound owner ID as the inviter. Group
// IDs can also differ, so keep dual-channel verification for nonmatches.
export function invitations({db,owner,groupAccess,log,policy,defaults}) {
  const pinned=db.get('config','invitationOwner')
  const fingerprint=validId(owner)?createHash('sha256').update(owner).digest('hex'):null
  const choice=groupAccess??(pinned?'owner':'manual')
  if(!['owner','manual'].includes(choice))throw Error('QQ_GROUP_ACCESS 仅支持 owner 或 manual')
  const mode=choice==='manual'?'manual':fingerprint && (!pinned || pinned===fingerprint)?'owner':'locked'
  if(mode==='owner' && !pinned)db.put('config','invitationOwner',fingerprint)
  const pending=new Map()
  const entry=s=>db.get('invitation',s)
  function inspect(s){
    if(!s.startsWith('group:') || mode==='manual')return
    if(mode==='locked')return 'locked'
    const invite=entry(s)
    if(invite?.verified===fingerprint)return 'verified'
    return invite?.op?'pending':'missing'
  }
  function observable(s,r) {
    const invitation=inspect(s)
    return invitation?{...r,invitation,enabled:invitation==='verified' && r.enabled}:r
  }
  function cancel(s){
    for(const [code,p] of pending)if(p.scope===s)pending.delete(code)
  }
  function observe({eventType,data,eventId}){
    const add=eventType==='GROUP_ADD_ROBOT'
    if(!add && eventType!=='GROUP_DEL_ROBOT')return
    if(!validId(data?.group_openid))return
    const s='group:'+data.group_openid
    const previous=entry(s)
    // Do not leave an old authorization behind, even during a manual-mode
    // interval. A real membership change always requires a fresh proof.
    if(mode==='manual' && !previous)return
    const stamp=Number(data.timestamp)
    const op=add && validId(data.op_member_openid)?data.op_member_openid:null
    if(previous?.stamp && stamp<previous.stamp && add)return
    if(previous && eventId && eventId===previous.eventId && previous.stamp===stamp &&
       previous.op===op && previous.add===add)return
    cancel(s)
    db.atomic(()=>{
      const room=db.get('rooms',s)
      const ownerMatch=mode==='owner' && add && op===owner
      if(!ownerMatch && !previous && !room && (!add || db.list('invitation').length>=500))return
      const invitation={add,op,eventId:eventId||'',stamp:Number.isSafeInteger(stamp)?stamp:0}
      if(ownerMatch)Object.assign(invitation,{verified:fingerprint,source:'owner-match'})
      db.put('invitation',s,invitation)
      // Never trust a nickname, a group role or the sender of an ordinary message.
      // Register pending groups too, so full-message mode can resolve an @ before admission.
      if(room || add){
        const enabled=ownerMatch && !room?.adminDisabled
        db.put('rooms',s,{...defaults,...room,enabled,version:(room?.version||0)+1})
      }
      log(!add?'已退群，撤回准入':ownerMatch?
        (room?.adminDisabled?'创建者身份已确认，会话保持停用':'入群操作人与绑定创建者匹配，已开通'):
        op?'已收到入群事件，等待创建者验证':'入群事件缺少操作人，保持关闭',s)
    })
  }

  // Return null for normal chat, an empty string for silent rejection.
  function command(m,r,now){
    if(mode==='manual' || !/^\/?(?:开群|确认开群)(?:\s|[0-9]|$)/u.test(m.text))return null
    if(mode!=='owner' || !r || m.ref || m.image)return ''
    for(const [code,p] of pending)if(p.expires<=now)pending.delete(code)
    const text=m.text.replace(/^\//,'')
    if(m.group){
      if(!m.at || text!=='开群' || inspect(m.scope)!=='pending' || entry(m.scope).op!==m.uid)return ''
      for(const p of pending.values())if(p.scope===m.scope && now<p.issued+30000)return ''
      cancel(m.scope)
      if(pending.size>=100)return ''
      let code
      do {code=String(randomInt(1000000000,10000000000))} while(pending.has(code))
      pending.set(code,{scope:m.scope,issued:now,expires:now+300000,version:r.version,op:m.uid})
      log('已生成本次入群验证码',m.scope)
      return '请邀请人本人用创建者账号在 5 分钟内私聊我发送「确认开群 '+code+'」。仅确认自己刚邀请的群。'
    }
    if(!r.enabled || m.uid!==owner)return ''
    const code=/^确认开群\s*([0-9]{10})$/.exec(text)?.[1]
    if(!code)return '请亲自把我拉进群，再在群里 @我 发送「开群」。只私聊确认你亲自邀请的群，别用别人转发的验证码。'
    const proof=pending.get(code)
    pending.delete(code)
    if(proof){
      const s=proof.scope, invitation=entry(s), room=db.get('rooms',s)
      if(inspect(s)==='pending' && invitation.op===proof.op && room?.version===proof.version) {
        db.atomic(()=>{
          db.put('invitation',s,{...invitation,verified:fingerprint})
          policy(s,{...defaults,...room,enabled:true})
          log('创建者已确认本次入群',s)
        })
        return '群已开通，大家可以在群里 @我 啦。'
      }
    }
    return '验证码无效或已过期。请重新在你邀请的群里 @我 发送「开群」。'
  }
  return {mode,inspect,observable,observe,command}
}

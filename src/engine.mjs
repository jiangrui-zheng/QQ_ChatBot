import {addressedByName} from './firefly.mjs'
import {breaksCharacter,inCharacter} from './identity.mjs'
import {references} from './references.mjs'
import {asksOutside,privacyReply} from './privacy.mjs'
import {drawingRequest,sendDrawing} from './media-actions.mjs'
import {avatarRequest,sendAvatar} from './avatar-meme.mjs'
import {avatarNames} from './avatar-catalog.mjs'
import {asksForFeatures,sendFeatures} from './feature-card.mjs'
import {isVoiceAttachment} from '@tencent-connect/qqbot-nodejs/protocol'
import { normalize, clip, requestBody, deliver } from './chat.mjs'
import { dayKey, lines } from './state.mjs'

export function decide(m,mem,r,now,random) {
  const original = m.ref && mem.history.findLast(x=>x.id===m.ref || x.idx===m.ref)
  if (!m.group || m.at) return 'direct'
  if (m.other) return 'quiet'
  if (m.followup) return 'direct'
  if (r.names && (original?.bot || addressedByName(m.text))) return 'direct'
  if (!m.text || m.text.length<3 || /^(?:[哈啊嗯哦好草6w。！!？?~ ]+|\/.*)$/i.test(m.text)) return 'quiet'
  if (/^(?:https?:\/\/\S+|\+?1|收到|我?知道了|明白了|谢谢|谢谢你|不用了|行吧|没问题|没事啦|晚安|早安|好的呀|ok+|\d+)[！!。~]*$/i.test(m.text)) return 'quiet'
  if (m.ref && !original?.bot) return 'quiet'
  if (!r.probability || now-mem.lastJoin<r.cooldown*1000) return 'quiet'
  if (mem.history.slice(-3).some(x=>x.text===m.text) || mem.history.at(-1)?.bot) return 'quiet'
  // Weigh open questions and shared plans above low-information background speech.
  const topical=/[?？]|谁|怎么|能不能|想不想|有没有|大家|你们|一起|推荐|周末|喜欢|刚刚|难过|好开心|今天|星星|蛋糕|匹诺康尼|银狼|萨姆|开拓者/.test(m.text)
  if(!topical && m.text.length<5)return 'quiet'
  return random()*100 < r.probability*(topical?1:0.3) ? 'join' : 'quiet'
}

// Character bigrams work for short Chinese phrases without an embedding API.
function retrieve(rows,query,limit) {
  const grams=new Set()
  for(let i=1;i<query.length;i++)grams.add(query.slice(i-1,i+1))
  return rows.map((text,i)=>({text,i,score:[...grams].reduce((s,g)=>s+Number(text.includes(g)),0)}))
    .sort((a,b)=>b.score-a.score||b.i-a.i).slice(0,limit).sort((a,b)=>a.i-b.i).map(r=>r.text)
}
export function context(m,mem,trigger,moods,hasImage) {
  const p=mem.people.find(x=>x.uid===m.uid)
  const original=m.ref && mem.history.findLast(x=>x.idx===m.ref || x.id===m.ref)
  const compact = mem.history.length>=16
  const history=[]
  let left=compact?1800:850
  for(const x of mem.history.slice(compact?-24:-8).reverse()){
    if(left<=0)break
    if(x===original || (history[0]?.text===x.text && !x.bot))continue
    if(x.bot && breaksCharacter(x.text))continue
    const text=clip(x.text,Math.min(140,left))
    left-=text.length
    history.unshift({who:x.bot?'流萤':x.name||'群友',sameSpeaker:x.uid===m.uid,text})
  }
  const query=m.text+' '+(m.quote||original?.text||'')
  return {scene:m.group?'QQ群':'私聊',trigger,compact,history,summary:mem.summary,
    groupJokes:m.group?retrieve(mem.jokes,query,2):[],availableMoods:moods,
    speaker:{name:p?.nick||m.name||p?.name||'群友',facts:retrieve(p?.facts??[],query,4)},
    ...(original?{quoteSpeaker:{name:original.bot?'流萤':original.name||'群友',sameSpeaker:original.uid===m.uid}}:{}),
    quote:clip(original?.text || m.quote,250) || (m.ref || m.unresolvedQuote?'原文不可用':''),
    text:m.text, image:hasImage?'附图':m.image?'图像未能读取':'无'}
}

function remember(mem,m,out,compact) {
  const p=mem.people.find(x=>x.uid===m.uid) ?? {uid:m.uid,name:'',nick:'',facts:[]}
  p.name=m.name||p.name
  if(out.nickname)p.nick=out.nickname
  if(out.fact)p.facts=lines([...p.facts,out.fact],8,96)
  mem.people=[...mem.people.filter(x=>x.uid!==m.uid),p].slice(-500)
  if(m.group && out.groupJoke)mem.jokes=lines([...mem.jokes,out.groupJoke],12,96)
  if(compact && out.summary) {
    mem.summary=out.summary
    mem.history=mem.history.slice(-5)
  }
}

function limiter(max) {
  let active=0
  const waiting=[]
  return async job=>{
    if(active>=max)await new Promise(resolve=>waiting.push(resolve))
    else active++
    try {return await job()}
    finally {
      if(waiting.length)waiting.shift()()
      else active--
    }
  }
}

// A real mention opens a rolling conversation only for this member in this room.
// Matching is based on event time, but a long image job also leaves time to reply.
const followupMs=180000
function conversations() {
  const open=new Map()
  const key=m=>m.scope+':'+m.uid
  function renew(entry,at) {
    if(!entry || entry.closed || at<entry.at)return
    const current=open.get(entry.id)
    if(current && current!==entry)return
    clearTimeout(entry.timer)
    entry.at=at
    entry.timer=setTimeout(()=>open.delete(entry.id),followupMs)
    entry.timer.unref()
    open.set(entry.id,entry)
  }
  function stop(m){
    const id=key(m), entry=open.get(id)
    if(!entry)return
    entry.closed=true
    clearTimeout(entry.timer)
    open.delete(id)
  }
  function start(m,r,at) {
    const id=key(m), previous=open.get(id)
    if(previous?.at>at)return
    if(previous && (r.version!==previous.version || at-previous.at>=followupMs))stop(m)
    const entry=open.get(id)??{id,at,version:r.version}
    renew(entry,at)
    return entry
  }
  function matches(m,r,at,state) {
    if(!m.group || m.at || !r?.enabled || !r.followup)return false
    if(m.other || /(?:^|\s)[@＠]\S/u.test(m.text))return false
    const entry=open.get(key(m))
    if(!entry || entry.version!==r.version || at<entry.at || at-entry.at>=followupMs)return false
    if(m.ref)return !!state.memory(m.scope).history.findLast(x=>x.id===m.ref || x.idx===m.ref)?.bot
    return !m.quote && !m.unresolvedQuote && !!(m.text || m.image)
  }
  return {start,matches,renew,stop}
}

// Separate per-scope queues keep chat in order without waiting for image uploads.
export function engine({state,appId,ask,bot,media,readImage=async()=>null,readAvatar=async()=>null,now=Date.now,random=Math.random,
  wait=ms=>new Promise(resolve=>setTimeout(resolve,ms)),decode=s=>Buffer.from(s,'base64')}) {
  const {db,log}=state, queues=new Map()
  const limited=limiter(4), drawingLimited=limiter(2), templateLimited=limiter(2)
  const sessions=conversations(), pictures=references(), pending=new Set()
  async function handle(m,request,r,response,queue,startNext) {
    const s=m.scope, time=now()
    if(response!==null || m.privateQuery)await queue.delivery
    const live=state.room(s)
    if(!live || live.version!==r.version)return 'revoked'
    if(response!==null){
      try{await bot.sendText(m.target,response);return 'verification'}
      catch{log('验证回复发送失败',s);return 'send-error'}
    }
    if(!live.enabled)return 'revoked'
    const allowed=()=>{ const live=state.room(s); return live?.enabled && live.version===r.version }
    const mem=state.memory(s)
    if(mem.seen.includes(m.dedup))return 'duplicate'
    mem.seen=[...mem.seen,m.dedup].slice(-256)
    if(m.stopFollowup){db.put('memory',s,mem);return 'quiet'}
    if(m.featureCard){
      db.put('memory',s,mem)
      return sendFeatures(bot,m,allowed,log)
    }
    if(m.receiptTest){
      db.put('memory',s,mem)
      if(!m.at && !live.names)return 'quiet'
      const text=m.at?(live.names?'收到的是 @ 消息。再单独发「流萤收件测试」试试吧。':'收到的是 @ 消息。这个群没有开启直接点名。'):
        '收到啦，这条没有 @ 我。'
      try{await bot.sendText(m.target,text);return 'sent'}
      catch{log('QQ 收件测试回复失败',s);return 'send-error'}
    }
    // After any await the other queue may have recorded an event or a reply.
    // Read and write the latest snapshot in the same synchronous turn.
    const update=change=>{
      if(!allowed())return
      const current=state.memory(s)
      change(current)
      db.put('memory',s,current)
    }
    const record=(text,ack)=>update(current=>{
      const at=now()
      sessions.renew(m.conversation,at)
      current.history.push({bot:true,text,at,id:ack?.id,idx:ack?.ext_info?.ref_idx || ack?.msg_idx})
      current.history=current.history.slice(-24)
    })
    if(request){
      db.put('memory',s,mem)
      if(m.group && !m.at && !m.followup && !m.memeCommand){
        if(request.meme==='choose' && m.other)log('头像梗图未确认群友目标',s,request.reason)
        return 'quiet'
      }
      if(request.meme)return sendAvatar({state,scope:s,r,allowed,readAvatar,readImage},m.target,bot,request,m.uid,record)
      return sendDrawing({state,scope:s,r,now,allowed,media,readImage},m.target,bot,request,record)
    }
    const trigger=decide(m,mem,r,time,random)
    if(m.privateQuery){
      // Keep only the delivery deduplication key. No transcript, profile update,
      // attachment download, proactive interjection or model call.
      db.put('memory',s,mem)
      if(trigger!=='direct')return 'quiet'
      try{await bot.sendText(m.target,privacyReply);return 'sent'}
      catch{log('QQ 文本发送失败',s);return 'send-error'}
    }
    const moods=trigger==='quiet'||r.stickers===0?[]:db.list('stickers').map(([,x])=>x.mood)
    const input=trigger==='quiet'?null:context(m,mem,trigger,[...new Set(moods)],false)
    mem.history.push({id:m.mid,idx:m.idx,uid:m.uid,name:m.name||'群友',
      text:clip(m.text || (m.image?'[图片]':'[消息]'),320),at:time})
    mem.history=mem.history.slice(-24)
    db.put('memory',s,mem)
    if(trigger==='quiet')return trigger
    const join=trigger==='join'
    let image
    if(m.image && r.images) {
      try { image=await readImage(m.image) } catch { log('图片未通过检查或下载失败',s) }
      if(image)input.image='附图'
    }
    if(!allowed())return 'revoked'
    const cfg=state.config(), day=dayKey(now())
    const body=requestBody({model:cfg.model,reasoningEffort:cfg.reasoningEffort,persona:state.persona(),input,image})
    if(m.followup)body.instructions+='\n这条是同一群友接着跟你说的话。沿用上文自然接话，不用重复问候或重新介绍自己，简短追问也要回应。'
    if(r.drawing){
      if(m.group && r.images)body.instructions+='\nQQ 推送普通消息时，头像梗图直接发「@群友 翻转」或「撅 @群友」，不用 @我。只推送 @ 时再加上 @我。发「梗图菜单」可看指令，支持随机梗图和'+avatarNames+'。撅系列都是双头像人物动图，速度从慢到快依次为轻撅、撅、猛撅、大撅、狠撅。反撅交换角色，后撅镜像站位。在 QQ 列表里选一位群友，或引用我收到过的本群发言再 @我 发「翻转」。自己的可发「翻转我的头像」。只有程序能发送梗图。'
      const method=!m.group?'私聊发送':r.followup?
        '群内同一条消息 @流萤 并发送，或在本人 @ 开启的连续对话中另发（每轮续期 3 分钟，需 QQ 转发普通消息）':
        '群里 @流萤 并在同一条消息里发送'
      body.instructions+='\n若被问到画图方法，指令为「画图 描述」。'+method+'。只有程序会出图。对话中不要声称正在绘图、已经发送图片或开始后台任务。除非对方明确要提示词，不要用长篇画图提示词代替答复。'
      if(r.images)body.instructions+='可以附上表情包图片或引用图片，发送「改图 要求」，也可在自己发图后 60 秒内发改图指令。内置表情没原图时请对方发截图，动图只参考首帧。制作循环 GIF 要附图或引用图片。发「动图 左右摇晃」可本地处理，也支持弹跳、旋转、闪烁、摇摆、缩放。「动图 眨眼」「动图 挥手」或「AI动图 动作描述」会使用一次改图额度。不要声称已在制作或发送。'
    }
    const held=state.reserve(s,join,cfg,r,day,body)
    if(typeof held==='string'){
      log(held==='unpriced'?'模型未配置单价，已拦截':'预算不足，已拦截',s)
      return held
    }
    if(join)update(current=>{current.lastJoin=time})
    let result
    try {
      result=await ask(body)
    } catch(error) {
      state.bill(day,cfg,null,false,held,[400,401,403,404,422,429].includes(error?.status))
      log('模型调用失败',s,Number.isInteger(error?.status)?error.status:'网络或超时')
      return 'model-error'
    }
    const out=result.turn?.reply?inCharacter(result.turn,input):result.turn
    state.bill(day,cfg,result.usage,Boolean(out),held)
    if(!allowed())return 'revoked'
    if(!out) {log('模型未返回完整结构',s); return 'invalid'}
    if(!out.reply){if(!join)log('模型选择不回复点名消息',s);return 'silent'}
    // Only generation overlaps a preceding multi-part reply. Keep the next
    // message's delivery behind its predecessor, including any sticker.
    await queue.delivery
    if(!allowed())return 'revoked'
    update(current=>remember(current,m,out,input.compact))
    const choices=db.list('stickers').filter(([,x])=>x.mood===out.mood)
    let sticker
    if(choices.length && random()*100<r.stickers) {
      const id=choices[Math.floor(random()*choices.length)][0]
      const file=db.get('images',id)
      if(file)sticker=decode(file)
    }
    let count=0
    const pause=part=>r.delay?wait(Math.round(400+random()*600+Math.min(1600,part.length*45))):undefined
    try {
      const delivery=deliver(bot,m.target,out.parts,sticker,pause,allowed,(part,ack)=>{
        count++
        record(part,ack)
        if(count===1)startNext()
      })
      // A partial send is reported by this turn only, never by its successor.
      queue.delivery=delivery.catch(()=>{})
      await delivery
    } catch(e) {
      log(count===out.parts.length?'表情发送失败':'QQ 文本发送失败',s,Number.isInteger(e?.code)?e.code:'')
      return count?'partial':'send-error'
    }
    if(!count)return 'revoked'
    log(join?'已插话':'已回复',s)
    return 'sent'
  }

  return async function receive(raw,memberId,receivedAt=now()) {
    const m=normalize(raw,appId,memberId)
    if(!m)return 'ignored'
    if(raw.attachments?.some(a=>a && isVoiceAttachment({
      content_type:typeof a.content_type==='string'?a.content_type:'',
      filename:typeof a.filename==='string'?a.filename:''
    })))return 'ignored'
    const s=m.scope
    try {
      // Decide before any queue waits for GPT or an image upload. A follow-up
      // never changes m.at, so it cannot grant any invitation privileges.
      const id=s+':'+m.dedup
      if(pending.has(id))return 'duplicate'
      const r=state.discover(m,receivedAt)
      m.featureCard=asksForFeatures(m)
      m.privateQuery=asksOutside(m)
      const avatar=m.privateQuery?undefined:avatarRequest(m,raw,appId,memberId,
        ()=>r?.enabled && r.images && r.drawing?state.memory(s).history:[])
      // A verified peer plus a local command works independently of chat
      // triggers. It cannot create or extend a window for paid requests.
      m.memeCommand=avatar?.mentioned===true || !!(avatar?.menu && r?.images && r?.drawing)
      m.followup=!m.memeCommand && sessions.matches(m,r,receivedAt,state)
      const request=m.privateQuery?undefined:avatar??drawingRequest(m)
      const drawing=request && (!m.group || m.at || m.followup || m.memeCommand)
      m.receiptTest=m.group && !m.ref && !m.unresolvedQuote && !m.attachedImage &&
        (m.at? /^(?:小?流萤\s*)?收件测试$/u.test(m.text):!m.other && /^小?流萤\s*收件测试$/u.test(m.text))
      // Slow model calls must not hold up this room's local templates or receipt test.
      const local=m.featureCard || m.receiptTest || (drawing && (request.meme || (request.animation && request.animation!=='ai')))
      const key=local?'template:'+s:drawing?'drawing:'+s:s
      const q=queues.get(key)??{tail:Promise.resolve(),delivery:Promise.resolve(),size:0}
      if(q.size>=12 || pending.size>=64){log('队列已满，跳过',s);return 'busy'}
      const response=state.invites.command(m,r,receivedAt)
      if(response==='' || (response===null && !r?.enabled))return 'blocked'
      if(response===null && !m.privateQuery && !m.receiptTest && !m.featureCard){
        const continuing=m.group && !m.memeCommand && r.followup && (m.at || m.followup)
        if((m.attachedImage || continuing) && state.memory(s).seen.includes(m.dedup))return 'duplicate'
        if(drawing && !avatar)request.source=pictures.resolve(m,r,receivedAt,request.edit)
        if(!request && r.images && m.ref && !m.attachedImage && !m.image){
          m.image=pictures.resolve(m,r,receivedAt,false)
        }
        if(!avatar)pictures.remember(m,r,receivedAt)
        if(continuing){
          m.stopFollowup=/^\/?(?:结束续聊|停止续聊|结束对话|先不聊了|不用再?回(?:复)?了)[。！!]*$/u.test(m.text)
          if(m.stopFollowup)sessions.stop(m)
          else m.conversation=sessions.start(m,r,receivedAt)
        }
      }
      pending.add(id)
      q.size++
      // The next turn may start as soon as QQ acknowledges the first part.
      // Keep the full task pending for deduplication and graceful shutdown.
      const next=Promise.withResolvers()
      const run=()=>limited(()=>handle(m,request,r,response,q,next.resolve))
      const schedule=local?templateLimited:drawing?drawingLimited:null
      const finished=q.tail.then(()=>schedule?schedule(run):run()).catch(()=>{
        log('处理事件发生错误',s)
        return 'error'
      }).finally(()=>{
        next.resolve()
        pending.delete(id)
        q.size--
        if(!q.size)queues.delete(key)
      })
      q.tail=next.promise
      queues.set(key,q)
      return finished
    }catch{
      log('接收事件发生错误',s)
      return 'error'
    }
  }
}

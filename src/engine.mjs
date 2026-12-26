import {addressedByName} from './firefly.mjs'
import {references} from './references.mjs'
import {drawingRequest,sendDrawing} from './media-actions.mjs'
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

// Each real mention opens one fixed window. Nothing is persisted or shared
// across rooms. The policy version also changes on removal or memory reset.
const followupMs=60000
function conversations() {
  const open=new Map()
  const key=m=>m.scope+':'+m.uid
  function start(m,r,at) {
    const id=key(m), previous=open.get(id)
    if(previous?.at>at)return
    clearTimeout(previous?.timer)
    const timer=setTimeout(()=>open.delete(id),followupMs)
    timer.unref()
    open.set(id,{at,version:r.version,timer})
  }
  function matches(m,r,at,state) {
    if(!m.group || m.at || !r?.enabled || !r.followup || m.other || /(?:^|\s)[@＠]\S/u.test(m.text))return false
    const entry=open.get(key(m))
    if(!entry || entry.version!==r.version || at<entry.at || at-entry.at>=followupMs)return false
    if(m.ref)return !!state.memory(m.scope).history.findLast(x=>x.id===m.ref || x.idx===m.ref)?.bot
    return !m.quote && !m.unresolvedQuote && !!(m.text || m.image)
  }
  return {start,matches}
}

// Separate per-scope queues keep chat in order without waiting for image uploads.
export function engine({state,appId,ask,bot,media,readImage=async()=>null,now=Date.now,random=Math.random,
  wait=ms=>new Promise(resolve=>setTimeout(resolve,ms)),decode=s=>Buffer.from(s,'base64')}) {
  const {db,log}=state, queues=new Map()
  const limited=limiter(4), drawingLimited=limiter(2)
  const sessions=conversations(), pictures=references(), pending=new Set()
  async function handle(m,request,r,response,queue,startNext) {
    const s=m.scope, time=now()
    if(response!==null)await queue.delivery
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
    // After any await the other queue may have recorded an event or a reply.
    // Read and write the latest snapshot in the same synchronous turn.
    const update=change=>{
      if(!allowed())return
      const current=state.memory(s)
      change(current)
      db.put('memory',s,current)
    }
    const record=(text,ack)=>update(current=>{
      current.history.push({bot:true,text,at:now(),id:ack?.id,idx:ack?.ext_info?.ref_idx || ack?.msg_idx})
      current.history=current.history.slice(-24)
    })
    if(request){
      db.put('memory',s,mem)
      if(m.group && !m.at && !m.followup)return 'quiet'
      return sendDrawing({state,scope:s,r,now,allowed,media,readImage},m.target,bot,request,record)
    }
    const trigger=decide(m,mem,r,time,random)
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
    if(r.drawing){
      const method=!m.group?'私聊发送':r.followup?
        '群内同一条消息 @流萤 并发送，或在本人 @ 后 60 秒内另发（需 QQ 转发普通消息）':
        '群里 @流萤 并在同一条消息里发送'
      body.instructions+='\n若被问到画图方法，指令为「画图 描述」。'+method+'。只有程序会出图。对话中不要声称正在绘图、已经发送图片或开始后台任务。除非对方明确要提示词，不要用长篇画图提示词代替答复。'
      if(r.images)body.instructions+='可以附上表情包图片或引用图片，发送「改图 要求」，也可在自己发图后 60 秒内发改图指令。内置表情没原图时请对方发截图，动图只参考首帧。'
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
    const out=result.turn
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
      // Decide before either queue waits for GPT or an image upload. A follow-up
      // never changes m.at, so it cannot grant any invitation privileges.
      const id=s+':'+m.dedup
      if(pending.has(id))return 'duplicate'
      const r=state.discover(m,receivedAt)
      m.followup=sessions.matches(m,r,receivedAt,state)
      const request=drawingRequest(m)
      const drawing=request && (!m.group || m.at || m.followup)
      const key=drawing?'drawing:'+s:s
      const q=queues.get(key)??{tail:Promise.resolve(),delivery:Promise.resolve(),size:0}
      if(q.size>=12 || pending.size>=64){log('队列已满，跳过',s);return 'busy'}
      const response=state.invites.command(m,r,receivedAt)
      if(response===null){
        if(!r?.enabled)return 'blocked'
        if((m.attachedImage || (m.group && m.at && r.followup)) && state.memory(s).seen.includes(m.dedup))return 'duplicate'
        if(drawing)request.source=pictures.resolve(m,r,receivedAt,request.edit)
        if(!request && r.images && m.ref && !m.attachedImage && !m.image){
          m.image=pictures.resolve(m,r,receivedAt,false)
        }
        pictures.remember(m,r,receivedAt)
        if(m.group && m.at && r.followup){
          sessions.start(m,r,receivedAt)
        }
      }else if(!response)return 'blocked'
      pending.add(id)
      q.size++
      // The next turn may start as soon as QQ acknowledges the first part.
      // Keep the full task pending for deduplication and graceful shutdown.
      const next=Promise.withResolvers()
      const run=()=>limited(()=>handle(m,request,r,response,q,next.resolve))
      const finished=q.tail.then(()=>drawing?drawingLimited(run):run()).catch(()=>{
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

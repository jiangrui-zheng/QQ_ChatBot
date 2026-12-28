import {validId} from './chat.mjs'
import {avatarArt} from './avatar-art.mjs'

import {avatarTypes,avatarCommands,hasAvatarWord,menuText} from './avatar-catalog.mjs'
const tags=x=>[x?.member_openid,x?.id,x?.user_openid].filter(validId)
const clean=s=>s.normalize('NFKC').replace(/[\s\p{Cf}]/gu,'').replace(/^\/|[。!]+$/gu,'')

// Only the current QQ sender, a verified mention or an exact reply to a
// stored group event can supply an ID. Never look up other users by name.
export function avatarRequest(m,raw,appId,memberId,history=()=>[]) {
  if(!m.group)return
  let words=clean(m.text)
  if(/^(?:头像梗图|头像玩法|梗图帮助|头像梗图帮助|头像指令|梗图菜单|头像菜单)$/u.test(words))
    return {meme:'help',menu:!m.other && !m.ref && !m.unresolvedQuote && !m.attachedImage}
  if(!hasAvatarWord.test(words))return
  const mentions=raw.mentions??raw.raw?.mentions
  const list=Array.isArray(mentions)?mentions:[]
  const peers=new Set(), names=new Set(), known=new Set([appId,memberId].filter(validId))
  let problem=''
  const reject=(reason)=>{problem ||= reason}
  const choose=reason=>({meme:'choose',reason})
  for(const x of list)if(x?.is_you===true)for(const id of tags(x))known.add(id)
  const self=new Set(known)
  for(const x of list){
    if(!x || x.scope==='all'){reject('无效或全体提及');continue}
    const ids=tags(x)
    if(x.is_you===true || ids.some(id=>self.has(id)))continue
    if(x.bot){reject('含其他机器人');continue}
    if(x.scope && x.scope!=='single'){reject('未知提及类型');continue}
    if(x.group_openid!=null && 'group:'+x.group_openid!==m.scope){reject('群标识不符');continue}
    const uid=[x.member_openid,x.id,x.user_openid].find(id=>id!=null && id!=='')
    if(!validId(uid)){reject('提及缺少有效成员标识');continue}
    peers.add(uid)
    known.add(uid)
    for(const name of [x.member_nickname,x.nickname,x.username]){
      if(typeof name==='string' && clean(name))names.add(clean(name))
    }
  }
  let senderTag=false
  for(const [,id] of (raw.content||'').matchAll(/<@!?([^>]+)>/gu)){
    if(known.has(id))continue
    if(id===m.uid && !peers.size) senderTag=true
    else reject(peers.size?'提及与标签标识冲突':'标签缺少对应提及')
  }
  const marked=words.includes('@')
  if((words.match(/@/gu)?.length??0)>1)reject('存在多个标签')
  // Keep the separator until we know where a rendered QQ mention ends.
  // Some clients supply only a member ID, or omit the card's trailing ～.
  if(marked && !words.includes('@群友')){
    const spaced=m.text.normalize('NFKC').replace(/\p{Cf}/gu,' ').trim()
    const before=spaced.match(/^@([^@\s]+)\s+([^@]+)$/u)
    const after=spaced.match(/^([^@]+?)\s+@([^@\s]+)$/u)
    const label=before?.[1]??after?.[2]
    const plain=name=>clean(name).replace(/~+$/u,'')
    const aliases=[...names].sort((a,b)=>b.length-a.length)
    if(label && (!aliases.length || aliases.some(name=>plain(name)===plain(label)))){
      // QQ can omit a self-mention. Only compare the current sender's own
      // display fields, never a profile learned from a previous conversation.
      const sender=raw.raw?.author
      if(!peers.size && [sender?.member_nickname,sender?.username,raw.author?.name,raw.senderName]
        .some(name=>typeof name==='string' && clean(name) && clean(name)===clean(label)))senderTag=true
      words=clean(before?.[2]??after[1])
    }else{
      const alias=aliases.find(name=>words.includes('@'+name))
      if(alias)words=words.replace('@'+alias,'@群友')
    }
  }
  // Unverified names can trigger help, never an account lookup.
  words=words.replace(/@群友~*/gu,'')
  if(words.includes('@')){
    reject('未匹配的提及名称')
    words=words.replace(/@[^@]+$/u,'')
  }
  if(!words)return
  const base=words.replace(/^(?:请)?(?:帮我|给我)?(?:把|给)?/u,'')
  const own=base.includes('我') || base.includes('自己')
  const command=base.replace(/一下$/u,'').replace(/(?:我自己|自己|我|他|她)?的?头像/gu,'')
    .replace(/^(?:我自己|自己|我)|(?:我自己|自己|我)$/gu,'')
    .replace(/^[,，:、]+|[,，:、]+$/gu,'')
  const meme=avatarCommands.get(command)
  if(!meme)return
  // “抱抱我” and “贴贴” are normal chat without a picture or a chosen peer.
  if(!marked && !peers.size && !m.attachedImage && !words.includes('头像') && !m.ref && !m.unresolvedQuote){
    if(!['flip','mirror','upside','jue','pat','bonk','bump'].includes(meme))return
    if(!own && ['摸','摸摸','敲','敲敲','摸一下','敲一下'].includes(command))return
  }
  if(problem)return choose(problem)
  if(peers.size>1 || (own && peers.size && !peers.has(m.uid)))return choose('存在多个目标')
  if(own && !marked && !peers.size)return {meme,peer:{uid:m.uid}}
  if(!marked && (m.ref || m.unresolvedQuote)){
    if(!m.at || !m.ref || m.attachedImage)return choose('引用目标无法确认')
    const rows=history().filter(row=>row.id===m.ref || row.idx===m.ref)
    const source=rows[0]
    if(rows.length!==1 || source.bot || !validId(source.uid) || (peers.size && !peers.has(source.uid)))
      return choose('引用未命中本群唯一发言')
    return {meme,peer:{uid:source.uid}}
  }
  if(peers.size===1)return {meme,peer:{uid:peers.values().next().value},mentioned:true}
  if(senderTag)return {meme,peer:{uid:m.uid},mentioned:true}
  if(marked)return choose('未收到群友提及标识')
  if(m.attachedImage && m.image)return {meme,upload:m.image}
  return choose('未指定目标')
}

export async function sendAvatar({state,scope,r,allowed,readAvatar,readImage},target,bot,request,actor,record) {
  async function note(text,reason){
    if(!allowed())return 'revoked'
    try{await bot.sendText(target,text);return reason}
    catch{state.log('头像梗图提示发送失败',scope);return 'send-error'}
  }
  if(!r.images || !r.drawing)return note('这个群还没有同时开启看图和生图。','disabled')
  const {peer,upload}=request
  const meme=request.meme==='random'?[...avatarTypes.keys()][Math.floor(Math.random()*avatarTypes.size)]:request.meme
  if(meme==='help')return note(menuText,'help')
  if(meme==='choose'){
    state.log('头像梗图缺少唯一有效目标',scope,request.reason)
    const hint=request.reason?.includes('引用')?'这条引用的发言人我没法确认。请直接 @ 群友，或附上头像图片。':
      '我没认出要用谁的头像。自己的可以发「翻转我的头像」。想选群友，可以引用一条我收到过的发言再 @我 发「翻转」。'
    return note(hint,'reference')
  }
  async function targetImage(){
    if(peer)return readAvatar(peer)
    const data=upload && await readImage(upload)
    return data?Buffer.from(data.split(',')[1],'base64'):null
  }
  // Fetch the two independent portraits together. The actor may fall back to a mascot.
  const pair=avatarTypes.get(meme)==='pair' && peer?.uid!==actor
  const [picture,other]=await Promise.all([
    targetImage().catch(()=>null),
    pair?Promise.resolve().then(()=>readAvatar({uid:actor})).catch(()=>null):null
  ])
  if(!allowed())return 'revoked'
  if(!picture){
    state.log('头像梗图未取得目标图片',scope)
    return note('这次没拿到头像，附上头像图片再发指令吧。','reference')
  }
  let image
  try{image=await avatarArt(picture,meme,other)}
  catch{
    state.log('头像梗图合成失败',scope)
    return note('这张头像没能做成梗图，换张图片再试试吧。','invalid')
  }
  if(!allowed())return 'revoked'
  try{
    const ack=await bot.sendImage(target,{buffer:image})
    if(allowed())record('[已发送头像梗图]',ack?.message||ack)
  }catch{
    state.log('QQ 头像梗图发送失败',scope)
    return note('梗图做好了，可是 QQ 没能发出去。','send-error')
  }
  state.log('已发送头像梗图',scope)
  return 'sent'
}

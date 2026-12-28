import {pack} from './pack.js'

const $=id=>document.getElementById(id)
const buttons=[...document.querySelectorAll('nav button')]
let session='',snapshot,page='overview',memory,flashTimer,revision=0
function note(message) {
  $('notice').textContent=message
  $('notice').hidden=false
  clearTimeout(flashTimer)
  flashTimer=setTimeout(()=>$('notice').hidden=true,3900)
}
function safe(fn) {
  return async e=>{
    e?.preventDefault?.()
    const trigger=e?.submitter || (e?.currentTarget?.tagName==='BUTTON'?e.currentTarget:null)
    if(trigger)trigger.disabled=true
    try {await fn(e)} catch(err){note(err.message||'操作失败')}
    finally{if(trigger)trigger.disabled=false}
  }
}
function lock(){
  session='';snapshot=undefined;revision++;meterVersion++
  clearMemoryView()
  $('desk').hidden=true;$('login').hidden=false
}
async function api(name,data={},bearer=session) {
  const res=await fetch('/api/'+name,{method:'POST',cache:'no-store',redirect:'error',
    signal:name==='meter'?AbortSignal.timeout(12000):undefined,
    headers:{Authorization:'Bearer '+bearer,'Content-Type':'application/json'},body:JSON.stringify(data)})
  if(res.status===401){if(name==='login'||session===bearer)lock();throw Error('口令错误或登录已过期')}
  if(res.status===429)throw Error('尝试次数过多，请稍后重试')
  if(!res.ok)throw Error('操作未成功，请检查输入内容、文件格式和容量')
  return res.json()
}
function el(tag,value) {
  const e=document.createElement(tag)
  if(value!==undefined)e.textContent=value
  return e
}
function fill(form,obj) {
  for(const [key,v] of Object.entries(obj)) {
    const field=form.elements.namedItem(key)
    if(!field)continue
    if(field.type==='checkbox')field.checked=v
    else field.value=v??''
  }
}
function values(form){
  return Object.fromEntries([...form.elements].filter(i=>i.name).map(i=>[i.name,
    i.type==='checkbox'?i.checked:i.type==='number'?i.valueAsNumber:i.value.trim()]))
}
function select(box,items,current=box.value) {
  box.replaceChildren(...items.map(([id,name])=>new Option(name,id)))
  if(items.some(([id])=>id===current))box.value=current
  if(!items.length)box.add(new Option('还没有记录',''))
}
const stamp=x=>x?new Date(x).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false}):'未观测到'
const dollar=n=>'$'+Number(n).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:7})
let meterVersion=0,meterRequests=0
function budgetPanel(info) {
  const d=el('div'),heading=el('div'),line=el('progress')
  heading.className='row'
  heading.append(el('strong','月上限 '+dollar(info.limit)),el('span','可用 '+dollar(info.remaining)))
  line.setAttribute('aria-label','本月已用及预留')
  line.max=info.limit||1
  line.value=info.limit?Math.min(info.limit,info.spent+info.held):0
  d.append(heading,line,el('small','已计费（估算） '+dollar(info.spent)+'　预留 '+dollar(info.held)))
  return d
}
const reasoningModels={'gpt-6.2-sol':'GPT-6.2 Sol','gpt-6.3-astra':'GPT-6.3 Astra'}
const effortNames={low:'低（Low）',medium:'中（Medium）',high:'高（High）',xhigh:'极高（XHigh）',max:'最高（Max）'}
const imageDefaults={imageQuality:'max',imageComplexity:'high'}
const imageLevels={max:'Max',xhigh:'XHigh',high:'高',medium:'中',low:'低'}
const chatCount=row=>row?.chatCalls??row?.calls??0
function renderMeter(data) {
  const {usage:u,budget,config,runtime}=data
  $('connection').textContent=runtime.connection
  const model=Object.hasOwn(reasoningModels,config.model)
    ? reasoningModels[config.model]+' · 推理强度 '+(effortNames[config.reasoningEffort]??effortNames.low)
    : config.model
  $('today').textContent=u.day+'　北京时间  ·  '+model+(runtime.demo?'　模拟用量，不产生费用':'')
  const chats=chatCount(u)
  const metrics=[['今日总调用',u.calls],['输入 token',u.input],['输出 token',u.output],['今日估算费用',dollar(budget.day.spent)]]
  $('metrics').replaceChildren(...metrics.map(([k,v],index)=>{
    const d=el('div',k)
    d.append(el('strong',v))
    if(index===0)d.append(el('small','其中聊天 '+chats+' 次'))
    if(index===3)d.append(el('small','预留 '+dollar(budget.day.held)))
    return d
  }))
  const {imageQuality,imageComplexity}={...imageDefaults,...config}
  $('imageSettings').textContent='画质 '+imageLevels[imageQuality]+'，规划深度 '+imageLevels[imageComplexity]
  const drawing=u.media?.drawing
  const row=el('tr')
  for(const value of ['生图',drawing?.calls??0,drawing?.ok??0,dollar(drawing?.usd??0)])row.append(el('td',value))
  $('drawingUsage').replaceChildren(row)
  $('days').replaceChildren(...data.days.map(d=>{
    const tr=el('tr')
    for(const value of [d.day,d.calls,chatCount(d),d.input,d.cached,d.output,dollar(d.usd),d.unknown])tr.append(el('td',value))
    return tr
  }))
  const month=budget.month
  $('budgets').replaceChildren(budgetPanel(month))
  const alerts=[]
  if(month.limit===0)alerts.push('月预算为 0，聊天和生图均已暂停。')
  else if(month.remaining<=0)alerts.push('本月暂无可用预算，聊天和生图均已暂停。')
  else {
    if(month.remaining<=month.limit*0.1)alerts.push('本月可用预算仅剩 '+dollar(month.remaining)+'。')
    if(!(config.prices[0]>0 && config.prices[2]>0))alerts.push('缺少聊天模型单价。普通回复和主动参与已暂停，生图仍可在预算内使用。')
  }
  $('budgetAlert').hidden=!alerts.length
  $('budgetAlert').textContent=alerts.join('')
  $('meterStatus').textContent='最近更新 '+stamp(Date.now()).split(' ').at(-1)+' · 每 5 秒刷新'
  $('preview').hidden=!runtime.demo
}
async function updateMeter(force=false){
  if(!session || !snapshot || document.hidden || (meterRequests && force!==true))return
  meterRequests++
  const version=++meterVersion
  try{
    const data=await api('meter')
    if(!session || version!==meterVersion)return
    // Keep in-progress forms intact while refreshing counters.
    Object.assign(snapshot,{usage:data.usage,days:data.days,budget:data.budget,runtime:data.runtime})
    const activity=new Map(data.activity?.map(item=>[item.id,item]))
    for(const room of snapshot.rooms)Object.assign(room,activity.get(room.id))
    renderMeter(data)
    showObservation()
  }catch{
    if(version===meterVersion)$('meterStatus').textContent='数据可能已过期，将自动重试'
  }finally{meterRequests--}
}
setInterval(updateMeter,5000)
document.addEventListener('visibilitychange',updateMeter)
function showPricing(k,prices) {
  $('reasoningSettings').hidden=!Object.hasOwn(reasoningModels,k)
  fill($('models'),{p0:prices?.[0],p1:prices?.[1],p2:prices?.[2]})
  const known=Object.hasOwn(snapshot.prices,k)
  $('priceHelp').textContent=known
    ? '已载入模型单价。低于内置价格的项目，按内置单价估算和预留费用。'
    : '没有内置单价。请核对官方定价并填写所有价格。缺少有效单价时不会调用聊天模型。'
  for(const [i,field] of ['p0','p1','p2'].entries()){
    const input=$('models').elements.namedItem(field)
    input.setCustomValidity('')
    input.min=known?String(snapshot.prices[k][i]):'0'
  }
}
async function refresh(current) {
  const data=await api('status')
  if(!session)return
  meterVersion++
  snapshot=data
  renderMeter(data)
  $('knownModels').replaceChildren(...Object.keys(data.prices).map(k=>new Option(Object.hasOwn(reasoningModels,k)?reasoningModels[k]:k,k)))
  fill($('models'),{reasoningEffort:'low',...imageDefaults,...data.config})
  showPricing(data.config.model,data.config.prices)
  renderPersona(data)
  const restricted=creatorMode()
  $('inviteGuide').hidden=!restricted
  $('accessHelp').textContent=(restricted
    ? (data.groupAccess==='locked'?'扫码身份缺失或与原绑定不一致，群服务已锁定。请恢复原创建者绑定。':'邀请者标识与绑定的创建者完全匹配时自动准入。仅在待验证时需要取码。')
    : '新群先 @ 流萤。')+'私聊先发一条消息，再点击刷新。未准入时不保存正文。请核实会话后再开启。'
  const list=data.rooms.map(r=>[r.id,roomStatus(r)+' · '+(r.label||r.id)+' · '+(r.id.startsWith('group:')?'群聊':'私聊')])
  select($('roomSelect'),list,current)
  select($('memorySelect'),list)
  showRoom()
  $('events').replaceChildren(...data.logs.map(x=>el('p',[stamp(x.at),x.event,x.scope,x.code].filter(Boolean).join('　'))))
  if(page==='memory')await showMemory()
  if(page==='gallery')await showStickers()
}
async function go(name) {
  page=name
  for(const b of buttons) {
    const on=b.dataset.page===page
    b.classList.toggle('active',on)
    $(b.dataset.page).hidden=!on
    if(on)$('title').textContent=b.textContent
  }
  if(name==='memory')await showMemory()
  if(name==='gallery')await showStickers()
}
for(const b of buttons)b.onclick=safe(()=>go(b.dataset.page))
$('login').onsubmit=safe(async()=>{
  const t=$('token').value.trim()
  $('token').value=''
  session=(await api('login',{},t)).session
  page='overview'
  await refresh();await go('overview')
  $('login').hidden=true;$('desk').hidden=false
})
$('logout').onclick=safe(async()=>{try{await api('logout')}finally{lock();location.reload()}})
$('refresh').onclick=safe(async()=>{await refresh();note('已刷新')})
$('demoForm').onsubmit=safe(async()=>{
  const r=await api('demo',{text:$('demoText').value})
  $('demoReply').textContent=r.parts.length?'流萤　'+r.parts.join('\n'):'未发送 · '+({budget:'预算不足',blocked:'会话未获准入',busy:'队列已满',unpriced:'请先填写单价'}[r.result]||r.result)
  $('demoText').value='';await updateMeter(true)
})
$('models').elements.namedItem('model').oninput=e=>{
  const k=e.target.value.trim()
  const prices=k===snapshot.config.model?snapshot.config.prices:Object.hasOwn(snapshot.prices,k)?snapshot.prices[k]:null
  showPricing(k,prices)
}
for(const name of ['p0','p2']){
  const field=$('models').elements.namedItem(name)
  field.oninput=()=>field.setCustomValidity(field.valueAsNumber>0?'':'单价必须大于零')
}
$('models').onsubmit=safe(async()=>{
  const {model,p0,p1,p2,monthlyBudget,reasoningEffort,imageQuality,imageComplexity}=values($('models'))
  if(!(p0>0 && p2>0))throw Error('请设置有效的输入价和输出价，单价必须大于零')
  const config={model,prices:[p0,p1,p2],monthlyBudget,reasoningEffort,imageQuality,imageComplexity}
  await api('config',config)
  snapshot.config=config
  meterVersion++
  await updateMeter(true)
  note('模型与预算已更新')
})
function renderPersona({persona,personaSource}) {
  const fromPanel=personaSource==='panel'
  const {character,world,examples,roleplay}=persona
  fill($('persona'),{character,world,examples})
  $('roleplayPreview').value=roleplay??''
  $('personaSource').textContent=fromPanel?'当前使用面板保存的补充设定':'当前使用默认补充设定'
  $('useFilePersona').hidden=!fromPanel
}
async function savePersona(input,message) {
  await api('persona',input)
  const {persona,personaSource}=await api('status')
  if(!session || !snapshot)return
  Object.assign(snapshot,{persona,personaSource})
  renderPersona(snapshot)
  note(message)
}
$('persona').onsubmit=safe(()=>savePersona(values($('persona')),'补充设定已保存'))
$('useFilePersona').onclick=safe(()=>{
  if(confirm('恢复默认补充设定？这会清除面板保存的补充设定和未保存的修改，仍会保留 roleplay.md 主设定。'))
    return savePersona({action:'useFile'},'已恢复默认补充设定，仍使用 roleplay.md')
})

const roomFeatureDefaults={images:true,drawing:true,followup:true}
const invitationLabels={
  verified:['已确认','此群已通过创建者验证，可以停用或恢复。'],
  pending:['待验证','邀请者标识与绑定的创建者不一致。请按上方步骤在群内取码并私聊确认，只确认本人亲自邀请的群。'],
  missing:['缺少入群事件','未收到入群事件，请移出机器人，再由创建者本人重新邀请。'],
  locked:['待检查绑定','扫码身份缺失或与原绑定不匹配，请恢复原创建者绑定。']
}
function creatorMode(){
  return ['owner','locked'].includes(snapshot.groupAccess)
}
function invitationState(room){
  if(!creatorMode() || !room.id.startsWith('group:'))return null
  return Object.hasOwn(invitationLabels,room.invitation)?room.invitation:'locked'
}
function roomStatus(room){
  const state=invitationState(room)
  if(state && state!=='verified')return invitationLabels[state][0]
  return room.enabled?'已允许':'已停用'
}
function showRoom(){
  const r=snapshot.rooms.find(x=>x.id===$('roomSelect').value)
  $('policy').hidden=!r
  if(!r)return
  fill($('policy'),{...roomFeatureDefaults,...r})
  const state=invitationState(r)
  const enabled=$('policy').elements.namedItem('enabled')
  enabled.disabled=Boolean(state && state!=='verified')
  if(enabled.disabled)enabled.checked=false
  $('invitation').hidden=!state
  $('invitation').textContent=state?invitationLabels[state].join(' · '):''
  const group=r.id.startsWith('group:')
  $('joining').hidden=!group
  $('roomTitle').textContent=r.id
  showObservation()
}
function showObservation(){
  const r=snapshot.rooms.find(x=>x.id===$('roomSelect').value)
  if(!r)return
  const group=r.id.startsWith('group:')
  const usage=snapshot.usage.scopes[r.id]
  $('observed').textContent='今日总调用 '+(usage?.calls??0)+' 次　其中聊天 '+chatCount(usage)+' 次　最近事件 '+stamp(r.lastSeen)+
    (group?'\n最近收到非 @ 消息　'+stamp(r.normalAt):'')
  if(!group)return
  const ingress=snapshot.runtime.groupIngress?.[r.id]
  if(ingress){
    const outcomes={processing:'处理中',ignored:'已过滤',quiet:'已收到，未触发回复',blocked:'未准入',revoked:'权限已变更',
      duplicate:'重复消息',busy:'队列已满',sent:'已回复','send-error':'发送失败',silent:'选择不插话',reference:'需要有效素材或目标',
      disabled:'功能未开启',budget:'预算不足','model-error':'模型调用失败',error:'处理失败'}
    $('observed').textContent+='\n本次启动后最近的群全量事件（可能含 @）　'+stamp(ingress.at)+'　'+(outcomes[ingress.result]??'已处理')
  }
  const status=snapshot.runtime.groupStates?.[r.id]
  const scopes={all:'接收全部消息',only_mention:'仅 @',mention_and_context:'@ 和上下文'}
  const scope=Object.hasOwn(scopes,status?.scope)?status.scope:'unknown'
  const push=status?.proactive===true?'已开启':status?.proactive===false?'已关闭':'未知'
  $('observed').textContent+='\nQQ 消息范围　'+(scopes[scope]??'未确认')+'　主动推送　'+push+'（仅指主动推送，不代表回复权限）'
  if(r.enabled && r.names)$('observed').textContent+='\n在本群直接发「流萤收件测试」，不用 @，不消耗模型额度。'
  if(scope==='only_mention' || scope==='mention_and_context' || (scope==='unknown' && !r.normalAt)){
    const reason=scope==='unknown'?'尚未观察到普通群消息。':''
    $('observed').textContent+='\n'+reason+'如需免 @ 续聊，请群主征得群友同意后，在 QQ 选择「获取群内全部消息」。'
  }
}
$('roomSelect').onchange=showRoom
$('newRoom').onsubmit=safe(async()=>{
  const scope=$('kind').value+':'+$('peer').value.trim()
  if(!snapshot.rooms.find(x=>x.id===scope))await api('policy',{scope,enabled:false,label:'',probability:6,
    cooldown:180,names:true,stickers:25,delay:true,...roomFeatureDefaults})
  $('peer').value='';await refresh(scope)
})
$('policy').onsubmit=safe(async()=>{
  const scope=$('roomSelect').value
  const room=snapshot.rooms.find(x=>x.id===scope)
  if(!room)throw Error('请刷新后重新选择会话')
  const fields=values($('policy'))
  const state=invitationState(room)
  if(state && state!=='verified')fields.enabled=false
  await api('policy',{scope,...fields})
  await refresh();note('会话设置已保存')
})
function showPerson(){
  const p=memory?.people.find(x=>x.uid===$('people').value)
  if(memory)memory.loadedUid=p?.uid
  $('profile').hidden=!p
  fill($('person'),{name:p?.name??'',nick:p?.nick??'',facts:(p?.facts??[]).join('\n')})
}
function clearMemoryView(){
  memory=undefined
  $('memoryBody').hidden=true
  $('people').replaceChildren()
  showPerson()
  fill($('shared'),{summary:'',jokes:''})
  $('history').replaceChildren()
}
async function showMemory(data={}) {
  const scope=$('memorySelect').value
  const personal=data.action==='person'||data.action==='forget'
  if(data.action && (!scope || memory?.scope!==scope || $('memoryBody').hidden ||
    (personal && (!data.uid || data.uid!==memory.loadedUid))))throw Error('会话或成员已切换，请等待加载完成后重新操作')
  const id=++revision, current=memory?.scope===scope?$('people').value:''
  clearMemoryView()
  $('memoryScope').textContent=scope
  if(!scope)return
  const result=await api('memory',{...data,scope})
  if(id!==revision || scope!==$('memorySelect').value)return
  memory={...result,scope}
  fill($('shared'),{summary:memory.summary,jokes:memory.jokes.join('\n')})
  $('jokeLabel').hidden=scope.startsWith('c2c:')
  select($('people'),memory.people.map(p=>[p.uid,(p.nick||p.name||'群友')+' · '+p.uid]),current)
  showPerson()
  $('history').replaceChildren(...memory.history.map(x=>el('p',stamp(x.at)+'　'+x.name+'　'+x.text)))
  $('memoryBody').hidden=false
  if(data.action)note('记忆已更新')
}
$('memorySelect').onchange=safe(()=>showMemory())
$('people').onchange=showPerson
$('shared').onsubmit=safe(()=>{
  const {summary,jokes}=values($('shared'))
  return showMemory({action:'room',summary,jokes:jokes.split('\n')})
})
$('person').onsubmit=safe(()=>{
  const {name,nick,facts}=values($('person'))
  return showMemory({action:'person',uid:$('people').value,name,nick,facts:facts.split('\n')})
})
$('forget').onclick=safe(()=>{if(confirm('删除此人档案，并清空本会话的历史、摘要和群梗以避免残留？'))return showMemory({action:'forget',uid:$('people').value})})
$('clearHistory').onclick=safe(()=>{if(confirm('清空本会话的短期上下文？'))return showMemory({action:'history'})})
$('clearAll').onclick=safe(()=>{if(confirm('此操作无法撤销。清空本会话的所有记忆？'))return showMemory({action:'clear'})})

async function showStickers() {
  const view=$('stickers')
  view.replaceChildren()
  const items=snapshot.stickers
  for(const s of items) {
    const row=el('article'),img=el('img'),tag=el('input'),buttons=el('div')
    img.alt=s.mood;tag.value=s.mood;tag.maxLength=20;tag.setAttribute('aria-label','情绪标签')
    const edit=el('button','改名'),del=el('button','删除')
    edit.className='plain';del.className='danger';buttons.className='row'
    edit.onclick=safe(async()=>{await api('sticker',{action:'edit',id:s.id,mood:tag.value});await refresh()})
    del.onclick=safe(async()=>{if(confirm('删除这张表情？')){await api('sticker',{action:'delete',id:s.id});await refresh()}})
    buttons.append(edit,del);row.append(img,tag,buttons);view.append(row)
    const observer=new IntersectionObserver(safe(async entries=>{
      if(!entries[0].isIntersecting)return
      observer.disconnect()
      img.src=(await api('image',{id:s.id})).src
    }))
    observer.observe(img)
  }
}
$('upload').onsubmit=safe(async()=>{
  const file=$('file').files[0]
  if(!file || file.size>3145728)throw Error('图片不能超过 3 MiB')
  const image=await new Promise((resolve,reject)=>{
    const r=new FileReader()
    r.onload=()=>resolve(r.result.split(',')[1]);r.onerror=()=>reject(Error('读取文件失败'))
    r.readAsDataURL(file)
  })
  await api('sticker',{mood:$('mood').value,image})
  $('upload').reset();await refresh();note('已加入表情库')
})
$('starter').onclick=safe(async()=>{
  for(const mood of ['开心','安慰','得意']){
    if(!snapshot.stickers.some(x=>x.mood===mood))await api('sticker',{mood,image:await pack(mood)})
  }
  await refresh();note('已补齐内置标签')
})

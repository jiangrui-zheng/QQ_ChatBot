import {drawingHold,editHold,countDrawing,settleDrawing} from './media-usage.mjs'
import {invitations} from './invitations.mjs'
import {budgets,budgetView,estimate,settle} from './budget.mjs'
import { clip, PRICE, DEFAULT_MODEL, DEFAULT_EFFORT, validModel, validId } from './chat.mjs'

export const blank = () => ({history:[],summary:'',jokes:[],people:[],seen:[],lastJoin:0})
export const defaults = {enabled:false,label:'',probability:6,cooldown:180,
  names:true,followup:true,images:true,stickers:25,delay:true,drawing:true}
export const validScope = s => typeof s==='string' && /^(group|c2c):[A-Za-z0-9_-]{1,128}$/.test(s)
export function dayKey(ms) { return new Date(ms+8*3600000).toISOString().slice(0,10) }
export function requireField(ok) { if (!ok) throw new RangeError('invalid field') }
export function integer(n,lo,hi) { requireField(Number.isInteger(n) && n>=lo && n<=hi); return n }
export function lines(arr,n,len) {
  requireField(Array.isArray(arr))
  return [...new Set(arr.map(v=>clip(v,len)).filter(Boolean))].slice(-n)
}
export function checkGlobal(s) {
  requireField(validModel(s.model) && Array.isArray(s.prices) && s.prices.length===3 &&
    s.prices.every(n=>Number.isFinite(n) && n>=0 && n<=10000))
  const floor=Object.hasOwn(PRICE,s.model)?PRICE[s.model]:[0,0,0]
  const prices=s.prices.map((v,i)=>Math.max(v,floor[i]))
  const {reasoningEffort=DEFAULT_EFFORT,imageQuality='max',imageComplexity='high'}=s
  requireField(['low','medium','high','xhigh','max'].includes(reasoningEffort))
  requireField(['max','xhigh','high','medium','low'].includes(imageQuality))
  requireField(['high','medium','low'].includes(imageComplexity))
  return {model:s.model,prices,...budgets(s),reasoningEffort,imageQuality,imageComplexity}
}
export function checkPolicy(s) {
  s={drawing:defaults.drawing,followup:defaults.followup,...s}
  for (const key of ['enabled','names','followup','images','delay','drawing']) requireField(typeof s[key]==='boolean')
  return {enabled:s.enabled,label:clip(s.label,40),probability:integer(s.probability,0,100),
    cooldown:integer(s.cooldown,0,86400),
    names:s.names,followup:s.followup,images:s.images,
    drawing:s.drawing,
    stickers:integer(s.stickers,0,100),delay:s.delay}
}
export function checkPersona(p) {
  const out={}
  for (const k of ['character','world','examples']) {
    requireField(typeof p[k]==='string' && p[k].trim() && p[k].length<=4000)
    out[k]=p[k].trim()
  }
  return out
}

export function createState(db,basePersona,{model=DEFAULT_MODEL,owner='',groupAccess,monthlyBudget}={}) {
  const config=()=>checkGlobal(db.get('config','global') ?? {model,prices:Object.hasOwn(PRICE,model)?PRICE[model]:[0,0,0],monthlyBudget})
  checkGlobal(config())
  // Panel settings override only the three editable supplements. Even a
  // pre-upgrade SQLite profile cannot hide or replace the roleplay book.
  function persona(){
    const saved=db.get('config','persona')
    if(!saved)return basePersona
    const {character,world,examples}=saved
    return {...basePersona,character,world,examples}
  }
  const invites=invitations({db,owner,groupAccess,log,policy,defaults})
  // Omit superseded fields from old room configurations without touching chat history.
  function savedRoom(s){
    const raw=db.get('rooms',s)
    if(!raw)return
    const {voice,voiceLimit,drawingLimit,limit,joinLimit,...current}=raw
    if(drawingLimit===0)current.drawing=false
    return current
  }
  function room(s){
    const raw=savedRoom(s)
    return raw && invites.observable(s,{...defaults,...raw})
  }
  const memory=s=>db.get('memory',s) ?? blank()
  const logs=()=>db.get('config','log') ?? []
  function log(event,s='',code='') {
    const item={at:new Date().toISOString(),event,scope:s,code}
    db.put('config','log',[item,...logs()].slice(0,180))
  }
  function discover(m,now) {
    const s=m.scope
    let r=savedRoom(s)
    if(!r) {
      const allowed = !m.group && owner && owner===m.uid
      if (!allowed && !m.at && m.group) return
      if (!allowed && invites.inspect(s)!=='pending' && db.list('rooms').filter(([,v])=>!v.enabled).length>=100) return
      r={...defaults,enabled:Boolean(allowed),version:1}
      log(allowed?'扫码用户已准入':'新会话等待准入',s)
    }
    r={...defaults,...r}
    r.lastSeen=now
    if(m.event==='GROUP_MESSAGE_CREATE' && !m.at) r.normalAt=now
    if(m.at) r.mentionAt=now
    db.put('rooms',s,r)
    return invites.observable(s,r)
  }
  function policy(s,data) {
    requireField(validScope(s))
    const invitation=invites.inspect(s)
    requireField(!data.enabled || !invitation || invitation==='verified')
    const old=savedRoom(s)
    const value={...old,...checkPolicy({...old,...data}),version:(old?.version ?? 0)+1}
    if(invitation==='verified')value.adminDisabled=!value.enabled
    db.put('rooms',s,value)
    log(value.enabled?'更新并允许会话':'已停用会话',s)
    return value
  }
  function editMemory(s,data) {
    requireField(validScope(s) && room(s))
    db.atomic(()=>{
      const r=db.get('rooms',s), mem=memory(s)
      r.version++
      db.put('rooms',s,r)
      if(data.action==='clear') {
        db.put('memory',s,{...blank(),lastJoin:mem.lastJoin,seen:mem.seen})
      } else {
        if(data.action==='room') {
          mem.summary=clip(data.summary,180)
          mem.jokes=s.startsWith('group:')?lines(data.jokes,12,96):[]
        } else if(data.action==='person' || data.action==='forget') {
          requireField(validId(data.uid) && (s.startsWith('group:') || s==='c2c:'+data.uid))
          mem.people=mem.people.filter(p=>p.uid!==data.uid)
          if(data.action==='person') {
            mem.people.push({uid:data.uid,name:clip(data.name,28),nick:clip(data.nick,24),
              facts:lines(data.facts,8,96)})
            mem.people=mem.people.slice(-500)
          } else {
            // Aggregates and replies can still mention this person.
            mem.history=[]; mem.summary=''; mem.jokes=[]
          }
        } else if(data.action!=='history') throw new RangeError('invalid action')
        if(data.action==='history' || data.dropHistory===true) mem.history=[]
        db.put('memory',s,mem)
      }
      log('会话记忆已调整',s)
    })
  }
  function usage(day) {
    const u=db.get('usage',day) ?? {day,calls:0,ok:0,unknown:0,input:0,cached:0,output:0,usd:0,scopes:{},models:{}}
    // Preserve all historical spend. Recover chat counts from pre-upgrade ledgers.
    u.chatCalls??=Math.max(0,u.calls-Object.values(u.media??{}).reduce((n,x)=>n+x.calls,0))
    for(const row of Object.values(u.scopes??{})){
      row.chatCalls??=Math.max(0,row.calls-(row.drawing||0)-(row.voice||0))
    }
    return u
  }
  const budget=day=>budgetView(db,config(),day)
  function reserve(s,join,cfg,r,day,body,kind) {
    return db.atomic(()=>{
      const u=usage(day), row=u.scopes[s] ?? {calls:0,chatCalls:0,joins:0}
      const drawing=kind==='drawing'
      requireField(kind===undefined || (drawing && !join && r.drawing))
      const held=drawing?(body?.edit?editHold:drawingHold):estimate(cfg,body), balance=budget(day)
      if(!Number.isFinite(held))return 'unpriced'
      if(held>Math.round(balance.month.remaining*1e9))return 'budget'
      u.heldNano=(u.heldNano||0)+held
      u.calls++; row.calls++; if(join)row.joins++
      if(drawing)countDrawing(u,row)
      else {u.chatCalls++;row.chatCalls++}
      u.scopes[s]=row
      db.put('usage',day,u)
      return held
    })
  }
  function bill(day,cfg,tokens,ok,held,rejected=false,kind) {
    db.atomic(()=>{
      const u=usage(day)
      if(kind==='drawing')settleDrawing(u,tokens,ok,held,rejected)
      else settle(u,cfg,tokens,ok,held,rejected)
      db.put('usage',day,u)
    })
  }
  return {db,invites,budget,config,persona,room,memory,log,logs,discover,policy,editMemory,usage,reserve,bill}
}

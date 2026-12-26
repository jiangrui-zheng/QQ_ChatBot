
import {usesReasoning} from './chat.mjs'

// Money is stored as integer nanodollars. Hold funds before issuing each request.
// Only confirmed usage releases a hold. Unknown outcomes keep their hold across restarts.
const scale=1e9
const nano=dollars=>Math.round(dollars*scale)
export const limits={monthlyBudget:100}
export function budgets(s) {
  const value=s.monthlyBudget??limits.monthlyBudget
  if(!Number.isFinite(value)||value<0||value>limits.monthlyBudget)throw new RangeError('invalid budget')
  return {monthlyBudget:Math.floor(value*scale)/scale}
}
function period(rows,cap) {
  const spent=rows.reduce((n,x)=>n+(x.spentNano??nano(x.usd||0)),0)
  const held=rows.reduce((n,x)=>n+(x.heldNano||0),0)
  const totals={spent:spent/scale,held:held/scale}
  if(cap===undefined)return totals
  return {...totals,limit:cap,remaining:Math.max(0,nano(cap)-spent-held)/scale}
}
export function budgetView(db,cfg,day){
  const current=db.get('usage',day)??{}
  const month=db.list('usage').filter(([key])=>key.slice(0,7)===day.slice(0,7)).map(([,v])=>v)
  return {day:period([current]),month:period(month,cfg.monthlyBudget)}
}
function cacheFactor(model) {return /^gpt-6(?:[.-]|$)/.test(model)?1.25:1}
export function estimate(cfg,body) {
  const [input,cache,output]=cfg.prices
  if(!(input>0 && output>0))return Infinity
  // One UTF-8 byte per potential token, generous framing overhead and a separate
  // allowance for the single optional image. Never treat base64 as model text.
  let image=false
  const text=JSON.stringify(body,(key,value)=>{
    if(key==='image_url'){image=true;return ''}
    return value
  })
  const maxIn=Buffer.byteLength(text,'utf8')+1024+(image?(usesReasoning(cfg.model)?65536:8192):0)
  return Math.ceil(1000*(maxIn*Math.max(input*cacheFactor(cfg.model),cache)+body.max_output_tokens*output))
}
export function settle(u,cfg,tokens,ok,held,rejected=false) {
  const k='model:'+cfg.model
  if(ok)u.ok++
  const row=u.models[k]??{input:0,cached:0,output:0,usd:0}
  const a=tokens?.input_tokens,c=tokens?.output_tokens
  if(!Number.isSafeInteger(a)||a<0||!Number.isSafeInteger(c)||c<0){
    if(rejected)u.heldNano=Math.max(0,(u.heldNano||0)-held)
    else u.unknown++
    return
  }
  const b=Math.max(0,Math.min(a,tokens.input_tokens_details?.cached_tokens??0))
  const w=Math.max(0,Math.min(a-b,tokens.input_tokens_details?.cache_write_tokens??0))
  const [normal,cache,output]=cfg.prices
  const cost=Math.ceil(((a-b-w)*normal+b*cache+w*normal*cacheFactor(cfg.model)+c*output)*1000)
  u.heldNano=Math.max(0,(u.heldNano||0)-held)
  for(const r of [u,row]){
    r.input+=a;r.cached+=b;r.output+=c;r.writes=(r.writes||0)+w
    r.spentNano=(r.spentNano??nano(r.usd||0))+cost
    r.usd=r.spentNano/scale
  }
  u.models[k]=row
}

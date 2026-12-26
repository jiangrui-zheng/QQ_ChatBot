import {drawingModel} from './generation.mjs'

// Nanodollars, one fixed-resolution 1024 x 1024 image per request.
export const drawingHold=300000000
// Include the input image in the reserve. The ledger settles actual tokens.
export const editHold=500000000
const count=n=>Number.isSafeInteger(n) && n>=0
const subset=(n,max)=>count(n)?Math.min(n,max):0

export function countDrawing(u,row){
  row.drawing=(row.drawing||0)+1
  u.media??={}
  u.media.drawing??={calls:0,ok:0,usd:0}
  u.media.drawing.calls++
}

export function drawingCharge(usage){
  const input=usage?.input_tokens,output=usage?.output_tokens
  if(!count(input)||!count(output)||!output)return
  const detail=usage.input_tokens_details
  const cached=subset(detail?.cached_tokens,input)
  const images=subset(detail?.image_tokens,input)
  const cachedText=Math.min(cached,input-images)
  const cost=(input-images-cachedText)*5000+cachedText*1250+images*8000+output*30000
  return {input,output,cached,cost}
}

export function settleDrawing(u,usage,ok,held,rejected) {
  const row=u.media.drawing,key='model:'+drawingModel
  const charge=drawingCharge(usage)
  if(ok){u.ok++;row.ok++}
  if(!charge && !rejected){u.unknown++;return}
  u.heldNano=Math.max(0,(u.heldNano||0)-held)
  if(!charge)return
  u.models[key]??={input:0,cached:0,output:0,usd:0}
  for(const total of [u,u.models[key],row]){
    for(const field of ['input','cached','output'])total[field]=(total[field]||0)+charge[field]
    total.spentNano=(total.spentNano??Math.round(total.usd*1e9))+charge.cost
    total.usd=total.spentNano/1e9
  }
}

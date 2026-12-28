import {dayKey} from './state.mjs'
import {gifRequest} from './gif-request.mjs'
import {localGif} from './gif.mjs'
import {motionReference,motionGif} from './gif-motion.mjs'
import {draw,validReference,styleReference} from './generation.mjs'

export const mediaServices=key=>({drawing:(prompt,reference,options)=>draw(prompt,key,fetch,reference,options)})

export async function runDrawing({state,scope,r,now,allowed,media},prompt,reference,animation=false){
  if(!allowed())return {error:'revoked'}
  if(!r.drawing)return {error:'disabled'}
  if((animation || reference!==undefined) && (!r.images || !validReference(reference)))return {error:'reference'}
  if(!media?.drawing)return {error:'offline'}
  const day=dayKey(now()),cfg=state.config()
  const held=state.reserve(scope,false,cfg,r,day,{edit:reference!==undefined},'drawing')
  if(typeof held!=='number'){
    state.log('生图预算不足',scope)
    return {error:held}
  }
  state.log(animation?'开始生成动图关键帧':reference?'开始参考图片改图':'开始生图',scope)
  let result
  try{
    const {imageQuality,imageComplexity}=cfg
    result=await media.drawing(prompt,reference,{imageQuality,imageComplexity,...(animation?{animation:true}:{})})
  }catch(e){
    const status=Number.isInteger(e?.status)?e.status:undefined
    const rejected=e?.notSent===true || [400,401,403,404,413,415,422,429].includes(status)
    state.bill(day,cfg,null,false,held,rejected,'drawing')
    state.log('生图请求失败',scope,status||'连接或响应异常')
    return {error:'api'}
  }
  const ok=Boolean(result?.image?.length)
  state.bill(day,cfg,result?.usage,ok,held,false,'drawing')
  if(!allowed())return {error:'revoked'}
  if(!ok){
    state.log('生图没有可用结果',scope)
    return {error:'empty'}
  }
  return result
}

// Parse only the current user's text, never a quote, memory or model output.
export function drawingRequest(m) {
  const gif=gifRequest(m)
  if(gif)return gif
  const text=m.text.replace(/^\/+/,'').trim()
  const match=/^(改图|修图|图生图|重绘|P图|画图|生图|生成图片|生成一张图片)(?:[\s:：，,]+|$)|^(?:请|可以)?(?:帮我|给我)?(?:画一张|画一幅|画个|画一个|画张|画幅)[\s:：，,]*/iu.exec(text)
  if(match){
    const prompt=text.slice(match[0].length).trim()
    const edit=/^(改图|修图|图生图|重绘|P图)$/iu.test(match[1]) ||
      /(?:这|那|上一|刚才的)(?:张|个)?(?:图|表情|照片)|参考原图|照着画|^(?:参考|参照|借鉴)(?:画风|风格)/u.test(prompt)
    return {prompt,edit}
  }
  // Require an imperative. A question about editing must not spend image credits.
  if(/[吗么？?][。！!]*$/u.test(text))return
  const command=text.replace(/^(?:请)?(?:帮我|给我)?/u,'')
  const specifiesImage=/^把(?:这|那|上一|刚才的)(?:张|个)?(?:图(?:片)?|表情包?|照片).{0,60}(?:改成|换成|改为|加上|换个|改一下|变成)/u
  // A style noun (画风) is not a drawing verb. Look for both a reference
  // cue and an explicit request, never for a trigger in quoted text.
  const referenced=/^(?:参考|参照|照着?|根据|按照?|借鉴|模仿|沿用|用)(?:这|那|上一|刚才的|原图|图中|附件|画风|风格|图片|表情包)/u
  const asksForImage=/(?:画(?:一(?:张|幅|个|只|版|套|条)?|张|幅|个|只|出|成|一下)|(?:绘制|重画|重绘|生成|制作|来|做)(?:一(?:张|幅|个|只|版|套|条)|张|幅|个|图片|表情包|贴纸))/u
  const asksForText=/(?:怎么画|如何画|教我|教程|写(?:一|个|段)|提示词|给我描述|描述一下|分析一下|评价一下|能不能|可不可以|可以吗|怎么样)/u
  const styleFirst=/^(?:参考|参照|照着?|根据|按照?|借鉴|模仿|沿用|用)/u.test(command) && styleReference(command)
  const imitate=(referenced.test(command) || (m.hasImage && styleFirst)) &&
    asksForImage.test(command) && !asksForText.test(command)
  const change=/^把.{1,48}(?:改成|改为|变成|换成|替换为).+/u
  if(specifiesImage.test(command) || imitate || ((m.hasImage || m.ref) && change.test(command)))
    return {prompt:text,edit:true}
}

export async function sendDrawing(options,target,bot,{prompt,source,animation},record) {
  const {scope,state,r,allowed}=options
  async function note(message,reason) {
    if(!allowed())return 'revoked'
    try{await bot.sendText(target,message);return reason}
    catch{state.log('QQ 提示发送失败',scope);return 'send-error'}
  }
  if(!r.drawing)return note('这个会话没有开启画图。','disabled')
  if(animation==='help')return note('附图或引用图片，发「动图 左右摇晃」。弹跳、旋转、闪烁、摇摆、缩放也能在本地做。眨眼、挥手或「AI动图 动作描述」会用一次改图额度。','help')
  if(!prompt)return note(source!==undefined?'告诉我想怎么改，比如「改图 把配字换成晚安」。':'想画点什么？发「画图 星空下的列车」试试。','help')
  if(Array.from(prompt).length>400)return note('画面描述请控制在 400 字以内。','too-long')
  let reference
  if(animation || source!==undefined){
    if(!r.images)return note('这个会话没有开启看图，暂时不能处理原图。','disabled')
    if(source){
      try{reference=await options.readImage(source)}
      catch{state.log('参考图未通过检查或下载失败',scope)}
    }
    if(!allowed())return 'revoked'
  }
  const ai=animation==='ai'
  let result
  if(animation){
    if(!validReference(reference))return note('我没拿到原图。请附上或引用图片，再发「动图 左右摇晃」或「动图 眨眼」。','reference')
    const bytes=Buffer.from(reference.slice(reference.indexOf(',')+1),'base64')
    try{
      if(ai)reference=await motionReference(bytes)
      else result={image:await localGif(bytes,animation)}
    }catch{
      state.log('动图原图处理失败',scope)
      return note('这张图没能处理好，换一张清晰的小图试试吧。','invalid')
    }
    if(!allowed())return 'revoked'
  }
  result??=await runDrawing(options,prompt,source===undefined?undefined:reference??null,ai)
  if(result.error==='reference')return note('我没拿到原图。把表情包存成图片或截图，和「改图 + 要求」一起发给我吧。','reference')
  if(!allowed()||result.error==='revoked')return 'revoked'
  if(result.error==='budget')return note('这次的预算不够了，晚点再试吧。','budget')
  if(result.error==='offline')return note('离线演示不调用生图服务。','offline')
  if(!result.image)return note('这次没能画出来，换个描述再试试吧。',result.error)
  let image=result.image
  if(ai){
    try{image=await motionGif(image,prompt)}
    catch{
      state.log('动图合成失败',scope)
      return note('这次没能合成动图。可以换张主体更清楚的图，或试试「动图 弹跳」。','invalid')
    }
  }
  if(!allowed())return 'revoked'
  try{
    state.log(animation?'动图完成，准备发送':'生图完成，准备发送',scope)
    const ack=await bot.sendImage(target,{buffer:image})
    if(allowed())record(animation?'[已发送动图]':'[AI 生成图片]',ack?.message||ack)
  }catch(e){
    state.log(animation?'QQ 动图发送失败':'QQ 生成图片发送失败',scope,Number.isInteger(e?.code)?e.code:'')
    return note(animation?'动图做好了，可是 QQ 没能发出去。':'画好了，可是图片没发出去。','send-error')
  }
  state.log(animation?ai?'已发送 AI 动图':'已发送本地动图':'已发送生成图片',scope)
  return 'sent'
}

import {readFileSync} from 'node:fs'
import {clip} from './chat.mjs'
import {drawingForms} from './firefly.mjs'
import {imageType,maxBytes} from './media.mjs'

export const drawingModel='gpt-image-2.6-sunburst'

const guide=new URL('../persona/drawing.md',import.meta.url)
export function styleReference(text) {
  return /(?:参考|参照|照着?|按照?|根据|借鉴|模仿|沿用|用).{0,28}(?:画风|风格|笔触|配色|线条|上色方式)/su.test(text)
}
const animationGuide=new URL('../persona/animation.md',import.meta.url)
function instructions(description,edit,animation) {
  let rules
  try {rules=readFileSync(animation?animationGuide:guide,'utf8').trim()}
  catch {throw Object.assign(new Error('missing drawing guide'),{notSent:true})}
  if(!rules || rules.length>2400)throw Object.assign(new RangeError('invalid drawing guide'),{notSent:true})
  if(animation)return rules+'\n本次动作：'+description
  const mode=!edit?'只画描述中要求的主体，没有指定风格时使用细腻的彩色插画。':
    styleReference(description)?
      '参考画风创作。观察示例的线条粗细、色彩、比例、表情与留白，再按描述绘制新内容。不要沿用不相干的旧服装、道具或文字。按要求保留指定细节。':
      '局部改图。以所附原图为准，只按用户的要求修改。其余尽量保留原图主体、表情、动作、画风、构图和已有文字。'
  return [rules,mode,scene(description)].join('\n')
}

const appearance=readFileSync(new URL('../persona/appearance.md',import.meta.url),'utf8').trim()
const afterflare=readFileSync(new URL('../persona/afterflare.md',import.meta.url),'utf8').trim()

// Only inspect the drawing description, never the QQ addressee or chat history.
function scene(text) {
  const portrait=/^你(?:自己|本人)?(?=(?:的?(?:自画像|自拍照?|肖像[画照]?|照片))?(?:$|[，,。！!、\s]|在|和|与|站在|坐在|穿着|身穿|抱着|走在|正在|躺在))/u
  const description=text.replace(portrait,'流萤')
  const forms=drawingForms(description)
  const details=[]
  if(forms.size===2)details.push('区分同一角色的两种造型，按描述安排各自的位置和动作，服装不要混搭。')
  if(forms.has('original'))details.push(appearance)
  if(forms.has('afterflare'))details.push(afterflare)
  return [...details,'画面描述：'+description].join('\n')
}

// Only an inline, validated image can reach the edits endpoint. QQ URLs stay local.
export function validReference(value) {
  if(typeof value!=='string' || value.length>Math.ceil(maxBytes/3)*4+32)return false
  const match=/^data:(image\/(?:png|jpeg|webp));base64,/.exec(value)
  if(!match)return false
  const payload=value.slice(match[0].length)
  const bytes=Buffer.from(payload,'base64')
  return imageType(bytes)===match[1] && bytes.toString('base64')===payload
}

export async function draw(prompt,key,http=fetch,reference,{imageQuality='max',imageComplexity='high',animation=false}={}) {
  const description=clip(prompt,400)
  if(!description)throw Object.assign(new RangeError('missing prompt'),{notSent:true})
  const edit=reference!==undefined
  if((edit || animation) && !validReference(reference))throw Object.assign(new RangeError('invalid reference'),{notSent:true})
  const body={
    ...(edit?{images:[{image_url:reference}],store:false}:{}),
    model:drawingModel,n:1,size:'1024x1024',quality:imageQuality,complexity:imageComplexity,
    output_format:'jpeg',output_compression:85,
    prompt:instructions(description,edit,animation)
  }
  const res=await http('https://api.openai.com/v1/images/'+(edit?'edits':'generations'),{
    method:'POST',redirect:'error',signal:AbortSignal.timeout(240000),
    headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify(body)
  })
  if(!res.ok){
    await res.body?.cancel()
    throw Object.assign(new Error('OpenAI image HTTP'),{status:res.status})
  }
  const result=await res.json()
  const data=result.data?.[0]?.b64_json
  const bytes=typeof data==='string' && data.length<=Math.ceil(maxBytes/3)*4?Buffer.from(data,'base64'):null
  const image=imageType(bytes)==='image/jpeg'?bytes:null
  return {image,usage:result.usage}
}

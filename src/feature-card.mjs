import {readFile} from 'node:fs/promises'
import {imageType} from './media.mjs'

// A fixed local card. The message never supplies a file path or a URL.
let cached
async function featureCard(){
  if(cached)return cached
  const buffer=await readFile(new URL('../web/features.png',import.meta.url))
  if(imageType(buffer)!=='image/png')throw new Error('invalid feature card')
  cached=buffer
  return buffer
}

export function asksForFeatures(m){
  if(!m.group || !m.at)return false
  return /^(?:@(?:AAA小流萤|小流萤|流萤)\s*)?\/?(?:功能|功能介绍|功能菜单|功能列表|使用帮助|帮助|菜单)[！!。？?]*$/iu
    .test(m.text.normalize('NFKC').replace(/\p{Cf}/gu,'').trim())
}

export async function sendFeatures(bot,m,allowed,log){
  try{
    const buffer=await featureCard()
    if(!allowed())return 'revoked'
    await bot.sendImage(m.target,{buffer})
    log('已发送功能介绍图',m.scope)
    return 'sent'
  }catch{
    if(!allowed())return 'revoked'
    log('功能介绍图发送失败',m.scope)
    try{
      await bot.sendText(m.target,'这张图没发出去。@我 可以聊天、看图，发「画图 星空」或附图发「改图 加一顶帽子」「动图 弹跳」。发「梗图菜单」看头像玩法。')
      return 'fallback'
    }catch{return 'send-error'}
  }
}

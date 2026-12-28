// Parse only the caller's text. A quoted caption, sticker or nickname must
// never choose an effect or authorise a paid image request.
const effects=[
  ['shake',/(?:左右)?摇晃|晃动|抖动|抖一下|震动|颤抖|摇一摇|晃一晃|抖一抖|左右晃|左右摇(?!摆)|^抖$/u],
  ['bounce',/弹跳|蹦跳|上下跳|上下弹|跳动|跳起来|蹦起来|跳一跳|蹦一蹦/u],
  ['spin',/旋转|转圈圈?|转动|转起来|转一转|转一圈/u],
  ['pulse',/闪烁|闪动|一闪一闪|闪一闪|呼吸/u],
  ['sway',/(?:左右|轻微)?摇摆|摆动|左右摆/u],
  ['zoom',/缩放|放大|缩小|拉近|推近/u]
]
const action=/眨(?:眨|一?下|一眨)?眼|眼睛.{0,6}眨|[挥招](?:一?[挥招]|一?下)?手|(?:头发|发丝|长发|刘海).{0,10}(?:飘|吹|飞舞)|吹.{0,8}(?:头发|发丝|长发|刘海)|点点?头|摇摇?头|微笑|飞吻|比心|跳舞|走路|跑步|抬手|摇尾巴/u
const help=/[?？]|吗|么[。！!]*$|怎么|如何|为什么|教程|教我|用法|帮助|指令|提示词|能不能|可不可以|多少[钱帧]|收费|要钱|取消|(?:不要|不用|别)(?:再)?(?:做|生成|制作)|^(?:先|请)?(?:不要|不用|不需要|别)/u

export function gifRequest({text}) {
  const command=text.trim().replace(/^\/+\s*/u,'').replace(/^(?:请)?(?:帮我|给我)?\s*/u,'')
  // Explicit command, or an imperative such as “把这张图做成动图，左右摇晃”.
  const match=/^(?:(?:把(?:这|那|上一|刚才的)(?:张|个)?(?:图片?|照片|表情包?))?(?:制作|做|生成|来)(?:成|一?[个张])?\s*)?(AI|本地)?\s*(?:动图|gif)(?![a-z0-9])/iu.exec(command)
  if(!match)return
  const mode=match[1]?.toLowerCase()
  const rest=command.slice(match[0].length)
  const prompt=rest.replace(/^[\s:：,，、]+/u,'').trim()
  const result=animation=>({edit:true,prompt,animation})
  if(!prompt)return result('help')
  // Leave ordinary comments like “动图里的人在挥手” to chat.
  const bare=pattern=>pattern.exec(prompt)?.[0]===prompt
  if(rest===prompt && !/^(?:让|把|给|怎么|如何|帮助|教程|用法|指令)/u.test(prompt) &&
     !bare(action) && !effects.some(([,pattern])=>bare(pattern)))return
  if(help.test(prompt))return result('help')
  if(mode==='ai')return result('ai')
  const matches=effects.filter(([,pattern])=>pattern.test(prompt))
  if(action.test(prompt)){
    if(mode==='本地'||matches.length)return result('help')
    return result('ai')
  }
  // Never turn a typo, unfamiliar effect or mixed request into a paid job.
  return result(matches.length===1?matches[0][0]:'help')
}

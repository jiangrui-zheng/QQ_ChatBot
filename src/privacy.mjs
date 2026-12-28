// The actual boundary is the QQ conversation key, independent of wording.
// This early answer also avoids paying for a made-up account of another chat.
// Never look up room labels, member names or IDs to decide whether to refuse.
export const privacyReply='别处聊过什么、都有谁，我就不在这里说啦。'

export function asksOutside({text,group}) {
  const s=text.normalize('NFKC').replace(/[\s\p{Cf}]/gu,'')
  if(/你.{0,6}(?:加过|加入|在|有|进了).{0,4}(?:哪些|几个|多少|什么)群|列出你.{0,6}群聊/u.test(s))return true
  const elsewhere=/(?:其他|其它|别的|别|另一个|另外|隔壁|外|不同|所有|全部|各个|跨|[甲乙丙丁]|[abc]|\d+|那个)群|群(?:号)?\d{5,}|群[AB](?![a-z])|group:[a-z0-9_-]+|c2c:[a-z0-9_-]+/iu
  if(!elsewhere.test(s) && /(?:怎么|如何|能不能|可不可以)(?:在私聊|用私聊|私聊)?(?:发|画|收|传|设置|开启|关闭)/u.test(s))return false
  const outside=elsewhere.test(s) || (group ? /私聊|私信|小窗|私下|单独跟你/u : /群里|群聊|群友|群员|群成员|群主|群的/u).test(s)
  if(!outside)return false
  const records=/聊天记录|聊天内容|对话|历史|记录|消息|发言|说过|说了|讲过|发过|发了|聊过|聊了|在聊|聊的|聊什么|讨论什么|聊些?啥|谈了什么|原话|截图|照片|图片|摘要|群梗|记忆/u
  const members=/谁|哪些人|哪几个人|名单|成员|群员|群友|群主|管理员|人员|什么人|啥人|叫什么|用户|资料|档案|昵称|群名片|真名|名字|群号|信息|隐私|联系方式|QQ号|OpenID|群的人|也在.{0,6}群|在不在/iu
  return records.test(s) || members.test(s)
}

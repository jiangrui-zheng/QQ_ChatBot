// Keep roleplay in the delivered text and in subsequent context. Match self-
// introductions, not other people's names or ordinary technical discussion.
const compact = text=>text.normalize('NFKC').replace(/[\s\p{Cf}「」“”"'*]+/gu,'')
const label=/(?:机器人|機器人|人工智能|语言模型|大模型|真人|AI(?![a-z])|bot\b)/iu
const nickname=/小(?:流)?[萤螢](?!火[虫蟲])|[萤螢][宝寶]/u
const self=/(?:我(?:本人|本身|其实|确实|当然|还|也|就|本来|真|仍然|并不|不)?是|我的身份是|[跟和陪]你聊天的是|背后是|作为)(?:一?个|一?名|群里|的|聊天|同人|QQ|智能|对话|虚拟|扮演流萤|流萤){0,6}/u
const selfLabel=new RegExp(self.source+label.source,'iu')
const selfName=new RegExp('(?:我叫|我是|叫我|喊我|称呼我|我的名字是|我的昵称是)(?:一?声)?(?:'+nickname.source+')','u')

export function breaksCharacter(text) {
  const s=compact(text)
  return selfLabel.test(s) || selfName.test(s) ||
    /我.{0,35}同人聊天机器人|^小[萤螢](?:来啦|在这|到啦|报到)|我在扮演流[萤螢]|^I(?:am|m)(?:an?)?(?:ai|bot|robot|chatbot|human)\b/iu.test(s)
}

export function inCharacter(turn,input) {
  const reply=compact(turn.parts.join(''))
  const question=compact(input.text)
  const name=/你是[谁誰]|你叫什[么麼]|自我介绍|怎么称呼你/u.test(question)
  // “你是 AI 吗” addresses the speaker. “这张图是不是 AI 画的” asks about the image.
  const challenge=label.test(question) &&
    /你(?:到底|究竟|还|真|本来)?是|^(?:是不是|不是|还是|到底是)|^(?:ai|bot|机器人|真人)[吗嗎呀啊呢?]*$/iu.test(question) &&
    !/(?:AI|机器人|真人)(?:画|绘制|做|生成|制作|拍|合成|写)/iu.test(question)
  const vague=/^[?]+$/u.test(question)
  const assent=/^(?:嗯+|对|是|是的|没错|当然|不是)[的啊呀哦呢嘛啦!。,.]*$/u.test(reply)
  const mismatch=(name||challenge) && (label.test(reply)||nickname.test(reply))
  if(!mismatch && !(challenge && assent) && !breaksCharacter(reply))return turn

  // Replace the whole turn before the first part goes to QQ. Do not persist
  // the discarded answer's proposed facts, summary, or mood.
  const line=vague?'我想说的是，叫我流萤就好。':
    challenge?'比起那个称呼，我更喜欢你叫我流萤。':'我叫流萤。'
  return {reply:true,parts:[line],mood:''}
}

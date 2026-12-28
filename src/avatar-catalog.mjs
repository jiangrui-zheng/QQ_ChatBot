// The first name of each template is shown in the menu. Aliases resolve to
// the same renderer, and only two-person templates request the sender's avatar.
const rows=[
  ['tiny','pair','轻撅 小撅 慢撅 微撅 滑稽撅'],
  ['jue','pair','撅 撅人 撅一下 猫猫撅 猫撅 猫咪撅'],
  ['rush','pair','猛撅 速撅 狗狗撅 猛撅人'],
  ['giant','pair','大撅 巨撅 大撅人'],
  ['turbo','pair','狠撅 狂撅 连撅 狠狠地撅'],
  ['reverse','pair','反撅 反向撅'],
  ['behind','pair','后撅'],
  ['nuzzle','pair','贴贴 贴 蹭 蹭蹭'],
  ['hug','pair','抱抱 抱 拥抱'],
  ['lift','pair','举高高 举高 抛高高'],
  ['bump','pair','撞飞 顶飞'],
  ['pat','solo','摸头 摸 摸摸 摸摸头 摸一下 摸头杀'],
  ['bonk','solo','敲头 锤头 敲 敲一下 敲敲'],
  ['spin','motion','转圈 转圈圈 旋转 转'],
  ['bounce','motion','弹跳 蹦蹦 跳跳 蹦跶'],
  ['shake','motion','抖动 抖一抖 震动 摇晃'],
  ['sway','motion','摇摆 摇一摇 左右摇摆'],
  ['zoom','motion','缩放 放大缩小'],
  ['flip','axis','翻转 上下翻转 垂直翻转'],
  ['mirror','axis','镜像 左右翻转 水平翻转'],
  ['upside','axis','倒立 倒过来 旋转180度'],
  ['cw','filter','顺时针 右转90度 顺时针90度'],
  ['ccw','filter','逆时针 左转90度 逆时针90度'],
  ['symLeft','filter','左对称 左镜像'],
  ['symRight','filter','右对称 右镜像'],
  ['symTop','filter','上对称 上镜像'],
  ['symBottom','filter','下对称 下镜像'],
  ['invert','filter','反色 负片'],
  ['gray','filter','黑白 灰度 去色'],
  ['pixel','filter','像素化 像素画 马赛克']
]
export const avatarTypes=new Map(),avatarCommands=new Map()
const labels=[]
for(const [effect,type,names] of rows){
  avatarTypes.set(effect,type)
  const keys=names.split(' ')
  labels.push(keys[0])
  for(const key of keys)avatarCommands.set(key,effect)
}
for(const key of ['随机梗图','随机头像梗图'])avatarCommands.set(key,'random')
export const hasAvatarWord=new RegExp([...avatarCommands.keys()].join('|'),'u')
export const menuText='从 QQ 的 @ 列表选一位群友，发「@群友 猛撅」或「大撅 @群友」。\n'+
  '由慢到快　'+labels.slice(0,5).join(' → ')+'\n'+
  [labels.slice(5,13),labels.slice(13,18),labels.slice(18)]
    .map(row=>row.join('、')).join('\n')+
  '\n也能发「随机梗图 @群友」。自己的用「@流萤 翻转我的头像」。只推送 @ 消息的群要再加上 @我。'
export const avatarNames=labels.join('、')

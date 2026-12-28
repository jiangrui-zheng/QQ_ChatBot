// Build-time artwork only. Runtime ships the finished PNG, with no fonts
// or image generator required on the QQ server.
import sharp from 'sharp'
import {writeFile} from 'node:fs/promises'
import {avatarArt} from '../src/avatar-art.mjs'
import {avatarTypes} from '../src/avatar-catalog.mjs'
import {maxBytes} from '../src/media.mjs'

const ink='#112f40',body='#294857',muted='#436573',jade='#096d66'
const txt=(x,y,label,size=35,color=body,weight=400,anchor='start')=>
  `<text x="${x}" y="${y}" text-anchor="${anchor}" font-size="${size}"
    fill="${color}" font-weight="${weight}">${label}</text>`
const box=(x,y,w,h,r,fill)=>`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}"/>`
const sparkle=(x,y,s,fill='#fff0af')=>`<path transform="translate(${x} ${y}) scale(${s})"
  fill="${fill}" d="M0 -17Q1 -2 13 0Q1 2 0 17Q-1 2 -13 0Q-1 -2 0 -17Z"/>`
const icons=[
  'M-21 -16H14Q21 -16 21 -8V8Q21 15 14 15H0L-11 22V15H-15Q-21 15 -21 7Z M-10 -5H10M-10 5H2',
  'M-22 10L-5 -6L5 4L13 -3L22 7M-14 -18H14Q22 -18 22 -10V10Q22 18 14 18H-14Q-22 18 -22 10V-10Q-22 -18 -14 -18Z M9 -9h1',
  'M-21 0a21 21 0 1 0 42 0a21 21 0 1 0 -42 0M-8 -6v3M8 -6v3M-9 6Q0 16 9 6'
]
const section=(i,top,h,label,note)=>box(43,top+6,994,h,36,'#d4e9e7')+box(43,top,994,h,36,'#fff')+
  box(85,top+37,72,72,22,'#d5f6eb')+`<path transform="translate(121 ${top+73})" d="${icons[i]}"
   stroke="${jade}" stroke-width="4.5" fill="none" stroke-linejoin="round" stroke-linecap="round"/>`+
  txt(181,top+89,label,46,ink,700)+txt(987,top+85,note,30,muted,400,'end')
const line=y=>`<path stroke="#dcecEC" stroke-width="2" d="M93 ${y}H990"/>`
const action=(y,cmd,example,note)=>box(88,y-43,154,62,16,'#e1f8f1')+
  txt(165,y,cmd,33,jade,700,'middle')+txt(270,y,example,34,ink,400)+txt(985,y,note,30,muted,400,'end')

const wing=`<path d="M0 1 C-13 -54 -126 -96 -178 -89 Q-165 -12 -68 0 L-13 6Z" fill="url(#a)"
  stroke="#bdffec" stroke-width="2"/>
  <path d="M-12 4 Q-138 -14 -137 85 Q-46 83 -12 4" fill="url(#b)" stroke="#aaf4e3" stroke-width="2"/>
  <g fill="none" stroke="#dbfff4" stroke-width="2" opacity=".8">
    <path d="M-169 -83Q-116 -28 -14 1 M-140 -68Q-81 -70 -58 -18 M-76 -25L-105 -15 M-11 6Q-92 17 -129 76 M-77 30L-94 64"/>
  </g>
  <path d="M-2 1Q-48 -70 -114 -58Q-73 -12 -2 1" fill="#051f3e" opacity=".35"/>
  ${sparkle(-125,-43,1.15,'#fcffc6')}${sparkle(-94,44,.8,'#fff')}`
const stars=Array.from({length:78},(_,i)=>{
  const x=(i*271%1060)+10, y=9+(i*i*51%253)
  if(x<630 && y>38 && y<249)return ''
  return `<circle cx="${x}" cy="${y}" r="${1+i%3}" fill="#c8fff0" opacity="${.15+i%5*.13}"/>`
}).join('')
const art=`<svg width="1080" height="1660" viewBox="0 0 1080 1660" xmlns="http://www.w3.org/2000/svg"
  font-family="Droid Sans, Droid Sans Fallback, Noto Sans CJK SC, sans-serif">
  <defs>
    <linearGradient id="night" x2="1" y2=".45"><stop stop-color="#101e39"/><stop offset=".66" stop-color="#12425a"/><stop offset="1" stop-color="#087977"/></linearGradient>
    <radialGradient id="glow"><stop stop-color="#eeff9f" stop-opacity=".84"/><stop offset="1" stop-color="#74ffe0" stop-opacity="0"/></radialGradient>
    <linearGradient id="a" x1=".2" x2=".85" y1="0" y2=".9"><stop stop-color="#fff8ce"/><stop offset=".55" stop-color="#7ce7d3"/><stop offset="1" stop-color="#3d87bd"/></linearGradient>
    <linearGradient id="b" x2=".1" y2="1"><stop stop-color="#218399"/><stop offset=".85" stop-color="#90f5cc"/><stop offset="1" stop-color="#fff6aa"/></linearGradient>
  </defs>
  ${box(0,0,1080,1660,0,'#edf7f6')}
  ${box(0,0,1080,386,0,'url(#night)')}
  ${stars}
  <g fill="none" stroke="#8cebd5" opacity=".42">
    <ellipse transform="rotate(-24 839 132)" cx="839" cy="132" rx="315" ry="114" stroke-width="2"/>
    <ellipse transform="rotate(-24 839 132)" cx="839" cy="132" rx="330" ry="127" stroke-dasharray="7 13"/>
  </g>
  <circle fill="url(#glow)" cx="831" cy="152" r="137"/>
  <g transform="translate(831 152) rotate(-13)">
    ${wing}<g transform="scale(-1 1)">${wing}</g>
    <path fill="#fff4be" d="M0 -39L13 -2L0 52L-13 -2Z"/>
    <path stroke="#fff4be" stroke-width="2" d="M0 -8Q-2 -49 -26 -54M0 -8Q2 -49 26 -54" fill="none"/>
    ${sparkle(0,7,1.3,'#fff')}
  </g>
  ${sparkle(1023,165,1.2)}${sparkle(605,80,1.2)}${sparkle(697,249,.9)}
  ${sparkle(85,66,.98,'#b4f7dc')}
  <g letter-spacing="6">${txt(112,76,'FIREFLY',28,'#97eed9',700)}</g>
  ${txt(66,171,'流萤的群聊手册',72,'#ffffff',700)}
  ${txt(72,238,'@AAA小流萤 功能',37,'#d3fff1',400)}
  ${section(0,295,244,'聊天与看图','01  /  群聊与私聊')}
  ${txt(90,162+295,'群里 @我，私聊直接发。可以附图或引用消息。')}
  ${txt(90,212+295,'开启续聊后，3 分钟内可以直接接着聊。')}
  ${section(1,565,480,'画图与动图','02  /  同一条消息 @我')}
  ${action(176+565,'画图','萤火虫飞过夏夜的花海','直接描述画面')}
  ${line(774)}
  ${action(257+565,'改图','给小熊加一条薄荷绿围巾','附图或引用')}
  ${line(855)}
  ${action(338+565,'动图','左右摇晃','附图 · 本地合成')}
  ${line(936)}
  ${action(419+565,'AI动图','让小熊眨眨眼','附图 · 使用改图额度')}
  ${section(2,1071,477,'头像梗图','03  /  '+avatarTypes.size+' 种效果')}
  ${txt(89,1228,'从 QQ 的 @ 列表选人。轻撅、撅、猛撅、大撅、狠撅逐档加速。',30)}
  ${txt(239,1454,'@群友 猛撅',34,ink,700,'middle')}
  ${txt(540,1454,'摸头 @群友',34,ink,700,'middle')}
  ${txt(841,1454,'@群友 撞飞',34,ink,700,'middle')}
  ${txt(540,1517,'发「梗图菜单」看全部，或试试「随机梗图 @群友」。',32,jade,400,'middle')}
  ${txt(540,1616,'群主开启「获取群内全部消息」后，续聊和头像梗图可免 @我。',31,muted,400,'middle')}
</svg>`
const sample=async(gold)=>sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="180" height="180"><rect width="180" height="180" fill="'+(gold?'#ffb661':'#78dcc9')+'"/><circle cx="89" cy="100" r="75" fill="'+(gold?'#ffda97':'#acfae8')+'"/><g fill="#493949"><ellipse cx="52" cy="85" rx="9" ry="15"/><ellipse cx="128" cy="85" rx="9" ry="15"/><path stroke="#493949" stroke-width="7" fill="none" stroke-linecap="round" d="'+(gold?'M69 104Q90 140 111 104':'M68 106Q79 130 90 109Q100 130 112 106')+'"/></g><path fill="#ff8894" d="M24 103h27v10H24zM129 103h27v10h-27z"/><path fill="white" d="M40 26l4 10 10 4 -10 4 -4 10 -4 -10 -10 -4 10 -4Z"/></svg>')).png().toBuffer()
const actor=await sample(false),target=await sample(true)

const examples=[]
for(const [i,effect] of ['rush','pat','bump'].entries()){
  const gif=await avatarArt(target,effect,actor)
  const input=await sharp(gif,{page:[0,8,7][i],pages:1}).resize({height:156}).png().toBuffer()
  const {width}=await sharp(input).metadata()
  examples.push({input,left:239+301*i-Math.floor(width/2),top:1250})
}
const card=await sharp(Buffer.from(art)).composite(examples).png().toBuffer()
if(card.length>maxBytes)throw Error('feature card exceeds QQ size limit')
await writeFile(new URL('../web/features.png',import.meta.url),card)
console.log('features.png',card.length)

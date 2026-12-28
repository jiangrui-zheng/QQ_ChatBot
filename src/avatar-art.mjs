import sharp from 'sharp'
import {imageType,maxBytes} from './media.mjs'
import {encodeGif,localGif} from './gif.mjs'
import {avatarTypes} from './avatar-catalog.mjs'
import {avatarFilter} from './avatar-filter.mjs'
import {pals} from './avatar-pals.mjs'
import {duet,duetFrames} from './avatar-stack.mjs'

const decode={page:0,pages:1,limitInputPixels:16*1024*1024,failOn:'warning'}
const ink='#432e3b', gold='#ffcf46'

function source(bytes){
  if(!Buffer.isBuffer(bytes)||!['image/jpeg','image/png','image/webp'].includes(imageType(bytes)))
    throw new RangeError('invalid avatar')
  return sharp(bytes,decode).autoOrient().toColourspace('srgb').timeout({seconds:4})
}

// Only re-encoded, metadata-free PNG pixels enter the SVG. No external links,
// nicknames, arbitrary commands or original attachment bytes are interpolated.
async function portrait(bytes){
  const png=await source(bytes).resize(180,180,{fit:'cover'}).png().toBuffer()
  return `<image x="-80" y="-80" width="160" height="160" clip-path="url(#disc)"
    xlink:href="data:image/png;base64,${png.toString('base64')}"/>`
}

function badge(photo,x,y,r,angle=0,press=0){
  return `<g transform="translate(${x} ${y}) scale(${r/80*(1+press*.105)} ${r/80*(1-press*.23)})">
    <circle r="83" fill="white" stroke="${ink}" stroke-width="8"/>
    <g transform="rotate(${angle})">${photo}</g>
    <circle r="78" fill="none" stroke="white" stroke-width="6"/>
  </g>`
}

function star(x,y,r,angle=0,fill=gold){
  if(r<1)return ''
  return `<path transform="translate(${x} ${y}) rotate(${angle}) scale(${r/12})"
    fill="${fill}" stroke="${ink}" stroke-width="2.5" d="M0 -13L4 -4L13 -2L6 5L8 13L0 8L-9 13L-6 4L-13 -3L-4 -4Z"/>`
}
const shadow=(x,y,r)=>`<ellipse cx="${x}" cy="${y}" rx="${r}" ry="6" fill="#eddcc2"/>`
const face=`<circle r="80" fill="#9ce7ce"/>
  <path fill="none" stroke="${ink}" stroke-width="8" d="M-47 -12l17 9 -17 9M40 -12l-17 9 17 9M-19 21q12 11 25 0"/>
  <g fill="#ff9097"><ellipse cx="-51" cy="19" rx="11" ry="7"/><ellipse cx="47" cy="19" rx="11" ry="7"/></g>`

// The first ball winds up and bumps the second, which follows a parabolic
// arc and rolls back. The squash on landing stays anchored at the floor.
function bump(target,actor,i){
  const x=[72,66,58,56,67,86,116,125,115,99,87,78,72,69,68,69,71,73,74,73][i]
  const jump=[0,0,0,0,4,11,9,3,0,5,8,5,0][i]??0
  const wind=[0,.4,.8,1,.4,0,0,.4,.7,.2][i]??0
  const y=153-jump+8*wind, lean= i<5?i*4:i<10?-24:Math.min(0,(i-13)*6)
  const flight=Math.min(1,Math.max(0,(i-7)/8))
  const lift=4*flight*(1-flight)
  const press= i===7?.94:i===15?.95:i===16?.45:0
  const tx=203+52*Math.sin(flight*Math.PI)+[0,0,8,5,2][Math.max(0,i-15)]
  const ty=159-104*lift+10*press
  const impact=i===7||i===8
  const lines=i>=4 && i<=7?`<path stroke="${ink}" stroke-width="4" d="M10 132H${x-51}M19 149H${x-57}M7 166H${x-54}"/>`:''
  const burst=impact?`<path stroke="${ink}" stroke-width="3.5" fill="#ffce3e" d="M147 132l-13 -41 24 16 8 -39 12 39 27 -20 -12 47z"/>`:''
  return shadow(x,212,44)+shadow(tx,212,39-19*lift)+lines+burst+
    `<g stroke="${ink}" stroke-width="4" fill="#75d9bc">
      <ellipse cx="${x-17}" cy="${y+43}" rx="14" ry="8"/>
      <ellipse cx="${x+19}" cy="${y+43}" rx="14" ry="8"/>
      <path d="M${x-5} ${y-38}q-17 -2 -20 -20q16 -2 20 16q1 -18 18 -20q0 18 -18 24Z"/>
      <circle cx="${x+38}" cy="${y+15}" r="15"/>
    </g>`+badge(actor||face,x,y,42,lean,wind)+badge(target,tx,ty,44,360*flight,press)+
    star(tx-62,ty-24,12*lift,i*18)+star(tx+50,ty+37,9*lift,i*13,'#ff948e')+
    star(158,174,impact?12:0,-12)
}

function pat(target,i){
  const t=i*Math.PI/8,press=Math.max(0,-Math.cos(t))
  const y=70+21*(1-Math.cos(t)),x=129+24*Math.sin(t)
  const hearts=[0,1].map(n=>{
    const u=(i+8*n)%16/16
    return `<path transform="translate(${29+10*n} ${130-94*u}) scale(${Math.sin(u*Math.PI)*(1-.3*n)})"
      d="M0 14C-32 -9 -9 -21 0 -8C12 -22 30 -6 0 14" fill="#ff8193" stroke="${ink}" stroke-width="3"/>`
  }).join('')
  return shadow(128,234,69)+badge(target,128,154+17*press,72,6*Math.sin(t),press)+hearts+
    `<g transform="translate(${x} ${y}) rotate(${-5+8*Math.sin(t)}) scale(.86)" stroke="${ink}" stroke-width="4.5">
      <path fill="#ffdeb4" d="M67 -51C33 -53 19 -72 -19 -64L-51 -57C-64 -54 -63 -45 -55 -43L-67 -41C-82 -38 -79 -25 -68 -25C-80 -19 -75 -7 -62 -9L-53 -11C-57 -1 -48 4 -36 0L-7 -8C-10 -1 -27 3 -22 13Q-17 22 5 12C24 4 31 -9 64 -7Z"/>
      <path fill="none" stroke="#c9846c" stroke-width="3" d="M-55 -43l29 -7M-68 -25l37 -8M-53 -11l30 -8"/>
      <path fill="#78d7be" d="M51 -57h34q6 0 6 8v39q0 8 -7 8H51Z"/>
      <path stroke="white" stroke-width="5" d="M62 -48v36"/>
    </g>`
}

function bonk(target,i){
  const drop=[0,-.08,-.14,-.13,.07,.5,1,.84,.43,.26,.12,.06,0,0,0,0][i]
  const press=[1,.75,.1,.18,.05][i-6]||0
  const spark=Math.max(0,1-Math.abs(i-9)/4)
  const hammer=`<g transform="translate(109 ${59+48*drop}) rotate(${12-24*drop})" stroke="${ink}" stroke-width="4.5">
    <rect x="16" y="-9" width="114" height="18" rx="9" fill="#ffbe44"/>
    <rect x="92" y="-10" width="40" height="20" rx="9" fill="#78dbc8"/>
    <rect x="-41" y="-25" width="82" height="51" rx="12" fill="#ff605d"/>
    <rect x="-46" y="-36" width="92" height="19" rx="9" fill="#ff9895"/>
    <rect x="-46" y="17" width="92" height="19" rx="9" fill="#ff9895"/>
    <path stroke="white" stroke-width="4" d="M-34 -29h31M-34 24h17"/>
    ${star(0,0,11,0,'#fff58a')}
  </g>`
  return shadow(112,234,58)+badge(target,112,166+15*press,61,Math.sin(i*1.7)*10*spark,press)+hammer+
    star(34,111-i,14*spark,i*21)+star(200,146-4*i,12*spark,i*32,'#ff8b7c')+star(179,181-4*i,8*spark,i*8)
}

const brushes={badge,shadow,star,ink}
const rhythm=(delay,mode)=>[320,256,duetFrames,delay,'#fff',(a,b,i)=>duet(a,b===face?null:b,i,mode)]
const friends=effect=>[288,256,10,80,'#fff5e6',(a,b,i)=>pals(effect,a,b,i,brushes)]
// Width, height, pose count, delay in ms, background, drawing function.
const animations={
  tiny:rhythm(100),jue:rhythm(60),rush:rhythm(50),giant:rhythm(40),turbo:rhythm(30),
  reverse:rhythm(60,'reverse'),behind:rhythm(60,'behind'),
  nuzzle:friends('nuzzle'),hug:friends('hug'),lift:friends('lift'),
  bump:[320,236,20,60,'#fff6df',bump],
  pat:[256,256,16,70,'#fff6df',(a,b,i)=>pat(a,i)],
  bonk:[256,256,16,60,'#fff6df',(a,b,i)=>bonk(a,i)]
}

export async function avatarArt(targetBytes,effect,actorBytes){
  const type=avatarTypes.get(effect)
  if(type==='motion')return localGif(targetBytes,effect)
  if(type==='axis'||type==='filter'){
    const op=source(targetBytes).resize(640,640,{fit:'inside',withoutEnlargement:true})
    const image=type==='axis'?await op.flip(effect!=='mirror').flop(effect!=='flip').png().toBuffer():
      await avatarFilter(op,effect)
    if(image.length>maxBytes)throw new RangeError('avatar too large')
    return image
  }
  if(!Object.hasOwn(animations,effect))throw new RangeError('unknown avatar effect')
  const [target,actor]=await Promise.all([portrait(targetBytes),
    type==='pair' && actorBytes?portrait(actorBytes):face])
  const [w,h,n,delay,background,draw]=animations[effect]
  const frames=[], delays=[]
  for(let i=0;i<n;i++){
    const pose=draw(target,actor,i)
    const svg=`<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"
      width="${w}" height="${h}" stroke-linejoin="round" stroke-linecap="round">
      <defs><clipPath id="disc"><circle r="79"/></clipPath></defs>
      <rect width="100%" height="100%" rx="${background==='#fff'?0:22}" fill="${background}"/>
      ${pose}</svg>`
    frames.push(await sharp(Buffer.from(svg)).png({compressionLevel:1}).timeout({seconds:2}).toBuffer())
    delays.push(n>=16 && i===0?280:n>=16 && i===7?100:delay)
  }
  return encodeGif(frames,delays)
}

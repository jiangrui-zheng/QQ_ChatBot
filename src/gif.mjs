import sharp from 'sharp'
import {imageType,maxBytes} from './media.mjs'

const transparent={r:0,g:0,b:0,alpha:0}
const decode={pages:1,limitInputPixels:16*1024*1024,failOn:'warning'}
const effects={
  // Number of samples, duration of a sample in ms, longest edge of the source.
  shake:[16,50,272],bounce:[20,50,232],spin:[24,60,180],
  pulse:[20,90,280],zoom:[20,70,280],sway:[20,60,228]
}

// Only accept same-sized PNGs produced by the renderer or the keyframe splitter.
// Bound the entire sequence before passing any inputs to the native encoder.
export async function encodeGif(frames,delays) {
  if(!Array.isArray(frames)||frames.length<2||frames.length>32 ||
     !Array.isArray(delays)||delays.length!==frames.length ||
     delays.some(ms=>!Number.isInteger(ms)||ms<20||ms>10000))throw new RangeError('invalid GIF timing')
  let width,height
  for(const frame of frames){
    if(!Buffer.isBuffer(frame)||imageType(frame)!=='image/png'||frame.length<33)throw new RangeError('invalid GIF frame')
    const w=frame.readUInt32BE(16), h=frame.readUInt32BE(20)
    width??=w; height??=h
    if(w!==width||h!==height||!w||!h||w>1024||h>1024||w*h*frames.length>10000000)
      throw new RangeError('invalid GIF canvas')
  }

  // Bound colour quantization work before encoding. Noisy photos don't
  // compress well and should not require another full encode on a small VPS.
  const total=width*height*frames.length, maxPixels=1650000
  if(total>maxPixels){
    const scale=Math.sqrt(maxPixels/total), smaller=[]
    for(const frame of frames)smaller.push(await sharp(frame,decode)
      .resize(Math.floor(width*scale),Math.floor(height*scale),{fit:'inside',withoutEnlargement:true})
      .png({compressionLevel:1}).timeout({seconds:2}).toBuffer())
    frames=smaller
  }
  const gif=await sharp(frames,{join:{animated:true},limitInputPixels:maxPixels,failOn:'warning'})
    .gif({loop:0,delay:delays,effort:1,colours:256,dither:0.35,keepDuplicateFrames:true})
    .timeout({seconds:12}).toBuffer()
  if(gif.length>maxBytes)throw new RangeError('GIF too large')
  return gif
}

export async function localGif(bytes,effect) {
  if(!Object.hasOwn(effects,effect))throw new RangeError('unknown motion')
  if(!Buffer.isBuffer(bytes)||!['image/png','image/jpeg','image/webp'].includes(imageType(bytes)))
    throw new RangeError('invalid source image')
  const [count,delay,edge]=effects[effect]
  const {data,info}=await sharp(bytes,decode).autoOrient().resize(edge,edge,{fit:'inside',withoutEnlargement:true})
    .toColourspace('srgb').ensureAlpha().raw().timeout({seconds:4}).toBuffer({resolveWithObject:true})
  const {width:w,height:h}=info
  const raw={width:w,height:h,channels:4}
  const swing=Math.max(2,Math.round(w*0.12)), rise=Math.max(2,Math.round(h*0.24))
  // Reserve the entire sweep before the first frame so nothing clips or shifts.
  let width=w,height=h
  if(effect==='spin')width=height=Math.ceil(Math.hypot(w,h))
  if(effect==='sway'){width+=Math.ceil(h*0.21);height+=Math.ceil(w*0.21)}
  if(effect==='shake')width+=swing*2
  if(effect==='bounce'){width+=Math.ceil(w*0.08);height+=rise}
  width+=4; height+=4

  const frames=[]
  for(let i=0;i<count;i++){
    const t=i/count, a=t*2*Math.PI, ease=(1-Math.cos(a))/2
    const op=sharp(data,{raw})
    let drift=0, lift=0
    if(effect==='shake')drift=Math.round(swing*Math.sin(a))
    if(effect==='sway'||effect==='spin')op.rotate(effect==='spin'?360*t:12*Math.sin(a),{background:transparent})
    if(effect==='bounce'){
      // Ground contact and squash, then a constant-gravity arc with a fixed floor.
      const squash=t<0.2?Math.sin(t*5*Math.PI):0
      const flight=Math.max(0,(t-0.2)/0.8)
      lift=Math.round(4*rise*flight*(1-flight))
      op.resize(Math.round(w*(1+0.08*squash)),Math.max(1,Math.round(h*(1-0.12*squash))),{fit:'fill'})
    }
    if(effect==='zoom'){
      const size=n=>Math.max(1,Math.round(n*(0.8+0.2*ease)))
      op.resize(size(w),size(h),{fit:'fill'})
    }
    if(effect==='pulse'){
      // Slow luminance change, retaining the untouched alpha channel.
      const gain=0.76+0.18*ease, offset=18*ease
      op.linear([gain,gain,gain,1],[offset,offset,offset,0])
    }
    const frame=await op.raw().timeout({seconds:2}).toBuffer({resolveWithObject:true})
    const left=Math.round((width-frame.info.width)/2)+drift
    const top=effect==='bounce'?height-frame.info.height-2-lift:Math.round((height-frame.info.height)/2)
    const input={width:frame.info.width,height:frame.info.height,channels:4}
    frames.push(await sharp(frame.data,{raw:input})
      .extend({left,top,right:width-input.width-left,bottom:height-input.height-top,background:transparent})
      .png({compressionLevel:1}).timeout({seconds:2}).toBuffer())
  }
  return encodeGif(frames,Array(count).fill(delay))
}

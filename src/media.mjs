export const maxBytes=3*1024*1024
export function imageType(bytes) {
  if (!bytes || bytes.length<16 || bytes.length>maxBytes) return
  const match=(seq,start=0)=>seq.every((v,i)=>bytes[i+start]===v)
  if(match([137,80,78,71,13,10,26,10]) && match([73,72,68,82],12))return 'image/png'
  if(match([255,216,255]))return 'image/jpeg'
  if(match([71,73,70,56]) && [55,57].includes(bytes[4]) && bytes[5]===97)return 'image/gif'
  if(match([82,73,70,70]) && match([87,69,66,80],8))return 'image/webp'
}

// Accept attachment fields from the gateway only. Never follow redirects or fetch links in user text.
export function qqURL(value) {
  if(typeof value!=='string'||value.length>4096 || /[\s\\#]/.test(value))return
  const url=value.replace(/^(?:http:)?\/\//i,'https://')
  if(/^https:\/\/(?:multimedia\.nt\.qq\.com(?:\.cn)?|gchat\.qpic\.cn|c2cpicdw\.qpic\.cn|qqbot-media\.qq\.com)\//i.test(url))return url
}
export async function readImage(value,http=fetch,signal=AbortSignal.timeout(7500)) {
  const url=qqURL(value)
  if(!url)throw new RangeError('untrusted media')
  const {bytes,mime}=await imageBytes(url,http,signal)
  return 'data:'+mime+';base64,'+bytes.toString('base64')
}

// Keep the avatar CDN separate from attachment downloads. The app and member
// IDs come from the bound QQ application and this message, never a typed URL.
export async function readAvatar(appId,{uid},http=fetch,signal=AbortSignal.timeout(7500)){
  if(typeof appId!=='string' || !/^\d{1,24}$/.test(appId) ||
     typeof uid!=='string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(uid))throw new RangeError('invalid avatar identifier')
  const url='https://q.qlogo.cn/qqapp/'+appId+'/'+uid+'/640'
  return (await imageBytes(url,http,signal)).bytes
}

async function imageBytes(url,http,signal){
  const res=await http(url,{redirect:'error',signal,credentials:'omit'})
  if(!res.ok || Number(res.headers.get('content-length'))>maxBytes) {
    await res.body?.cancel()
    throw new RangeError('unavailable media')
  }
  const chunks=[]
  let size=0
  for await(const part of res.body) {
    if((size+=part.length)>maxBytes)throw new RangeError('image too large')
    chunks.push(part)
  }
  let bytes=Buffer.concat(chunks), mime=imageType(bytes)
  if(!mime)throw new RangeError('unsupported media')
  if(mime==='image/gif') {
    // Bound the logical canvas before decoding. Do not extract the animation.
    const w=bytes.readUInt16LE(6),h=bytes.readUInt16LE(8)
    if(!w || !h || w>4096 || h>4096 || w*h>4194304 || bytes.at(-1)!==0x3b)
      throw new RangeError('invalid GIF')
    const {default:sharp}=await import('sharp')
    bytes=await sharp(bytes,{page:0,pages:1,limitInputPixels:4194304,failOn:'warning'})
      .resize(1536,1536,{fit:'inside',withoutEnlargement:true})
      .png().timeout({seconds:3}).toBuffer()
    if(bytes.length>maxBytes)throw new RangeError('image too large')
    mime='image/png'
  }
  return {bytes,mime}
}

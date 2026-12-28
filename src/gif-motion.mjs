import sharp from 'sharp'
import {encodeGif} from './gif.mjs'

// Supply the edit endpoint with the exact layout we want back. A single edit
// generates all four poses together; the second half of the loop plays backwards.
const size=1024,cell=size/2
export async function motionReference(bytes) {
  const tile=await sharp(bytes,{page:0,pages:1,limitInputPixels:16777216,failOn:'warning'})
    .autoOrient().resize(cell,cell,{fit:'contain',background:'white'})
    .flatten({background:'white'}).removeAlpha().toColourspace('srgb')
    .png().timeout({seconds:4}).toBuffer()
  const image=await sharp(tile).extend({top:0,bottom:cell,left:0,right:cell,extendWith:'repeat'})
    .jpeg({quality:93,chromaSubsampling:'4:4:4'}).timeout({seconds:4}).toBuffer()
  return 'data:image/jpeg;base64,'+image.toString('base64')
}

export async function motionGif(bytes,action) {
  const sheet=sharp(bytes,{failOn:'warning',limitInputPixels:size*size})
  const {width,height}=await sheet.metadata()
  if(width!==size || height!==size)throw new Error('unexpected motion layout')
  const frames=[]
  for(let i=0;i<4;i++){
    // Discard a thin seam around each tile, including JPEG ringing.
    const frame=await sheet.clone().extract({left:(i%2)*cell+5,top:Math.floor(i/2)*cell+5,
      width:cell-10,height:cell-10}).resize(384,384).png().timeout({seconds:3}).toBuffer()
    frames.push(frame)
  }
  if(frames.every(frame=>frame.equals(frames[0])))throw new Error('no motion in sheet')
  const delays=/眨|闭眼|blink/iu.test(action)?[1280,70,60,110,60,70]:[230,140,140,230,140,140]
  return encodeGif([...frames,frames[2],frames[1]],delays)
}

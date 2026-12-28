import sharp from 'sharp'

// Copy either a pixel or a whole row. An odd centre strip stays untouched.
function symmetry(data,width,height,effect){
  const horizontal=effect==='symLeft'||effect==='symRight'
  const keepStart=effect==='symLeft'||effect==='symTop'
  const count=horizontal?width:height
  const unit=horizontal?4:width*4
  for(let start=0;start<data.length;start+=count*unit){
    for(let i=0;i<Math.floor(count/2);i++){
      const a=start+unit*i, b=start+unit*(count-1-i)
      const from=keepStart?a:b
      data.copy(data,keepStart?b:a,from,from+unit)
    }
  }
}

// Average premultiplied colours so invisible pixels cannot tint a block.
// Include short blocks on the right and bottom edges without stretching.
function pixelate(data,width,height){
  const size=Math.max(2,Math.ceil(Math.max(width,height)/28))
  const colour=Buffer.alloc(4)
  for(let y=0;y<height;y+=size)for(let x=0;x<width;x+=size){
    const right=Math.min(x+size,width), bottom=Math.min(y+size,height)
    let red=0,green=0,blue=0,alpha=0
    for(let j=y;j<bottom;j++)for(let i=x;i<right;i++){
      const offset=(j*width+i)*4, a=data[offset+3]
      red+=data[offset]*a
      green+=data[offset+1]*a
      blue+=data[offset+2]*a
      alpha+=a
    }
    if(!alpha)continue
    colour[0]=Math.round(red/alpha)
    colour[1]=Math.round(green/alpha)
    colour[2]=Math.round(blue/alpha)
    colour[3]=Math.round(alpha/((right-x)*(bottom-y)))
    for(let j=y;j<bottom;j++)data.fill(colour,4*(j*width+x),4*(j*width+right))
  }
}

export async function avatarFilter(op,effect){
  if(effect==='invert')return op.negate({alpha:false}).png().toBuffer()
  if(effect==='gray')return op.greyscale().png().toBuffer()
  if(effect==='cw'||effect==='ccw')return op.rotate(effect==='cw'?90:270).png().toBuffer()
  if(!['pixel','symLeft','symRight','symTop','symBottom'].includes(effect))
    throw new RangeError('unknown avatar filter')
  // The caller's size limit must run before any custom per-pixel work.
  const {data,info}=await op.toColourspace('srgb').ensureAlpha().raw().toBuffer({resolveWithObject:true})
  const {width,height}=info
  if(effect==='pixel')pixelate(data,width,height)
  else symmetry(data,width,height,effect)
  return sharp(data,{raw:{width,height,channels:4}}).png().toBuffer()
}

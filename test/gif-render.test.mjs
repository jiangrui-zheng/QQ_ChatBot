import test from 'node:test'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import {encodeGif,localGif} from '../src/gif.mjs'
import {imageType,maxBytes} from '../src/media.mjs'

const png=(width,height,background)=>sharp({create:{width,height,channels:4,background}}).png().toBuffer()

async function inspect(gif) {
  assert.equal(imageType(gif),'image/gif')
  assert.ok(gif.length<=maxBytes)
  const {loop,pages,width,pageHeight:h,delay}=await sharp(gif,{animated:true}).metadata()
  assert.equal(loop,0)
  const data=await sharp(gif,{animated:true}).ensureAlpha().raw().toBuffer()
  const frames=[]
  for(let i=0;i<pages;i++){
    let x0=width,x1=-1,y0=h,y1=-1,red=0,count=0
    for(let y=0;y<h;y++)for(let x=0;x<width;x++){
      const offset=4*((i*h+y)*width+x)
      if(!data[offset+3])continue
      red+=data[offset]
      count++
      x0=Math.min(x0,x); y0=Math.min(y0,y)
      x1=Math.max(x1,x); y1=Math.max(y1,y)
    }
    frames.push({x0,x1,y0,y1,red:red/count,count})
  }
  return {frames,width,h,delay}
}

test('local GIF effects have smooth loops, distinct poses and transparent margins',async()=>{
  const source=await png(80,48,'#ee8833')
  for(const effect of ['shake','bounce','spin','sway','pulse','zoom']){
    const {frames,width,h,delay}=await inspect(await localGif(source,effect))
    assert.ok(frames.length>=12)
    assert.ok(delay.every(ms=>ms===delay[0] && ms>=40))
    for(const f of frames){
      assert.ok(f.count>0 && f.x0>0 && f.x1<width-1 && f.y0>0 && f.y1<h-1,effect)
    }
    const start=frames[0],quarter=frames[frames.length/4],middle=frames[frames.length/2]
    if(effect==='shake'){
      assert.ok(quarter.x0>start.x0 && frames[3*frames.length/4].x0<start.x0)
      assert.ok(frames.every(f=>f.y0===start.y0))
    }
    if(effect==='bounce'){
      assert.equal(frames[2].y1,start.y1)
      assert.ok(frames[2].y0>start.y0 && middle.y1<start.y1)
    }
    if(effect==='spin')assert.ok(quarter.x1-quarter.x0<quarter.y1-quarter.y0)
    if(effect==='sway')assert.ok(quarter.y0<start.y0)
    if(effect==='pulse'){
      assert.ok(middle.red>start.red+20 && frames.every(f=>f.count===start.count))
      assert.ok(delay.reduce((sum,d)=>sum+d,0)>=1500)
    }
    if(effect==='zoom')assert.ok(middle.count>start.count)
  }
})

test('keyframe encoding preserves duplicate holds, transparent content and timing',async()=>{
  const first=await png(50,32,'transparent'), second=await png(50,32,'#ff8800')
  const delays=[280,70,90,140]
  const {frames,delay}=await inspect(await encodeGif([first,second,second,first],delays))
  assert.deepEqual(delay,delays)
  assert.deepEqual(frames.map(f=>f.count),[0,1600,1600,0])
})

test('GIF renderer rejects untrusted types and invalid or oversized sequences',async()=>{
  const sample=await png(32,32,'blue')
  await assert.rejects(localGif(sample,'__proto__'),/motion/)
  await assert.rejects(localGif(Buffer.from('<svg></svg>'),'bounce'),/source/)
  await assert.rejects(localGif(Buffer.alloc(maxBytes+1),'shake'),/source/)
  await assert.rejects(encodeGif([sample,sample],[20]),/timing/)
  await assert.rejects(encodeGif(Array(33).fill(sample),Array(33).fill(90)),/timing/)
  await assert.rejects(encodeGif([sample,await png(31,32,'red')],[50,50]),/canvas/)
  const big=await png(1024,1024,'black')
  await assert.rejects(encodeGif(Array(10).fill(big),Array(10).fill(90)),/canvas/)
})

test('portrait WebP and landscape JPEG sources fit the canvas',async()=>{
  const webp=await sharp(await png(9,321,'green')).webp().toBuffer()
  const jpeg=await sharp(await png(321,9,'gold')).jpeg().toBuffer()
  for(const source of [webp,jpeg]){
    const {frames}=await inspect(await localGif(source,'zoom'))
    assert.ok(frames[0].count<frames[frames.length/2].count)
  }
})

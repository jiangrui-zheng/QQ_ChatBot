import test from 'node:test'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import {avatarFilter} from '../src/avatar-filter.mjs'

async function render(pixels,width,effect){
  const raw={width,height:pixels.length/width,channels:4}
  const png=await sharp(Buffer.from(pixels.flat()),{raw}).png().toBuffer()
  const op=sharp(png).autoOrient().toColourspace('srgb').resize(640,640,{fit:'inside',withoutEnlargement:true})
  const output=await avatarFilter(op,effect)
  assert.equal((await sharp(output).metadata()).format,'png')
  const {data,info}=await sharp(output).ensureAlpha().raw().toBuffer({resolveWithObject:true})
  return {width:info.width,height:info.height,
    pixels:Array.from({length:info.width*info.height},(_,i)=>[...data.subarray(i*4,i*4+4)])}
}

const samples=Array.from({length:9},(_,i)=>[i,14+i,223-i,i*28])

test('avatar filters preserve alpha for negative and grayscale colours',async()=>{
  const pixels=[[250,24,128,255],[16,100,55,146],[0,0,0,0]]
  const inverted=await render(pixels,3,'invert')
  assert.deepEqual(inverted.pixels,[[5,231,127,255],[239,155,200,146],[255,255,255,0]])
  const gray=await render(pixels,3,'gray')
  for(const [i,[r,g,b,a]] of gray.pixels.entries()){
    assert.equal(r,g)
    assert.equal(g,b)
    assert.equal(a,pixels[i][3])
    if(a)assert.ok(r>0&&r<255)
  }
})

test('quarter turns swap dimensions and keep all four channels aligned',async()=>{
  for(const [effect,order] of [['cw',[3,0,4,1,5,2]],['ccw',[2,5,1,4,0,3]]]){
    assert.deepEqual(await render(samples.slice(0,6),3,effect),
      {width:2,height:3,pixels:order.map(i=>samples[i])})
  }
})

test('four symmetry directions preserve the odd centre strip, even pairs and single pixels',async()=>{
  for(const [effect,odd,even] of [
    ['symLeft',[0,1,0,3,4,3,6,7,6],[0,0,2,2]],
    ['symRight',[2,1,2,5,4,5,8,7,8],[1,1,3,3]],
    ['symTop',[0,1,2,3,4,5,0,1,2],[0,1,0,1]],
    ['symBottom',[6,7,8,3,4,5,6,7,8],[2,3,2,3]]
  ]){
    for(const [width,order] of [[3,odd],[2,even],[1,[0]]]){
      const result=await render(samples.slice(0,width*width),width,effect)
      assert.deepEqual(result.pixels,order.map(i=>samples[i]))
    }
  }
})

test('pixel blocks average alpha, ignore hidden colours and retain partial edges',async()=>{
  const red=[255,0,0,255],hidden=[0,0,255,0],pink=[255,0,0,128],green=[0,255,0,60]
  const image=[red,hidden,green,hidden,red,green,hidden,hidden,green]
  assert.deepEqual((await render(image,3,'pixel')).pixels,[pink,pink,green,pink,pink,green,hidden,hidden,green])
  assert.deepEqual((await render([green],1,'pixel')).pixels,[green])
  await assert.rejects(render([red],1,'bogus'),RangeError)
})

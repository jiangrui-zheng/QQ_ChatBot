import test from 'node:test'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import {readImage,maxBytes,imageType} from '../src/media.mjs'

// Two 1x1 frames with a shared red/green palette.
const gif=Buffer.from('47494638396101000100800000ff000000ff00'+
  '2c0000000001000100000202440100'+
  '2c00000000010001000002024c01003b','hex')
const read=bytes=>readImage('https://gchat.qpic.cn/sticker',async()=>new Response(bytes))

test('animated QQ stickers become a static PNG of only the first frame',async()=>{
  assert.equal((await sharp(gif,{animated:true}).metadata()).pages,2)
  const url=await read(gif)
  assert.match(url,/^data:image\/png;base64,/)
  const png=Buffer.from(url.split(',')[1],'base64')
  assert.equal(imageType(png),'image/png')
  const pixels=await sharp(png).removeAlpha().raw().toBuffer()
  assert.deepEqual([...pixels],[255,0,0])
})

test('oversized, truncated and invalid GIFs are rejected',async()=>{
  const huge=Buffer.from(gif)
  huge.writeUInt16LE(65000,6)
  huge.writeUInt16LE(65000,8)
  await assert.rejects(()=>read(huge),/invalid GIF/)
  await assert.rejects(()=>read(gif.subarray(0,-1)),/invalid GIF/)
  await assert.rejects(()=>read(Buffer.concat([gif.subarray(0,19),Buffer.of(0x3b)])))
  await assert.rejects(()=>read(Buffer.concat([gif,Buffer.alloc(maxBytes)])),/too large/)
})

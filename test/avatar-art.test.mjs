import test from 'node:test'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import {avatarArt} from '../src/avatar-art.mjs'
import {imageType,maxBytes} from '../src/media.mjs'

const make=(background,format='png')=>sharp({create:{width:90,height:90,channels:3,background}}).toFormat(format).toBuffer()

test('flip, mirror and upside rotate the correct axes and preserve a bounded PNG',async()=>{
  const sample=await sharp(Buffer.from([1,2,3,4,5,6]),{raw:{width:3,height:2,channels:1}}).png().toBuffer()
  for(const [effect,expected] of [
    ['flip',[4,5,6,1,2,3]],['mirror',[3,2,1,6,5,4]],['upside',[6,5,4,3,2,1]]
  ]){
    const out=await avatarArt(sample,effect)
    assert.equal(imageType(out),'image/png')
    assert.deepEqual([...await sharp(out).extractChannel('red').raw().toBuffer()],expected)
  }
  const large=await sharp({create:{width:1200,height:800,channels:3,background:'white'}}).jpeg().toBuffer()
  assert.equal((await sharp(await avatarArt(large,'mirror')).metadata()).width,640)
})

test('avatar GIFs retain the target, have a moving pose and loop inside QQ file limits',async()=>{
  const target=await make('#1234d8','webp'),actor=await make('#0fda22','jpeg')
  for(const effect of ['bump','bonk','pat']){
    const out=await avatarArt(target,effect,actor)
    assert.equal(imageType(out),'image/gif')
    assert.ok(out.length<=maxBytes)
    const {pages,width,pageHeight,loop,delay}=await sharp(out,{animated:true}).metadata()
    assert.ok(pages>=16)
    assert.equal(loop,0)
    assert.ok(delay[0]>delay[1])
    const poses=await sharp(out,{animated:true}).ensureAlpha().raw().toBuffer()
    const pixel=(frame,x,y)=>{
      const offset=4*((pageHeight*frame+y)*width+x)
      return poses.subarray(offset,offset+4)
    }
    if(effect==='bump'){
      assert.ok(pixel(0,72,153)[1]>180)
      assert.ok(pixel(0,203,159)[2]>180)
      assert.ok(pixel(11,255,55)[2]>180)
      assert.ok(pixel(11,255,55)[0]<60)
    }else{
      assert.ok(pixel(0,120,170)[0]<60)
      assert.ok(pixel(0,120,170)[2]>180)
    }
    const size=width*pageHeight*4
    assert.notDeepEqual(poses.subarray(0,size),poses.subarray(7*size,8*size))
  }
  assert.equal(imageType(await avatarArt(target,'jue')),'image/gif')
})

test('jue and behind mirror placement without reversing either portrait',async()=>{
  // Each input has an asymmetric stripe. Mirroring the entire canvas would
  // swap the two colours on both faces while preserving their centre points.
  const split=(left,right)=>sharp({create:{width:90,height:90,channels:3,background:right}})
    .composite([{input:{create:{width:45,height:90,channels:3,background:left}},left:0,top:0}])
    .png().toBuffer()
  const target=await split('#1234d8','#e83122'),actor=await split('#0fda22','#eee121')
  for(const [effect,tx,ax] of [['jue',95,191],['behind',225,129]]){
    const out=await avatarArt(target,effect,actor)
    const {data,info}=await sharp(out,{pages:1}).removeAlpha().raw().toBuffer({resolveWithObject:true})
    const rgb=(x,y)=>data.subarray((y*info.width+x)*3,(y*info.width+x+1)*3)
    assert.ok(rgb(tx-15,199)[2]>175 && rgb(tx+15,199)[2]<65,effect+' target')
    assert.ok(rgb(ax-15,59)[0]<65 && rgb(ax+15,59)[0]>175,effect+' sender')
  }
})

test('jue raises the front outline before the other portrait rocks back',async()=>{
  const gif=await avatarArt(await make('blue'),'jue',await make('lime'))
  const {data,info}=await sharp(gif,{animated:true}).removeAlpha().raw().toBuffer({resolveWithObject:true})
  const {width,pageHeight}=info
  const results=[0,1,2].map(frame=>{
    const rgb=(x,y)=>3*((frame*pageHeight+y)*width+x)
    // Probe below the upper portrait, to the left of the upright outline.
    let crest=114
    while(crest<180 && data[rgb(160,crest)]>65)crest++
    assert.ok(crest<180,'missing arch in pose '+frame)
    let sum=0,count=0
    for(let x=0;x<width;x++){
      const p=rgb(x,60)
      if(data[p+1]>180 && data[p]<65){sum+=x;count++}
    }
    assert.ok(count>85,'upper portrait was cropped')
    return {crest,x:sum/count}
  })
  const [rest,lift,recoil]=results
  assert.ok(lift.crest+20<Math.min(rest.crest,recoil.crest))
  assert.ok(rest.x<lift.x && lift.x<recoil.x && recoil.x-rest.x>18)
})

test('jue keeps black line art and a neutral background throughout a grayscale loop',async()=>{
  // Both synthetic portraits are neutral midtones. Any saturated decoration
  // or near-black ink in the GIF therefore came from the template itself.
  const gif=await avatarArt(await make('#888888'),'jue',await make('#bcbcbc'))
  const {data,info}=await sharp(gif,{animated:true}).ensureAlpha().raw().toBuffer({resolveWithObject:true})
  const area=320*256
  assert.equal(data.length,area*4*3)
  assert.equal(info.channels,4)
  for(let frame=0;frame<3;frame++){
    let ink=0,paper=0,chroma=0
    for(let i=frame*area*4;i<(frame+1)*area*4;i+=4){
      if(!data[i+3]){paper++;continue}
      const r=data[i],g=data[i+1],b=data[i+2]
      chroma=Math.max(chroma,Math.max(r,g,b)-Math.min(r,g,b))
      if(r<=40)ink++
      if(r>=245)paper++
    }
    assert.ok(chroma<=4,'unexpected colour in frame '+frame)
    assert.ok(ink>area*.005,'missing black strokes in frame '+frame)
    assert.ok(paper>area*.4,'missing blank background in frame '+frame)
  }
})

test('only small supported bitmaps and known avatar commands are accepted',async()=>{
  const sample=await make('blue')
  const fake=Buffer.from('<svg><image href="file:///fake"/></svg>')
  await assert.rejects(avatarArt(fake,'flip'),/invalid avatar/)
  for(const effect of ['jue','giant','rush','tiny','turbo','reverse','behind'])
    await assert.rejects(avatarArt(sample,effect,fake),/invalid avatar/)
  await assert.rejects(avatarArt(Buffer.alloc(maxBytes+1),'pat'),/invalid avatar/)
  await assert.rejects(avatarArt(sample,'__proto__'),/unknown avatar effect/)
})

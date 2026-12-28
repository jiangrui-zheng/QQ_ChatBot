import test from 'node:test'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import {fixture,event,allow} from './fixtures.mjs'
import {draw} from '../src/generation.mjs'
import {dayKey} from '../src/state.mjs'
import {motionGif} from '../src/gif-motion.mjs'
import {maxBytes} from '../src/media.mjs'

const src=await sharp({create:{width:96,height:96,channels:3,background:'#58ccad'}}).png().toBuffer()
const raw='data:image/png;base64,'+src.toString('base64')
const attachment={content_type:'image/png',url:'https://gchat.qpic.cn/qq/synthetic?opaque'}
const withImage=msg=>({...msg,attachments:[attachment]})
const makeSheet=async()=>{
  const tiles=await Promise.all(['#cd2020','#21b32d','#3131d6','#d6be21'].map(background=>
    sharp({create:{width:512,height:512,channels:3,background}}).png().toBuffer()))
  return sharp(tiles,{join:{across:2}}).jpeg().toBuffer()
}
const sheet=await makeSheet()
const usage={input_tokens:500,input_tokens_details:{image_tokens:420},output_tokens:7024}
const setup=(extra={})=>{
  const downloads=[],edits=[]
  const f=fixture({
    readImage:async url=>{downloads.push(url);return raw},
    media:{drawing:async(prompt,ref,options)=>{edits.push({prompt,ref,options});return {image:sheet,usage}}},
    ...extra
  })
  for(const scope of ['group:A','group:B','c2c:U'])f.state.policy(scope,{...allow,probability:0})
  return {...f,downloads,edits,usage:()=>f.state.usage(dayKey(f.now()))}
}

test('local command delivers one looping GIF with no model or ledger activity even at zero budget',async()=>{
  const f=setup()
  f.state.db.put('config','global',{...f.state.config(),monthlyBudget:0})
  const msg=withImage(event('gif','@AAA小流萤 动图 让这张表情包左右摇晃'))
  assert.equal(await f.receive(msg),'sent')
  assert.equal(await f.receive(msg),'duplicate')
  const [[target,gif]]=f.sent
  assert.equal(f.sent.length,1)
  assert.deepEqual(target,{scope:'group',targetId:'A',msgId:'gif'})
  const md=await sharp(gif,{animated:true}).metadata()
  assert.equal(md.format,'gif')
  assert.equal(md.loop,0)
  assert.ok(md.pages>=8 && gif.length<=maxBytes)
  assert.equal(f.state.memory('group:A').history.at(-1).text,'[已发送动图]')
  assert.doesNotMatch(JSON.stringify([f.state.memory('group:A'),f.state.logs()]),/opaque|base64|qpic/)
  assert.deepEqual([f.calls.length,f.edits.length,f.usage().calls],[0,0,0])
})

test('AI command uses one billed, reference-only edit, with correct grid and ping-pong frame order',async()=>{
  const requests=[]
  const f=setup({media:{drawing:(p,r,o)=>draw(p,'fake',async(url,opts)=>{
    assert.equal(url,'https://api.openai.com/v1/images/edits')
    const b=JSON.parse(opts.body)
    requests.push(b)
    assert.equal(b.n,1)
    assert.equal(b.store,false)
    assert.equal(b.size,'1024x1024')
    assert.match(b.prompt,/2 行 2 列/)
    assert.match(b.prompt,/眨眨眼/)
    assert.doesNotMatch(b.prompt,/星穹铁道|流萤|qpic|opaque/)
    const jpeg=Buffer.from(b.images[0].image_url.split(',')[1],'base64')
    const md=await sharp(jpeg).metadata()
    assert.deepEqual([md.width,md.height],[1024,1024])
    return Response.json({data:[{b64_json:sheet.toString('base64')}],usage})
  },r,o)}})
  const msg=withImage(event('m','动图 让图中的人物眨眨眼',null))
  assert.equal(await f.receive(msg),'sent')
  assert.equal(await f.receive(msg),'duplicate')
  assert.equal(requests.length,1)
  assert.equal(f.calls.length,0)
  assert.equal(f.usage().media.drawing.calls,1)
  assert.equal(f.usage().heldNano,0)
  assert.ok(f.usage().spentNano>0)
  const [[target,gif]]=f.sent
  assert.deepEqual(target,{scope:'c2c',targetId:'U',msgId:'m'})
  const md=await sharp(gif,{animated:true}).metadata()
  assert.equal(md.format,'gif')
  assert.equal(md.pages,6)
  assert.equal(md.loop,0)
  assert.ok(md.delay[0]>md.delay[2])
  const hues=[]
  for(let page=0;page<6;page++){
    const pixel=await sharp(gif,{page,pages:1}).resize(1,1).removeAlpha().raw().toBuffer()
    hues.push([...pixel].map(x=>+(x>120)).join(''))
  }
  assert.deepEqual(hues,['100','010','001','110','001','010'])
})

test('GIF uses an explicit quote or the sender’s latest photo in this conversation only',async()=>{
  const f=setup()
  assert.equal(await f.receive(withImage(event('img','','A','U',false))),'quiet')
  const question=(id,group,user)=>event(id,'动图 弹跳',group,user)
  for(const [group,user] of [['B','U'],[null,'U'],['A','V']])
    assert.equal(await f.receive(question('else',group,user)),'reference')
  assert.equal(await f.receive({...question('ref','B','U'),refMsgIdx:'idximg'}),'reference')
  assert.equal(f.downloads.length,0)
  assert.equal(await f.receive({...question('ref','A','V'),refMsgIdx:'idximg'}),'sent')
  assert.equal(await f.receive(event('next','GIF 摇摆','A','V',false)),'reference')
  assert.equal(await f.receive(question('latest','A','U')),'sent')
  assert.equal(await f.receive(event('next2','GIF 缩放','A','U',false)),'sent')
  f.tick(61000)
  assert.equal(await f.receive(question('expired','A','U')),'reference')
  assert.equal(f.downloads.length,3)
  assert.equal(f.usage().calls,0)
})

test('invalid, forbidden or unpriced GIF inputs cannot start an edit',async()=>{
  const f=setup()
  const msg=id=>withImage(event(id,'动图 挥手'))
  assert.equal(await f.receive(event('help','动图')),'help')
  assert.equal(await f.receive(event('missing','AI动图 挥手')),'reference')
  f.state.policy('group:A',{...allow,images:false})
  assert.equal(await f.receive(msg('off')),'disabled')
  f.state.policy('group:A',{...allow,drawing:false})
  assert.equal(await f.receive(msg('off2')),'disabled')
  assert.equal(f.downloads.length,0)
  f.state.policy('group:A',allow)
  f.state.db.put('config','global',{...f.state.config(),monthlyBudget:0.49})
  assert.equal(await f.receive(msg('poor')),'budget')
  assert.equal(f.edits.length,0)
  assert.equal(f.usage().calls,0)
  const broken=setup({readImage:async()=>undefined})
  assert.equal(await broken.receive(msg('expired')),'reference')
  assert.equal(broken.usage().calls,0)
  const cancelled=setup({readImage:async()=>{cancelled.state.policy('group:A',{...allow,enabled:false});return raw}})
  assert.equal(await cancelled.receive(msg('lost')),'revoked')
  assert.equal(cancelled.sent.length,0)
  assert.equal(cancelled.usage().calls,0)
})

test('bad motion output cannot send a raw sheet or trigger a second charge',async()=>{
  await assert.rejects(motionGif(src,'挥手'))
  const f=setup({media:{drawing:async()=>({image:src,usage})}})
  assert.equal(await f.receive(withImage(event('bad','AI动图 眨眼'))),'invalid')
  assert.equal(typeof f.sent[0][1],'string')
  assert.equal(f.usage().media.drawing.calls,1)
  assert.equal(f.usage().heldNano,0)
  assert.equal(f.state.memory('group:A').history.length,0)
  await assert.rejects(draw('挥手','fake',()=>assert.fail('not a text-to-image job'),undefined,{animation:true}),{notSent:true})
})

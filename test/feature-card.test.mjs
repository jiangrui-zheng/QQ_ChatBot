import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import sharp from 'sharp'
import {asksForFeatures} from '../src/feature-card.mjs'
import {imageType,maxBytes} from '../src/media.mjs'
import {dayKey} from '../src/state.mjs'
import {allow,event,fixture} from './fixtures.mjs'

const options={...allow,probability:0,followup:true}
const setup=(extra={},policy=options)=>{
  const f=fixture(extra)
  f.state.policy('group:A',policy)
  return f
}

test('feature card is a bounded 1080 px PNG returned for rendered, tagged and full-stream bot mentions',async()=>{
  const png=await readFile(new URL('../web/features.png',import.meta.url))
  assert.equal(imageType(png),'image/png')
  assert.ok(png.length>0 && png.length<=maxBytes)
  const meta=await sharp(png).metadata()
  assert.equal(meta.format,'png')
  assert.equal(meta.width,1080)
  const f=setup()
  for(const msg of [
    event('named','@AAA小流萤 功能'),
    event('tagged','<@!77> 功能'),
    {...event('full','功能','A','U',false),mentions:[{scope:'single',member_openid:'SELF'}]},
    {...event('marked','<@BOT> /功能菜单！','A','U',false),mentions:[{is_you:true,member_openid:'BOT'}]}
  ]){
    assert.equal(await f.receive(msg,'SELF'),'sent')
    const [target,data]=f.sent.at(-1)
    assert.deepEqual(target,{scope:'group',targetId:'A',msgId:msg.messageId})
    assert.ok(Buffer.isBuffer(data) && data.equals(png))
  }
  assert.equal(f.sent.length,4)
  assert.deepEqual(f.state.memory('group:A').history,[])
  assert.equal(await f.receive(event('later','画图 小猫','A','U',false)),'quiet')
  assert.equal(f.calls.length,0)
  assert.equal(f.state.usage(dayKey(f.now())).calls,0)
})

test('feature card remains available with image features disabled and deduplicates concurrent retries',async()=>{
  const f=setup({},{...options,images:false,drawing:false,names:false})
  const msg=event('menu','@AAA小流萤 功能')
  assert.deepEqual(await Promise.all([f.receive(msg),f.receive(msg)]),['sent','duplicate'])
  assert.equal(await f.receive(msg),'duplicate')
  assert.equal(f.sent.length,1)
  assert.equal(imageType(f.sent[0][1]),'image/png')
  assert.equal(f.calls.length,0)
  assert.deepEqual(f.state.memory('group:A').history,[])
})

test('ordinary messages, peer mentions and disabled groups cannot trigger a feature card',async()=>{
  const f=setup()
  f.state.policy('group:B',{...options,enabled:false})
  assert.equal(await f.receive(event('plain','功能','A','U',false)),'quiet')
  assert.equal(await f.receive({...event('other','功能','A','U',false),mentions:[{member_openid:'V'}]}),'quiet')
  assert.equal(await f.receive(event('denied','<@!77> 功能','B')),'blocked')
  assert.equal(asksForFeatures({group:true,at:false,text:'@AAA小流萤 功能'}),false)
  assert.equal(asksForFeatures({group:true,at:true,text:'这个功能怎么用？'}),false)
  assert.equal(asksForFeatures({group:false,at:true,text:'功能'}),false)
  assert.deepEqual(f.sent,[])
  assert.equal(f.calls.length,0)
})

test('a failed feature card upload gets one local text fallback unless access was revoked',async()=>{
  for(const result of ['fallback','send-error','revoked']){
    const attempts=[]
    const f=setup({bot:{
      async sendImage(target){
        attempts.push(['image',target.msgId])
        if(result==='revoked')f.state.policy('group:A',{...options,enabled:false})
        throw Error('simulated upload failure')
      },
      async sendText(target,text){
        attempts.push(['text',target.msgId])
        if(result==='send-error')throw Error('simulated text failure')
        assert.match(text,/画图/)
      }
    }})
    assert.equal(await f.receive(event('menu','功能')),result)
    assert.deepEqual(attempts,result==='revoked'?[['image','menu']]:[['image','menu'],['text','menu']])
    assert.deepEqual(f.state.memory('group:A').history,[])
    assert.equal(f.calls.length,0)
  }
})

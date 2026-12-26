import test from 'node:test'
import assert from 'node:assert/strict'
import {setImmediate as flush} from 'node:timers/promises'
import {allow,event,fixture} from './fixtures.mjs'
import {dayKey} from '../src/state.mjs'

const room='group:A'
const turn=(parts,mood='')=>({turn:{reply:true,parts,mood},usage:{input_tokens:37,output_tokens:9}})
const first=event('1','早上好'), second=event('2','晚上呢？')
const answers=f=>f.state.memory(room).history.filter(x=>x.bot).map(x=>x.text)

test('chat starts immediately and can prepare the next answer after first ACK while preserving text and sticker order',{timeout:3000},async()=>{
  const ack=Promise.withResolvers(), gap=Promise.withResolvers(), upload=Promise.withResolvers()
  const inputs=[],trace=[]
  const f=fixture({
    async ask(body){
      inputs.push(JSON.parse(body.input[0].content[0].text))
      return inputs.length===1?turn(['早安','吃早餐了吗'],'开心'):turn(['晚安'])
    },
    async wait(){trace.push('gap');await gap.promise},
    bot:{
      async sendText(t,part){
        trace.push([t.msgId,part])
        if(part==='早安')await ack.promise
        return {id:'ack-'+part}
      },
      async sendImage(t){trace.push([t.msgId,'sticker']);await upload.promise}
    }
  })
  f.state.policy(room,{...allow,delay:true,stickers:100})
  f.state.db.put('stickers','smile',{mood:'开心'})
  f.state.db.put('images','smile',Buffer.from('mock').toString('base64'))
  const a=f.receive(first), b=f.receive(second)
  try{
    await flush()
    assert.deepEqual(trace,[['1','早安']])
    assert.equal(inputs.length,1)
    assert.deepEqual(answers(f),[])
    ack.resolve()
    await flush()
    assert.deepEqual(trace,[['1','早安'],'gap'])
    assert.equal(inputs.length,2)
    assert.ok(inputs[1].history.some(x=>x.text==='早安'))
    assert.deepEqual(answers(f),['早安'])
    assert.equal(await f.receive(first),'duplicate')
    assert.equal(await f.receive(second),'duplicate')
    gap.resolve()
    await flush()
    assert.deepEqual(trace,[['1','早安'],'gap',['1','吃早餐了吗'],'gap',['1','sticker']])
  }finally{ack.resolve();gap.resolve();upload.resolve()}
  assert.deepEqual(await Promise.all([a,b]),['sent','sent'])
  assert.deepEqual(trace.at(-1),['2','晚安'])
  assert.deepEqual(answers(f),['早安','吃早餐了吗','晚安'])
  assert.equal(await f.receive(first),'duplicate')
  assert.equal(f.state.usage(dayKey(f.now())).calls,2)
})

test('a failed first QQ send frees the next chat and does not create a phantom answer',{timeout:3000},async()=>{
  const sent=[]
  const f=fixture({bot:{async sendText(t){
    if(t.msgId==='1')throw new Error('simulated failure')
    sent.push(t.msgId)
    return {id:'ack'}
  }}})
  f.state.policy(room,allow)
  assert.deepEqual(await Promise.all([f.receive(first),f.receive(second)]),['send-error','sent'])
  assert.deepEqual(sent,['2'])
  assert.deepEqual(answers(f),['我在。'])
  assert.equal(await f.receive(first),'duplicate')
})

test('revocation cancels the unsent part and any answer prepared during its delay',{timeout:3000},async()=>{
  const gap=Promise.withResolvers()
  let calls=0
  const f=fixture({
    wait:()=>gap.promise,
    ask:async()=>++calls===1?turn(['早安','吃早餐了吗']):turn(['晚安'])
  })
  f.state.policy(room,{...allow,delay:true})
  const a=f.receive(first),b=f.receive(second)
  try{
    await flush()
    assert.equal(calls,2)
    assert.deepEqual(f.sent.map(x=>x[1]),['早安'])
    f.state.policy(room,{...allow,enabled:false})
  }finally{gap.resolve()}
  await Promise.all([a,b])
  assert.deepEqual(f.sent.map(x=>x[1]),['早安'])
  assert.deepEqual(answers(f),['早安'])
  assert.equal(f.state.usage(dayKey(f.now())).heldNano,0)
})

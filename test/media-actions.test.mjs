import test from 'node:test'
import assert from 'node:assert/strict'
import {draw} from '../src/generation.mjs'
import {drawingCharge} from '../src/media-usage.mjs'
import {dayKey,checkPolicy} from '../src/state.mjs'
import {event,fixture,allow} from './fixtures.mjs'

const jpeg=Buffer.from([255,216,255,...Array(15).fill(0),255,217])
const imageUsage={input_tokens:109,output_tokens:7024}
const setup=(extra={})=>{
  const trace=[],outbound=[]
  const media={
    async drawing(value){trace.push(['drawing',value]);return {image:jpeg,usage:imageUsage}},
    ...extra
  }
  const send=kind=>async(t,data)=>{outbound.push({kind,t,data});return {id:'r'+outbound.length}}
  const f=fixture({media,bot:{sendImage:send('image'),sendText:send('text')}})
  f.state.policy('group:A',allow)
  f.state.policy('c2c:U',allow)
  return {...f,trace,outbound,usage:()=>f.state.usage(dayKey(f.now()))}
}
test('generation uses fixed endpoints, one bounded JPEG, no redirect or storage URL',async()=>{
  const img=await draw('星空','test',async(url,opts)=>{
    assert.equal(url,'https://api.openai.com/v1/images/generations')
    assert.equal(opts.headers.Authorization,'Bearer test')
    assert.equal(opts.redirect,'error')
    const cfg=JSON.parse(opts.body)
    assert.equal(cfg.n,1)
    assert.equal(cfg.size,'1024x1024')
    assert.equal(cfg.output_format,'jpeg')
    assert.equal(cfg.model,'gpt-image-2.6-sunburst')
    assert.equal(cfg.quality,'max')
    assert.equal(cfg.complexity,'high')
    assert.match(cfg.prompt,/星空/)
    return Response.json({data:[{b64_json:jpeg.toString('base64')}],usage:imageUsage})
  })
  assert.deepEqual(img.image,jpeg)
  const bad=await draw('x','test',async()=>Response.json({data:[{url:'https://invalid.test'}]}))
  assert.equal(bad.image,null)
})
test('QQ addressing and the chat persona stay out of unrelated image prompts',async()=>{
  const prompts=[]
  const f=setup({drawing:description=>draw(description,'test',async(url,opts)=>{
    prompts.push(JSON.parse(opts.body).prompt)
    return Response.json({data:[{b64_json:jpeg.toString('base64')}],usage:imageUsage})
  })})
  for(const [i,description] of ['雪山和小木屋，无人','一只蓝猫','你喜欢的风景','你觉得好看的星空','另一位角色，银狼','夏夜湖边的萤火虫','一只小萤火虫'].entries()){
    assert.equal(await f.receive(event('scene'+i,'<@!77> 画图 '+description)),'sent')
    assert.doesNotMatch(prompts.at(-1),/流萤|星穹铁道|聊天机器人|<@|Firefly/i)
    assert.ok(prompts.at(-1).endsWith(description))
  }
  for(const [i,description] of ['流萤，水彩风','你自己','你的自拍','你本人的自画像','你在屋顶看星星'].entries()){
    assert.equal(await f.receive(event('portrait'+i,'画一张'+description,null)),'sent')
    assert.match(prompts.at(-1),/《崩坏：星穹铁道》中的流萤/)
  }
  assert.equal(await f.receive(event('again','画图 一只小狗')),'sent')
  assert.doesNotMatch(prompts.at(-1),/流萤|星穹铁道/)
  assert.equal(f.calls.length,0)
})

test('the character name works anywhere in the scene and survives mixed subjects',async()=>{
  let prompt
  const f=setup({drawing:description=>draw(description,'test',async(url,opts)=>{
    prompt=JSON.parse(opts.body).prompt
    return Response.json({data:[{b64_json:jpeg.toString('base64')}],usage:imageUsage})
  })})
  const scenes=['流萤在看星星','一张流萤的头像','穿校服的流萤','流萤看着湖边的萤火虫',
    '银狼和流萤在天台','流螢的写真','Firefly on a rooftop','萤宝吃蛋糕','小萤站在屋顶']
  for(const [i,scene] of scenes.entries()){
    assert.equal(await f.receive(event('character'+i,'<@!77> 画图 '+scene)),'sent')
    assert.match(prompt,/《崩坏：星穹铁道》中的流萤/)
    assert.match(prompt,/银灰色长发/)
    assert.ok(prompt.endsWith('画面描述：'+scene))
  }
  assert.equal(await f.receive(event('exclude','<@!77> 画图 不要画流萤，只画猫')),'sent')
  assert.doesNotMatch(prompt,/星穹铁道|银灰色长发/)
  assert.equal(f.calls.length,0)
})

test('explicit drawing only, no chat model, no duplicate after redelivery, same QQ target',async()=>{
  const f=setup()
  const msg=event('a','<@!77> 画图 小狗')
  assert.equal(await f.receive(msg),'sent')
  assert.equal(await f.receive(msg),'duplicate')
  assert.equal(await f.receive(event('b','画图 小猫','B')),'blocked')
  assert.equal(await f.receive(event('c','画图 小猫','A','V',false)),'quiet')
  assert.equal(await f.receive(event('d','画图')),'help')
  assert.equal(await f.receive(event('e','帮我画一张夏天的海',null)),'sent')
  assert.equal(f.calls.length,0)
  assert.deepEqual(f.trace,[['drawing','小狗'],['drawing','夏天的海']])
  assert.deepEqual(f.outbound[0].t,{scope:'group',targetId:'A',msgId:'a'})
  assert.equal(f.outbound.at(-1).t.scope,'c2c')
  assert.equal(f.usage().media.drawing.ok,2)
  assert.equal(f.usage().spentNano,422530000)
  assert.equal(f.usage().models['model:gpt-image-2.6-sunburst'].spentNano,422530000)
  assert.ok(!JSON.stringify(f.state.memory('group:A')).includes('小狗'))
})
test('switching to Sunburst keeps existing Flare usage in the daily ledger and monthly budget',async()=>{
  const f=setup()
  const old={input:100,cached:0,output:1449,spentNano:43970000,usd:0.04397}
  f.state.db.put('usage',dayKey(f.now()),{...f.usage(),...old,calls:1,ok:1,
    models:{'model:gpt-image-2.6-flare':old},media:{drawing:{...old,calls:1,ok:1}}})
  assert.equal(await f.receive(event('new','画图 星空')),'sent')
  const usage=f.usage()
  assert.deepEqual(usage.models['model:gpt-image-2.6-flare'],old)
  assert.equal(usage.models['model:gpt-image-2.6-sunburst'].spentNano,211265000)
  assert.equal(usage.media.drawing.spentNano,255235000)
  const budget=f.state.budget(dayKey(f.now()))
  assert.equal(budget.day.spent,0.255235)
  assert.equal(budget.month.remaining,99.744765)
})
test('voice messages are ignored before any model, storage or drawing action',async()=>{
  const f=setup()
  for(const group of ['A',null]){
    for(const a of [{content_type:'audio/silk'},{content_type:'voice'},{filename:'sample.amr'}]){
      const msg={...event('a','画图 星空',group),attachments:[{...a,asr_refer_text:'画图 星空'}]}
      assert.equal(await f.receive(msg),'ignored')
    }
  }
  assert.equal(f.calls.length+f.trace.length+f.outbound.length,0)
  assert.equal(f.usage().calls,0)
  assert.equal(f.state.memory('group:A').history.length,0)
})
test('daily chat and image counters remain independent without count restrictions',async()=>{
  const f=setup()
  f.state.db.put('config','global',{...f.state.config(),limit:1})
  f.state.policy('group:A',{...allow,limit:1})
  for(let k=0;k<4;k++)assert.equal(await f.receive(event('a'+k,'画图 猫')),'sent')
  assert.equal(await f.receive(event('chat1','早安')),'sent')
  assert.equal(await f.receive(event('chat2','你好')),'sent')
  assert.equal(await f.receive(event('a5','画图 夜空')),'sent')
  assert.equal(f.usage().calls,7)
  assert.equal(f.usage().chatCalls,2)
  assert.equal(f.usage().scopes['group:A'].chatCalls,2)
  assert.equal(f.usage().media.drawing.calls,5)
  assert.equal(f.trace.length,5)
  f.state.policy('group:A',{...allow,drawing:false})
  assert.equal(await f.receive(event('a6','画图 猫')),'disabled')
  assert.equal(f.trace.length,5)
})
test('old room settings and billing retain spend but no obsolete positive image caps',async()=>{
  const f=setup()
  const s='group:A',day=dayKey(f.now())
  f.state.db.put('rooms',s,{...f.state.room(s),drawingLimit:3,voice:true,voiceLimit:20})
  const u=f.usage()
  delete u.chatCalls
  f.state.db.put('usage',day,{...u,calls:185,usd:0.5,media:{drawing:{calls:4,ok:4,usd:0.16},voice:{calls:2}},
    scopes:{[s]:{calls:64,drawing:4,voice:1,joins:0}}})
  assert.equal(f.usage().chatCalls,179)
  assert.equal(f.usage().scopes[s].chatCalls,59)
  assert.equal(await f.receive(event('c','你好')),'sent')
  assert.equal(await f.receive(event('d','画图 星空')),'sent')
  assert.equal(f.usage().chatCalls,180)
  assert.equal(f.usage().calls,187)
  assert.ok(f.usage().usd>0.54)
  for(const key of ['voice','voiceLimit','drawingLimit'])assert.equal(Object.hasOwn(f.state.room(s),key),false)
  assert.equal(await f.receive(event('e','晚安')),'sent')
  assert.equal(f.usage().chatCalls,181)
  assert.equal(f.usage().scopes[s].chatCalls,61)
})
test('only the shared monthly budget blocks drawing and revocation stops delivery',async()=>{
  const f=setup()
  const cfg=f.state.config()
  f.state.db.put('config','global',{...cfg,monthlyBudget:0.2})
  assert.equal(await f.receive(event('month','生图 一颗星')),'budget')
  assert.equal(f.usage().calls,0)
  assert.equal(f.trace.length,0)
  f.state.db.put('config','global',{...cfg,dailyBudget:0})
  assert.equal(await f.receive(event('daily','生图 一颗星')),'sent')
  assert.equal(f.trace.length,1)
  const g=setup({drawing:async()=>{
    g.state.policy('group:A',{...allow,enabled:false})
    return {image:jpeg,usage:imageUsage}
  }})
  assert.equal(await g.receive(event('4','画图 星空')),'revoked')
  assert.equal(g.outbound.length,0)
  assert.equal(g.usage().calls,1)
  assert.equal(g.usage().heldNano,0)
  assert.throws(()=>checkPolicy({...allow,drawing:'on'}))
})
test('unknown outcomes keep funds reserved and known rejections release holds',async()=>{
  const f=setup({drawing:async()=>{throw Error('unknown')}})
  await f.receive(event('missing','画图 太阳'))
  assert.equal(f.usage().heldNano,300000000)
  assert.equal(f.usage().unknown,1)
  const g=setup({drawing:async()=>{throw Object.assign(Error(),{status:403})}})
  await g.receive(event('403','画图 太阳'))
  assert.equal(g.usage().heldNano,0)
  assert.equal(g.usage().calls,1)
  assert.equal(drawingCharge(null),undefined)
})


test('an @ can be answered during a drawing, with ordered images and intact memory', {timeout:4000},async()=>{
  const started=Promise.withResolvers(),release=Promise.withResolvers()
  let images=0
  const f=setup({drawing:async()=>{
    images++
    started.resolve()
    await release.promise
    return {image:jpeg,usage:imageUsage}
  }})
  const first=event('img1','画图 雪山'), second=event('img2','画图 大海')
  const picture=f.receive(first)
  await started.promise
  const later=f.receive(second)
  const text=event('txt','在吗')
  try {
    assert.equal(await f.receive(text),'sent')
    assert.equal(images,1)
    assert.deepEqual(f.outbound.map(x=>x.t.msgId),['txt'])
    assert.ok(f.usage().heldNano>0)
  }finally{release.resolve()}
  assert.deepEqual(await Promise.all([picture,later]),['sent','sent'])
  assert.deepEqual(f.outbound.map(x=>x.t.msgId),['txt','img1','img2'])
  const memory=f.state.memory('group:A')
  assert.deepEqual(memory.history.map(x=>x.text),['在吗','我在。','[AI 生成图片]','[AI 生成图片]'])
  assert.equal(memory.people[0].nick,'小宇')
  for(const msg of [first,second,text])assert.equal(await f.receive(msg),'duplicate')
  assert.equal(f.usage().heldNano,0)
  assert.equal(f.usage().calls,3)
})

test('a pending chat does not overwrite a delivered image or its dedup key', {timeout:4000},async()=>{
  const started=Promise.withResolvers(), release=Promise.withResolvers()
  const f=fixture({
    ask:async()=>{
      started.resolve()
      await release.promise
      return {turn:{reply:true,parts:['我在呀。']},usage:{input_tokens:34,output_tokens:5}}
    },
    media:{drawing:async()=>({image:jpeg,usage:imageUsage})}
  })
  f.state.policy('group:A',allow)
  const text=f.receive(event('t','好慢'))
  await started.promise
  const image=event('d','画图 蛋糕卷')
  try{assert.equal(await f.receive(image),'sent')}finally{release.resolve()}
  assert.equal(await text,'sent')
  assert.equal(await f.receive(image),'duplicate')
  assert.deepEqual(f.state.memory('group:A').history.map(x=>x.text),['好慢','[AI 生成图片]','我在呀。'])
  assert.equal(f.state.usage(dayKey(f.now())).heldNano,0)
})

test('a memory reset during a drawing prevents stale history or late delivery',async()=>{
  const f=setup({drawing:async()=>{
    await f.receive(event('chat','你好'))
    f.state.editMemory('group:A',{action:'clear'})
    return {image:jpeg,usage:imageUsage}
  }})
  assert.equal(await f.receive(event('img','画图 晚霞')),'revoked')
  assert.deepEqual(f.outbound.map(x=>x.kind),['text'])
  assert.equal(f.state.memory('group:A').history.length,0)
  assert.equal(f.usage().heldNano,0)
})

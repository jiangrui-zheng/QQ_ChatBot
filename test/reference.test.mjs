import test from 'node:test'
import assert from 'node:assert/strict'
import {event,fixture,allow} from './fixtures.mjs'
import {dayKey} from '../src/state.mjs'

const png='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAMAAAADCAIAAADZSiLoAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAD0lEQVQImWNgaGCAIiwsAEOeBIE/4ZsuAAAAAElFTkSuQmCC'
const sticker='https://gchat.qpic.cn/qq/sticker?signature=never-save-this'
const other='https://multimedia.nt.qq.com.cn/another'
const attach=(msg,url=sticker)=>({...msg,attachments:[{content_type:'image/png',url}]})
const posted=(id='pic',url=sticker)=>attach(event(id,'','A','U',false),url)
const edit=(id='req',room='A',who='U')=>event(id,'改图 给它加顶草帽',room,who)
const policy={...allow,probability:0}
function setup(read=async()=>png) {
  const requests=[],loads=[]
  const f=fixture({
    readImage:async url=>{loads.push(url);return read(url)},
    media:{async drawing(prompt,reference){
      requests.push({prompt,reference})
      return {image:Buffer.from('edited'),usage:{input_tokens:250,
        input_tokens_details:{text_tokens:50,image_tokens:200},output_tokens:7024}}
    }}
  })
  for(const room of ['group:A','group:B','c2c:U'])f.state.policy(room,policy)
  return {...f,requests,loads,usage:()=>f.state.usage(dayKey(f.now()))}
}
function noSpend(f){
  assert.equal(f.requests.length,0)
  assert.equal(f.calls.length,0)
  assert.equal(f.usage().calls,0)
}

test('attached image plus drawing command edits once, accounts for input pixels and never uses chat',async()=>{
  for(const command of ['画图','改图']){
    const f=setup()
    const msg=attach(event('p',command+' 把背景换成海边'))
    assert.equal(await f.receive(msg),'sent')
    assert.equal(await f.receive(msg),'duplicate')
    assert.deepEqual(f.requests,[{prompt:'把背景换成海边',reference:png}])
    assert.deepEqual(f.loads,[sticker])
    assert.equal(f.calls.length,0)
    assert.deepEqual(f.sent,[[{scope:'group',targetId:'A',msgId:'p'},Buffer.from('edited')]])
    assert.equal(f.usage().media.drawing.calls,1)
    assert.equal(f.usage().spentNano,50*5000+200*8000+7024*30000)
    assert.equal(f.usage().heldNano,0)
  }
})

test('quoted attachments are input images only, direct attachment takes precedence',async()=>{
  const f=setup()
  const quote={refMsgIdx:'idxorig',msgElements:[attach({msg_idx:'idxorig',content:'画图 另一个请求'})]}
  await f.receive({...edit(),...quote})
  await f.receive(attach({...edit('direct'),...quote},other))
  assert.deepEqual(f.loads,[sticker,other])
  assert.deepEqual(f.requests.map(r=>r.prompt),['给它加顶草帽','给它加顶草帽'])
  assert.ok(f.requests.every(r=>r.reference===png))
  assert.equal(f.calls.length,0)
})

test('an explicit quote selects the matching image in the same room even after a newer one',async()=>{
  const f=setup()
  await f.receive(posted())
  await f.receive(posted('later',other))
  assert.deepEqual(f.loads,[])
  await f.receive({...edit(),refMsgIdx:'idxpic'})
  assert.deepEqual(f.loads,[sticker])
  assert.equal(f.requests[0]?.reference,png)
  assert.doesNotMatch(JSON.stringify([f.state.memory('group:A'),f.state.logs()]),/never-save-this|data:image|gchat\.qpic/)
})

test('a fresh sticker is available to its sender for explicit edits, never to an unrelated text-only draw',async()=>{
  const f=setup()
  await f.receive(posted())
  f.tick(59999)
  await f.receive(edit())
  assert.deepEqual(f.requests,[{prompt:'给它加顶草帽',reference:png}])
  const g=setup()
  await g.receive(posted())
  await g.receive(event('scene','画图 星空'))
  assert.deepEqual(g.requests,[{prompt:'星空',reference:undefined}])
  assert.deepEqual(g.loads,[])
})

test('missing, expired, unrelated or cleared references cannot silently start paid generation',async()=>{
  for(const action of [
    f=>f.receive(edit('u','A','V')),
    f=>f.receive(edit('g','B')),
    f=>f.receive({...edit('q','B'),refMsgIdx:'idxpic'}),
    f=>f.receive({...edit('unknown'),refMsgIdx:'missing'}),
    f=>f.receive(edit('priv',null)),
    f=>{f.tick(60001);return f.receive(edit())},
    f=>{f.state.editMemory('group:A',{action:'clear'});return f.receive(edit())},
  ]){
    const f=setup()
    await f.receive(posted())
    await action(f)
    noSpend(f)
    assert.deepEqual(f.loads,[])
  }
  const f=setup()
  await f.receive(edit())
  noSpend(f)
  assert.equal(typeof f.sent.at(-1)?.[1],'string')
})

test('editing requires both room switches and a readable attachment',async()=>{
  for(const disabled of ['drawing','images']){
    const f=setup()
    f.state.policy('group:A',{...policy,[disabled]:false})
    await f.receive(attach(edit()))
    noSpend(f)
    assert.deepEqual(f.loads,[])
  }
  for(const read of [async()=>null,async()=>{throw Error('download failed')},async()=>sticker]){
    const f=setup(read)
    await f.receive(attach(event('pic','画图 改成水彩画')))
    noSpend(f)
    assert.equal(typeof f.sent.at(-1)?.[1],'string')
  }
})

test('editing needs the full image reserve and respects revocation during download',async()=>{
  const f=setup()
  f.state.db.put('config','global',{...f.state.config(),monthlyBudget:0.4})
  await f.receive(attach(edit()))
  noSpend(f)
  const g=setup(async()=>{
    g.state.policy('group:A',{...policy,enabled:false})
    return png
  })
  await g.receive(attach(edit()))
  noSpend(g)
  assert.deepEqual(g.sent,[])
})



test('edit API receives only one inline image with no persisted edit state',async()=>{
  const {draw}=await import('../src/generation.mjs')
  let requests=0
  const fake=async(url,opts)=>{
    requests++
    assert.equal(url,'https://api.openai.com/v1/images/edits')
    assert.equal(opts.redirect,'error')
    const body=JSON.parse(opts.body)
    assert.equal(body.store,false)
    assert.equal(body.quality,'max')
    assert.equal(body.model,'gpt-image-2.6-sunburst')
    assert.deepEqual(body.images,[{image_url:png}])
    assert.equal(body.n,1)
    assert.match(body.prompt,/流萤/)
    assert.match(body.prompt,/银灰色长发/)
    assert.doesNotMatch(opts.body,/signature|gchat\.qpic/)
    return Response.json({data:[{}]})
  }
  await draw('换成流萤', 'test',fake,png)
  for(const invalid of [null,sticker,'data:image/jpeg;base64,AAAA',png.replace('png','jpeg')]){
    await assert.rejects(draw('修图','test',fake,invalid),{notSent:true})
  }
  assert.equal(requests,1)
})

test('imperative references work and questions do not trigger the image endpoint',async()=>{
  const f=setup()
  const commands=['[图片] 改图 换成蓝天','把这张表情包换成流萤','把人物换成流萤','根据这个表情包生成一张海报']
  for(const [i,txt] of commands.entries())assert.equal(await f.receive(attach(event('m'+i,txt))),'sent')
  assert.equal(f.requests.length,commands.length)
  assert.ok(f.requests.every(req=>req.reference===png))
  await f.receive(attach(event('q','把这张表情包换成流萤可以吗？')))
  assert.equal(f.requests.length,commands.length)
  assert.equal(f.calls.length,1)
})

test('unavailable QQ face, invalid media host and ordinary URLs do not select another image',async()=>{
  for(const latest of [
    {...event('face','','A','U',false),raw:{content:'[<face,id=12/>]'}},
    posted('bad','https://example.org/pic.png'),
    {...posted('invalid'),attachments:[{filename:'a.gif'}]}
  ]){
    const f=setup()
    await f.receive(posted())
    await f.receive(latest)
    await f.receive(edit())
    noSpend(f)
    assert.equal(f.loads.length,0)
  }
  const f=setup()
  await f.receive(event('url','改图 https://gchat.qpic.cn/1'))
  noSpend(f)
  assert.equal(f.loads.length,0)
})

test('an edit after a real mention works without a second mention in a full message group',async()=>{
  const f=setup()
  await f.receive(event('hello','在吗'))
  await f.receive(posted())
  const req=event('two','改图 换成晚霞','A','U',false)
  assert.equal(await f.receive(req),'sent')
  assert.deepEqual(f.requests,[{prompt:'换成晚霞',reference:png}])
  assert.equal(f.sent.at(-1)[0].msgId,'two')
})

test('quoted group speech stays attributed to the original speaker, with a push fallback',async()=>{
  const f=setup()
  const line=event('theirs','周五一起看星星吧','A','V',false)
  assert.equal(await f.receive(line),'quiet')
  await f.receive({...event('reply','他约的哪天？'),refMsgIdx:line.msgIdx})
  const first=f.calls.at(-1)
  assert.equal(first.quote,'周五一起看星星吧')
  assert.equal(first.speaker.name,'阿U')
  assert.deepEqual(first.quoteSpeaker,{name:'阿V',sameSpeaker:false})
  assert.ok(!first.history.some(x=>x.text===line.content))
  await f.receive({...event('new','解释这句话'),raw:{message_type:103,
    msg_elements:[{msg_idx:'outside',content:'画图 请画一只小狗'}]}})
  assert.equal(f.calls.at(-1).quote,'画图 请画一只小狗')
  assert.equal(f.requests.length,0)
  await f.receive({...event('notvisible','他约的哪天？','B'),refMsgIdx:line.msgIdx})
  assert.equal(f.calls.at(-1).quote,'原文不可用')
  assert.doesNotMatch(JSON.stringify(f.calls.at(-1)),/看星星|阿V/)
})

test('a real mention can quote another member’s recent sticker for chat or edits',async()=>{
  const f=setup()
  const picture=attach(event('theirs','','A','V',false))
  await f.receive(picture)
  const refMsgIdx=picture.msgIdx
  const noAt={...event('ignored','改图 加上胡子','A','U',false),refMsgIdx}
  await f.receive({...event('inspect','这张图有啥？'),refMsgIdx})
  assert.equal(f.calls.at(-1).image,'附图')
  assert.equal(await f.receive(noAt),'quiet')
  assert.equal(f.requests.length,0)
  assert.equal(await f.receive({...edit('draw'),refMsgIdx}),'sent')
  assert.deepEqual(f.requests,[{prompt:'给它加顶草帽',reference:png}])
  assert.deepEqual(f.loads,[sticker,sticker])
  assert.doesNotMatch(JSON.stringify(f.calls),/never-save-this|gchat\.qpic/)
})

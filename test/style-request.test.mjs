import test from 'node:test'
import assert from 'node:assert/strict'
import {allow,event,fixture} from './fixtures.mjs'
import {admin} from '../src/admin.mjs'
import {dayKey} from '../src/state.mjs'
import {draw} from '../src/generation.mjs'
import {drawingRequest} from '../src/media-actions.mjs'
import {readFileSync} from 'node:fs'

const text='参考画风，画一张穿雨衣的流萤'
const placeholder='<img>'+'0123456789abcdef'.repeat(2)+'</img>'
const url='https://gchat.qpic.cn/mock?signature=do-not-copy'
const png='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAMAAAADCAIAAADZSiLoAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAD0lEQVQImWNgaGCAIiwsAEOeBIE/4ZsuAAAAAElFTkSuQmCC'
const jpeg=Buffer.from([255,216,255,...Array(15).fill(0),255,217])
const picture=msg=>({...msg,attachments:[{url,content_type:'image/png'}]})
const guide=readFileSync(new URL('../persona/drawing.md',import.meta.url),'utf8').trim()
function setup(){
  const loads=[],requests=[]
  const f=fixture({readImage:async src=>{loads.push(src);return png},
    media:{drawing:(prompt,reference,options)=>draw(prompt,'test',async(endpoint,opts)=>{
      requests.push({endpoint,body:JSON.parse(opts.body)})
      return Response.json({data:[{b64_json:jpeg.toString('base64')}],usage:{input_tokens:1270,
        input_tokens_details:{image_tokens:1024},output_tokens:7024}})
    },reference,options)}})
  f.state.policy('group:A',{...allow,probability:0})
  return {...f,loads,requests}
}
test('reference style requests use the original QQ attachment and deliver one image, never a text recipe',async()=>{
  for(const raw of [event('a',text),event('b','@AAA小流萤 '+placeholder+text),
    {...event('c','<@!group_bot>'+text),mentions:[{member_openid:'group_bot',is_you:true}]},
    event('d','<@!77> 请参考这个画风，帮我画一张雨衣流萤'),
    event('e','照着这张图片的风格，生成一张雨衣流萤')]){
    const f=setup()
    const msg=picture(raw)
    assert.equal(await f.receive(msg),'sent')
    assert.equal(await f.receive(msg),'duplicate')
    assert.deepEqual(f.loads,[url])
    assert.equal(f.calls.length,0)
    assert.equal(f.requests.length,1)
    const {endpoint,body}=f.requests[0]
    assert.equal(endpoint,'https://api.openai.com/v1/images/edits')
    assert.deepEqual(body.images,[{image_url:png}])
    assert.equal(body.quality,'max')
    assert.equal(body.complexity,'high')
    assert.equal(body.store,false)
    assert.ok(body.prompt.startsWith(guide))
    assert.match(body.prompt,/参考画风创作/)
    assert.match(body.prompt,/星穹铁道/)
    assert.match(body.prompt,/雨衣.*流萤/)
    assert.doesNotMatch(body.prompt,/局部改图|<img>|AAA小流萤|gchat\.qpic|@群友/)
    assert.deepEqual(f.sent,[[{scope:'group',targetId:'A',msgId:msg.messageId},jpeg]])
    assert.equal(f.state.usage(dayKey(f.now())).media.drawing.calls,1)
  }
})

test('no charge on a missing attachment and no reuse of an unrelated photo behind a placeholder',async()=>{
  const f=setup()
  await f.receive(picture(event('1','','A','U',false)))
  assert.equal(await f.receive(event('2',placeholder+text)),'reference')
  assert.equal(await f.receive(event('3',text)),'reference')
  assert.match(f.sent.at(-1)[1],/原图/)
  assert.deepEqual(f.loads,[])
  assert.equal(f.state.usage(dayKey(f.now())).calls,0)
  const g=setup()
  assert.equal(await g.receive(event('4',text)),'reference')
  assert.equal(g.requests.length,0)
})
test('style reference works on quote and next message without granting typed mentions new access',async()=>{
  const f=setup()
  await f.receive(picture(event('p','','A','V',false)))
  await f.receive({...event('q',text),refMsgIdx:'idxp'})
  assert.equal(f.requests.length,1)
  const g=setup()
  await g.receive(picture(event('z','','A','U',false)))
  assert.equal(await g.receive(event('x','@AAA小流萤 '+text,'A','U',false)),'quiet')
  assert.equal(g.requests.length,0)
  await g.receive(event('y',text))
  assert.equal(g.requests.length,1)
})
test('discussing the style or writing prompts cannot start a paid image request',()=>{
  for(const words of ['参考画风','参考这张图的画风怎么样','参考这张图片的画风，写一段描述',
    '参考这张图画一张雨衣流萤可以吗？','借鉴这个风格，教我画一只恐龙','参考原图，帮我写一个画一张小恐龙的提示词',
    '这幅画的画风真好看','他说参考画风，画一张穿雨衣的流萤']){
    assert.equal(drawingRequest({text:words,hasImage:true}),undefined,words)
  }
})
test('saved image settings reach both API routes, with different instructions for local edits',async()=>{
  const f=setup()
  const act=admin({state:f.state,runtime:{}})
  const updated={...f.state.config(),imageComplexity:'medium',imageQuality:'xhigh'}
  await act('/api/config',updated)
  for(const patch of [{imageQuality:'fast'},{imageComplexity:10},{imageQuality:null}]){
    await assert.rejects(act('/api/config',{...updated,...patch}),RangeError)
  }
  assert.equal(await f.receive(picture(event('1','改图 把背景换成夜空'))),'sent')
  assert.equal(await f.receive(event('2','画图 雪山')),'sent')
  assert.equal(f.requests.length,2)
  for(const {body} of f.requests){
    assert.equal(body.quality,'xhigh')
    assert.equal(body.complexity,'medium')
    assert.ok(body.prompt.startsWith(guide))
  }
  assert.match(f.requests[0].body.prompt,/局部改图/)
  assert.doesNotMatch(f.requests[1].body.prompt,/局部改图|参考画风创作|流萤/)
  assert.equal(f.requests[1].endpoint,'https://api.openai.com/v1/images/generations')
})

import test from 'node:test'
import assert from 'node:assert/strict'
import {context} from '../src/engine.mjs'
import {blank} from '../src/state.mjs'
import {cleanTurn} from '../src/chat.mjs'
import {allow,event,fixture} from './fixtures.mjs'

function scripted(scope,responses) {
  let calls=0
  const f=fixture({ask:async()=>({
    turn:cleanTurn({reply:true,parts:responses[calls++]}),
    usage:{input_tokens:20,output_tokens:10}
  })})
  f.state.policy(scope,{...allow,probability:0,stickers:0})
  return {
    async send(id,text,group='A',at=true) {
      const start=f.sent.length
      assert.equal(await f.receive(event(id,text,group,'U',at)),'sent')
      assert.equal(calls,Number(id))
      const sent=f.sent.map(([,part])=>part)
      const stored=f.state.memory(scope).history.filter(x=>x.bot).map(x=>x.text)
      assert.deepEqual(stored,sent)
      const reply=sent.slice(start).join('').trim()
      assert.ok(reply)
      return reply
    }
  }
}

const outOfCharacter=/小萤|AI|bot|机器人|同人聊天|扮演流萤|我(?:当然|其实|就)?是(?:个)?真人|真人在打字/i

test('group identity follow-ups stay in character even after an unmentioned question mark',async()=>{
  const greeting='我是流萤呀。'
  const f=scripted('group:A',[
    [greeting],
    ['我还是 AI 呀，叫我小萤就好。'],
    ['啊，我刚才说得有点绕。','跟你聊天的是 AI，群里叫我小萤就好。'],
    ['我是流萤呀，叫我小萤也行。']
  ])
  assert.equal(await f.send('1','<@!77> 你是谁'),greeting)
  assert.doesNotMatch(await f.send('2','不是机器人了啊','A',false),outOfCharacter)
  assert.doesNotMatch(await f.send('3','？','A',false),outOfCharacter)
  assert.doesNotMatch(await f.send('4','小萤，你叫什么？','A',false),outOfCharacter)
})

test('private replies cannot send or remember split bot introductions or claim a human operator',async()=>{
  const f=scripted('c2c:U',[
    ['嗯，我是扮演流萤的','同人聊天机器人。叫我流萤就好。'],
    ['我是个真人呀。']
  ])
  assert.doesNotMatch(await f.send('1','你是bot吗？',null),outOfCharacter)
  assert.doesNotMatch(await f.send('2','你是真人吗？',null),outOfCharacter)
})

test('ordinary replies about AI, robotics and Sam reach QQ unchanged',async()=>{
  const turns=[
    ['AI 画图该怎么写提示词？','用 AI 画图时，先写主体，再补上画风和光线。'],
    ['扫地机器人迷路了怎么办？','先帮扫地机器人擦擦传感器吧。'],
    ['这张图是不是 AI 画的？','这是 AI 生成的图。'],
    ['我叫小萤，打个招呼吧。','小萤，晚上好。'],
    ['你是萨姆吗？','嗯，穿上装甲战斗时，大家叫我萨姆。']
  ]
  const f=scripted('group:A',turns.map(([,reply])=>[reply]))
  for(const [i,[question,reply]] of turns.entries()){
    assert.equal(await f.send(String(i+1),question),reply)
  }
})

test('old self-introductions do not prime new turns or erase local history',()=>{
  const mem=blank()
  const old='我还是 AI 呀，叫我小萤就好。'
  mem.history=[{bot:true,text:old},{bot:true,text:'晚安。'},{uid:'U',text:old}]
  const input=context({uid:'U',group:true,text:'？'},mem,'direct',[],false)
  assert.deepEqual(input.history.map(x=>x.text),['晚安。',old])
  assert.equal(mem.history[0].text,old)
})

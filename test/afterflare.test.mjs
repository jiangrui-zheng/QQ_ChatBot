import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {allow,event,fixture} from './fixtures.mjs'
import {draw} from '../src/generation.mjs'
import {drawingForms} from '../src/firefly.mjs'
import {requestBody} from '../src/chat.mjs'

const aliases=['流萤末光','流萤•末光','流萤·末光','流螢・末光','末光','SP 流萤','sp流萤','流萤SP','流萤的 SP','Firefly • Afterflare','Afterflare']

test('the chat persona knows Afterflare, with the original identity intact',()=>{
  const persona=Object.fromEntries(['character','world','examples'].map(k=>[k,readFileSync(new URL('../persona/'+k+'.md',import.meta.url),'utf8')]))
  const body=requestBody({model:'test',persona,input:{text:'末光是谁？'}})
  assert.ok(body.instructions.startsWith('你是《崩坏：星穹铁道》中的流萤（Firefly）'))
  assert.match(body.instructions,/流萤·末光.*Afterflare.*自己的新形态/)
  assert.match(body.instructions,/原版是火属性毁灭，末光是火属性终末/)
  assert.deepEqual(body.tools,[])
})
test('new names respect the group addressing setting and never bypass mentions of others',async()=>{
  const f=fixture()
  f.state.policy('group:A',{...allow,probability:0})
  const say=(id,text)=>f.receive(event(id,text,'A','U',false))
  for(const [i,alias] of aliases.entries())assert.equal(await say('a'+i,alias+'，在吗？'),'sent',alias)
  assert.equal(await say('other','<@someone> 末光在吗'),'quiet')
  assert.equal(await say('normal','周末光顾着睡觉了'),'quiet')
  f.state.policy('group:A',{...allow,names:false,probability:0})
  assert.equal(await say('off','末光，早安'),'quiet')
  assert.equal(await f.receive(event('at','<@!77> 末光是谁')),'sent')
})
test('only an explicit SP form selects the Afterflare outfit',async()=>{
  for(const alias of [...aliases,'末光版流萤','流萤的末光形态']){
    assert.deepEqual([...drawingForms(alias+'在海边')],['afterflare'],alias)
  }
  for(const text of ['夕阳的末光','湖边的萤火虫','不要画流萤·末光，画猫','a firefly by the lake','SP 银狼']){
    assert.equal(drawingForms(text).size,0,text)
  }
  async function prompt(text){
    let result
    await draw(text,'mock',async(_,opts)=>{
      result=JSON.parse(opts.body).prompt
      return Response.json({data:[]})
    })
    return result
  }
  const sp=await prompt('SP流萤在看日出')
  assert.match(sp,/沙漏/)
  assert.doesNotMatch(sp,/深色短外套/)
  const both=await prompt('原版流萤和末光合照')
  assert.match(both,/深色短外套/)
  assert.match(both,/沙漏/)
  for(const text of ['你的自拍','流萤在看星星','不要末光，只画原版流萤']){
    const original=await prompt(text)
    assert.match(original,/深色短外套/)
    assert.doesNotMatch(original,/沙漏/)
  }
})

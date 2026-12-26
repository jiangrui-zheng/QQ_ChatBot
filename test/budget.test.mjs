
import test from 'node:test'
import assert from 'node:assert/strict'
import {createState,dayKey,checkGlobal} from '../src/state.mjs'
import {settle,estimate} from '../src/budget.mjs'
import {openStore} from '../src/storage.mjs'
import {context} from '../src/engine.mjs'
import {fixture,allow,event} from './fixtures.mjs'
import {mkdtempSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'

const day='2026-12-25'
const body={max_output_tokens:4096,input:[{type:'input_text',text:'你好'}]}
test('hard caps, known price floors, no unpriced calls',async()=>{
  const f=fixture(),{state}=f,c=state.config()
  assert.equal(c.monthlyBudget,100)
  assert.equal(c.model,'gpt-6.2-sol')
  assert.deepEqual(c.prices,[2,0.10,10])
  assert.deepEqual(checkGlobal({...c,model:'gpt-6.3-astra',prices:[0,0,0]}).prices,[8,0.4,40])
  assert.deepEqual(checkGlobal({...c,model:'gpt-6-luna',prices:[0,0,0]}).prices,[0.1,0.01,0.5])
  assert.throws(()=>checkGlobal({...c,monthlyBudget:100.01}))
  assert.throws(()=>checkGlobal({...c,monthlyBudget:-1}))
  assert.throws(()=>checkGlobal({...c,monthlyBudget:NaN}))
  assert.deepEqual(checkGlobal({...c,prices:[0,0,0]}).prices,c.prices)
  state.policy('group:A',allow)
  state.db.put('config','global',{...c,monthlyBudget:0})
  assert.equal(await f.receive(event()),'budget')
  state.db.put('config','global',{...c,model:'gpt-new',prices:[0,0,0]})
  assert.equal(await f.receive(event('2')),'unpriced')
  assert.equal(f.calls.length,0)
})
test('atomic holds prevent two groups spending the same remaining cash',()=>{
  const {state}=fixture()
  const cost=estimate(state.config(),body)
  state.db.put('config','global',{...state.config(),monthlyBudget:cost/1e9})
  const c=state.config()
  const a=state.reserve('group:A',false,c,allow,day,body)
  assert.equal(a,cost)
  assert.equal(state.reserve('group:B',false,c,allow,day,body),'budget')
  state.bill(day,c,{input_tokens:0,output_tokens:0},true,a)
  assert.equal(state.budget(day).month.remaining,cost/1e9)
  assert.equal(state.reserve('group:B',false,c,allow,day,body),cost)
})
test('month limit persists across new days and resets only in the next month',()=>{
  const {state}=fixture(),c=state.config()
  state.db.put('usage','2026-12-01',{usd:99.9999})
  assert.equal(state.reserve('c2c:U',false,c,allow,day,body),'budget')
  assert.deepEqual(state.budget(day).day,{spent:0,held:0})
  assert.equal(state.budget(day).month.remaining,0.0001)
  assert.ok(state.reserve('c2c:U',false,c,allow,'2027-01-01',body)>0)
})
test('old daily controls and counters cannot stop a group with monthly credit',async()=>{
  const f=fixture(),{state}=f,s='group:A',day=dayKey(f.now())
  state.policy(s,{...allow,probability:100,cooldown:10})
  state.db.put('config','global',{...state.config(),limit:0,dailyBudget:0})
  state.db.put('rooms',s,{...state.room(s),limit:0,joinLimit:0})
  state.db.put('usage',day,{...state.usage(day),calls:210,chatCalls:201,usd:4.25,
    scopes:{[s]:{calls:160,chatCalls:151,joins:90}}})
  for(const key of ['dailyBudget','limit'])assert.equal(Object.hasOwn(state.config(),key),false)
  for(const key of ['limit','joinLimit'])assert.equal(Object.hasOwn(state.room(s),key),false)
  assert.equal(await f.receive(event('join','今天一起出去玩吗','A','U',false)),'sent')
  assert.equal(await f.receive(event('direct','你好')),'sent')
  const u=state.usage(day)
  assert.equal(u.calls,212)
  assert.equal(u.chatCalls,203)
  assert.equal(u.scopes[s].joins,91)
  assert.ok(state.budget(day).day.spent>4.25)
  assert.ok(state.budget(day).month.remaining<95.75)
})
test('chat and drawing compete for monthly funds including unresolved reservations across days',()=>{
  const {state}=fixture(),c=state.config()
  state.db.put('usage','2026-12-23',{usd:99.7})
  const held=state.reserve('group:A',false,c,allow,'2026-12-24',null,'drawing')
  assert.equal(held,300000000)
  assert.equal(state.budget(day).month.remaining,0)
  assert.equal(state.reserve('group:B',false,c,allow,day,body),'budget')
  state.bill('2026-12-24',c,null,false,held,true,'drawing')
  assert.equal(state.budget(day).month.remaining,0.3)
  const chat=state.reserve('group:B',false,c,allow,day,body)
  assert.ok(chat>0)
  assert.equal(state.reserve('group:A',false,c,allow,day,null,'drawing'),'budget')
})
test('cached reads, cache writes and outputs use the quoted rates',()=>{
  const {state}=fixture(),u=state.usage(day)
  settle(u,state.config(),{input_tokens:1266,output_tokens:78,input_tokens_details:{cached_tokens:1099,cache_write_tokens:164}},true,1000000)
  assert.equal(u.writes,164)
  assert.equal(u.spentNano,1305900)
  assert.equal(u.heldNano,0)
})
test('unknown timeout retained, HTTP 429 released, same ledger after app switch',()=>{
  const dir=mkdtempSync(join(tmpdir(),'ffbudget-')),path=join(dir,'billing.sqlite')
  let db=openStore(':memory:',path)
  try{
    const a=createState(db,{}),c=a.config()
    const held=a.reserve('group:A',false,c,allow,day,body)
    a.bill(day,c,null,false,held)
    db.close()
    db=openStore(':memory:',path)
    const b=createState(db,{})
    assert.equal(b.budget(day).day.held,held/1e9)
    const more=b.reserve('group:B',false,c,allow,day,body)
    b.bill(day,c,null,false,more,true)
    assert.equal(b.usage(day).unknown,1)
    assert.equal(b.budget(day).day.held,held/1e9)
  }finally{db.close();rmSync(dir,{recursive:true,force:true})}
})
test('background noise and other people’s threads cost zero even at 100 percent',async()=>{
  const f=fixture()
  f.state.policy('group:A',{...allow,probability:100,cooldown:0})
  for(const s of ['收到','哈哈哈','我知道了','https://example.org/a','<@abc> 明天见','123456789','没问题']){
    assert.equal(await f.receive(event(s,s,'A','U',false)),'quiet')
  }
  assert.equal(f.calls.length,0)
})
test('memory retrieval selects an older relevant fact and bounds history',()=>{
  const {state}=fixture(),mem=state.memory('group:A')
  mem.people=[{uid:'U',facts:['喜欢柠檬挞','苹果','键盘','打球','画画','卡片']}]
  mem.history=Array.from({length:15},(_,i)=>({uid:'U',text:'日'.repeat(300)+i}))
  const x=context({text:'柠檬挞呢',uid:'U',group:true},mem,'direct',[],false)
  assert.equal(x.speaker.facts.length,4)
  assert.ok(x.speaker.facts.includes('喜欢柠檬挞'))
  assert.ok(x.history.reduce((s,x)=>s+x.text.length,0)<=850)
})

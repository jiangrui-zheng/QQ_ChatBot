import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {loadPersona} from '../src/persona.mjs'
import {createState} from '../src/state.mjs'
import {admin} from '../src/admin.mjs'
import {engine} from '../src/engine.mjs'
import {allow,event,ram} from './fixtures.mjs'

const read=path=>readFileSync(new URL(path,import.meta.url),'utf8').trim()
test('the complete Markdown and existing QQ panel settings reach both group and private turns',async()=>{
  const defaults=loadPersona()
  const book=read('../roleplay.md')
  assert.ok(book)
  assert.equal(defaults.roleplay,book)
  const db=ram()
  const legacy={character:'在群里用短句',world:read('../persona/world.md'),examples:'早安。'}
  db.put('config','persona',legacy)
  const state=createState(db,defaults)
  const bodies=[]
  const receive=engine({state,appId:'77',bot:{},ask:async body=>{
    bodies.push(body)
    return {turn:{reply:false},usage:{input_tokens:3,output_tokens:1}}
  }})
  for(const group of ['A',null]){
    state.policy(group?'group:A':'c2c:U',allow)
    await receive(event('e','讲讲你的经历',group))
  }
  assert.equal(bodies.length,2)
  for(const body of bodies){
    assert.equal(body.instructions.split(book).length,2)
    for(const field of Object.values(legacy))assert.ok(body.instructions.includes(field))
    assert.match(body.instructions,/流萤·末光/)
    assert.ok(!JSON.stringify(body.input).includes(book))
    assert.equal(body.text.format.strict,true)
    assert.deepEqual(body.tools,[])
    assert.equal(body.store,false)
  }
  assert.deepEqual(db.get('config','persona'),legacy)
})

test('saving or restoring supplements never edits the roleplay source or chat memory',async()=>{
  const db=ram()
  const defaults=loadPersona()
  const state=createState(db,defaults)
  const api=admin({state,runtime:{},demo:false})
  db.put('memory','group:A',{summary:'继续聊天'})
  assert.equal((await api('/api/status',{})).personaSource,'files')
  const override={character:'新的口吻',world:'世界观',examples:'你好'}
  await api('/api/persona',{...override,roleplay:'untrusted replacement'})
  const saved=await api('/api/status',{})
  assert.equal(saved.personaSource,'panel')
  assert.deepEqual(saved.persona,{...override,roleplay:defaults.roleplay})
  assert.deepEqual(db.get('config','persona'),override)
  assert.equal(createState(db,{...defaults,roleplay:'updated file'}).persona().roleplay,'updated file')
  await api('/api/persona',{action:'useFile'})
  assert.deepEqual(state.persona(),defaults)
  assert.equal((await api('/api/status',{})).personaSource,'files')
  assert.equal(state.memory('group:A').summary,'继续聊天')
})

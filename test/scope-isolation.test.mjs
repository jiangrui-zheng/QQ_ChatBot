import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {setImmediate as flush} from 'node:timers/promises'
import {admin} from '../src/admin.mjs'
import {blank} from '../src/state.mjs'
import {openStore} from '../src/storage.mjs'
import {allow,event,fixture} from './fixtures.mjs'

// Reuse the same sender, message ID, quoted index and even a group/DM target ID.
const rooms=[
  {scope:'group:U',group:'U',tag:'绯灯甲'},
  {scope:'group:B',group:'B',tag:'青岚乙'},
  {scope:'c2c:U',group:null,tag:'紫榆丙'}
]
function onlyHere(value,room){
  const text=JSON.stringify(value)
  for(const other of rooms)assert.equal(text.includes(other.tag),other===room,room.scope+' / '+other.scope)
}

test('parallel group and private turns isolate members, quotes and summaries across SQLite reopen and admin edits',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'firefly-scope-'))
  const path=join(dir,'test.sqlite')
  let db
  t.after(()=>{db?.close();rmSync(dir,{recursive:true,force:true})})
  db=openStore(path)
  const calls=new Map()
  const f=fixture({ask:body=>{
    const input=JSON.parse(body.input[0].content[0].text)
    const gate=Promise.withResolvers()
    calls.set(input.text,{body,input,gate})
    return gate.promise
  }},db)
  const pending=rooms.map(({scope,group,tag})=>{
    f.state.policy(scope,allow)
    const mem=blank()
    mem.people.push({uid:'U',name:tag+'群名片',nick:tag+'昵称',facts:[tag+'爱好']})
    mem.summary=tag+'旧摘要'
    if(group)mem.jokes.push(tag+'旧梗')
    // Force a summary update in every room during the concurrent turns.
    mem.history=Array.from({length:16},(_,i)=>({
      uid:'U',name:tag+'群名片',id:'old'+i,idx:'idx'+i,text:tag+'发言'+i,at:f.now()-20+i
    }))
    db.put('memory',scope,mem)
    return f.receive({...event('same',tag+'，还记得这句话吗？',group),refMsgIdx:'idx15'})
  })
  await flush()
  assert.equal(calls.size,rooms.length)
  for(const [i,room] of [...rooms.entries()].reverse()){
    const {group,tag}=room
    const {body,input,gate}=calls.get(tag+'，还记得这句话吗？')
    onlyHere(body,room)
    assert.deepEqual(input.speaker,{name:tag+'昵称',facts:[tag+'爱好']})
    assert.equal(input.summary,tag+'旧摘要')
    assert.deepEqual(input.groupJokes,group?[tag+'旧梗']:[])
    assert.equal(input.quote,tag+'发言15')
    assert.equal(input.quoteSpeaker.name,tag+'群名片')
    assert.ok(input.history.some(x=>x.text===tag+'发言14'))
    assert.equal(input.compact,true)
    assert.equal(body.store,false)
    assert.deepEqual(body.tools,[])
    assert.ok(!body.previous_response_id && !body.conversation)
    gate.resolve({turn:{reply:true,parts:[tag+'回复'],nickname:tag+'新称呼',fact:tag+'新爱好',
      summary:tag+'新摘要',groupJoke:tag+'新梗'},usage:{input_tokens:10,output_tokens:5}})
    assert.equal(await pending[i],'sent')
    assert.deepEqual(f.sent.at(-1),[{scope:group?'group':'c2c',targetId:group||'U',msgId:'same'},tag+'回复'])
  }
  assert.equal(f.sent.length,rooms.length)
  db.close()
  db=undefined
  db=openStore(path)
  const {state}=fixture({},db)
  const api=admin({state,runtime:{}})
  const snapshots=rooms.map(({scope})=>state.memory(scope))
  for(const [i,room] of rooms.entries()){
    const {tag,scope,group}=room
    const mem=snapshots[i]
    onlyHere(mem,room)
    onlyHere(await api('/api/memory',{scope}),room)
    assert.equal(mem.summary,tag+'新摘要')
    assert.equal(mem.people[0].nick,tag+'新称呼')
    assert.deepEqual(mem.people[0].facts,[tag+'爱好',tag+'新爱好'])
    assert.deepEqual(mem.jokes,group?[tag+'旧梗',tag+'新梗']:[])
    assert.equal(mem.history.at(-1).text,tag+'回复')
  }
  const scope=rooms[0].scope
  await api('/api/memory',{scope,action:'person',uid:'U',name:'甲',nick:'改名',facts:[]})
  assert.equal(state.memory(scope).people[0].nick,'改名')
  await api('/api/memory',{scope,action:'clear'})
  assert.deepEqual(state.memory(scope).people,[])
  for(const i of [1,2])assert.deepEqual(state.memory(rooms[i].scope),snapshots[i])
})

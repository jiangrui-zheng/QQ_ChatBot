import test from 'node:test'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import {avatarCommands,avatarTypes} from '../src/avatar-catalog.mjs'
import {avatarRequest} from '../src/avatar-meme.mjs'
import {normalize} from '../src/chat.mjs'
import {maxBytes} from '../src/media.mjs'
import {allow,event,fixture} from './fixtures.mjs'

const peer={scope:'single',member_openid:'V',nickname:'蓝莓'}
const ordinary=(id,content,mentions=[peer])=>({...event(id,content,'A','U',false),mentions})
const sample=background=>sharp({create:{width:72,height:72,channels:3,background}}).png().toBuffer()
function setup(){
  const reads=[],avatars={U:sample('#11df17'),V:sample('#1722dd')}
  const f=fixture({readAvatar:async({uid})=>{reads.push(uid);return avatars[uid]}})
  f.state.policy('group:A',{...allow,names:false,followup:false,probability:0,stickers:0})
  return {...f,reads}
}

test('each avatar command and alias targets a real peer on either side without a bot mention',()=>{
  const covered=new Set()
  for(const [name,effect] of avatarCommands){
    covered.add(effect)
    for(const text of ['<@!V> '+name,name+' <@V>','@蓝莓 '+name,name+' @蓝莓']){
      const raw=ordinary('test',text)
      const m=normalize(raw,'77','SELF')
      assert.equal(m.at,false,text)
      assert.deepEqual(avatarRequest(m,raw,'77','SELF'),{meme:effect,peer:{uid:'V'},mentioned:true},text)
    }
  }
  assert.deepEqual(covered,new Set([...avatarTypes.keys(),'random']))
  for(const key of ['猛撅','速撅'])assert.equal(avatarCommands.get(key),'rush')
  assert.equal(avatarCommands.get('大撅'),'giant')
})

test('all strength levels use the same three poses and two avatars, with faster frame delays',async()=>{
  const f=setup()
  const regular=[95,199], upper=[191,59]
  const cases=[
    ['小撅',100,regular,upper],
    ['撅',60,regular,upper],
    ['猛撅',50,regular,upper],
    ['大撅',40,regular,upper],
    ['狠撅',30,regular,upper],
    ['反撅',60,upper,regular],
    ['后撅',60,[225,199],[129,59]],
    ['贴贴',null,[221,151],[67,151]],
    ['抱抱',null,[215,117],[73,117]],
    ['举高高',null,[144,91],[144,177]]
  ]
  let baseline
  for(const [i,[name,delay,recipient,sender]] of cases.entries()){
    const text=i%2?'@蓝莓 '+name:name+' <@V>'
    const id='gif'+i
    assert.equal(avatarTypes.get(avatarCommands.get(name)),'pair',name)
    assert.equal(await f.receive(ordinary(id,text)),'sent',name)
    assert.deepEqual(f.reads.splice(0),['V','U'],name)
    const [target,gif]=f.sent[i]
    assert.deepEqual(target,{scope:'group',targetId:'A',msgId:id})
    assert.ok(Buffer.isBuffer(gif) && gif.length<=maxBytes,name)
    const meta=await sharp(gif,{animated:true}).metadata()
    assert.equal(meta.format,'gif',name)
    assert.equal(meta.loop,0,name)
    if(delay){
      assert.deepEqual([meta.width,meta.pageHeight,meta.pages],[320,256,3],name)
      assert.deepEqual(meta.delay,Array(3).fill(delay),name)
    }else{
      assert.equal(meta.pages,10,name)
      assert.ok(meta.delay.every(ms=>ms>=20),name)
    }
    const frames=await sharp(gif,{animated:true}).removeAlpha().raw().toBuffer()
    const size=meta.width*meta.pageHeight*3
    assert.ok(!frames.subarray(0,size).equals(frames.subarray(size,2*size)),name)
    if(delay){
      // Both changes of pose and the seam back to the first drawing must move.
      assert.ok(!frames.subarray(size,2*size).equals(frames.subarray(2*size)),name)
      assert.ok(!frames.subarray(0,size).equals(frames.subarray(2*size)),name)
    }
    if(delay && recipient===regular){
      baseline??=frames
      assert.ok(frames.equals(baseline),name+' must only change playback rate')
    }
    const rgb=([x,y])=>{
      const offset=(y*meta.width+x)*3
      return frames.subarray(offset,offset+3)
    }
    const [tr,tg,tb]=rgb(recipient),[ar,ag,ab]=rgb(sender)
    assert.ok(tr<60 && tg<80 && tb>185,name+' recipient')
    assert.ok(ar<60 && ag>185 && ab<60,name+' sender')
  }
  assert.equal(f.sent.length,cases.length)
  assert.equal(f.calls.length,0)
  assert.equal(f.state.room('group:A').mentionAt,undefined)
})

test('avatar menu and random selection work in plain messages and do not grant a paid follow-up',async()=>{
  const f=setup()
  assert.equal(await f.receive(ordinary('menu','梗图菜单',[])),'help')
  const text=f.sent[0][1]
  assert.equal(avatarTypes.size,30)
  for(const name of ['大撅','猛撅','抱抱','贴贴','举高高','像素化','随机梗图'])assert.ok(text.includes(name))
  assert.equal(f.reads.length,0)
  assert.equal(await f.receive(ordinary('random','随机梗图 <@V>')),'sent')
  assert.equal(f.reads[0],'V')
  assert.ok(Buffer.isBuffer(f.sent[1][1]))
  assert.equal(await f.receive(ordinary('later','画图 一张卡片',[])),'quiet')
  assert.equal(f.calls.length,0)
})

test('casual conversation and unverifiable targets never fetch portraits',async()=>{
  const f=setup()
  for(const msg of [
    ordinary('typed','@蓝莓 猛撅',[]),
    ordinary('forged','大撅 <@V>',[]),
    ordinary('foreign','<@V> 贴贴',[{...peer,group_openid:'B'}]),
    ordinary('bot','<@V> 抱抱',[{...peer,bot:true}]),
    ordinary('many','<@V> <@W> 速撅',[peer,{...peer,member_openid:'W'}]),
    ordinary('all','举高高 @全体成员',[{scope:'all'}]),
    ordinary('question','<@V> 猛撅和大撅有什么区别？'),
    ordinary('conversation','抱抱我',[]),
    ordinary('chat','贴贴',[]),
    ordinary('text','举高高',[])
  ])assert.equal(await f.receive(msg),'quiet',msg.messageId)
  assert.deepEqual(f.sent,[])
  assert.equal(f.calls.length,0)
  assert.equal(await f.receive(event('direct','<@77> 抱抱我')),'sent')
  assert.equal(f.calls.length,1)
  assert.equal(f.calls[0].text,'抱抱我')
  assert.equal(typeof f.sent[0][1],'string')
  assert.deepEqual(f.reads,[])
})

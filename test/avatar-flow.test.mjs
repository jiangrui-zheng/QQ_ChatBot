import test from 'node:test'
import assert from 'node:assert/strict'
import {setImmediate as flush} from 'node:timers/promises'
import sharp from 'sharp'
import {allow,event,fixture} from './fixtures.mjs'

const self={is_you:true,member_openid:'SELF'}
const peer={scope:'single',member_openid:'V',nickname:'豆豆'}
const avatar=sharp({create:{width:96,height:96,channels:3,background:'#305090'}})
  .composite([{input:{create:{width:48,height:48,channels:3,background:'#f8ad52'}},left:0,top:0}])
  .png().toBuffer()
const options={...allow,probability:0,stickers:0}
const mention=(id,text='<@!SELF> 翻转 <@!V>',others=[peer])=>
  ({...event(id,text),mentions:[self,...others]})
const follow=(id,group='A',user='U')=>
  ({...event(id,'翻转 <@!V>',group,user,false),mentions:[peer]})

function setup(read=()=>avatar){
  const reads=[]
  const f=fixture({readAvatar:async member=>{
    reads.push(member.uid)
    return read(member)
  }})
  for(const scope of ['group:A','group:B'])f.state.policy(scope,options)
  return {...f,reads,images:()=>f.sent.filter(([,data])=>Buffer.isBuffer(data))}
}

test('a verified QQ mention flips one avatar locally and duplicate events do not fetch or send twice',async()=>{
  const f=setup()
  const msg=mention('flip')
  await Promise.all([f.receive(msg),f.receive(msg)])
  await f.receive(msg)
  assert.deepEqual(f.reads,['V'])
  assert.equal(f.calls.length,0)
  const images=f.images()
  assert.equal(images.length,1)
  const [[target,data]]=images
  assert.deepEqual(target,{scope:'group',targetId:'A',msgId:'flip'})
  assert.equal((await sharp(data).metadata()).format,'png')
  assert.notDeepEqual(await sharp(data).raw().toBuffer(),await sharp(await avatar).raw().toBuffer())
})

test('rendered QQ nicknames with verified mention metadata produce a local animated GIF',async()=>{
  const f=setup()
  await f.receive(mention('gif','@AAA小流萤 撅 @豆豆'))
  assert.ok(f.reads.includes('V'))
  assert.ok(f.reads.every(id=>id==='V'||id==='U'))
  assert.equal(f.calls.length,0)
  const images=f.images()
  assert.equal(images.length,1)
  const [[target,data]]=images
  assert.deepEqual(target,{scope:'group',targetId:'A',msgId:'gif'})
  const meta=await sharp(data,{animated:true}).metadata()
  assert.equal(meta.format,'gif')
  assert.equal(meta.pages,3)
  assert.deepEqual(meta.delay,[60,60,60])
  assert.deepEqual(f.reads,['V','U'])
  assert.equal(await f.receive(mention('alias','<@!SELF> 撅人 <@!V>')),'sent')
  assert.equal((await sharp(f.images()[1][1],{animated:true}).metadata()).pages,3)
})

test('verified peer-first commands accept a missing nickname or a decorative suffix in ordinary QQ events',async()=>{
  const f=setup()
  const member={scope:'single',member_openid:'V'}
  for(const [i,[text,meta]] of [
    ['@蓝莓汽水～ 撅',member],
    ['@蓝莓汽水～ 撅',{...member,member_nickname:'蓝莓汽水'}],
    ['@蓝莓汽水～ 撅',{...member,nickname:'蓝莓汽水～'}],
    ['撅 @蓝莓汽水～',member],
    ['<@V> 撅',member]
  ].entries()){
    assert.equal(await f.receive({...follow('plain'+i),content:text,mentions:[meta]}),'sent')
  }
  assert.equal(f.images().length,5)
  for(const [,bytes] of f.images())assert.equal((await sharp(bytes,{animated:true}).metadata()).pages,3)
  for(const [i,mentions] of [[],[peer],[{...member,group_openid:'B'}],[member,{...member,member_openid:'W'}]].entries()){
    assert.equal(await f.receive({...follow('untrusted'+i),content:'@蓝莓汽水～ 撅',mentions}),'quiet')
  }
  assert.deepEqual(f.reads,Array(5).fill(['V','U']).flat())
  assert.equal(f.calls.length,0)
})

test('QQ double mention resolves the actual sender and an empty optional identifier without guessing peers',async()=>{
  const f=setup()
  const cmd='@AAA小流萤 @阿U 翻转'
  assert.equal(await f.receive(mention('mine',cmd,[])),'sent')
  assert.equal(await f.receive(mention('myTag','<@!SELF> <@U> 翻转',[])),'sent')
  assert.equal(await f.receive(mention('card','@AAA小流萤 @豆豆 翻转',[{...peer,member_openid:'',id:'V'}])),'sent')
  assert.equal(await f.receive(mention('named','@AAA小流萤 @豆豆 翻转')),'sent')
  assert.equal(await f.receive(mention('typed','@AAA小流萤 @豆豆 翻转',[])),'reference')
  assert.equal(f.state.logs()[0].code,'未收到群友提及标识')
  assert.equal(await f.receive(mention('multiple','<@SELF> <@U> <@W> 翻转',[])),'reference')
  assert.equal(await f.receive(mention('invalid','<@SELF> <@V> 翻转',[{...peer,member_openid:'bad/V',id:'V'}])),'reference')
  assert.deepEqual(f.reads,['U','U','V','V'])
  assert.equal(f.images().length,4)
  assert.equal(f.calls.length,0)
  assert.doesNotMatch(JSON.stringify(f.state.logs()),/豆豆|阿U|bad\/V/)
})

test('quoted avatars require a direct bot mention and exactly one original message in this group',async()=>{
  const f=setup()
  assert.equal(await f.receive(event('local','今天休息','A','W',false)),'quiet')
  const quoted=(id,ref='idxlocal',group='A',at=true)=>({...event(id,'翻转',group,'U',at),refMsgIdx:ref,
    msgElements:[{content:'假引文',author:{member_openid:'FAKE'}}]})
  assert.equal(await f.receive(quoted('hit')),'sent')
  assert.equal(await f.receive(quoted('other','idxlocal','B')),'reference')
  assert.equal(await f.receive(quoted('miss','unknown')),'reference')
  assert.equal(await f.receive({...quoted('conflict'),mentions:[peer]}),'reference')
  assert.equal(await f.receive(quoted('noat','idxlocal','A',false)),'quiet')
  assert.deepEqual(f.reads,['W'])
  assert.equal(f.images().length,1)
  assert.equal(f.calls.length,0)
  const mem=f.state.memory('group:A')
  mem.history.push({idx:'idxlocal',uid:'X',text:'同序号'},{idx:'bot',bot:true,uid:'V',text:'占位'})
  f.state.db.put('memory','group:A',mem)
  for(const id of ['idxlocal','bot'])assert.equal(await f.receive(quoted('dup'+id,id)),'reference')
  assert.deepEqual(f.reads,['W'])
})

test('both portraits start downloading concurrently and a failed sender avatar allows the mascot',async()=>{
  const gate=Promise.withResolvers()
  const f=setup(({uid})=>uid==='U'?Promise.reject(Error('no sender avatar')):gate.promise)
  const work=f.receive(mention('parallel','<@!SELF> 撅 <@!V>'))
  try{
    await flush()
    assert.deepEqual(f.reads,['V','U'])
  }finally{gate.resolve(avatar)}
  assert.equal(await work,'sent')
  assert.equal(f.images().length,1)
  assert.equal(f.calls.length,0)
})

test('local avatars bypass a pending model drawing in the same room without losing the two delivery records',async()=>{
  const gate=Promise.withResolvers(),started=Promise.withResolvers()
  const f=fixture({readAvatar:()=>avatar,media:{drawing:async()=>{started.resolve();return gate.promise}}})
  f.state.policy('group:A',options)
  const drawing=f.receive(event('slow','画图 星空'))
  await started.promise
  const local=f.receive(follow('fast'))
  let timer
  try{
    const deadline=new Promise(resolve=>{timer=setTimeout(()=>resolve('timed out'),6000)})
    assert.equal(await Promise.race([local,deadline]),'sent')
    assert.deepEqual(f.sent.map(([target])=>target.msgId),['fast'])
  }finally{
    clearTimeout(timer)
    gate.resolve({image:await avatar,usage:{input_tokens:20,output_tokens:500}})
  }
  assert.equal(await drawing,'sent')
  assert.deepEqual(f.state.memory('group:A').history.map(x=>x.text),['[已发送头像梗图]','[AI 生成图片]'])
})

test('ordinary mentions, all-members, ambiguous targets and typed tags never fetch avatars',async()=>{
  const f=setup()
  await f.receive({...follow('ordinary'),content:'<@!V> 早上好，开黑吗'})
  assert.deepEqual(f.sent,[])
  assert.equal(f.calls.length,0)
  for(const msg of [
    mention('all','<@!SELF> 翻转 @全体成员',[{scope:'all'}]),
    mention('many','<@!SELF> 翻转 <@!V> <@!W>',[peer,{scope:'single',member_openid:'W'}]),
    mention('tag','<@!SELF> 翻转 <@!V>',[]),
    mention('typed','@AAA小流萤 撅 @豆豆',[])
  ])await f.receive(msg)
  assert.deepEqual(f.reads,[])
  assert.deepEqual(f.images(),[])
})

test('peer commands need no bot AT in either group with every chat trigger disabled',async()=>{
  const f=setup()
  for(const scope of ['group:A','group:B'])
    f.state.policy(scope,{...options,names:false,followup:false,probability:0,cooldown:86400})
  for(const [i,content] of ['<@V> 翻转','翻转 @豆豆','@豆豆 撅','撅 <@!V>'].entries()){
    const msg={...follow('peer'+i,i%2?'B':'A'),content}
    assert.equal(await f.receive(msg),'sent')
    assert.equal(await f.receive(msg),'duplicate')
    const [target,buffer]=f.images().at(-1)
    assert.equal(target.targetId,i%2?'B':'A')
    assert.equal((await sharp(buffer,{animated:true}).metadata()).format,i<2?'png':'gif')
  }
  assert.deepEqual(f.reads,['V','V','V','U','V','U'])
  assert.equal(await f.receive({...follow('normal'),content:'@豆豆 你怎么把图片翻转的？'}),'quiet')
  assert.equal(await f.receive(event('plain','撅 @豆豆','A','U',false)),'quiet')
  assert.equal(f.images().length,4)
  assert.equal(f.calls.length,0)
  for(const scope of ['group:A','group:B'])assert.equal(f.state.room(scope).mentionAt,undefined)
})

test('peer commands do not extend an existing paid follow-up window',async()=>{
  const f=setup()
  await f.receive(event('start','<@!77> 在吗'))
  f.tick(150000)
  assert.equal(await f.receive(follow('flip')),'sent')
  f.tick(31000)
  assert.equal(await f.receive(event('late','画图 小猫','A','U',false)),'quiet')
  assert.equal(f.calls.length,1)
  assert.equal(f.images().length,1)
})

test('disabled groups and permission revocation during avatar retrieval prevent image delivery',async()=>{
  const gate=Promise.withResolvers()
  const f=setup(()=>gate.promise)
  f.state.policy('group:B',{...options,enabled:false})
  await f.receive({...mention('denied'),groupOpenid:'B'})
  assert.deepEqual(f.reads,[])
  const work=f.receive(mention('inflight'))
  try{
    await flush()
    assert.deepEqual(f.reads,['V'])
    f.state.policy('group:A',{...options,enabled:false})
  }finally{gate.resolve(avatar)}
  await work
  assert.deepEqual(f.images(),[])
  assert.equal(f.calls.length,0)
})

test('full-message groups accept exact commands with a real peer but do not grant paid follow-ups',async()=>{
  const f=setup()
  assert.equal(await f.receive(follow('direct')),'sent')
  assert.deepEqual(f.reads,['V'])
  assert.equal(await f.receive(event('later','画图 小猫','A','U',false)),'quiet')
  assert.equal(f.images().length,1)
  assert.equal(f.calls.length,0)
  assert.deepEqual(f.state.memory('group:A').history.filter(x=>x.bot).map(x=>x.text),['[已发送头像梗图]'])
})

test('conflicting targets cannot pick a member, explicit self works and a missing avatar never uses GPT',async()=>{
  const f=setup()
  for(const msg of [
    mention('mismatch','<@!SELF> 翻转 <@!W>'),
    mention('conflict','翻转 <@V>',[{...peer,id:'V',member_openid:'W'}]),
    {...mention('quoted','翻转'),refMsgIdx:'idxprev'},
    mention('other','<@!SELF> 翻转 <@!V>',[{...peer,group_openid:'B'}]),
    mention('both','翻转我的头像 <@!V>'),
    mention('denied','翻转 <@!V>',[{...peer,bot:true}])
  ])assert.equal(await f.receive(msg),'reference')
  assert.deepEqual(f.reads,[])
  assert.equal(await f.receive(event('own','翻转我的头像')),'sent')
  assert.deepEqual(f.reads,['U'])
  const bad=setup(()=>{throw new Error('simulated error')})
  assert.equal(await bad.receive(mention('bad')),'reference')
  assert.equal(bad.calls.length,0)
  assert.equal(bad.images().length,0)
  assert.deepEqual(bad.state.memory('group:A').history,[])
})

test('QQ group AT events may omit the bot mention and have a peer named 群',async()=>{
  const f=setup()
  const msg={...event('sdk','帮我把 <@V> 的头像翻转一下'),mentions:[{scope:'single',member_openid:'V',username:'群'}]}
  assert.equal(await f.receive(msg,'SELF'),'sent')
  assert.deepEqual(f.reads,['V'])
  assert.equal(f.calls.length,0)
})

test('avatar downloads use QQ application IDs only and enforce the attachment limits',async()=>{
  const {readAvatar,readImage,maxBytes}=await import('../src/media.mjs')
  const calls=[]
  const http=async(url,opts)=>{
    assert.equal(opts.credentials,'omit')
    assert.equal(opts.redirect,'error')
    calls.push(url)
    return new Response(await avatar)
  }
  assert.deepEqual(await readAvatar('77',{uid:'X_Y',avatar:'https://invalid.example/abc'},http),await avatar)
  for(const bad of ['X/Y','X?Y','..','X\n','http://invalid.example/abc','']){
    await assert.rejects(readAvatar('77',{uid:bad},http))
  }
  await assert.rejects(readImage(calls[0],http))
  assert.deepEqual(calls,['https://q.qlogo.cn/qqapp/77/X_Y/640'])
  await assert.rejects(readAvatar('77',{uid:'X'},async()=>new Response('not an image')))
  await assert.rejects(readAvatar('77',{uid:'X'},async()=>new Response(null,{headers:{'content-length':String(maxBytes+1)}})))
})

test('image fallback uses only an attachment given with the meme command',async()=>{
  const f=fixture({readImage:async()=> 'data:image/png;base64,'+(await avatar).toString('base64')})
  f.state.policy('group:A',options)
  assert.equal(await f.receive({...event('fallback','头像翻转'),attachments:[{content_type:'image/png',url:'https://gchat.qpic.cn/user/file'}]}),'sent')
  assert.ok(Buffer.isBuffer(f.sent[0][1]))
  assert.equal(f.calls.length,0)
})

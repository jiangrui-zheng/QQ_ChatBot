import {createState, defaults} from '../src/state.mjs'
import {engine} from '../src/engine.mjs'
import {cleanTurn} from '../src/chat.mjs'

export function ram() {
  const map=new Map(), copy=x=>x===undefined?undefined:JSON.parse(JSON.stringify(x))
  return { get:(k,i)=>copy(map.get(k+':'+i)), put:(k,i,v)=>map.set(k+':'+i,copy(v)),
    list:k=>[...map].filter(([p])=>p.startsWith(k+':')).map(([p,v])=>[p.slice(k.length+1),copy(v)]),
    del:(k,i)=>map.delete(k+':'+i),atomic:fn=>fn() }
}

export function event(id='1',text='你好',group='A',user='U',at=true) {
  return {kind:group?'group':'c2c', groupOpenid:group, author:{id:user,name:'阿'+user},
    rawEventType:!group?'C2C_MESSAGE_CREATE':at?'GROUP_AT_MESSAGE_CREATE':'GROUP_MESSAGE_CREATE',
    messageId:id, msgIdx:'idx'+id,content:text}
}
export const allow = {...defaults,enabled:true,delay:false}
export function fixture(extra={},db=ram()) {
  const state=createState(db,{character:'流萤',world:'格拉默',examples:'你好'})
  const calls=[],sent=[],bot={
    async sendText(target,part){sent.push([target,part]);return {id:'reply'+sent.length}},
    async sendImage(target,file){sent.push([target,file.buffer])}
  }
  let time=1768219200000
  const ask=async b=>{
    const input=JSON.parse(b.input[0].content[0].text)
    calls.push(input)
    return {turn:cleanTurn({reply:true,parts:['我在。'],nickname:'小宇',fact:'喜欢布丁',groupJoke:'鸽子会开会',
      summary:input.compact?'这周一起看星星':'',mood:'开心'}),
      usage:{input_tokens:90,output_tokens:10,input_tokens_details:{cached_tokens:30}}}
  }
  const receive=engine({state,appId:'77',bot,ask,now:()=>time,random:()=>0.01,...extra})
  return {state,calls,receive,sent,tick:ms=>{time+=ms},now:()=>time}
}

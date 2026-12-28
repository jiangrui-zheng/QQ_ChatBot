import { checkGlobal, checkPersona, validScope, requireField, dayKey } from './state.mjs'
import { clip, PRICE } from './chat.mjs'
import { imageType, maxBytes } from './media.mjs'
import { randomUUID } from 'node:crypto'

export function admin({state,runtime,demo,avatarId=randomUUID}) {
  const {db,log}=state
  function meter(){
    const today=dayKey(Date.now())
    const days=db.list('usage').slice(0,30).map(([,row])=>row)
    return {runtime,config:state.config(),usage:state.usage(today),days,budget:state.budget(today)}
  }
  function snapshot(){
    return {...meter(),prices:PRICE,persona:state.persona(),
      personaSource:db.get('config','persona')?'panel':'files',
      groupAccess:state.invites.mode,
      rooms:db.list('rooms').map(([id])=>({id,...state.room(id)})).sort((a,b)=>(b.lastSeen??0)-(a.lastSeen??0)),
      stickers:db.list('stickers').map(([id,v])=>({id,...v})),
      logs:state.logs()}
  }
  return async function action(path,input) {
    const s=input.scope
    switch(path) {
      case '/api/status':return snapshot()
      case '/api/meter':return {...meter(),activity:db.list('rooms').map(([id,{lastSeen,normalAt,mentionAt}])=>
        ({id,lastSeen,normalAt,mentionAt}))}
      case '/api/config':{
        const c=checkGlobal(input)
        db.put('config','global',c)
        log('已更新模型与预算')
        break
      }
      case '/api/persona':
        if(input.action==='useFile'){
          db.del('config','persona')
          log('已恢复默认补充设定')
        }else{
          db.put('config','persona',checkPersona(input))
          log('已更新角色补充设定')
        }
        break
      case '/api/policy':
        state.policy(s,input)
        break
      case '/api/memory':{
        requireField(validScope(s) && state.room(s))
        if(input.action)state.editMemory(s,input)
        const {people,summary,jokes,history}=state.memory(s)
        return {people,summary,jokes,history:history.map(({name,text,bot,at})=>({name:bot?'流萤':name,text,at}))}
      }
      case '/api/sticker':{
        const mood=clip(input.mood,20)
        if(input.action==='delete') {
          requireField(typeof input.id==='string' && db.get('stickers',input.id))
          db.atomic(()=>{db.del('stickers',input.id);db.del('images',input.id)})
        } else if(input.action==='edit') {
          const old=typeof input.id==='string' && db.get('stickers',input.id)
          requireField(old && mood)
          db.put('stickers',input.id,{...old,mood})
        } else {
          requireField(mood && db.list('stickers').length<80 && typeof input.image==='string'
            && input.image.length<=4*maxBytes/3 && /^[a-zA-Z0-9+/]+=*$/.test(input.image))
          const bytes=Buffer.from(input.image,'base64'), mime=imageType(bytes)
          requireField(mime)
          const id=avatarId()
          db.atomic(()=>{
            db.put('images',id,bytes.toString('base64'))
            db.put('stickers',id,{mood,mime,size:bytes.length})
          })
        }
        log('已更新表情库')
        break
      }
      case '/api/image':{
        const item=typeof input.id==='string' && db.get('stickers',input.id)
        requireField(item)
        return {src:'data:'+item.mime+';base64,'+db.get('images',input.id)}
      }
      case '/api/demo':
        requireField(runtime.demo && typeof demo==='function' && clip(input.text,400))
        return await demo(clip(input.text,400))
      default:throw new RangeError('unsupported action')
    }
    return {ok:true}
  }
}

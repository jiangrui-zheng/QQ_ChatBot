
import {parseEnv} from 'node:util'
import {readFileSync,mkdirSync} from 'node:fs'
import {join} from 'node:path'
import {openStore} from '../src/storage.mjs'
import {createState,dayKey,defaults} from '../src/state.mjs'
import {engine} from '../src/engine.mjs'
import {loadPersona} from '../src/persona.mjs'
import {complete,DEFAULT_MODEL} from '../src/chat.mjs'
import {randomUUID} from 'node:crypto'

// Explicit, paid smoke test. Only synthetic chat is sent. Never fall back to another client's auth.
process.umask(0o077)
const env=process.env.DATA_DIR==='/data'?process.env:parseEnv(readFileSync('.env','utf8'))
if(!env.OPENAI_API_KEY)throw Error('项目未配置 OPENAI_API_KEY')
const dir=env.DATA_DIR||'./data'
mkdirSync(dir,{recursive:true,mode:0o700})
const db=openStore(':memory:',join(dir,'billing.sqlite'))
const persona=loadPersona()
if(env.QQ_APP_ID && /^[A-Za-z0-9_-]{1,128}$/.test(env.QQ_APP_ID)){
  const live=openStore(join(dir,'qq-'+env.QQ_APP_ID+'.sqlite'))
  const configured=live.get('config','global')
  const saved=live.get('config','persona')
  if(saved)db.put('config','persona',saved)
  live.close()
  if(configured)db.put('config','global',configured)
}
const state=createState(db,persona,{model:env.OPENAI_MODEL||DEFAULT_MODEL,
  monthlyBudget:Number(env.MONTHLY_BUDGET_USD||100)})
state.policy('group:PROBE',{...defaults,enabled:true,delay:false,stickers:0})
let resultUsage
const receive=engine({state,appId:'probe',bot:{async sendText(t,p){
  if(t.targetId!=='PROBE')throw Error('wrong target')
  console.info('流萤',p.includes(env.OPENAI_API_KEY)?'已隐藏':p)
  return {id:randomUUID()}
}},ask:async body=>{
  try{
    const result=await complete(body,env.OPENAI_API_KEY)
    resultUsage=result.usage
    return result
  } catch(e){
    console.error('OpenAI 请求未完成',e.status??e.cause?.code??e.name)
    throw e
  }
}})
try{
  for(const content of ['叫我小鹿就好。说真的，我最喜欢的甜点是柠檬挞。','我刚把最后一块橡木蛋糕卷分给你了，你记得该给我留什么吗？']){
    const outcome=await receive({kind:'group',rawEventType:'GROUP_AT_MESSAGE_CREATE',groupOpenid:'PROBE',
      author:{id:'mock',name:'模拟群友'},messageId:randomUUID(),content})
    if(outcome!=='sent'){
      console.error('联调未通过',outcome)
      process.exitCode=1
      break
    }
    console.info('usage',JSON.stringify(resultUsage))
  }
  console.info('预算',JSON.stringify(state.budget(dayKey(Date.now()))))
}finally{db.close()}

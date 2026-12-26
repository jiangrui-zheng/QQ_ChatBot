import {mkdirSync,readFileSync} from 'node:fs'
import {join} from 'node:path'
import {openStore} from './storage.mjs'
import {DEFAULT_MODEL,validId} from './chat.mjs'
import {createState,checkPersona} from './state.mjs'
import {webServer} from './http.mjs'
import {admin} from './admin.mjs'
import {offline,online} from './runtime.mjs'

process.umask(0o077)
const env=process.env
const demo=env.FIREFLY_DEMO==='1'
const data=env.DATA_DIR||'./data'
if(!demo && (!validId(env.QQ_APP_ID) || !env.QQ_APP_SECRET || !env.OPENAI_API_KEY)){
  console.error('缺少 QQ 机器人凭据或 OPENAI_API_KEY。详见 README。')
  process.exit(1)
}
const defaults=Object.fromEntries(['character','examples','world'].map(name=>[name,
  readFileSync(new URL('../persona/'+name+'.md',import.meta.url),'utf8')]))
mkdirSync(data,{recursive:true,mode:0o700})
const db=openStore(join(data,demo?'demo.sqlite':'qq-'+env.QQ_APP_ID+'.sqlite'),demo?undefined:join(data,'billing.sqlite'))
const instance=demo?'demo':'qq-'+env.QQ_APP_ID
const previous=db.get('meta','instance')
if(previous && previous!==instance)throw Error('数据库与当前机器人不匹配')
db.put('meta','instance',instance)
const state=createState(db,checkPersona(defaults),{model:env.OPENAI_MODEL||DEFAULT_MODEL,
  groupAccess:demo?'manual':(env.QQ_GROUP_ACCESS??'owner'),
  owner:!demo?env.QQ_OWNER_OPENID:'',monthlyBudget:Number(env.MONTHLY_BUDGET_USD||100)})
const runtime={demo,connection:'初始化',started:new Date().toISOString()}
const act=admin({state,runtime,demo:demo?offline(state,runtime):undefined})
const controller=new AbortController()
const server=webServer({action:act,token:env.ADMIN_TOKEN,healthy:()=>{
  try {db.get('config','global');return !controller.signal.aborted} catch{return false}
}})
server.on('error',e=>{console.error('面板监听失败',e.code);process.exit(1)})
server.listen(Number(env.PORT||8080),env.BIND_ADDRESS||'127.0.0.1',()=>console.info('流萤管理服务已就绪，端口',server.address().port))
let gateway
if(!demo){
  const SDK=await import('@tencent-connect/qqbot-nodejs')
  gateway=online({state,runtime,env,controller,SDK}).catch(()=>{
    console.error('QQ 运行异常，退出并等待容器重启')
    process.exit(1)
  })
}
async function stop(){
  if(controller.signal.aborted)return
  controller.abort()
  const deadline=setTimeout(()=>process.exit(1),285000)
  if(runtime.pending)state.log('正在等待已受理的消息发送完毕')
  await Promise.all([gateway,new Promise(resolve=>server.close(resolve))])
  clearTimeout(deadline)
  db.close()
  process.exit(0)
}
process.on('SIGINT',stop)
process.on('SIGTERM',stop)

import {readFileSync} from 'node:fs'
import {parseEnv} from 'node:util'
import {join} from 'node:path'
import {openStore} from '../src/storage.mjs'
import {createState,dayKey,defaults} from '../src/state.mjs'
import {runDrawing,mediaServices} from '../src/media-actions.mjs'

// Paid integration check. Uses synthetic content only; no QQ traffic.
process.umask(0o077)
const env=process.env.DATA_DIR==='/data'?process.env:parseEnv(readFileSync('.env','utf8'))
if(!env.OPENAI_API_KEY||!env.QQ_APP_ID)throw Error('请先配置项目 Key 和机器人')
const dir=env.DATA_DIR||'./data'
const live=openStore(join(dir,'qq-'+env.QQ_APP_ID+'.sqlite'))
const configured=live.get('config','global')
live.close()
const db=openStore(':memory:',join(dir,'billing.sqlite'))
if(configured)db.put('config','global',configured)
const state=createState(db,{},{monthlyBudget:Number(env.MONTHLY_BUDGET_USD||100)})
const scope='group:MEDIA_PROBE'
const r=state.policy(scope,{...defaults,enabled:true,delay:false})
const media=mediaServices(env.OPENAI_API_KEY)
const options={state,scope,r,now:Date.now,allowed:()=>true,media}
try{
  const drawn=await runDrawing(options,'星空下的青色萤火虫与湖面倒影，远处有一座小木屋，没有人物和文字。')
  if(drawn.image)console.log('生成 JPEG 字节数',drawn.image.length)
  else{
    console.error('未通过',drawn.error,state.logs()[0]?.code)
    process.exitCode=1
  }
  const today=dayKey(Date.now())
  console.log('今日生图用量',state.usage(today).media?.drawing,'本月预算',state.budget(today).month)
}finally{db.close()}

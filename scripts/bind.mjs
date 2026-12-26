import { startQrConnect } from '@tencent-connect/qqbot-connector'
import { randomBytes } from 'node:crypto'
import { closeSync, constants, existsSync, fstatSync, fsyncSync, linkSync, lstatSync,
  mkdtempSync, openSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const identifier = /^[A-Za-z0-9_-]{1,128}$/
function qqFields(user) {
  const id = String(user?.appId ?? '')
  const owner = user?.userOpenid ?? ''
  const secret = user?.appSecret
  if (!identifier.test(id) || typeof owner !== 'string' || (owner && !identifier.test(owner)) ||
      typeof secret !== 'string' || !/^[A-Za-z0-9._+/=-]{1,256}$/.test(secret))
    throw new Error('invalid QQ credentials')
  return 'QQ_APP_ID=' + id + '\nQQ_APP_SECRET=' + secret + '\nQQ_OWNER_OPENID=' + owner + '\n'
}

function readConfig(path) {
  const stat = lstatSync(path, {throwIfNoEntry:false})
  if (!stat) return {text:''}
  if (!stat.isFile() || stat.nlink !== 1 || stat.size > 1024*1024)
    throw new Error('unsafe configuration target')
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW)
  try {
    const opened = fstatSync(fd)
    if (opened.dev !== stat.dev || opened.ino !== stat.ino) throw new Error('configuration changed')
    return {stat, text:readFileSync(fd,'utf8')}
  } finally {closeSync(fd)}
}

// In the container only the temporary /bind directory is writable. The
// deployment script merges this fragment into the host configuration.
export function saveBinding(user, directory, fragment = false) {
  const fields = qqFields(user)
  if (fragment) {
    writeFileSync(join(directory,'qq.env'), fields, {mode:0o600, flag:'wx'})
    return
  }
  const target = join(directory,'.env')
  const {stat,text} = readConfig(target)
  const rows = text.replace(/^\uFEFF/,'').split(/\r?\n/)
    .filter(line=>!/^\s*(?:export\s+)?QQ_(?:APP_ID|APP_SECRET|OWNER_OPENID)\s*=/.test(line))
  if (rows.at(-1) === '') rows.pop()
  if (!rows.some(line=>/^\s*(?:export\s+)?ADMIN_TOKEN\s*=\s*[^#\s]/.test(line))) {
    const keyLine='ADMIN_TOKEN='+randomBytes(32).toString('hex')
    const index = rows.findIndex(line=>/^\s*(?:export\s+)?ADMIN_TOKEN\s*=/.test(line))
    if (index===-1) rows.push(keyLine)
    else rows[index]=keyLine
  }
  if (!rows.some(line=>/^\s*(?:export\s+)?OPENAI_API_KEY\s*=/.test(line))) rows.push('OPENAI_API_KEY=')
  const temp = mkdtempSync(join(directory,'.bind.'))
  try {
    const staged = join(temp,'config')
    const fd = openSync(staged,'wx',0o600)
    try {
      writeFileSync(fd,rows.join('\n')+'\n'+fields)
      fsyncSync(fd)
    } finally {closeSync(fd)}
    if (!stat) {
      linkSync(staged,target) // do not overwrite a concurrently created file
    } else {
      const current = lstatSync(target)
      if (stat.dev !== current.dev || stat.ino !== current.ino || stat.ctimeMs !== current.ctimeMs)
        throw new Error('configuration changed')
      renameSync(staged,target)
    }
  } finally {rmSync(temp,{recursive:true,force:true})}
}

export async function bind({connect=startQrConnect,directory=root,fragment=false}={}) {
  const controller = new AbortController()
  const timer = setTimeout(()=>controller.abort(),240000)
  try {
    const user = await new Promise((resolve,reject)=>{
      controller.signal.addEventListener('abort',()=>reject(new Error('expired')),{once:true})
      connect({
        onSuccess:items=>items?.length===1?resolve(items[0]):reject(new Error('expected one bot')),
        onFailure:reject,
        onQrDisplayed:()=>console.error('请用手机 QQ 扫码，确认绑定一个机器人。不要转发此二维码。'),
        onQrExpired:()=>console.error('二维码已过期，请留意新码或重新运行绑定。')
      },{displayQrCodeToConsole:true,signal:controller.signal,source:'firefly-qq'})
    })
    saveBinding(user,directory,fragment)
  } finally {
    clearTimeout(timer)
    controller.abort()
  }
}

if (import.meta.main ?? (process.argv[1] && existsSync(process.argv[1]) && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href)) {
  const fragment = root==='/app/' && existsSync('/bind')
  try {
    await bind({directory:fragment?'/bind':root,fragment})
    console.error(fragment?'已收到机器人凭据。':'已安全更新项目 .env 中的 QQ 绑定。请重启服务使配置生效。')
  } catch {
    console.error('未完成绑定。请检查本地配置文件和目录权限，或在 .env 手动填写开放平台凭据。')
    process.exitCode=1
  }
}

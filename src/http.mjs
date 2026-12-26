import { createServer } from 'node:http'
import { randomBytes, timingSafeEqual, createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'

const digest=value=>createHash('sha256').update(value).digest()
export function webServer({token,action,healthy}) {
  if(!token || token.length<24 || token.length>256)throw Error('请先配置至少 24 位 ADMIN_TOKEN')
  const expected=digest(token)
  const files=new Map([['/',['index.html','text/html']],['/app.js',['app.js','text/javascript']],
    ['/style.css',['style.css','text/css']],['/pack.js',['pack.js','text/javascript']]].map(
    ([p,[file,mime]])=>[p,{mime,bytes:readFileSync(new URL('../web/'+file,import.meta.url))}]))
  const sessions=new Map()
  let failures=0,until=0
  const server=createServer(async(req,res)=>{
    res.setHeader('Cache-Control','no-store')
    res.setHeader('X-Content-Type-Options','nosniff')
    res.setHeader('X-Frame-Options','DENY')
    res.setHeader('Referrer-Policy','no-referrer')
    res.setHeader('Content-Security-Policy',"default-src 'self'; img-src 'self' data: blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'")
    const json=(code,data)=>{res.writeHead(code,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(data))}
    try {
      const path=req.url
      if(req.method==='GET' && path==='/healthz')return json(healthy()?200:503,{ok:healthy()})
      if(req.method==='GET' && files.has(path)) {
        const f=files.get(path)
        res.writeHead(200,{'Content-Type':f.mime+'; charset=utf-8'});res.end(f.bytes);return
      }
      if(req.method!=='POST' || !path.startsWith('/api/'))return json(404,{})
      const origin=req.headers.origin
      if((origin && origin!=='http://'+req.headers.host && origin!=='https://'+req.headers.host)
          || req.headers['sec-fetch-site']==='cross-site' || req.headers['content-type']!=='application/json')
        return json(403,{})
      const now=Date.now(), auth=req.headers.authorization||''
      for(const [k,expiry] of sessions)if(expiry<=now)sessions.delete(k)
      if(path==='/api/login'){
        if(now>=until){failures=0;until=now+60000}
        if(failures>=10)return json(429,{})
        if(!auth.startsWith('Bearer ') || !timingSafeEqual(digest(auth.slice(7)),expected)) {
          failures++
          return json(401,{})
        }
        const session=randomBytes(32).toString('hex')
        if(sessions.size>=12)sessions.delete(sessions.keys().next().value)
        sessions.set('Bearer '+session,now+8*3600000)
        return json(200,{session})
      }
      if(!sessions.has(auth))return json(401,{})
      if(path==='/api/logout'){sessions.delete(auth);return json(200,{})}
      let size=0
      const chunks=[],limit=path==='/api/sticker'?4200000:100000
      for await(const chunk of req) {
        if((size+=chunk.length)>limit)return json(413,{})
        chunks.push(chunk)
      }
      const input=JSON.parse(Buffer.concat(chunks).toString('utf8')||'{}')
      if(!input||typeof input!=='object'||Array.isArray(input))return json(400,{})
      return json(200,await action(path,input))
    } catch(error) {
      if(!res.headersSent)json(error instanceof RangeError||error instanceof SyntaxError?400:500,{})
    }
  })
  server.requestTimeout=20000
  server.headersTimeout=12000
  server.maxConnections=40
  return server
}

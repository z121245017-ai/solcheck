import http from 'node:http'
import {readFile} from 'node:fs/promises'
import {resolve,extname,sep} from 'node:path'
import {pathToFileURL} from 'node:url'
const mime={'.html':'text/html; charset=utf-8','.mjs':'text/javascript','.css':'text/css','.json':'application/json','.png':'image/png','.woff2':'font/woff2','.txt':'text/plain'}
export async function serve(port=0) {
  const root=resolve('web')
  const server=http.createServer(async(req,res)=>{
    try {
      const url=new URL(req.url,'http://localhost')
      const path=resolve(root,'.'+decodeURIComponent(url.pathname.endsWith('/')?url.pathname+'index.html':url.pathname))
      if(!path.startsWith(root+sep)) {res.writeHead(403).end();return}
      const bytes=await readFile(path)
      res.writeHead(200,{'Content-Type':mime[extname(path)] || 'application/octet-stream','Cache-Control':'no-cache','X-Content-Type-Options':'nosniff'}).end(bytes)
    } catch {res.writeHead(404).end('Not found')}
  })
  await new Promise((ok,fail)=>{server.once('error',fail);server.listen(port,'127.0.0.1',ok)})
  return {url:'http://127.0.0.1:'+server.address().port,close:()=>new Promise(ok=>server.close(ok))}
}
if(process.argv[1] && import.meta.url===pathToFileURL(resolve(process.argv[1])).href) {
  const s=await serve(Number(process.env.PORT || 4173));console.log('SolCheck '+s.url)
}

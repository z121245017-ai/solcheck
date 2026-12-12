import {chromium} from 'playwright-core'
import {access,mkdir,mkdtemp,rm,readdir} from 'node:fs/promises'
import {homedir,platform} from 'node:os'
import {join,resolve} from 'node:path'
import {serve} from './serve.mjs'
async function binary() {
  const candidates=[process.env.CHROMIUM_PATH,chromium.executablePath()]
  const cache=process.env.PLAYWRIGHT_BROWSERS_PATH || (platform()==='darwin'?join(homedir(),'Library/Caches/ms-playwright'):join(homedir(),'.cache/ms-playwright'))
  try {
    for(const name of (await readdir(cache)).filter(n=>/^chromium-\d+$/.test(n)).sort().reverse()) {
      candidates.push(join(cache,name,'chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing'),join(cache,name,'chrome-linux64/chrome'),join(cache,name,'chrome-linux/chrome'))
    }
  } catch {}
  for(const c of candidates.filter(Boolean)){try{await access(c);return c}catch{}}
  throw Error('Set CHROMIUM_PATH to a Chromium or Chrome for Testing executable with unpacked extension support.')
}
export async function browserSession(viewport={width:1440,height:900}, extra={}, extension='extension') {
  await mkdir('.work',{recursive:true})
  const profile=await mkdtemp(resolve('.work/chrome-')), exe=await binary(), path=resolve(extension), server=await serve()
  let context
  try {
    context=await chromium.launchPersistentContext(profile,{executablePath:exe,headless:true,viewport,acceptDownloads:true,
      args:['--window-size=1600,1000','--screen-info={1920x1080}','--disable-extensions-except='+path,'--load-extension='+path,'--disable-component-update','--no-default-browser-check'],ignoreDefaultArgs:['--disable-extensions'],...extra})
    const worker=context.serviceWorkers()[0] || await context.waitForEvent('serviceworker',{timeout:12000})
    const extensionOrigin=new URL(worker.url()).origin==='null' ? worker.url().split('/').slice(0,3).join('/') : new URL(worker.url()).origin
    return {context,server,worker,extensionOrigin,exe,close:async()=>{await context.close();await server.close();await rm(profile,{recursive:true,force:true})}}
  } catch(e){await context?.close();await server.close();await rm(profile,{recursive:true,force:true});throw e}
}

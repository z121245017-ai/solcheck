import {spawn,execFileSync} from 'node:child_process'
import {once} from 'node:events'
import {mkdir,readFile,writeFile} from 'node:fs/promises'
import {setTimeout as wait} from 'node:timers/promises'
import assert from 'node:assert/strict'
import {openNativePopup} from './native-popup.mjs'
import {browserSession} from './browser.mjs'

const session=await browserSession({width:1440,height:810},{deviceScaleFactor:4/3})
const {context,server}=session
await mkdir('docs',{recursive:true});await mkdir('verification',{recursive:true})
const page=await context.newPage(), reports=JSON.parse(await readFile('web/data/reports.json'))
const byName=n=>reports.find(r=>r.facts.symbol===n)
await context.grantPermissions(['clipboard-read','clipboard-write'],{origin:server.url})
const fps=12, duration=102, path='docs/demo_solcheck_1080p.mp4', events=[]
const rec=spawn('ffmpeg',['-hide_banner','-loglevel','error','-y','-f','image2pipe','-framerate',String(fps),'-vcodec','mjpeg','-i','pipe:0','-an','-c:v','libx264','-preset','fast','-crf','19','-pix_fmt','yuv420p','-r','24','-movflags','+faststart',path],{stdio:['pipe','inherit','inherit']})
const done=once(rec,'close')
let start=0,failed=false,native=null,projectNative=false
const elapsed=()=>Math.max(0,(performance.now()-start)/1000)
const until=async t=>wait(Math.max(0,1000*t-(performance.now()-start)))
async function caption(text) {
  events.push({seconds:Number(elapsed().toFixed(2)),caption:text})
  await page.evaluate(copy=>{
    document.querySelector('#film-caption')?.remove()
    const band=document.createElement('div');band.id='film-caption';band.setAttribute('popover','manual');band.textContent=copy
    band.style.cssText='position:fixed;inset:auto 0 0 0;margin:0;width:100%;max-width:100%;box-sizing:border-box;border:0;border-top:2px solid #a6c18d;background:#1c3228;color:white;padding:15px 55px;text-align:center;font:600 20px/1.35 "DM Sans",Arial,sans-serif;pointer-events:none;z-index:2147483647'
    document.body.append(band);band.showPopover()
  },text)
}
const gotoSection=async h=>page.getByRole('heading',{name:h,exact:true}).evaluate(e=>e.parentElement.scrollIntoView({block:'center',behavior:'instant'}))
async function paste(name) {
  const mint=byName(name).facts.mint
  await page.evaluate(value=>navigator.clipboard.writeText(value),mint)
  await page.locator('#mint').focus();await page.keyboard.press('ControlOrMeta+A');await page.keyboard.press('ControlOrMeta+V')
  assert.equal(await page.locator('#mint').inputValue(),mint)
  await page.locator('#check').click();await page.waitForFunction(n=>document.querySelector('#symbol').textContent===n,name)
}
async function operate(){
  await caption('Before a swap, check the exact Solana token address. No wallet connection is needed.')
  await until(7);await page.locator('#saved-mode').click()
  await caption('Snapshot mode replays six real captures. The same checks also run live.')
  await until(12);await paste('CLAUDIA')
  await caption('Paste the CLAUDIA mint and press Check. All five observed signals were clear at this time.')
  await until(20);await page.locator('#cards li').nth(2).hover()
  await caption('Ten indexed holders held about one fifth of supply. Pool and exchange accounts can be included.')
  await until(27);await page.locator('#evidence summary').click();await gotoSection('Mint and freeze authority')
  await caption('The Solana mainnet response shows both mint and freeze authority disabled. The RPC slot is visible.')
  await until(36);await gotoSection('Pool depth and size estimates')
  await caption('See the pool age, depth and the estimated impact of a $100 or $1,000 swap.')
  await until(43);await page.locator('#evidence summary').click();await page.evaluate(()=>scrollTo(0,0));await paste('BUFFETT')
  await caption('Now paste the BUFFETT mint. AVOID appears because its deepest observed pool was under a day old.')
  await until(52);await page.locator('#evidence summary').click();await gotoSection('Pool depth and size estimates')
  await caption('The pool address and creation time explain the warning. Follow the source to check it yourself.')
  await until(59);await page.locator('#evidence summary').click();await page.evaluate(()=>scrollTo(0,0));await paste('USDC')
  await caption('Even a familiar name can trigger a warning. USDC retained mint and freeze powers under this rubric.')
  await until(66);await page.locator('#evidence summary').click();await gotoSection('Frozen response archive')
  await page.getByRole('button',{name:'Verify and view raw response'}).click();await page.waitForFunction(()=>document.querySelector('#evidence pre').innerText.startsWith('SHA-256 verified'))
  await page.locator('#evidence pre').evaluate(e=>e.scrollIntoView({block:'center',behavior:'instant'}))
  await caption('The archived RPC body can be inspected and verified against its SHA-256 fingerprint.')
  await until(74);await page.locator('#evidence summary').click();await page.evaluate(()=>scrollTo(0,0));await paste('CLAUDIA')
  const file=page.waitForEvent('download');await page.locator('#png').click();await file;await page.locator('#preview img').waitFor()
  await caption('Export the report as a PNG. The image includes its date, fingerprint and CoinGecko credit.')
  await until(81);await page.locator('#preview-close').click()
  for(const kind of ['json','md']){const d=page.waitForEvent('download');await page.locator('#'+kind).click();await d}
  await page.locator('footer').evaluate(e=>e.scrollIntoView({block:'center',behavior:'instant'}))
  await caption('JSON and Markdown carry the same evidence. Data provided by CoinGecko. Powered by GeckoTerminal.')
  await until(88)
  const controller=await context.newPage();await controller.goto(session.extensionOrigin+'/index.html');await controller.waitForSelector('#examples button')
  native=await openNativePopup(context,session.worker,controller);await native.select('CLAUDIA')
  await page.evaluate(()=>{
    const stage=document.createElement('div');stage.style.cssText='position:fixed;inset:0;background:#f8f8f2;display:grid;grid-template-columns:310px 400px;justify-content:center;align-content:center;align-items:center;gap:50px;padding-bottom:38px;z-index:1000'
    const title=document.createElement('h2');title.textContent='SolCheck in Chrome';title.style.cssText='font-size:62px;line-height:1;letter-spacing:-3px;color:#263c30'
    const frame=document.createElement('img');frame.id='native-action-frame';frame.style.cssText='width:400px;height:600px;outline:1px solid #aeb8a8;border-radius:8px'
    stage.append(title,frame);document.body.append(stage)
  })
  projectNative=true
  await caption('This is the installed Chrome action at 400 by 600 pixels. The same five checks fit inside the popup.')
  await until(95);await native.select('BUFFETT')
  await caption('One click opens the frozen BUFFETT warning. The source credit remains visible in the extension.')

}
try {
  await page.goto(server.url);await page.locator('#cards li').first().waitFor();await page.evaluate(()=>document.fonts.ready)
  await page.evaluate(()=>{document.body.style.paddingBottom='74px'})
  start=performance.now()
  const actions=operate().catch(e=>{failed=e})
  for(let frame=0;frame<duration*fps;frame++){
    if(failed) throw failed
    await until(frame/fps)
    if(projectNative){
      const b=await native.capture()
      await page.evaluate(async src=>{const img=document.querySelector('#native-action-frame');img.src=src;await img.decode()},'data:image/png;base64,'+b.toString('base64'))
    }
    const jpeg=await page.screenshot({type:'jpeg',quality:82,animations:'allow',timeout:8000})
    if(!rec.stdin.write(jpeg)) await once(rec.stdin,'drain')
  }
  await actions;if(failed) throw failed
  rec.stdin.end();const [code]=await done;if(code!==0) throw Error('Video encoder failed')
  const info=JSON.parse(execFileSync('ffprobe',['-v','error','-show_entries','stream=codec_name,width,height,pix_fmt,r_frame_rate:format=duration,size','-of','json',path]))
  assert.equal(info.streams[0].width,1920);assert.equal(info.streams[0].height,1080)
  assert.ok(Number(info.format.duration)>=75 && Number(info.format.duration)<=120)
  await writeFile('verification/demo_20261202.json',JSON.stringify({recordedAt:new Date().toISOString(),method:'Timed frames from live headless Chromium and the native Chrome action target, real clipboard paste, SHA verification and actual downloads; captions burned into pixels.',events,ffprobe:info},null,2)+'\n')
  console.log(info.format.duration+'s, '+info.streams[0].width+'x'+info.streams[0].height+', '+events.length+' captioned scenes')
} finally {if(rec.exitCode===null) rec.kill();await native?.close();await session.close()}

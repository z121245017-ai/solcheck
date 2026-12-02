import assert from 'node:assert/strict'
import {parseArgs} from 'node:util'
import {join} from 'node:path'
import {mint,mainnetGenesis,sha,verifyReport} from './verify-live.mjs'
import {mkdir,readFile,writeFile} from 'node:fs/promises'
import {browserSession} from './browser.mjs'
import {openNativePopup} from './native-popup.mjs'
import {HOLDERS_RPC} from '../packages/core/sources.mjs'

const archive=await readFile('packages/core/data/solana_snapshot_20261202.json','utf8')
assert.ok(!archive.includes(mint),'Use a token absent even from ancillary frozen payloads')
const {values}=parseArgs({options:{'output-dir':{type:'string'}}})
const directory=(values['output-dir'] || join('.work','live-'+Date.now()))+'/', result=[]
await mkdir(join(directory,'screens'),{recursive:true})
const version=JSON.parse(await readFile('extension/manifest.json')).version
const session=await browserSession()
let native

// Runs inside either the web document or Chrome's actual toolbar action. It uses only visible app entry points.
async function runUi(address) {
  const $=id=>document.getElementById(id)
  const startedAt=new Date().toISOString()
  const ext=Boolean(globalThis.chrome?.runtime?.id)
  const settings=ext?(await chrome.storage.local.get('solcheck.settings.v1'))['solcheck.settings.v1']:JSON.parse(localStorage.getItem('solcheck.settings.v1') || 'null')
  if(settings?.key || settings?.rpc) throw Error('Expected a clean, unconfigured profile')
  $('live-mode').click();$('mint').value=address;$('mint').dispatchEvent(new Event('input',{bubbles:true}))
  if(!$('evidence').open) document.querySelector('#evidence summary').click()
  const start=performance.now();$('check').click()
  const stages=[]
  let firstMs,usableMs
  for(;;){
    const visible=!$('report').hidden && $('origin').textContent.startsWith('Live')
    if(visible && firstMs===undefined) firstMs=Math.round(performance.now()-start)
    if(visible && !$('json').disabled && usableMs===undefined)usableMs=Math.round(performance.now()-start)
    if(visible && $('report').dataset.stage!==stages.at(-1)?.stage){
      const block=[...document.querySelectorAll('#evidence .evidence-block')].find(n=>n.querySelector('h4')?.textContent==='Top ten balances')
      stages.push({stage:$('report').dataset.stage,ms:Math.round(performance.now()-start),verdict:$('verdict').textContent,top10:block?.querySelector('p')?.textContent ?? null})
    }
    if(visible && $('report').dataset.stage==='complete') break
    if(performance.now()-start>9000) throw Error('Live check failed to finish')
    await new Promise(resolve=>setTimeout(resolve,10))
  }
  const finalMs=Math.round(performance.now()-start)
  // Read precisely the blob that the normal download button hands to the browser. The click proceeds normally.
  const exported=new Promise((resolve,reject)=>{
    function observe(event) {
      const a=event.target
      if(!(a instanceof HTMLAnchorElement) || !a.download.endsWith('.json'))return
      document.removeEventListener('click',observe,true)
      fetch(a.href).then(r=>r.text()).then(text=>resolve({filename:a.download,text}),reject)
    }
    document.addEventListener('click',observe,true)
  })
  $('json').click()
  const {filename,text}=await exported
  if(!$('evidence').open) document.querySelector('#evidence summary').click()
  await new Promise(resolve=>setTimeout(resolve,45))
  const evidence=[...document.querySelectorAll('#evidence .evidence-block')].filter(e=>['Mint and freeze authority','Top ten balances'].includes(e.querySelector('h4')?.textContent)).map(e=>e.innerText)
  return {startedAt,firstMs,usableMs,finalMs,stages,width:innerWidth,height:innerHeight,cleanSettings:!settings,filename,text,evidence}
}


try {
  const p=await session.context.newPage(),webErrors=[],webConsole=[]
  p.on('pageerror',e=>webErrors.push(e.message))
  p.on('console',msg=>{if(msg.type()==='error')webConsole.push(msg.text())})
  await p.goto(session.server.url);await p.waitForSelector('#examples button')
  const genesis=await p.evaluate(async url=>{
    const at=new Date().toISOString()
    const r=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',
      body:JSON.stringify({jsonrpc:'2.0',id:1,method:'getGenesisHash',params:[]}),signal:AbortSignal.timeout(6000)})
    return {endpoint:url,method:'getGenesisHash',at,http:r.status,raw:await r.text()}
  },HOLDERS_RPC)
  genesis.sha256=sha(genesis.raw);assert.equal(genesis.http,200);assert.equal(JSON.parse(genesis.raw).result,mainnetGenesis)
  for(const surface of ['Web','Native Chrome action']){
    let data,diagnostics
    if(surface==='Web'){
      data=await p.evaluate(runUi,mint);diagnostics={pageErrors:webErrors,browserConsoleErrors:webConsole}
      await p.getByRole('heading',{name:'Mint and freeze authority'}).evaluate(e=>e.scrollIntoView({block:'start'}))
      await p.screenshot({path:directory+'screens/live-pyusd-web.png'})
    }else{
      const controller=await session.context.newPage();await controller.goto(session.extensionOrigin+'/index.html')
      native=await openNativePopup(session.context,session.worker,controller)
      data=await native.evaluate('('+runUi.toString()+')('+JSON.stringify(mint)+')');diagnostics=native.diagnostics
      assert.ok(data,'The native popup returned the exported report');assert.equal(data.width,400);assert.equal(data.height,600)
      await native.evaluate('document.querySelector("#evidence").open=false;document.body.scrollTop=0;true')
      await writeFile(directory+'screens/live-pyusd-extension.png',await native.capture())
    }
    const {text,...ui}=data, report=JSON.parse(text),recomputed=verifyReport(report)
    for(const field of Object.values(report.fieldEvidence)) for(const ref of field.sources) {
      assert.ok(ui.evidence.some(text=>text.includes(ref.endpoint) && text.includes(ref.path)),'The supplied field source is visible in technical evidence')
    }
    const bundle=surface==='Web'?'web':'extension'
    const files=['index.html','app.mjs','data-worker.mjs','export.mjs','png-metadata.mjs','style.css','core/address.mjs','core/metrics.mjs','core/report.mjs','core/sources.mjs']
    if(bundle==='extension') files.push('manifest.json','worker.mjs')
    const runtimeSha256={}
    for(const name of files) runtimeSha256[bundle+'/'+name]=sha(await readFile(join(bundle,name)))
    assert.equal(report.liveStatus,'complete');assert.deepEqual(report.pendingChecks,[])
    result.push({surface,build:version,archiveSha256:sha(archive),runtimeSha256,network:'Real public HTTPS, zero credentials, no route interception',issuer:'https://docs.paxos.com/guides/stablecoin/pyusd/mainnet',
      mintAbsentFromRawArchive:true,mainnet:genesis,...ui,...diagnostics,exportSha256:sha(text),verification:recomputed,report})
    console.log(surface,ui.finalMs+' ms',Object.fromEntries(Object.entries(report.fieldEvidence).map(([k,v])=>[k,[v.kind,v.value]])),recomputed.exact)
  }
  assert.ok(result.every(r=>r.pageErrors.length===0 && r.browserConsoleErrors.length===0))
}finally{
  await writeFile(directory+'public_live_browser_20261202.json',JSON.stringify(result,null,2)+'\n')
  await native?.close();await session.close()
  console.log('Live receipts:',directory)
}

import assert from 'node:assert/strict'
import {mkdir,readFile,writeFile} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import {checkDexBindings} from './dex-fixtures.mjs'
import {inspectPopup} from './native-popup.mjs'
import {checkSlowRpc} from './slow-rpc-fixture.mjs'
import {browserSession} from './browser.mjs'
const stamp=()=>new Date().toISOString()
const hash=b=>createHash('sha256').update(b).digest('hex')
const reports=JSON.parse(await readFile('web/data/reports.json'))
const find=s=>reports.find(r=>r.facts.symbol===s)
const out='.work/qa/browser.json'
for(const dir of ['.work/qa/screens','.work/qa/screenshots','.work/exports']) await mkdir(dir,{recursive:true})
const receipts={startedAt:stamp(),viewports:[],actions:{},errors:[],consoleErrors:[]}
const session=await browserSession()
const {context,server,extensionOrigin,worker}=session
const watch=p=>{p.on('pageerror',e=>receipts.errors.push(e.message));p.on('console',m=>{if(['error','warning'].includes(m.type())) receipts.consoleErrors.push(m.text())})}
context.on('page',watch)
await context.route(/^https?:\/\//,route=>{
  const url=new URL(route.request().url())
  if(url.origin===server.url) return route.continue()
  receipts.errors.push('Unexpected external request to '+url.origin)
  return route.abort()
})
const page=await context.newPage()
const popup=await context.newPage()
async function dimensions(p) {
  return await p.evaluate(()=>({
    width:innerWidth,height:innerHeight,overflow:Math.max(0,document.documentElement.scrollWidth-innerWidth),
    clipped:[...document.querySelectorAll('main button:not([hidden]), .signal-card, .check-row, footer a, details[open] .evidence-block')].filter(e=>{
      const r=e.getBoundingClientRect();return r.width>0 && (r.left<-.5 || r.right>innerWidth+.5)
    }).map(e=>e.tagName)
  }))
}
async function select(p,symbol){await p.locator('#examples button').filter({hasText:new RegExp('^'+symbol+'$')}).click();await p.waitForFunction(expected=>document.querySelector('#symbol').textContent===expected,symbol)}
async function save(p,path,fullPage=false){await p.evaluate(()=>document.fonts.ready);await p.screenshot({path,fullPage})}
try {
  receipts.chromium=context.browser()?.version() || (await context.newCDPSession(page).then(c=>c.send('Browser.getVersion'))).product
  await page.goto(server.url);await page.locator('#cards li').first().waitFor()
  for(const [width,height,isPopup] of [[1440,900,false],[768,900,false],[390,844,false],[320,740,false],[400,600,true]]) {
    const p=isPopup?popup:page
    await p.setViewportSize({width,height})
    if(isPopup){await p.goto(extensionOrigin+'/index.html');await p.locator('#from-tab').waitFor()}
    await select(p,'CLAUDIA')
    const clear=await dimensions(p)
    await save(p,'.work/qa/screens/'+(isPopup?'popup-':'web-')+width+'x'+height+'.png')
    if(isPopup) {assert.equal(await p.locator('#verdict').innerText(),'CLEAR');await save(p,'.work/qa/screenshots/popup-clear.png')}
    await select(p,'BUFFETT')
    assert.equal(await p.locator('#verdict').innerText(),'AVOID')
    const avoid=await dimensions(p)
    if(isPopup) await save(p,'.work/qa/screenshots/popup-avoid.png')
    await p.locator('#evidence summary').click();const evidence=await dimensions(p)
    await p.getByRole('button',{name:'Verify and view raw response'}).click()
    await p.waitForFunction(()=>document.querySelector('#evidence pre').innerText.startsWith('SHA-256 verified'))
    await p.locator('#evidence summary').click()
    await p.locator('#settings-open').click();const settings=await dimensions(p)
    assert.equal(await p.locator('#rpc').inputValue(),'https://api.mainnet-beta.solana.com')
    await p.locator('#settings-close').click()
    for(const check of [clear,avoid,evidence,settings]){assert.equal(check.overflow,0);assert.deepEqual(check.clipped,[])}
    receipts.viewports.push({surface:isPopup?'Installed MV3 popup document':'Web',width,height,clear,avoid,evidence,settings})
  }
  await page.setViewportSize({width:1440,height:900});await select(page,'CLAUDIA')
  await page.locator('#evidence summary').click();await page.locator('#evidence').scrollIntoViewIfNeeded()
  await page.locator('#settings-open').click();await save(page,'.work/qa/screenshots/settings-sources.png');await page.locator('#settings-close').click();await page.locator('#evidence summary').click()
  await page.evaluate(()=>scrollTo(0,0))
  const durations=[]
  for(const s of ['CLAUDIA','BUFFETT','Bonk','SOL','USDC','JUP']){
    const ms=await page.evaluate(name=>{
      const t=performance.now(), b=[...document.querySelectorAll('#examples button')].find(e=>e.textContent===name);b.click()
      return new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(()=>ok(performance.now()-t))))
    },s);durations.push({token:s,ms:Math.round(ms)})
  }
  assert.ok(durations.every(d=>d.ms<1000));receipts.actions.snapshotRenderMs=durations
  await page.locator('#mint').fill('1111 O');await page.locator('#check').click()
  assert.match(await page.locator('#alert').innerText(),/valid/);receipts.actions.invalidMint=true
  await select(page,'CLAUDIA')
  const exported={}
  for(const kind of ['json','md','png']){
    const done=page.waitForEvent('download');await page.locator('#'+kind).click();const d=await done
    const path='.work/exports/'+d.suggestedFilename();await d.saveAs(path);exported[kind]=await readFile(path)
  }
  assert.deepEqual(JSON.parse(exported.json),JSON.parse(exported.md.toString().match(/```json\n([\s\S]+?)\n```/)[1]))
  assert.deepEqual(JSON.parse(exported.json),find('CLAUDIA'))
  assert.equal(exported.png.subarray(1,4).toString(),'PNG')
  assert.equal(await page.locator('#preview a').first().getAttribute('href'),find('CLAUDIA').credit.url)
  assert.ok(exported.png.includes(Buffer.from(find('CLAUDIA').credit.url)))
  const linked=page.waitForEvent('download');await page.locator('#linked-card').click()
  const html=await readFile(await (await linked).path(),'utf8')
  assert.ok(html.includes('data:image/png;base64,'));assert.ok(html.includes('href="'+find('CLAUDIA').credit.url+'"'))
  receipts.actions.linkedPngCard=true
  await page.locator('#preview-close').click();receipts.actions.downloads=Object.fromEntries(Object.entries(exported).map(([k,v])=>[k,{bytes:v.length,sha256:hash(v)}]))
  await context.grantPermissions(['clipboard-read','clipboard-write'],{origin:server.url})
  await page.locator('#copy').click();assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),exported.md.toString());receipts.actions.clipboard=true
  for(const [surface,p] of [['web',page],['extension',popup]]) {
    await p.locator('#settings-open').click();await p.locator('#key').fill('local-ui-test-placeholder')
    await p.getByRole('button',{name:'Save settings'}).click();await p.reload();await p.waitForSelector('#examples button')
    await p.locator('#settings-open').click();assert.equal(await p.locator('#key').inputValue(),'local-ui-test-placeholder')
    await p.locator('#reset-settings').click();await p.locator('#settings-close').click();await p.reload();await p.waitForSelector('#examples button')
    await p.locator('#settings-open').click();assert.equal(await p.locator('#key').inputValue(),'');await p.locator('#settings-close').click()
    receipts.actions[surface+'LocalSettings']='saved, persisted across reload, reset and verified empty'
  }
  // Exercise the real action API while a supported DEX URL is the active tab.
  const dex=await context.newPage()
  await dex.route('https://pump.fun/**',r=>r.fulfill({contentType:'text/html',body:'<!doctype html><title>Local DEX URL fixture</title>'}))
  await dex.goto('https://pump.fun/coin/'+find('CLAUDIA').facts.mint);await dex.bringToFront()
  receipts.actions.realPopup=await inspectPopup(context,worker,popup)
  await dex.close()
  receipts.actions.dexBindings=await checkDexBindings(context,popup)
  receipts.actions.delayedRpcExport=await checkSlowRpc(context,page)
  // Two real Web views, side by side in one image, without adding a comparison dashboard to the product.
  await page.setViewportSize({width:768,height:900});await select(page,'CLAUDIA')
  await page.evaluate(()=>scrollTo(0,0));const left=await page.screenshot()
  await select(page,'BUFFETT');const right=await page.screenshot()
  const board=await context.newPage();await board.setViewportSize({width:1538,height:900})
  await board.setContent('<html><body style="margin:0;display:flex;gap:2px;background:#546452"><img alt="CLEAR"><img alt="AVOID"></body></html>')
  await board.evaluate(([a,b])=>{const imgs=[...document.images];imgs[0].src=a;imgs[1].src=b;return Promise.all(imgs.map(i=>i.decode()))},[left,right].map(x=>'data:image/png;base64,'+x.toString('base64')))
  await save(board,'.work/qa/screenshots/web-comparison.png');await board.close()
  assert.deepEqual(receipts.errors,[]);assert.deepEqual(receipts.consoleErrors,[])
  receipts.outcome='passed'
} catch(e) {receipts.outcome='failed';receipts.failure=e.message;throw e}
finally {receipts.finishedAt=stamp();await writeFile(out,JSON.stringify(receipts,null,2)+'\n');await session.close()}

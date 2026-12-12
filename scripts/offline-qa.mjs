import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {mkdir,mkdtemp,readFile,rm,writeFile} from 'node:fs/promises'
import {browserSession} from './browser.mjs'
import {openNativePopup} from './native-popup.mjs'
import {cacheKey} from '../packages/core/replay.mjs'
import {CREDIT,markdown} from '../packages/core/report.mjs'

const shots='artifacts/screenshots'
const reports=JSON.parse(await readFile('web/data/reports.json'))
const find=symbol=>reports.find(r=>r.facts.symbol===symbol)
const digest=bytes=>createHash('sha256').update(bytes).digest('hex')
const result={
  archiveSha256:digest(await readFile('artifacts/solcheck-mv3.zip')),
  scenarios:reports.map(r=>r.facts.symbol),views:[],screenshots:[],
  consoleErrors:0,consoleWarnings:0,pageErrors:0,externalRequests:0
}
const problems=[]
function watch(page) {
  page.on('pageerror',error=>{result.pageErrors++;problems.push(error.message)})
  page.on('console',message=>{
    if(!['warning','error'].includes(message.type())) return
    result[message.type()==='warning'?'consoleWarnings':'consoleErrors']++
    problems.push(message.text())
  })
}
function geometry(){
  const clipped=[]
  const visible=[...document.querySelectorAll('body,body *')].filter(el=>el.getClientRects().length)
  for(const element of visible){
    const rect=element.getBoundingClientRect(), style=getComputedStyle(element)
    const outside=rect.left<-.5 || rect.right>innerWidth+.5
    const xOverflow=element.clientWidth>0 && element.scrollWidth>element.clientWidth
    const yCut=['clip','hidden'].includes(style.overflowY) && element.scrollHeight>element.clientHeight
    if(outside || xOverflow || yCut) clipped.push([element.id||element.className||element.tagName,rect.left,rect.right,element.scrollWidth,element.clientWidth])
  }
  return {width:innerWidth,height:innerHeight,overflow:Math.max(0,
    document.documentElement.scrollWidth-innerWidth,document.body.scrollWidth-document.body.clientWidth),clipped}
}

async function checkSurface(session,surface,width,height) {
  const {context,extensionOrigin,server}=session
  const extension=surface==='popup', base=extension?extensionOrigin:server.url
  const page=await context.newPage()
  page.setDefaultTimeout(6000)
  await page.setViewportSize({width,height})
  const metrics={surface,width,height,layoutChecks:0,horizontalOverflow:0,clipped:0}
  async function check(label) {
    const got=await page.evaluate(geometry)
    assert.deepEqual(got,{width,height,overflow:0,clipped:[]},surface+' '+label+' '+JSON.stringify(got))
    metrics.layoutChecks++
  }
  const target=extension?'BUFFETT':'CLAUDIA'
  await page.goto(base+'/index.html?sample='+target)
  await page.locator('#cards li').first().waitFor()
  await page.evaluate(()=>document.fonts.ready)
  assert.equal(await page.locator('#saved-mode').getAttribute('aria-pressed'),'true')
  assert.equal(await page.locator('#symbol').innerText(),target)
  assert.equal(await page.locator('#from-tab').isVisible(),extension)
  assert.equal(await page.locator('footer a').first().getAttribute('href'),CREDIT.url)
  assert.equal(await page.locator('footer a').last().getAttribute('href'),CREDIT.onchainUrl)
  assert.equal(await page.locator('#examples button').count(),6)
  await page.locator('#settings-open').click()
  assert.equal(await page.locator('#key').inputValue(),'')
  await check('keyless settings')
  await page.locator('#settings-close').click()
  metrics.emptyKey=true
  for(const report of reports){
    const {symbol,mint}=report.facts
    await page.locator('#examples button[data-mint="'+mint+'"]').click()
    assert.equal(await page.locator('#mint').inputValue(),mint)
    assert.equal(await page.locator('#verdict').innerText(),report.verdict)
    assert.equal(await page.locator('#cards li').count(),5)
    assert.equal(await page.locator('#examples [aria-pressed=true]').textContent(),symbol)
    await check(symbol)
  }
  await page.locator('#examples button[data-mint="'+find(target).facts.mint+'"]').click()
  await page.evaluate(()=>scrollTo(0,0))
  if((!extension && width===1280) || (extension && width===390)) {
    const file=shots+'/'+surface+'-'+width+'x'+height+'.png'
    const bottom=await page.locator('footer').evaluate(e=>e.getBoundingClientRect().bottom)
    assert.ok(bottom<=height,'Footer outside screenshot: '+bottom)
    const bytes=await page.screenshot({path:file,animations:'disabled'})
    assert.equal(bytes.readUInt32BE(16),width)
    assert.equal(bytes.readUInt32BE(20),height)
    result.screenshots.push({file,sha256:digest(bytes)})
  }

  await page.locator('#evidence summary').click()
  await page.getByRole('button',{name:'Verify and view raw response'}).click()
  await page.waitForFunction(()=>document.querySelector('#evidence pre').textContent.startsWith('SHA-256 verified'))
  await check('verified source and expanded evidence')
  await page.locator('#evidence summary').click()
  // Grant read access only to loopback, after a normal click in the real surface.
  // Chrome cannot grant readback to an opaque extension origin.
  const reader=extension?await context.newPage():page
  if(extension) await reader.goto(server.url)
  for(const kind of ['json','md']) {
    const expected=kind==='json'?JSON.stringify(find(target),null,2)+'\n':markdown(find(target))
    await page.bringToFront()
    await page.locator(kind==='md'?'#copy':'#copy-json').click()
    await page.waitForFunction(()=>/copied|unavailable/.test(document.querySelector('#export-status').textContent))
    assert.match(await page.locator('#export-status').innerText(),/copied/)
    await reader.bringToFront()
    await context.grantPermissions(['clipboard-read'],{origin:server.url})
    const copied=await reader.evaluate(()=>navigator.clipboard.readText())
    await context.clearPermissions()
    assert.ok(copied===expected,kind+' clipboard mismatch')
    await page.bringToFront()
    const done=page.waitForEvent('download')
    await page.locator('#'+kind).click()
    const download=await done
    assert.ok(download.suggestedFilename().endsWith('.'+kind))
    const downloaded=await readFile(await download.path(),'utf8')
    assert.ok(downloaded===expected,kind+' downloaded bytes differ')
    await check('export '+kind)
    metrics[kind]='clipboard and download match report'
  }
  if(extension) await reader.close()
  await page.evaluate(key=>sessionStorage.setItem(key,'{broken'),cacheKey)
  await page.reload()
  await page.locator('#cards li').first().waitFor()
  assert.equal(await page.locator('#symbol').innerText(),target)
  assert.equal(await page.evaluate(key=>JSON.parse(JSON.parse(sessionStorage.getItem(key)).text).length,cacheKey),6)
  metrics.cacheRepaired=true
  if(!extension) {
    // Exercise the production repair path with valid JSON but the wrong digest.
    const url=server.url+'/data/reports.json'
    await page.evaluate(key=>sessionStorage.removeItem(key),cacheKey)
    await page.route(url,route=>route.fulfill({json:[]}))
    await page.reload()
    await page.locator('#cards li').first().waitFor()
    const repaired=await page.evaluate(key=>JSON.parse(JSON.parse(sessionStorage.getItem(key)).text),cacheKey)
    assert.deepEqual(repaired,reports)
    await page.unroute(url)
    metrics.rebuiltFromRaw=true
    await check('reconstructed reports')
  }
  await page.locator('#mint').fill('1'.repeat(32))
  await page.locator('#check').click()
  assert.match(await page.locator('#alert').innerText(),/outside the frozen sample/)
  assert.equal(await page.locator('#report').isVisible(),false)
  await check('unknown offline address')
  await page.locator('#live-mode').click()
  await page.locator('#mint').fill('invalid')
  await page.locator('#check').click()
  assert.match(await page.locator('#alert').innerText(),/valid/)
  await check('invalid live address')
  result.views.push(metrics)
  console.log(surface,width+'x'+height,metrics.layoutChecks,'layout checks, exact exports, local recovery')
  await page.close()
}

async function nativeAction(session) {
  const {context,worker,extensionOrigin}=session
  const page=await context.newPage()
  await page.goto(extensionOrigin+'/index.html')
  await page.waitForSelector('#examples button')
  const action=await openNativePopup(context,worker,page)
  try {
    for(const report of reports) {
      await action.select(report.facts.symbol)
      const got=await action.evaluate('('+geometry.toString()+')()')
      assert.deepEqual(got,{width:400,height:600,overflow:0,clipped:[]})
      assert.equal(await action.evaluate('document.querySelector("#verdict").textContent'),report.verdict)
      assert.ok(await action.evaluate('document.querySelector("#cards li:last-child").getBoundingClientRect().bottom<=innerHeight'))
    }
    assert.deepEqual(action.diagnostics,{pageErrors:[],browserConsoleErrors:[]})
    result.nativePopup={width:400,height:600,scenarios:reports.length,horizontalOverflow:0,clipped:0}
  } finally {await action.close()}
}

await mkdir(shots,{recursive:true})
await mkdir('.work',{recursive:true})
const unpack=await mkdtemp('.work/verified-mv3-')
let session
try {
  execFileSync('python3',['scripts/package_mv3.py','--verify','--unpack',unpack],{stdio:'inherit'})
  session=await browserSession({width:1280,height:800},{},unpack)
  result.chromium=session.context.browser().version()
  session.context.on('page',watch)
  await session.context.route(/^https?:\/\//,route=>{
    if(new URL(route.request().url()).origin===session.server.url) return route.continue()
    result.externalRequests++
    problems.push('External request during offline replay')
    return route.abort()
  })
  for(const [width,height] of [[1280,800],[390,844]]) {
    for(const surface of ['web','popup']) await checkSurface(session,surface,width,height)
  }
  await nativeAction(session)
  assert.deepEqual(problems,[])
  assert.equal(result.screenshots.length,2)
  await writeFile('artifacts/browser-checks.json',JSON.stringify(result,null,2)+'\n')
  console.log('Native action passed. No errors, warnings, clipping, horizontal overflow or external requests.')
} finally {
  await session?.close()
  await rm(unpack,{recursive:true,force:true})
}

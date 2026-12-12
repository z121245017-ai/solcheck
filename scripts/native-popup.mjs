import assert from 'node:assert/strict'
import {writeFile} from 'node:fs/promises'
// Chrome exposes its action view separately from the extension document opened as a tab.
export async function openNativePopup(context,worker,extensionPage) {
  const tabSession=await context.newCDPSession(extensionPage)
  const tabId=(await tabSession.send('Target.getTargetInfo')).targetInfo.targetId
  await worker.evaluate(()=>chrome.action.openPopup())
  const root=await context.browser().newBrowserCDPSession()
  const pop=(await root.send('Target.getTargets')).targetInfos.find(t=>t.type==='page' && t.url===extensionPage.url() && t.targetId!==tabId)
  assert.ok(pop,'Chrome created a separate native popup target')
  const {sessionId}=await root.send('Target.attachToTarget',{targetId:pop.targetId})
  let serial=0
  function call(method,params={}) {
    const id=++serial
    return new Promise((ok,fail)=>{
      const stop=()=>{clearTimeout(timer);root.off('Target.receivedMessageFromTarget',receive)}
      const receive=x=>{if(x.sessionId!==sessionId)return;const msg=JSON.parse(x.message);if(msg.id!==id)return;stop();msg.error?fail(Error(msg.error.message)):ok(msg.result)}
      const timer=setTimeout(()=>{stop();fail(Error('Popup target timed out'))},12000)
      root.on('Target.receivedMessageFromTarget',receive)
      root.send('Target.sendMessageToTarget',{sessionId,message:JSON.stringify({id,method,params})}).catch(e=>{stop();fail(e)})
    })
  }
  const diagnostics={pageErrors:[],browserConsoleErrors:[]}
  root.on('Target.receivedMessageFromTarget',event=>{
    if(event.sessionId!==sessionId)return
    const message=JSON.parse(event.message),p=message.params
    if(message.method==='Runtime.exceptionThrown')diagnostics.pageErrors.push(p.exceptionDetails.exception?.description ?? p.exceptionDetails.text)
    if(message.method==='Runtime.consoleAPICalled' && ['error','warning'].includes(p.type))diagnostics.browserConsoleErrors.push(p.args.map(x=>x.value ?? x.description).join(' '))
    if(message.method==='Log.entryAdded' && ['error','warning'].includes(p.entry.level))diagnostics.browserConsoleErrors.push(p.entry.text)
  })
  await call('Runtime.enable');await call('Log.enable')
  const evaluate=async expression=>{
    const result=await call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true})
    if(result.exceptionDetails)throw Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text)
    return result.result.value
  }
  const views=await worker.evaluate(()=>chrome.runtime.getContexts({contextTypes:['POPUP']}))
  assert.ok(views.some(v=>v.documentUrl.endsWith('/index.html')))
  await extensionPage.waitForFunction(()=>chrome.extension.getViews({type:'popup'})[0]?.document?.querySelectorAll('#examples button').length===6)
  const select=async symbol=>extensionPage.evaluate(s=>{const w=chrome.extension.getViews({type:'popup'})[0];[...w.document.querySelectorAll('#examples button')].find(b=>b.textContent===s).click()},symbol)
  const capture=async()=>Buffer.from((await call('Page.captureScreenshot',{format:'png',captureBeyondViewport:false,fromSurface:true})).data,'base64')
  return {select,capture,evaluate,diagnostics,close:async()=>{await root.detach();await tabSession.detach()}}
}
export async function inspectPopup(context,worker,extensionPage) {
  const view=await openNativePopup(context,worker,extensionPage), {evaluate}=view, states=[]
  try {
    for(const [symbol,state,name] of [['CLAUDIA','CLEAR','clear'],['BUFFETT','AVOID','avoid']]){
      await view.select(symbol)
      await evaluate('document.fonts.ready.then(()=>true)')
      const got=await evaluate('({width:innerWidth,height:innerHeight,overflow:Math.max(0,document.documentElement.scrollWidth-innerWidth,document.body.scrollWidth-document.body.clientWidth),verdict:document.querySelector("#verdict").textContent,creditVisible:document.querySelector(".mast .network").getBoundingClientRect().bottom<=innerHeight,lastCardBottom:document.querySelector("#cards li:last-child").getBoundingClientRect().bottom})')
      assert.equal(got.width,400);assert.equal(got.height,600);assert.equal(got.overflow,0);assert.equal(got.verdict,state);assert.ok(got.creditVisible);assert.ok(got.lastCardBottom<=600)
      const bytes=await view.capture();assert.equal(bytes.readUInt32BE(16),400);assert.equal(bytes.readUInt32BE(20),600)
      await writeFile('.work/qa/screenshots/popup-'+name+'.png',bytes);states.push(got)
    }
    const nativeTab=await evaluate('(async()=>{document.querySelector("#from-tab").click();await new Promise(r=>setTimeout(r,180));return {mint:document.querySelector("#mint").value,message:document.querySelector("#alert").textContent}})()')
    assert.deepEqual(view.diagnostics,{pageErrors:[],browserConsoleErrors:[]})
    return {contextType:'POPUP',transport:'Chrome action.openPopup + native DevTools target',states,currentTabWithoutToolbarGesture:nativeTab}
  }finally{await view.close()}
}

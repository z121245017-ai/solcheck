import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {HOLDERS_RPC,RPC} from '../packages/core/sources.mjs'

export async function checkSlowRpc(context,page) {
  const [full,indexed]=JSON.parse(await readFile('verification/pyusd_deadline_fallback_20261202.json','utf8'))
  const {mint}=full.report.facts, raw=full.report.rawResponses
  const index=JSON.parse(indexed.report.rawResponses.info)
  // Retain the captured values when running this network-isolated timing test on a later day.
  index.data.attributes.holders.last_updated=new Date().toISOString()
  const urls=/^https:\/\/(?:api\.mainnet-beta\.solana\.com|moltnode\.ag|api\.geckoterminal\.com)\//
  let release
  const gate=new Promise(resolve=>{release=resolve})
  async function respond(route) {
    const request=route.request(), url=new URL(request.url())
    const send=(status,body)=>route.fulfill({status,body,contentType:'application/json',headers:{'access-control-allow-origin':'*'}})
    if(url.origin===RPC) return send(403,'{}')
    if(url.href===HOLDERS_RPC) {
      const method=request.postDataJSON().method
      if(method==='getTokenLargestAccounts') await gate
      const key={getTokenLargestAccounts:'largest',getAccountInfo:'mint',getTokenSupply:'supply'}[method]
      return send(200,raw[key])
    }
    return send(200,JSON.stringify(url.pathname.endsWith('/pools')?{data:[]}:index))
  }
  async function download() {
    const result=page.waitForEvent('download')
    await page.locator('#json').click()
    return JSON.parse(await readFile(await (await result).path(),'utf8'))
  }
  await context.route(urls,respond)
  try {
    await page.locator('#live-mode').click();await page.locator('#mint').fill(mint)
    await page.locator('#check').click()
    await page.waitForSelector('#report[data-stage="provisional"]:visible')
    assert.match(await page.locator('#progress').textContent(),/largest accounts/)
    await page.locator('#live-mode').click()
    const first=await download()
    assert.equal(first.liveStatus,'provisional');assert.deepEqual(first.pendingChecks,['largest'])
    assert.equal(first.fieldEvidence.top10.kind,'indexed')
    assert.equal(first.fieldEvidence.top10.value,index.data.attributes.holders.distribution_percentage.top_10)
    release()
    await page.waitForSelector('#report[data-stage="complete"]:visible')
    const last=await download()
    assert.equal(last.liveStatus,'complete');assert.deepEqual(last.pendingChecks,[])
    assert.equal(last.fieldEvidence.top10.kind,'on-chain');assert.equal(last.fieldEvidence.top10.value,full.report.fieldEvidence.top10.value)
    return {scope:'Controlled HTTP replay on the web UI, captured PYUSD bodies, refreshed fixture index timestamp and a deliberately delayed largest-accounts response.',
      provisional:{source:first.fieldEvidence.top10.kind,value:first.fieldEvidence.top10.value,pending:first.pendingChecks},
      complete:{source:last.fieldEvidence.top10.kind,value:last.fieldEvidence.top10.value,pending:last.pendingChecks},bothJsonDownloadsVerified:true}
  } finally {
    release();await context.unroute(urls,respond)
  }
}

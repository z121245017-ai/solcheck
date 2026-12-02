import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {choosePool} from '../packages/core/metrics.mjs'
// Programmatic openPopup does not grant activeTab. Inject only the documented Tab.url in this test document.
// The production handler, real tab-query call site, network adapter and renderer are used unchanged.
export async function checkDexBindings(context,popup) {
  const file=JSON.parse(await readFile('packages/core/data/solana_snapshot_20261202.json'))
  const token=file.tokens.find(t=>JSON.parse(t.receipts.token.raw).data.attributes.symbol==='CLAUDIA')
  const {mint,receipts}=token, pool=choosePool(JSON.parse(receipts.pools.raw).data,mint)
  const sites=[
    ['Jupiter','https://jup.ag/swap/SOL-'+mint],['Raydium','https://raydium.io/swap/?outputMint='+mint],
    ['Dexscreener','https://dexscreener.com/solana/'+pool.attributes.address],['Birdeye','https://birdeye.so/token/'+mint+'?chain=solana'],['pump.fun','https://pump.fun/coin/'+mint]
  ]
  const rpc=/^https:\/\/(?:api\.mainnet-beta\.solana\.com\/|moltnode\.ag\/solana$)/,market=/^https:\/\/api\.geckoterminal\.com\//
  await context.route(rpc,async route=>{
    const method=route.request().postDataJSON().method
    const r=receipts[({getAccountInfo:'mint',getTokenLargestAccounts:'largest',getTokenSupply:'supply'})[method]]
    await route.fulfill({status:r.http??503,contentType:'application/json',body:r.raw || '{}',headers:{'access-control-allow-origin':'*'}})
  })
  await context.route(market,async route=>{
    const u=new URL(route.request().url()),path=u.pathname
    const raw=path.endsWith('/pools/'+pool.attributes.address)?JSON.stringify({data:pool}):receipts[path.endsWith('/trades')?'trades':path.endsWith('/info')?'info':path.endsWith('/pools')?'pools':'token'].raw
    await route.fulfill({status:200,contentType:'application/json',body:raw,headers:{'access-control-allow-origin':'*'}})
  })
  const passed=[]
  try {
    for(const [site,url] of sites){
      await popup.evaluate(u=>{chrome.tabs.query=async()=>[{url:u,active:true,id:1}]},url)
      await popup.locator('#from-tab').click()
      await popup.waitForFunction(m=>document.querySelector('#mint').value===m && document.querySelector('#origin').textContent.startsWith('Live') && !document.querySelector('#report').hidden && !document.querySelector('#json').disabled,mint)
      assert.equal(await popup.locator('#symbol').innerText(),'CLAUDIA')
      passed.push({site,returnedMint:await popup.locator('#mint').inputValue(),renderedToken:await popup.locator('#symbol').innerText()})
    }
  }finally{await context.unroute(rpc);await context.unroute(market);await popup.reload()}
  return {scope:'Test-only supplied Tab.url plus captured provider responses; production manifest, real extension UI and worker. Physical toolbar click is a separate browser gesture.',passed}
}

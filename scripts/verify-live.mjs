import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFile} from 'node:fs/promises'
import {pathToFileURL} from 'node:url'
import {execFileSync} from 'node:child_process'

// These captures attest only to the original release. Never rewrite their hashes
// to claim a later build made the live requests.
const capturedRevision='a7aa77e5665a1d87b1cf895b3599d5666b494016'
function capturedFile(file) {
  return execFileSync('git',['cat-file','blob',capturedRevision+':'+file])
}

export const mint='2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo'
export const mainnetGenesis='5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d'
export const sha=bytes=>createHash('sha256').update(bytes).digest('hex')

export function verifyReport(report) {
  assert.equal(report.facts.mint,mint)
  assert.equal(report.mode,'Live · public API + RPC');assert.equal(report.archiveSha256,null)
  const proof=report.fieldEvidence
  function response(ref) {
    const raw=report.rawResponses[ref.check]
    assert.ok(typeof raw==='string','The public source body is present for '+ref.check)
    assert.equal(sha(raw),ref.sha256)
    assert.ok(report.sources.some(r=>r.ok && r.check===ref.check && r.endpoint===ref.endpoint && r.sha256===ref.sha256))
    const obj=JSON.parse(raw)
    if(ref.slot!==null)assert.equal(obj.result.context.slot,ref.slot)
    return obj
  }
  for(const key of ['mintAuthority','freezeAuthority']){
    const field=proof[key]
    if(field.kind==='on-chain') {
      const v=response(field.sources[0]).result.value
      assert.equal(v.data.parsed.type,'mint');assert.equal(v.data.parsed.info.isInitialized,true)
      assert.equal(v.data.parsed.info[key],field.value);assert.equal(report.facts.chain[key],field.value)
      assert.equal(v.owner,'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb')
    } else if(field.kind==='indexed') {
      assert.equal(response(field.sources[0]).data.attributes[key==='mintAuthority'?'mint_authority':'freeze_authority'],field.value)
    } else assert.equal(field.kind,'unavailable')
  }
  let exact=null
  if(proof.top10.kind==='on-chain'){
    const [amountsRef,supplyRef]=proof.top10.sources
    assert.equal(amountsRef.check,'largest');assert.ok(['supply','mint'].includes(supplyRef.check))
    assert.equal(amountsRef.endpoint.split(' · ')[0],supplyRef.endpoint.split(' · ')[0])
    const rows=response(amountsRef).result.value,denom=response(supplyRef).result.value
    const supply=BigInt(supplyRef.check==='mint'?denom.data.parsed.info.supply:denom.amount)
    const decimals=supplyRef.check==='mint'?denom.data.parsed.info.decimals:denom.decimals
    assert.equal(new Set(rows.map(r=>r.address)).size,rows.length)
    assert.ok(rows.every(r=>r.decimals===decimals));assert.ok(supply>0n)
    const ranked=rows.map(r=>BigInt(r.amount)).filter(n=>n>0n).sort((a,b)=>a===b?0:a>b?-1:1)
    const sum=ranked.slice(0,10).reduce((a,b)=>a+b,0n)
    const million=(sum*1000000n+supply/2n)/supply
    const pct=String(million/10000n)+'.'+String(million%10000n).padStart(4,'0')
    assert.equal(sum.toString(),report.facts.top.numerator);assert.equal(supply.toString(),report.facts.top.denominator)
    assert.equal(pct,proof.top10.value);assert.equal(pct,report.facts.top.pct)
    exact={returnedAccounts:rows.length,counted:Math.min(10,ranked.length),numerator:String(sum),denominator:String(supply),recomputedPercent:pct,
      largestSlot:amountsRef.slot,denominatorSlot:supplyRef.slot}
  } else if(proof.top10.kind==='indexed'){
    const info=response(proof.top10.sources[0]).data.attributes.holders
    assert.equal(String(info.distribution_percentage.top_10),proof.top10.value);assert.equal(info.last_updated,report.facts.top.asOf)
  } else assert.equal(proof.top10.kind,'unavailable')
  return {threeFieldsVerifiedOnChain:Object.values(proof).every(f=>f.kind==='on-chain'),exact}
}

async function verifyRelease() {
  const json=async name=>JSON.parse(await readFile('verification/'+name+'.json','utf8'))
  const runs=await json('public_live_browser_20261202')
  assert.deepEqual(runs.map(r=>r.surface),['Web','Native Chrome action'])
  const archive=await readFile('packages/core/data/solana_snapshot_20261202.json','utf8')
  assert.ok(!archive.includes(mint))
  const reference=await json('pyusd_reference_20261202')
  assert.equal(reference.endpoint,'https://api.mainnet-beta.solana.com')
  assert.equal(reference.request.params[0],mint);assert.equal(reference.http,200)
  assert.equal(sha(reference.raw),reference.sha256)
  const official=JSON.parse(reference.raw).result
  assert.equal(official.context.slot,reference.slot)
  const assetVersion=JSON.parse(capturedFile('extension/manifest.json')).version
  console.log('Verifying historical runtime from Git revision',capturedRevision)
  const rankedSets=[]
  for(const run of runs) {
    assert.equal(run.build,assetVersion);assert.equal(run.cleanSettings,true)
    assert.equal(sha(run.mainnet.raw),run.mainnet.sha256)
    assert.equal(JSON.parse(run.mainnet.raw).result,mainnetGenesis)
    assert.equal(run.archiveSha256,sha(archive))
    assert.equal(sha(JSON.stringify(run.report,null,2)+'\n'),run.exportSha256)
    assert.equal(run.report.liveStatus,'complete');assert.deepEqual(run.report.pendingChecks,[])
    assert.ok(run.firstMs<=run.usableMs && run.usableMs<=run.finalMs)
    assert.deepEqual(run.pageErrors,[]);assert.deepEqual(run.browserConsoleErrors,[])
    for(const [file,hash] of Object.entries(run.runtimeSha256)) assert.equal(sha(capturedFile(file)),hash,file)
    assert.deepEqual(verifyReport(run.report),run.verification)
    const evidence=run.report.fieldEvidence
    for(const key of ['mintAuthority','freezeAuthority']) {
      assert.equal(official.value.data.parsed.info[key],reference[key])
      if(evidence[key].kind==='on-chain') assert.equal(evidence[key].value,reference[key])
    }
    if(evidence.top10.kind==='on-chain'){
      const rows=JSON.parse(run.report.rawResponses.largest).result.value.filter(r=>BigInt(r.amount)>0n)
      rows.sort((a,b)=>BigInt(a.amount)===BigInt(b.amount)?0:BigInt(a.amount)>BigInt(b.amount)?-1:1)
      rankedSets.push(rows.slice(0,10))
    }
    console.log(run.surface,run.firstMs+'/'+run.usableMs+'/'+run.finalMs+' ms',
      Object.values(evidence).map(f=>f.kind).join(', '),evidence.top10.value)
  }
  const cross=await json('pyusd_account_crosscheck_20261202')
  assert.equal(cross.endpoint,reference.endpoint);assert.equal(cross.http,200);assert.equal(sha(cross.raw),cross.sha256)
  assert.equal(cross.request.method,'getMultipleAccounts');assert.equal(cross.request.params[0][0],mint)
  const bank=JSON.parse(cross.raw).result, [mintAccount,...accounts]=bank.value
  assert.equal(bank.context.slot,cross.slot);assert.equal(accounts.length,10)
  const selected=cross.accounts.map(a=>a.address)
  assert.deepEqual(cross.request.params[0].slice(1),selected)
  assert.ok(rankedSets.some(sorted=>cross.accounts.every(candidate=>sorted.some(r=>r.address===candidate.address && r.amount===candidate.browserAmount))),'Official cross-check references the published accounts and original balances')
  const issued=mintAccount.data.parsed.info
  assert.equal(issued.supply,cross.denominator)
  for(const key of ['mintAuthority','freezeAuthority']) assert.equal(issued[key],reference[key])
  let total=0n, matching=0
  for(const [i,account] of accounts.entries()) {
    const candidate=cross.accounts[i], parsed=account.data.parsed, info=parsed.info
    assert.equal(parsed.type,'account');assert.equal(account.owner,mintAccount.owner);assert.equal(info.mint,mint)
    assert.equal(info.tokenAmount.decimals,issued.decimals);assert.equal(info.tokenAmount.amount,candidate.referenceAmount)
    assert.equal(candidate.equalAtTwoObservations,candidate.browserAmount===candidate.referenceAmount)
    total+=BigInt(info.tokenAmount.amount);if(candidate.equalAtTwoObservations)matching++
  }
  assert.equal(String(total),cross.numerator);assert.equal(matching,cross.equalBalanceCount)
  const supply=BigInt(issued.supply), rounded=(total*1000000n+supply/2n)/supply
  assert.equal(String(rounded/10000n)+'.'+String(rounded%10000n).padStart(4,'0'),cross.percent)
  console.log('Official mint and ten nominated token accounts in one bank, slot',cross.slot,'share',cross.percent+'%')
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) await verifyRelease()

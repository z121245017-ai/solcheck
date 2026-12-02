import {describe,it,expect,vi} from 'vitest'
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {SOL,USDC,isMintAddress,fromDexUrl,rpcUrl} from '../packages/core/address.mjs'
import {facts,topAccounts,choosePool,windowFlow} from '../packages/core/metrics.mjs'
import {score,makeReport,markdown,CREDIT} from '../packages/core/report.mjs'
import {fromCapture,liveCheck,resolvePool,GT,PRO,RPC,HOLDERS_RPC} from '../packages/core/sources.mjs'

const raw=readFileSync(new URL('../packages/core/data/solana_snapshot_20261202.json',import.meta.url),'utf8')
const archive=JSON.parse(raw), fingerprint=createHash('sha256').update(raw).digest('hex')
const digest=s=>createHash('sha256').update(s).digest('hex')
const rows=archive.tokens.map(t=>({mint:t.mint,obs:Object.fromEntries(Object.entries(t.receipts).map(([k,r])=>[k,fromCapture(k,r)]))}))
const active=rows.find(t=>t.obs.token.data.data.attributes.symbol==='CLAUDIA'), mint=active.mint
const at=archive.finishedAt
const f=()=>structuredClone(facts(mint,active.obs,at))
const ctrl=m=>{
  const obs=structuredClone(active.obs),v=obs.mint.data.result.value
  v.owner='TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb'
  Object.assign(v.data.parsed.info,m)
  return score(facts(mint,obs,at)).cards[0]
}
const http=(data,status=200)=>new Response(JSON.stringify(data),{status})
describe('base58 identities and DEX navigation',()=>{
  it.each([SOL,USDC,mint,'1'.repeat(32)])('accepts a 32-byte public key %s',a=>expect(isMintAddress(a)).toBe(true))
  it.each(['',null,undefined,'1'.repeat(31),'1'.repeat(33),'z'.repeat(44),'x'.repeat(2000),' '+SOL,SOL+' ',SOL+'\n',SOL.slice(0,12)+' '+SOL.slice(13),SOL.replace('S','0'),SOL.replace('S','O'),SOL.replace('S','I'),SOL.replace('S','l')])('rejects invalid or ambiguous input',a=>expect(isMintAddress(a)).toBe(false))
  it.each([
    ['https://jup.ag/swap/SOL-'+mint,mint],['https://jup.ag/tokens/'+mint,mint],
    ['https://jup.ag/swap?buy='+mint,mint],['https://raydium.io/swap/?outputMint='+mint,mint],
    ['https://birdeye.so/token/'+mint+'?chain=solana',mint],['https://pump.fun/coin/'+mint,mint]
  ])('extracts the target mint from %s',(url,address)=>expect(fromDexUrl(url)).toEqual({kind:'mint',address}))
  it.each(['https://dexscreener.com/solana/','https://raydium.io/liquidity/?pool_id='])('returns an unresolved pool for %s',base=>expect(fromDexUrl(base+mint)).toEqual({kind:'pool',address:mint}))
  it.each(['https://dexscreener.com/ethereum/'+mint,'https://birdeye.so/token/'+mint+'?chain=eth','https://pump.fun.example/coin/'+mint,'https://example.com/?q='+mint,'file:///coin/'+mint,'https://someone@jup.ag/tokens/'+mint,'https://jup.ag/docs/'+mint])('ignores unrelated page %s',url=>expect(fromDexUrl(url)).toBeNull())
  it('rejects insecure/custom login endpoints',()=>{for(const x of ['http://rpc.example','https://me:pw@rpc.example','https://rpc.example/#x']) expect(()=>rpcUrl(x)).toThrow()})
})
describe('mint controls, supply and asset identity',()=>{
  it.each([{mintAuthority:SOL},{freezeAuthority:SOL},{extensions:[{extension:'permanentDelegate',state:{delegate:SOL}}]},
    {extensions:[{extension:'nonTransferable',state:{}}]},
    {extensions:[{extension:'transferFeeConfig',state:{olderTransferFee:{transferFeeBasisPoints:0},newerTransferFee:{transferFeeBasisPoints:501}}}]}])('flags active Token-2022 controls',info=>expect(ctrl(info).status).toBe('AVOID'))
  it('explains a fee of exactly 5% and future fee schedules',()=>expect(ctrl({extensions:[{extension:'transferFeeConfig',state:{olderTransferFee:{transferFeeBasisPoints:500},newerTransferFee:{transferFeeBasisPoints:0}}}]}).status).toBe('CAUTION'))
  it('does not clear unknown extensions or missing schedules',()=>{
    for(const ext of [{extension:'transferHook',state:{}},{extension:'transferFeeConfig',state:{}},{extension:'permanentDelegate',state:{}}])
      expect(ctrl({extensions:[ext]}).status).toBe('UNKNOWN')
  })
  it('rejects a token account or non-token program as a mint',()=>{
    for(const change of [v=>v.data.parsed.type='account',v=>v.owner=SOL]){
      const obs=structuredClone(active.obs);change(obs.mint.data.result.value)
      const x=facts(mint,obs,at);expect(x.nonMint).toBe(true);expect(score(x).cards[0].status).toBe('UNKNOWN')
    }
  })
  it('preserves raw u64, decimals=9 and exact Top-10 numerator',()=>{
    const max=18446744073709551615n, each=max/11n
    const blob=Array.from({length:11},()=>({amount:each.toString(),decimals:9}))
    blob.unshift({amount:'0',decimals:9})
    const h=topAccounts(blob,String(max));expect(h.numerator).toBe(String(each*10n));expect(h.denominator).toBe(String(max));expect(h.pct).toBe('90.9091')
  })
  it('compares the exact rational value at the 50% boundary',()=>{
    const max=18446744073709551614n, x=f(), r=topAccounts([{amount:String(max/2n+1n)}],String(max))
    expect(r.pct).toBe('50.0000');x.top=r;expect(score(x).cards[2].status).toBe('AVOID')
  })
  it.each([[[],'0'],[[{amount:'1'}],'0'],[[{amount:'2'}],'1'],[[{amount:'NaN'}],'1'],[[{amount:'0'}],'10']])('returns unknown for invalid amounts or supply',(accounts,supply)=>expect(topAccounts(accounts,supply)).toBeNull())
  it('uses RPC accounts when available and falls back to real indexed distribution',()=>{
    const obs=structuredClone(active.obs)
    obs.largest={ok:true,endpoint:HOLDERS_RPC+' · getTokenLargestAccounts',data:{result:{value:[{address:SOL,amount:'15',decimals:6}]}}}
    obs.supply={ok:true,endpoint:HOLDERS_RPC+' · getTokenSupply',data:{result:{value:{amount:'100',decimals:6}}}}
    expect(facts(mint,obs,at).top).toMatchObject({basis:'RPC token accounts',pct:'15.0000'})
    obs.largest.ok=false;expect(facts(mint,obs,at).top.basis).toMatch(/distribution/)
  })
})
describe('pool arithmetic and transaction direction',()=>{
  it('uses independent token-scoped quote-side counters without inverting twice',()=>{
    const s=rows.find(r=>r.mint===SOL), x=facts(SOL,s.obs,at)
    expect(x.pool.quote).toBe(true);expect(x.day.sells).toBe(139);expect(x.trades.sold).toBe(139);expect(x.trades.bought).toBe(20)
  })
  it('validates identity before ranking the deepest available pool',()=>{
    const pools=structuredClone(active.obs.pools.data.data),chosen=choosePool(pools,mint)
    expect(chosen).toBeTruthy()
    expect(choosePool([{attributes:{address:SOL,reserve_in_usd:'999999999999999'},relationships:{}},...pools],mint)).toEqual(chosen)
  })
  it('uses capture time for age and computes both size estimates',()=>{
    const x=f();expect(x.ageHours).toBeCloseTo((Date.parse(at)-Date.parse(x.pool.created))/3600000,8)
    expect(x.impact.map(i=>i.size)).toEqual([100,1000]);expect(x.impact[1].pct).toBeGreaterThan(x.impact[0].pct)
  })
  it.each([[{ageHours:23.999},1],[{reserve:9999.99},1],[{hour:{share:85.01,buys:14,sells:86}},3]])('flags hard risk boundary',(patch,i)=>{const x=f();Object.assign(x,patch);expect(score(x).cards[i].status).toBe('AVOID')})
  it('does not cross strict risk boundaries at equality',()=>{const x=f();x.ageHours=24;x.reserve=10000;x.hour.share=85;expect(score(x).cards[1].status).toBe('CAUTION');expect(score(x).cards[3].status).toBe('CAUTION')})
  it('requires observed flow, valid fdv and an interpretable sample',()=>{
    const obs=structuredClone(active.obs);obs.token.data.data.attributes.fdv_usd='0'
    let x=facts(mint,obs,at);expect(x.depthToFdv).toBeNull();expect(x.capToFdv).toBeNull();expect(score(x).verdict).toBe('CAUTION')
    expect(windowFlow({transactions:{h1:{buys:0,sells:0}},volume_usd:{h1:0}},'h1').share).toBeNull()
    x=f();x.trades=null;expect(score(x).cards[3].status).toBe('UNKNOWN')
    x=f();x.trades.flagged=2;expect(score(x).cards[3].status).toBe('CAUTION')
  })
  it('keeps empty sources and missing evidence amber',()=>{const a=makeReport(mint,{},at,'Fixture');expect(a.verdict).toBe('CAUTION');expect(a.cards.every(c=>c.status==='UNKNOWN')).toBe(true)})
})
describe('real archive and report fidelity',()=>{
  it('verifies every archived HTTP response and the full archive',()=>{
    expect(digest(archive.discovery.raw)).toBe(archive.discovery.sha256)
    expect(archive.tokens).toHaveLength(6)
    for(const t of archive.tokens) for(const r of Object.values(t.receipts)) if(r.raw) expect(digest(r.raw)).toBe(r.sha256)
    expect(fingerprint).toBe('514d6971fc866c782650629c31e370b199e6916e22b8bfd7690ae3168c771c49')
  })
  it.each(rows)('preserves every exported report field',r=>{
    const report=makeReport(r.mint,r.obs,at,'Frozen snapshot',fingerprint),md=markdown(report)
    expect(JSON.parse(md.match(/```json\n([\s\S]*?)\n```/)[1])).toEqual(report);expect(md).toContain(CREDIT.url);expect(report.sources.every(s=>s.at)).toBe(true)
  })
  it('separates observed CLEAR, CAUTION and AVOID examples',()=>{
    const verdict=s=>{const a=rows.find(t=>t.obs.token.data.data.attributes.symbol===s);return score(facts(a.mint,a.obs,at)).verdict}
    expect([verdict('CLAUDIA'),verdict('Bonk'),verdict('BUFFETT')]).toEqual(['CLEAR','CAUTION','AVOID'])
  })
})
describe('network degradation and Analyst routing',()=>{
  it.each([429,500])('records HTTP %d as missing',async n=>{
    const a=await liveCheck(mint,{fetcher:async()=>http({},n)});expect(a.verdict).toBe('CAUTION');expect(a.cards.filter(c=>c.status==='UNKNOWN')).toHaveLength(5);expect(a.sources.some(s=>s.status===n)).toBe(true)
  })
  it('survives timeouts, rejected RPC and invalid JSON',async()=>{
    const hanging=(url,options)=>new Promise((_,reject)=>options.signal.addEventListener('abort',()=>reject(new DOMException('timeout','AbortError'))))
    const a=await liveCheck(mint,{fetcher:hanging,perRequestMs:15,budgetMs:45});expect(a.sources.some(s=>s.detail==='Timed out')).toBe(true)
    const b=await liveCheck(mint,{fetcher:async url=>url===RPC?http({error:{code:-32004}}):new Response('unexpected')})
    expect(b.verdict).toBe('CAUTION');expect(b.sources.some(s=>s.detail==='Provider error -32004')).toBe(true)
    expect(b.sources.some(s=>s.detail==='Unreadable JSON')).toBe(true)
  })
  it('keeps a test credential on the exact Pro origin and redacts custom endpoint details',async()=>{
    const calls=[], marker='test-only-local-marker',rpc='https://rpc.example.invalid/private-route?token=test-value'
    const fake=async(url,options)=>{calls.push({url,options});if(url.startsWith(PRO))return http({},403);return http({data:[]})}
    const a=await liveCheck(mint,{key:marker,rpc,fetcher:fake})
    expect(a.mode).toMatch(/public fallback/)
    expect(calls.filter(c=>c.url.startsWith(PRO)).every(c=>c.options.headers['x-cg-pro-api-key']===marker && c.options.redirect==='error')).toBe(true)
    expect(calls.filter(c=>!c.url.startsWith(PRO)).every(c=>!('x-cg-pro-api-key' in c.options.headers))).toBe(true)
    for(const text of [marker,'private-route','test-value']) expect(markdown(a)).not.toContain(text)
    expect(a.sources.some(s=>s.provider==='CoinGecko Analyst'&&!s.ok)).toBe(true)
  })
  it('uses Analyst holders, token metadata, price and selected pool trades',async()=>{
    const paths=[]
    const fake=async(url,o)=>{
      paths.push(url)
      if([RPC,HOLDERS_RPC].includes(url)){const key={getAccountInfo:'mint',getTokenLargestAccounts:'largest',getTokenSupply:'supply'}[JSON.parse(o.body).method];return http(active.obs[key].data||{error:{code:-1}})}
      if(url.includes('top_holders'))return http({data:{id:'solana_'+mint,type:'top_holder',attributes:{last_updated_at:at,holders:Array.from({length:10},(_,i)=>({rank:i+1,percentage:'1.2345'})).reverse()}}})
      if(url.includes('simple/token_price'))return http({[mint]:{usd:1.23}})
      const k=url.includes('/trades')?'trades':url.includes('/pools?')?'pools':url.endsWith('/info')?'info':'token'
      return http(active.obs[k].data)
    }
    const a=await liveCheck(mint,{key:'unit-test-placeholder',fetcher:fake})
    expect(a.mode).toMatch(/Live · Analyst/);expect(a.facts.top.pct).toBe('12.34500000');expect(a.facts.price).toBe(1.23)
    expect(paths.some(u=>u.startsWith(PRO)&&u.endsWith('/trades'))).toBe(true)
  })
  it('rejects invalid input before any request and verifies DEX pair-to-mint identity',async()=>{
    const no=vi.fn();await expect(liveCheck('bad',{fetcher:no})).rejects.toThrow();expect(no).not.toHaveBeenCalled()
    const p=choosePool(active.obs.pools.data.data,mint)
    expect(await resolvePool(p.attributes.address,{fetcher:async()=>http({data:p})})).toBe(mint)
    await expect(resolvePool(SOL,{fetcher:async()=>http({data:p})})).rejects.toThrow(/verify/)
  })
})

describe('source identity and freshness',()=>{
  it('does not credit a different mint with a CoinGecko listing',()=>{
    const obs=structuredClone(active.obs);obs.token.data.data.id='solana_'+SOL;obs.info.data.data.attributes.address=SOL
    expect(facts(mint,obs,at).listedId).toBeNull()
  })
  it('treats stale indexed holder data and malformed extension lists as unknown',()=>{
    const obs=structuredClone(active.obs);obs.info.data.data.attributes.holders.last_updated='2020-01-01T00:00:00Z'
    expect(facts(mint,obs,at).top).toBeNull()
    expect(ctrl({extensions:{unexpected:true}}).status).toBe('UNKNOWN')
  })
})

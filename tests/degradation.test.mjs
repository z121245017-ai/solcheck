import {describe,it,expect,vi,afterEach} from 'vitest'
import {SOL,USDC} from '../packages/core/address.mjs'
import {GT,PRO,RPC,HOLDERS_RPC,liveCheck} from '../packages/core/sources.mjs'
import {markdown} from '../packages/core/report.mjs'

const at='2026-12-02T05:00:00Z'
const json=(data,status=200)=>Response.json(data,{status})
const attrs={address:USDC,holders:{last_updated:at,distribution_percentage:{top_10:'45'}}}
const market=url=>json(url.includes('/pools?')?{data:[]}:{data:{id:'solana_'+USDC,attributes:attrs}})
const mint=()=>json({jsonrpc:'2.0',id:1,result:{context:{slot:2},value:{
  owner:'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA',
  data:{parsed:{type:'mint',info:{isInitialized:true,mintAuthority:null,freezeAuthority:null}}}
}}})
const wait=signal=>new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true}))
afterEach(()=>vi.useRealTimers())

describe('offline provider transitions',()=>{
  it.each([undefined,'',' \t ',null])('uses no Analyst endpoint or header for key %j',async key=>{
    const fetcher=vi.fn(async url=>url.startsWith(GT)?market(url):json({},429))
    const report=await liveCheck(USDC,{key,fetcher})
    expect(report.mode).toBe('Live · public API + RPC')
    expect(fetcher).toHaveBeenCalledTimes(7)
    for(const [url,options] of fetcher.mock.calls) {
      expect(url.startsWith(PRO)).toBe(false)
      expect(options.headers).not.toHaveProperty('x-cg-pro-api-key')
      expect(options).toMatchObject({cache:'no-store',credentials:'omit',redirect:'error'})
    }
  })
  it.each([
    ['rate limit',()=>json({},429)],['invalid JSON',()=>new Response('{')],
    ['wrong shape',()=>json({data:[]})],['no identity',()=>json({data:{attributes:{}}})],['other mint',()=>json({data:{id:'solana_'+SOL,attributes:attrs}})],
    ['provider failure',()=>json({error:{code:429}})]
  ])('preserves failed Analyst info and uses public distribution after %s',async(_,failure)=>{
    vi.useFakeTimers({now:Date.parse(at),toFake:['Date']})
    const fetcher=async url=>url.startsWith(PRO)&&url.endsWith('/info')?failure():url.startsWith(GT)?market(url):json({},429)
    const report=await liveCheck(USDC,{key:'offline-fixture',fetcher})
    expect(report.sources.filter(s=>s.check==='info').map(s=>[s.provider,s.ok])).toEqual([
      ['CoinGecko Analyst',false],['GeckoTerminal',true]
    ])
    expect(report.fieldEvidence.top10).toMatchObject({kind:'indexed',value:'45'})
    expect(markdown(report)).not.toContain('offline-fixture')
    expect(report.archiveSha256).toBeNull()
  })
  it('keeps both 429 receipts without an unbounded retry loop',async()=>{
    const fetcher=vi.fn(async()=>json({},429))
    const report=await liveCheck(USDC,{key:'offline-fixture',fetcher})
    expect(fetcher).toHaveBeenCalledTimes(11)
    expect(report.sources.filter(s=>s.status===429)).toHaveLength(11)
    expect(report.sources.filter(s=>s.check==='pools').map(s=>s.provider)).toEqual(['CoinGecko Analyst','GeckoTerminal'])
    expect(report.cards.every(c=>c.status==='UNKNOWN')).toBe(true)
    expect(report.pendingChecks).toEqual([])
    expect(report.rawResponses).toEqual({})
  })
  it('spends no request when both deadlines have elapsed',async()=>{
    const fetcher=vi.fn()
    const report=await liveCheck(USDC,{fetcher,budgetMs:0})
    expect(fetcher).not.toHaveBeenCalled()
    expect(report.sources.filter(s=>s.detail==='Time budget reached')).toHaveLength(7)
    expect(report.liveStatus).toBe('complete')
  })
  it('recovers the mint after a timed-out official read and keeps the attempted source',async()=>{
    vi.useFakeTimers({now:Date.parse(at)})
    const fetcher=async(url,options)=>{
      if (url===RPC) return wait(options.signal)
      if (url===HOLDERS_RPC) return JSON.parse(options.body).method==='getAccountInfo'?mint():json({},429)
      return market(url)
    }
    const run=liveCheck(USDC,{fetcher,perRequestMs:50,budgetMs:200})
    await vi.advanceTimersByTimeAsync(50)
    const report=await run
    expect(report.sources.filter(s=>s.check==='mint').map(s=>s.detail)).toEqual(['Timed out',null])
    expect(report.fieldEvidence.freezeAuthority).toMatchObject({kind:'on-chain',value:null})
    expect(vi.getTimerCount()).toBe(0)
  })
  it('uses dated evidence after a custom RPC timeout without contacting other RPCs',async()=>{
    vi.useFakeTimers({now:Date.parse(at)})
    const rpc='https://rpc.example.invalid/fixture'
    const fetcher=vi.fn(async(url,options)=>url===rpc?wait(options.signal):market(url))
    const run=liveCheck(USDC,{rpc,fetcher,rpcBudgetMs:40})
    await vi.advanceTimersByTimeAsync(40)
    const report=await run
    expect(report.sources.filter(s=>s.detail==='Timed out')).toHaveLength(3)
    expect(fetcher.mock.calls.filter(([,o])=>o.body).map(([url])=>url)).toEqual([rpc,rpc,rpc])
    expect(report.fieldEvidence.top10.kind).toBe('indexed')
    expect(markdown(report)).not.toContain(rpc)
  })
  it('does not echo a text error code from a private provider',async()=>{
    const marker='fixture-private'
    const report=await liveCheck(USDC,{rpc:'https://rpc.example.invalid/'+marker,fetcher:async()=>json({error:{code:marker}})})
    expect(report.sources.find(s=>s.check==='mint').detail).toBe('Provider error unknown')
    expect(markdown(report)).not.toContain(marker)
  })
  it('does not advertise Analyst mode for a malformed price and failed reads',async()=>{
    const fetcher=async url=>url.includes('simple/token_price')?json({[USDC]:{usd:'unavailable'}}):json({},429)
    const report=await liveCheck(USDC,{fetcher,key:'offline-fixture'})
    expect(report.mode).toMatch(/public fallback/)
    expect(report.facts.price).toBeNull()
  })
  it('never upgrades a missing source to a historical CLEAR on complete network loss',async()=>{
    const report=await liveCheck(USDC,{fetcher:async()=>{throw Error('offline')}})
    expect(report).toMatchObject({archiveSha256:null,verdict:'CAUTION',liveStatus:'complete',pendingChecks:[]})
    expect(report.sources.every(s=>!s.ok)).toBe(true)
    expect(report.cards.every(c=>c.status==='UNKNOWN')).toBe(true)
  })
})

import {describe,expect,it} from 'vitest'
import {createHash} from 'node:crypto'
import {USDC,SOL} from '../packages/core/address.mjs'
import {HOLDERS_RPC,RPC,liveCheck} from '../packages/core/sources.mjs'
import {markdown} from '../packages/core/report.mjs'

const program='TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb'
const info={isInitialized:true,mintAuthority:SOL,freezeAuthority:null,decimals:6,supply:'1000'}
const account=(fields=info,type='mint')=>({owner:program,data:{parsed:{type,info:fields}}})
const envelope=(value,slot=20)=>({jsonrpc:'2.0',id:1,result:{context:{slot},value}})
const send=(data,status=200)=>new Response(JSON.stringify(data,null,1)+'\n',{status})
const rows=Array.from('23456789ABCDE',(digit,i)=>({address:'1'.repeat(31)+digit,decimals:6,amount:String(i===12?0:i+1)}))
const balances=()=>send(envelope(rows,22))
const rejected=()=>send({},403)
const waitForAbort=({signal})=>new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(new DOMException('deadline','AbortError')),{once:true}))
const digest=body=>createHash('sha256').update(body).digest('hex')

async function check(overrides={},settings={}) {
  const calls=[]
  const routes={
    official:rejected, mint:()=>send(envelope(account())), largest:balances,
    supply:()=>send(envelope({amount:'1000',decimals:6},21)),
    info:()=>send({data:{id:'solana_'+USDC,attributes:{
      address:USDC,mint_authority:'yes',freeze_authority:'no',
      holders:{last_updated:new Date().toISOString(),distribution_percentage:{top_10:'12.3456'}}
    }}}), ...overrides
  }
  const fetcher=async(url,options)=>{
    const method=options.body && JSON.parse(options.body).method
    const route=method ? url===RPC?'official':({getAccountInfo:'mint',getTokenSupply:'supply',getTokenLargestAccounts:'largest'})[method]
      : url.endsWith('/info')?'info':'market'
    calls.push({url,route,method})
    return routes[route]?routes[route](options):send({data:[]})
  }
  return {report:await liveCheck(USDC,{...settings,fetcher}),calls}
}

describe('public mint controls and token-account concentration',()=>{
  it('keeps the 403, selects only the successful source, and exports verifiable original bytes',async()=>{
    const {report,calls}=await check()
    expect(calls.filter(c=>c.url===RPC).map(c=>c.method)).toEqual(['getAccountInfo'])
    expect(calls.filter(c=>c.url===HOLDERS_RPC).map(c=>c.method).sort()).toEqual(['getAccountInfo','getTokenLargestAccounts','getTokenSupply'])
    expect(report.sources.filter(s=>s.check==='mint').map(s=>s.status)).toEqual([403,200])
    expect(report.fieldEvidence.mintAuthority).toMatchObject({kind:'on-chain',value:SOL,sources:[{path:'result.value.data.parsed.info.mintAuthority',endpoint:HOLDERS_RPC+' · getAccountInfo',slot:20}]})
    expect(report.fieldEvidence.freezeAuthority).toMatchObject({kind:'on-chain',value:null})
    expect(report.fieldEvidence.top10).toMatchObject({kind:'on-chain',value:'7.5000',sources:[{check:'largest',slot:22},{check:'supply',slot:21}]})
    expect(report.facts.top).toMatchObject({count:10,numerator:'75',denominator:'1000'})
    for(const field of Object.values(report.fieldEvidence)) for(const ref of field.sources) {
      expect(digest(report.rawResponses[ref.check])).toBe(ref.sha256)
      expect(report.sources.some(s=>s.ok && s.check===ref.check && s.sha256===ref.sha256 && s.endpoint===ref.endpoint)).toBe(true)
    }
    expect(Object.keys(report.rawResponses).sort()).toEqual(['largest','mint','supply'])
  })

  it.each([
    ['timed-out transport',waitForAbort],
    ['provider error',()=>send({jsonrpc:'2.0',id:1,error:{code:-32005}})],
    ['missing slot',()=>send({jsonrpc:'2.0',id:1,result:{value:account()}})],
    ['wrong response ID',()=>send({...envelope(account()),id:99})],
    ['opaque token program data',()=>send(envelope({owner:program,data:['AA==','base64']}))]
  ])('recovers from %s at the official mint endpoint',async(_,official)=>{
    const {report}=await check({official},{perRequestMs:35,budgetMs:250})
    expect(report.sources.filter(s=>s.check==='mint').map(s=>s.ok)).toEqual([false,true])
    expect(report.fieldEvidence.mintAuthority.sources[0].endpoint).toBe(HOLDERS_RPC+' · getAccountInfo')
  })

  it.each([null,account({...info,isInitialized:false}),account(info,'account')])('respects an authoritative missing or non-mint result',async value=>{
    const {report,calls}=await check({official:()=>send(envelope(value))})
    expect(calls.filter(c=>c.route==='mint')).toHaveLength(0)
    expect(report.facts.nonMint).toBe(true)
    expect(Object.values(report.fieldEvidence).every(f=>f.kind==='unavailable')).toBe(true)
  })

  it.each([{}, {mintAuthority:'malformed'}])('separates an unknown authority from explicit on-chain null',async partial=>{
    const {mintAuthority,...other}=info
    const {report}=await check({official:()=>send(envelope(account({...other,...partial})))})
    expect(report.fieldEvidence.mintAuthority).toMatchObject({kind:'indexed',value:'yes',sources:[{check:'info',path:'data.attributes.mint_authority',slot:null}]})
    expect(report.fieldEvidence.freezeAuthority).toMatchObject({kind:'on-chain',value:null,sources:[{check:'mint',slot:20}]})
    expect(report.cards[0].status).toBe('UNKNOWN')
  })

  it.each([
    ['duplicate account',rows.map((r,i)=>i===1?{...r,address:rows[0].address}:r)],
    ['decimal mismatch',rows.map(r=>({...r,decimals:5}))],
    ['invalid address',rows.map((r,i)=>i===0?{...r,address:'not-a-public-key'}:r)]
  ])('uses the dated index when the largest-account set has a %s',async(_,bad)=>{
    const {report}=await check({largest:()=>send(envelope(bad))})
    expect(report.fieldEvidence.top10).toMatchObject({kind:'indexed',value:'12.3456',sources:[{check:'info',provider:'GeckoTerminal',path:'data.attributes.holders.distribution_percentage.top_10'}]})
    expect(report.facts.top.asOf).toBeTruthy()
    expect(report.rawResponses.largest).toBeUndefined()
  })

  it('uses the mint supply only when the mint and balances share a provider',async()=>{
    const same=await check({supply:()=>send(envelope({amount:'1000',decimals:300}))})
    expect(same.report.fieldEvidence.top10).toMatchObject({kind:'on-chain',sources:[{check:'largest'},{check:'mint',path:'result.value.data.parsed.info.supply'}]})
    const other=await check({supply:rejected,official:()=>send(envelope(account()))})
    expect(other.report.fieldEvidence.top10.kind).toBe('indexed')
  })

  it('keeps a custom RPC exclusive and its route and response body out of exports',async()=>{
    const marker='private-rpc-test-marker'
    const custom='https://rpc.example.invalid/custom?access='+marker
    const {report,calls}=await check({mint:()=>send({...envelope(account()),debug:marker})},{rpc:custom})
    expect(calls.filter(c=>c.method).map(c=>c.url)).toEqual([custom,custom,custom])
    expect(Object.keys(report.rawResponses)).toEqual([])
    expect(report.fieldEvidence.top10.kind).toBe('on-chain')
    expect(report.fieldEvidence.mintAuthority.sources[0].endpoint).toBe('Custom HTTPS RPC · getAccountInfo')
    for(const value of [custom,marker,'rpc.example.invalid']) expect(markdown(report)).not.toContain(value)
  })
})

describe('reports while slower RPC reads are in flight',()=>{
  it('exports the provisional index and replaces it with a verified token-account fraction',async()=>{
    let release
    const held=new Promise(resolve=>{release=resolve})
    const stages=[]
    const {report}=await check({largest:async()=>{await held;return balances()}},{
      budgetMs:130,rpcBudgetMs:1500,onProgress:part=>{
        stages.push(part)
        if(part.liveStatus==='provisional') release()
      }
    })
    expect(stages.map(r=>r.liveStatus)).toEqual(['checking','provisional'])
    const provisional=stages.at(-1)
    expect(provisional.mode).toContain('provisional')
    expect(provisional.pendingChecks).toEqual(['largest'])
    expect(provisional.fieldEvidence.top10).toMatchObject({kind:'indexed',value:'12.3456'})
    expect(markdown(provisional)).toContain('"liveStatus": "provisional"')
    expect(report.liveStatus).toBe('complete')
    expect(report.pendingChecks).toEqual([])
    expect(report.fieldEvidence.top10).toMatchObject({kind:'on-chain',value:'7.5000'})
  })

  it('keeps the final index explicitly attributed when the extended deadline expires',async()=>{
    const {report}=await check({largest:waitForAbort},{budgetMs:80,rpcBudgetMs:170})
    expect(report.liveStatus).toBe('complete')
    expect(report.pendingChecks).toEqual([])
    expect(report.sources.find(s=>s.check==='largest')).toMatchObject({ok:false,detail:'Timed out'})
    expect(report.fieldEvidence.mintAuthority.kind).toBe('on-chain')
    expect(report.fieldEvidence.top10.sources[0].provider).toBe('GeckoTerminal')
  })
})

import {describe,expect,it} from 'vitest'
import {SOL,USDC} from '../packages/core/address.mjs'
import {choosePool,facts,number,topAccounts,windowFlow} from '../packages/core/metrics.mjs'
import {score} from '../packages/core/report.mjs'

const at='2026-12-02T00:00:00.000Z'
const ago=ms=>new Date(Date.parse(at)-ms).toISOString()
const result=data=>({ok:true,data:{data}})
const report=observations=>facts(USDC,observations,at)
const state=(f,id)=>score(f).cards.find(c=>c.id===id).status
const leg=mint=>({data:{id:'solana_'+mint}})
function pool(address,reserve,side='base_token') {
  return {id:'solana_'+address,attributes:{address,reserve_in_usd:reserve,pool_created_at:ago(168*3600000),
    fdv_usd:1000000,market_cap_usd:500000,volume_usd:{h24:10}},relationships:{[side]:leg(USDC)}}
}
const pools=(...rows)=>report({pools:result(rows),token:result({id:'solana_'+USDC,attributes:{coingecko_coin_id:'usd-coin'}})})
const token='1'.repeat(31)+'A'

describe('pool eligibility, depth and scoring',()=>{
  it('ranks the quote side by numeric depth without changing the input order',()=>{
    const rows=[pool(SOL,'99999'),pool(token,'100000','quote_token')]
    expect(choosePool(rows,USDC)).toBe(rows[1])
    expect(rows[0].attributes.address).toBe(SOL)
    expect(pools(...rows)).toMatchObject({pageCount:2,pool:{quote:true,address:token},reserve:100000})
  })
  it('keeps the first pool on identical depths',()=>{
    expect(pools(pool(SOL,100000),pool(token,'100000')).pool.address).toBe(SOL)
  })
  it('counts repeated pools only once for listing history',()=>{
    const f=pools(pool(SOL,200000),pool(SOL,200000))
    expect(f.pageCount).toBe(1)
    expect(state(f,'identity')).toBe('CAUTION')
  })
  it.each([
    ['null',null],['missing address',{relationships:{base_token:leg(USDC)}}],
    ['invalid address',pool('xyz',1e8)],['inconsistent ID',{...pool(token,1e8),id:'solana_'+SOL}],
    ['two identical legs',{...pool(token,1e8),relationships:{base_token:leg(USDC),quote_token:leg(USDC)}}],
    ['unrelated pool',{...pool(token,1e8),relationships:{base_token:leg(token)}}]
  ])('ignores %s on the same page',(_,invalid)=>{
    const f=pools(invalid,pool(SOL,7500))
    expect(f.pageCount).toBe(1)
    expect(f.pool.address).toBe(SOL)
    expect(state(f,'liquidity')).toBe('AVOID')
  })
  it.each(['0x10000','-50','Infinity','1e309',' ','12,345',true,null])('does not rank invalid reserve %j above zero',bad=>{
    expect(number(bad)).toBeNull()
    expect(pools(pool(token,bad),pool(SOL,0)).pool.address).toBe(SOL)
  })
  it.each([
    [0,'AVOID'],['9999.99','AVOID'],['1e4','CAUTION'],[99999.99,'CAUTION'],
    [100000,'CLEAR'],[Number.MAX_VALUE,'CLEAR'],[null,'UNKNOWN']
  ])('classifies reserve %s', (depth,want)=>{
    const f=pools(pool(SOL,depth))
    expect(state(f,'liquidity')).toBe(want)
    for(const {pct} of f.impact) {
      if (depth===null || depth===0) expect(pct).toBeNull()
      else expect(pct).toBeGreaterThan(0)
    }
  })
  it.each([[249999,'CAUTION'],[250000,'CLEAR']])('applies thin FDV ratio cutoff at %d', (depth,want)=>{
    const row=pool(SOL,depth)
    row.attributes.fdv_usd=1e10
    expect(state(pools(row),'liquidity')).toBe(want)
  })
  it('keeps overflowed ratios unavailable before and after JSON export',()=>{
    const row=pool(SOL,Number.MAX_VALUE)
    row.attributes.fdv_usd=Number.MIN_VALUE
    const f=pools(row)
    expect(f.depthToFdv).toBeNull()
    expect(f.capToFdv).toBeNull()
    expect(state(f,'liquidity')).toBe('UNKNOWN')
  })
  it.each([[0.1,1],[0,Number.MAX_VALUE],[Number.MAX_SAFE_INTEGER,1]])('rejects non-counts %s + %s',(buys,sells)=>{
    expect(windowFlow({transactions:{h1:{buys,sells}}},'h1').share).toBeNull()
  })
  it('skips null trades and rejects overflow in a directional sum',()=>{
    const trade={attributes:{from_token_address:USDC,block_timestamp:at,volume_in_usd:1e308}}
    expect(report({trades:result([null,trade])}).trades.sold).toBe(1)
    expect(report({trades:result([trade,trade])}).trades).toBeNull()
  })
})

describe('concentration arithmetic',()=>{
  it.each([
    ['overlarge denominator','1','18446744073709551616'],['overlarge amount','18446744073709551616','18446744073709551615'],
    ['exponent','1e2','1000'],['signed amount','+2','8'],['fraction','0.1','100']
  ])('rejects %s',(_,amount,supply)=>expect(topAccounts([{amount}],supply)).toBeNull())
  it('rejects an impossible total even if the ten largest alone fit',()=>{
    expect(topAccounts(Array.from({length:11},()=>({amount:'10'})),'100')).toBeNull()
  })
  it.each([
    ['3300000000000000000','CLEAR'],['3300000000000000001','CAUTION'],
    ['5000000000000000000','CAUTION'],['5000000000000000001','AVOID']
  ])('uses exact u64 numerator %s despite rounding',(amount,want)=>{
    const top=topAccounts([{amount}],'10000000000000000000')
    expect(state({...report({}),top},'holders')).toBe(want)
  })
  function index(value,age=0) {
    return result({id:'solana_'+USDC,attributes:{holders:{last_updated:ago(age),distribution_percentage:{top_10:value}}}})
  }
  it.each([
    ['33.000000000000000001','CAUTION'],['50.000000000000001','AVOID'],['100.000000000000001','UNKNOWN'],
    ['0xff','UNKNOWN'],['100','AVOID'],['0','CLEAR']
  ])('preserves indexed threshold %s',(value,want)=>{
    expect(state(report({info:index(value)}),'holders')).toBe(want)
  })
  it.each([[172800000,true],[172800001,false],[-60000,true],[-60001,false]])('enforces distribution age %d ms',(age,usable)=>{
    expect(Boolean(report({info:index('30',age)}).top)).toBe(usable)
  })
  function ranked(last) {
    const holders=Array.from({length:10},(_,i)=>({rank:i+1,percentage:i===9?last:'5'}))
    return result({id:'solana_'+USDC,attributes:{holders}})
  }
  it('does not truncate the ninth decimal before comparing ranked shares',()=>{
    const f=report({holders:ranked('5.000000001')})
    expect(f.top.pct).toBe('50.000000001')
    expect(state(f,'holders')).toBe('AVOID')
  })
  it.each(['55.000000001','-1',undefined])('falls back from invalid ranked total ending in %s',last=>{
    expect(report({holders:ranked(last),info:index('34')}).top.basis).toMatch(/distribution/)
  })
  it.each(['partial','duplicate tenth'])('falls back instead of trusting %s ranks',reason=>{
    const holders=ranked('1'), list=holders.data.data.attributes.holders
    if(reason==='partial') delete list[1].rank
    else list.push({rank:10,percentage:'35'})
    expect(report({holders,info:index('41')}).top).toMatchObject({pct:'41'})
  })
  it('refuses an anonymous token listing even when the ticker matches',()=>{
    const f=report({token:result({attributes:{symbol:'USDC',coingecko_coin_id:'usd-coin'}})})
    expect(f.listedId).toBeNull()
  })
  it('handles a null ranked row without throwing',()=>{
    const holders=ranked('1')
    holders.data.data.attributes.holders[3]=null
    expect(report({holders}).top).toBeNull()
  })
})

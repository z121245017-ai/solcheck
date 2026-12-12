import {describe,it,expect} from 'vitest'
import {USDC,SOL,isMintAddress,fromDexUrl} from '../packages/core/address.mjs'
import {resolvePool} from '../packages/core/sources.mjs'

const leading='1'.repeat(31)
const signature='3'.repeat(44)+USDC
describe('exact 32-byte decoding',()=>{
  it.each([
    ['31 zero bytes plus 0x01',leading+'2',true],
    ['31 zero bytes plus 0xff',leading+'5Q',true],
    ['31 zero bytes plus 0x0100',leading+'5R',false],
    ['30 zero bytes plus 0x0100',leading.slice(1)+'5R',true],
    ['one leading zero and 31 full bytes','1'+'z'.repeat(42),true],
    ['one zero too many','11'+'z'.repeat(42),false],
    ['last byte truncated',SOL.slice(0,-1),false],
    ['two characters truncated',USDC.slice(0,-2),false],
    ['another valid key sharing a prefix',USDC.slice(0,-1),true],
    ['signature ending in a valid mint',signature,false],
    ['zero-width separator',SOL.slice(0,9)+'\u200b'+SOL.slice(9),false],
    ['full-width one',leading+'１',false],
    ['address object',new String(SOL),false]
  ])('%s',(_,raw,want)=>expect(isMintAddress(raw)).toBe(want))
})

describe('DEX route boundaries',()=>{
  it.each([
    ['output pair','jup.ag/ultra/USDC-SOL',SOL,'mint'],
    ['Jupiter token','www.jup.ag/token/'+USDC+'?ref=SOL',USDC,'mint'],
    ['two matching outputs','swap.jup.ag/?outputMint='+SOL+'&buy=SOL',SOL,'mint'],
    ['Raydium output','app.raydium.io/swap/?outputCurrency=USDC',USDC,'mint'],
    ['Raydium position','raydium.io/liquidity/increase?poolId='+SOL,SOL,'pool'],
    ['pair query ignored','www.dexscreener.com/solana/'+SOL+'?embed=1',SOL,'pool'],
    ['trailing slash','pump.fun/coin/'+USDC+'/',USDC,'mint'],
    ['chain absent','birdeye.so/token/'+SOL+'#chart',SOL,'mint'],
    ['exact path beats tracking URL','pump.fun/coin/'+SOL+'?ref=https://jup.ag/tokens/'+USDC,SOL,'mint']
  ])('%s',(_,path,address,kind)=>expect(fromDexUrl('https://'+path)).toEqual({address,kind}))
  it.each([
    ['nested URL','jup.ag/swap/https://pump.fun/coin/'+USDC],
    ['encoded route','jup.ag/swap/https%3A%2F%2Fpump.fun%2Fcoin%2F'+SOL],
    ['extra path','jup.ag/ultra/pool/'+SOL],
    ['signing payload','jup.ag/swap/SOL-'+signature],
    ['non-pair suffix','jup.ag/swap/xyz-abc-'+SOL],
    ['conflicting outputs','jup.ag/swap?buy='+SOL+'&outputMint='+USDC],
    ['query conflicts with route','jup.ag/swap/SOL-USDC?buy=SOL'],
    ['duplicate buy','jup.ag/swap?buy=SOL&buy=USDC'],
    ['unsupported port','pump.fun:8443/coin/'+SOL],
    ['ambiguous chain','birdeye.so/token/'+SOL+'?chain=solana&chain=eth'],
    ['unrelated Raydium page','raydium.io/help?pool_id='+SOL],
    ['pool alias','dexscreener.com/solana/USDC'],
    ['pool signature','dexscreener.com/solana/'+signature],
    ['duplicate pools','raydium.io/liquidity?pool_id='+SOL+'&poolId='+USDC],
    ['bare ticker','pump.fun/coin/SOL'],
    ['wrapper outside DEX','example.invalid/?url=https://pump.fun/coin/'+SOL],
    ['nested query','jup.ag/swap?outputMint='+encodeURIComponent('https://pump.fun/coin/'+SOL)],
    ['unexpected encoded slash','pump.fun/coin/%2F'+SOL],
    ['double separator','pump.fun/coin//'+SOL],
    ['username trick','jup.ag@pump.fun/coin/'+SOL]
  ])('ignores %s',(_,path)=>expect(fromDexUrl('https://'+path)).toBeNull())
  it.each([
    ['bare base',USDC,undefined],
    ['other network','eth_'+USDC,undefined],
    ['wrong pair ID','solana_'+USDC,'solana_'+USDC],
    ['non-string base',42,undefined]
  ])('rejects %s in pair resolution',async(_,base,id)=>{
    const data={id,attributes:{address:SOL},relationships:{base_token:{data:{id:base}}}}
    await expect(resolvePool(SOL,{fetcher:async()=>Response.json({data})})).rejects.toThrow(/verify/)
  })
})

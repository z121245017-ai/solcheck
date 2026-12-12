import {PROGRAMS,isMintAddress} from './address.mjs'

export function number(value) {
  if (typeof value!=='number' && (typeof value!=='string' || !/^(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(value))) return null
  const n = Number(value)
  return Number.isFinite(n) && n >= 0 ? n : null
}
export const rawAmount = x => typeof x==='string' && /^\d{1,20}$/.test(x) && BigInt(x)<=18446744073709551615n
const ratioOf = (a,b) => a!==null && b>0 && Number.isFinite(a/b) ? a/b : null

// Keep decimal strings exact even if Number rounds them onto 33, 50 or 100.
const scale = 10n ** 18n
function percentUnits(value) {
  if (!['string','number'].includes(typeof value) || !/^\d{1,3}(?:\.\d{1,18})?$/.test(String(value))) return null
  const [whole,frac='']=String(value).split('.')
  const units=BigInt(whole)*scale+BigInt(frac.padEnd(18,'0'))
  return units<=100n*scale ? units : null
}
export function exceedsShare(share,limit) {
  return share.numerator!==undefined
    ? BigInt(share.numerator)*100n > BigInt(limit)*BigInt(share.denominator)
    : percentUnits(share.pct) > BigInt(limit)*scale
}

export function topAccounts(rows, rawSupply) {
  if (!Array.isArray(rows) || !rows.length || !rawAmount(rawSupply) || BigInt(rawSupply) === 0n) return null
  const supply = BigInt(rawSupply)
  if (rows.some(r => !r || !rawAmount(r.amount))) return null
  const addresses=rows.map(r=>r.address).filter(a=>a!==undefined)
  if (addresses.some(a=>!isMintAddress(a)) || new Set(addresses).size!==addresses.length) return null
  const amounts = rows.map(r => BigInt(r.amount)).filter(v => v > 0n).sort((a,b) => a === b ? 0 : a > b ? -1 : 1)
  const total = amounts.slice(0,10).reduce((a,b) => a+b,0n)
  if (!amounts.length || amounts.reduce((sum,n)=>sum+n,0n)>supply) return null
  const scaled = (total * 1000000n + supply/2n) / supply
  const pct = String(scaled / 10000n) + '.' + String(scaled % 10000n).padStart(4,'0')
  return {pct, numerator:total.toString(), denominator:rawSupply, count:Math.min(10,amounts.length), basis:'RPC token accounts'}
}

function analystHolders(attrs, count) {
  const rows = attrs?.holders ?? attrs?.token_holders_list
  if (!Array.isArray(rows) || !rows.length || (rows.length < 10 && number(count) !== rows.length)) return null
  const hasRanks=rows.some(row=>row?.rank!==undefined)
  if (hasRanks && rows.some(row=>!Number.isSafeInteger(row?.rank) || row.rank<1)) return null
  const ranked=hasRanks ? [...rows].sort((a,b)=>a.rank-b.rank) : rows
  const top = ranked.slice(0,10)
  if (hasRanks && (top.some((r,i)=>r.rank!==i+1) || ranked[10]?.rank<=10)) return null
  const percentages=top.map(r=>percentUnits(r?.percentage))
  if (percentages.includes(null)) return null
  const units=percentages.reduce((sum,n)=>sum+n,0n)
  if (units>100n*scale) return null
  const fraction=String(units%scale).padStart(18,'0').replace(/0+$/,'').padEnd(8,'0')
  const pct=String(units/scale)+'.'+fraction
  return {pct, count:top.length, basis:'CoinGecko ranked holders',asOf:attrs.last_updated_at ?? null}
}

function matchingPools(pools,mint) {
  if (!Array.isArray(pools)) return []
  const key='solana_'+mint
  return pools.filter(p=>{
    const address=p?.attributes?.address
    if (!isMintAddress(address) || (p.id!==undefined && p.id!=='solana_'+address)) return false
    const base=p.relationships?.base_token?.data?.id, quote=p.relationships?.quote_token?.data?.id
    return (base===key)!==(quote===key)
  })
}

function deepest(rows) {
  // Prefer usable depth, keep first-page order on a tie, retain partial evidence if all depths are missing.
  const depth=p=>number(p?.attributes.reserve_in_usd) ?? -1
  return rows.reduce((best,p)=>!best || depth(p)>depth(best) ? p : best,null)
}

export function choosePool(pools,mint) {
  return deepest(matchingPools(pools,mint))
}

function permissions(account) {
  const parsed=account?.data?.parsed
  if (!PROGRAMS.has(account?.owner) || parsed?.type !== 'mint' || parsed.info?.isInitialized !== true) return null
  const info=parsed.info
  const extensions=Array.isArray(info.extensions) ? info.extensions : []
  const fees=[], delegates=[], restrictions=[], unknown=[]
  if (Object.hasOwn(info,'extensions') && !Array.isArray(info.extensions)) unknown.push('unreadable extensions')
  for (const row of extensions) {
    if (!row || typeof row!=='object') { unknown.push('unreadable extension');continue }
    const {extension,state}=row
    if (extension === 'permanentDelegate') {
      if (!state || !Object.hasOwn(state,'delegate')) unknown.push('unreadable delegate')
      else if (state.delegate) delegates.push(state.delegate)
    } else if (extension === 'transferFeeConfig') {
      for (const key of ['olderTransferFee','newerTransferFee']) {
        const rate=number(state?.[key]?.transferFeeBasisPoints)
        if (rate === null) unknown.push('unreadable transfer fee')
        else fees.push({schedule:key,bps:rate,epoch:state[key].epoch})
      }
    } else if (extension === 'nonTransferable' || (extension === 'defaultAccountState' && String(state?.state).toLowerCase()==='frozen')) {
      restrictions.push(extension)
    } else if (!['metadataPointer','tokenMetadata','mintCloseAuthority','groupPointer','groupMemberPointer','tokenGroup','tokenGroupMember','interestBearingConfig','scaledUiAmountConfig','defaultAccountState'].includes(extension)) {
      unknown.push(extension || 'unreadable extension')
    }
  }
  const known=k=>Object.hasOwn(info,k) && (info[k]===null || isMintAddress(info[k]))
  const mintKnown=known('mintAuthority'),freezeKnown=known('freezeAuthority')
  return {program:account.owner,mintAuthorityKnown:mintKnown,freezeAuthorityKnown:freezeKnown,
    mintAuthority:mintKnown?info.mintAuthority:null,freezeAuthority:freezeKnown?info.freezeAuthority:null,
    complete:mintKnown && freezeKnown && !unknown.length,
    decimals:info.decimals,supply:info.supply,fees,delegates,restrictions,unknown,extensions:extensions.map(e=>e?.extension || 'unreadable')}
}

export function windowFlow(attrs, window) {
  const counts=attrs?.transactions?.[window]
  // Token-scoped pool listings already express buys/sells from the requested mint’s side.
  const buys=number(counts?.buys), sells=number(counts?.sells)
  const volume=number(attrs?.volume_usd?.[window])
  const share=Number.isSafeInteger(buys) && Number.isSafeInteger(sells) && Number.isSafeInteger(buys+sells) && buys+sells>0 ? 100*sells/(buys+sells) : null
  return {buys,sells,volume,share}
}

function recentTrades(rows, mint, at) {
  if (!Array.isArray(rows)) return null
  let sold=0, bought=0, sellUsd=0, buyUsd=0, largestUsd=0, unknownUsd=0, flagged=0
  const end=Date.parse(at)
  for (const t of rows) {
    const a=t?.attributes || {}, time=Date.parse(a.block_timestamp)
    if (!Number.isFinite(time) || time>end+60000 || time<end-86400000) continue
    const selling=a.from_token_address===mint, buying=a.to_token_address===mint
    if (selling === buying) continue
    const amount=number(a.volume_in_usd)
    if (a.is_anomalous === true) flagged++
    if (amount===null) unknownUsd++
    if (selling) { sold++; sellUsd+=amount ?? 0 } else { bought++; buyUsd+=amount ?? 0 }
    largestUsd=Math.max(largestUsd, amount ?? 0)
  }
  if (!Number.isFinite(sellUsd) || !Number.isFinite(buyUsd)) return null
  return {sold,bought,sellUsd,buyUsd,largestUsd,unknownUsd,flagged,returned:rows.length}
}

export function tokenAttributes(row,mint) {
  const attrs=row?.attributes
  if (!attrs || typeof attrs!=='object' || Array.isArray(attrs)) return null
  if (row.id===undefined && attrs.address===undefined) return null
  if (row.id!==undefined && row.id!=='solana_'+mint) return null
  if (attrs.address!==undefined && attrs.address!==mint) return null
  return attrs
}

export function facts(mint, records, at) {
  const payload=k => records[k]?.ok ? records[k].data : null
  const attrs=k => tokenAttributes(payload(k)?.data,mint) || {}
  const token=attrs('token'), info=attrs('info')
  const pools=payload('pools')?.data, matches=matchingPools(pools,mint), pool=deepest(matches), p=pool?.attributes
  const quote=pool?.relationships?.quote_token?.data?.id === 'solana_'+mint
  const account=payload('mint')?.result?.value, chain=permissions(account)
  const nonMint=!!payload('mint') && (!account || !PROGRAMS.has(account.owner)
    || account.data?.parsed?.type!=='mint' || account.data.parsed.info?.isInitialized===false)
  const balances=payload('largest')?.result?.value, supply=payload('supply')?.result?.value
  const rpcHost=k=>records[k]?.endpoint?.split(' · ')[0]
  function ratio(amount,decimals,source) {
    if (!Array.isArray(balances) || !rpcHost('largest') || rpcHost('largest')!==rpcHost(source)) return null
    if (!Number.isInteger(decimals) || decimals<0 || decimals>255 || balances.some(r=>r?.decimals!==decimals)) return null
    const share=topAccounts(balances,amount)
    return share && {...share,denominatorSource:source}
  }
  const rpcHold=ratio(supply?.amount,supply?.decimals,'supply') || ratio(chain?.supply,chain?.decimals,'mint')
  const distribution=info.holders?.distribution_percentage?.top_10
  const indexAge=Date.parse(at)-Date.parse(info.holders?.last_updated)
  const indexed=percentUnits(distribution)!==null && indexAge>=-60000 && indexAge<=48*3600000 ? {pct:String(distribution),basis:records.info?.provider==='CoinGecko Analyst'?'CoinGecko Analyst holder distribution':'GeckoTerminal holder distribution',asOf:info.holders?.last_updated ?? null} : null
  const top=nonMint ? null : analystHolders(attrs('holders'),info.holders?.count) || rpcHold || indexed
  const created=p?.pool_created_at, age=(Date.parse(at)-Date.parse(created))/3600000
  const reserve=number(p?.reserve_in_usd),fdv=number(token.fdv_usd ?? p?.fdv_usd),cap=number(token.market_cap_usd ?? p?.market_cap_usd)
  const price=number(payload('price')?.[mint]?.usd ?? token.price_usd)
  const pageCount=Array.isArray(pools) ? new Set(matches.map(row=>row.attributes.address)).size : null
  return {mint,symbol:String(token.symbol || info.symbol || 'Unknown token').slice(0,32),name:String(token.name || info.name || 'Solana mint').slice(0,96),
    chain, mintSlot:payload('mint')?.result?.context?.slot ?? null,
    nonMint,
    top,largestSlot:payload('largest')?.result?.context?.slot ?? null,supplySlot:payload('supply')?.result?.context?.slot ?? null,
    reserve,fdv,cap,price,listedId:token.coingecko_coin_id || info.coingecko_coin_id || null,score:number(info.gt_score),security:{mint:info.mint_authority ?? null,freeze:info.freeze_authority ?? null,honeypot:info.is_honeypot ?? null},
    pool:pool ? {address:p.address,name:p.name,created,quote,venue:pool.relationships?.dex?.data?.id ?? null}:null,
    ageHours:Number.isFinite(age) && age>=0 ? age : null,pageCount, depthToFdv:ratioOf(reserve,fdv),
    capToFdv:ratioOf(cap,fdv),
    impact:[100,1000].map(size=>({size,pct:reserve>0 ? 100*size/(reserve/2+size) : null})),
    hour:windowFlow(p,'h1'),day:windowFlow(p,'h24'),trades:recentTrades(payload('trades')?.data,mint,at)}
}

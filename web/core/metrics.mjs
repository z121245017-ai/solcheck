import {PROGRAMS,isMintAddress} from './address.mjs'

export function number(value) {
  if (!['string','number'].includes(typeof value) || String(value).trim() === '') return null
  const n = Number(value)
  return Number.isFinite(n) && n >= 0 ? n : null
}
const integer = x => typeof x === 'string' && /^\d+$/.test(x)
const numericPercent = n => number(n) !== null && Number(n) <= 100

export function topAccounts(rows, rawSupply) {
  if (!Array.isArray(rows) || !rows.length || !integer(rawSupply) || BigInt(rawSupply) === 0n) return null
  const supply = BigInt(rawSupply)
  if (rows.some(r => !r || !integer(r.amount))) return null
  const addresses=rows.map(r=>r.address).filter(a=>a!==undefined)
  if (addresses.some(a=>!isMintAddress(a)) || new Set(addresses).size!==addresses.length) return null
  const amounts = rows.map(r => BigInt(r.amount)).filter(v => v > 0n).sort((a,b) => a === b ? 0 : a > b ? -1 : 1)
  const total = amounts.slice(0,10).reduce((a,b) => a+b,0n)
  if (!amounts.length || total > supply) return null
  const scaled = (total * 1000000n + supply/2n) / supply
  const pct = String(scaled / 10000n) + '.' + String(scaled % 10000n).padStart(4,'0')
  return {pct, numerator:total.toString(), denominator:rawSupply, count:Math.min(10,amounts.length), basis:'RPC token accounts'}
}

function analystHolders(attrs, count) {
  const rows = attrs?.holders ?? attrs?.token_holders_list
  if (!Array.isArray(rows) || !rows.length || (rows.length < 10 && number(count) !== rows.length)) return null
  const ranked=rows.every(row=>Number.isInteger(row?.rank)) ? [...rows].sort((a,b)=>a.rank-b.rank) : rows
  const top = ranked.slice(0,10)
  if (top.some((r,i)=>r?.rank!==undefined && r.rank!==i+1)) return null
  if (top.some(r => !numericPercent(r.percentage) || !/^\d+(?:\.\d+)?$/.test(String(r.percentage)))) return null
  const units = top.reduce((sum,r) => {
    const [whole,frac=''] = String(r.percentage).split('.')
    return sum + BigInt(whole)*100000000n + BigInt((frac+'00000000').slice(0,8))
  },0n)
  if (units > 10000000000n) return null
  const pct = String(units/100000000n)+'.'+String(units%100000000n).padStart(8,'0')
  return {pct, count:top.length, basis:'CoinGecko ranked holders',asOf:attrs.last_updated_at ?? null}
}

export function choosePool(pools, mint) {
  if (!Array.isArray(pools)) return null
  const key = 'solana_'+mint
  const candidates = pools.filter(p => p?.attributes?.address && ['base_token','quote_token'].some(side => p.relationships?.[side]?.data?.id === key))
  return candidates.sort((a,b) => (number(b.attributes.reserve_in_usd) ?? -1) - (number(a.attributes.reserve_in_usd) ?? -1))[0] || null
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
  const share=buys !== null && sells !== null && buys+sells > 0 ? 100*sells/(buys+sells) : null
  return {buys,sells,volume,share}
}

function recentTrades(rows, mint, at) {
  if (!Array.isArray(rows)) return null
  let sold=0, bought=0, sellUsd=0, buyUsd=0, largestUsd=0, unknownUsd=0, flagged=0
  const end=Date.parse(at)
  for (const t of rows) {
    const a=t.attributes || {}, time=Date.parse(a.block_timestamp)
    if (!Number.isFinite(time) || time>end+60000 || time<end-86400000) continue
    const selling=a.from_token_address===mint, buying=a.to_token_address===mint
    if (selling === buying) continue
    const amount=number(a.volume_in_usd)
    if (a.is_anomalous === true) flagged++
    if (amount===null) unknownUsd++
    if (selling) { sold++; sellUsd+=amount ?? 0 } else { bought++; buyUsd+=amount ?? 0 }
    largestUsd=Math.max(largestUsd, amount ?? 0)
  }
  return {sold,bought,sellUsd,buyUsd,largestUsd,unknownUsd,flagged,returned:rows.length}
}

export function facts(mint, records, at) {
  const payload=k => records[k]?.ok ? records[k].data : null
  const attrs=k => {
    const row=payload(k)?.data
    if (!row || (row.id && row.id!=='solana_'+mint) || (row.attributes?.address && row.attributes.address!==mint)) return {}
    return row.attributes || {}
  }
  const token=attrs('token'), info=attrs('info')
  const pools=payload('pools')?.data, pool=choosePool(pools,mint), p=pool?.attributes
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
  const indexed=numericPercent(distribution) && indexAge>=-60000 && indexAge<=48*3600000 ? {pct:String(distribution),basis:records.info?.provider==='CoinGecko Analyst'?'CoinGecko Analyst holder distribution':'GeckoTerminal holder distribution',asOf:info.holders?.last_updated ?? null} : null
  const top=nonMint ? null : analystHolders(attrs('holders'),info.holders?.count) || rpcHold || indexed
  const created=p?.pool_created_at, age=(Date.parse(at)-Date.parse(created))/3600000
  const reserve=number(p?.reserve_in_usd),fdv=number(token.fdv_usd ?? p?.fdv_usd),cap=number(token.market_cap_usd ?? p?.market_cap_usd)
  const price=number(payload('price')?.[mint]?.usd ?? token.price_usd)
  const pageCount=Array.isArray(pools) ? pools.filter(x=>['base_token','quote_token'].some(s=>x.relationships?.[s]?.data?.id==='solana_'+mint)).length : null
  return {mint,symbol:String(token.symbol || info.symbol || 'Unknown token').slice(0,32),name:String(token.name || info.name || 'Solana mint').slice(0,96),
    chain, mintSlot:payload('mint')?.result?.context?.slot ?? null,
    nonMint,
    top,largestSlot:payload('largest')?.result?.context?.slot ?? null,supplySlot:payload('supply')?.result?.context?.slot ?? null,
    reserve,fdv,cap,price,listedId:token.coingecko_coin_id || info.coingecko_coin_id || null,score:number(info.gt_score),security:{mint:info.mint_authority ?? null,freeze:info.freeze_authority ?? null,honeypot:info.is_honeypot ?? null},
    pool:pool ? {address:p.address,name:p.name,created,quote,venue:pool.relationships?.dex?.data?.id ?? null}:null,
    ageHours:Number.isFinite(age) && age>=0 ? age : null,pageCount, depthToFdv:reserve!==null && fdv>0 ? reserve/fdv : null,
    capToFdv:cap!==null && fdv>0 ? cap/fdv : null,
    impact:[100,1000].map(size=>({size,pct:reserve>0 ? 100*size/(reserve/2+size) : null})),
    hour:windowFlow(p,'h1'),day:windowFlow(p,'h24'),trades:recentTrades(payload('trades')?.data,mint,at)}
}

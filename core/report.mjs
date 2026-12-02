import {facts} from './metrics.mjs'
export const CREDIT = {label:'Data provided by CoinGecko',url:'https://www.coingecko.com/en/api/',onchainLabel:'Powered by GeckoTerminal',onchainUrl:'https://www.geckoterminal.com/'}
const fmt = new Intl.NumberFormat('en-US',{maximumFractionDigits:1})
export const usd = v => v === null ? 'unavailable' : '$'+fmt.format(v)
const pct = v => v === null ? 'unavailable' : fmt.format(Number(v))+'%'
const card = (id,title,status,answer) => ({id,title,status,answer})

function authority(f) {
  const c=f.chain, title='Can someone print more or freeze my tokens?'
  if (!c) return card('control',title,'UNKNOWN',f.nonMint ? 'The chain did not return an initialized token mint at this address.' : (['yes','no'].includes(f.security?.mint) && ['yes','no'].includes(f.security?.freeze) ? 'The index reports mint '+f.security.mint+' and freeze '+f.security.freeze+'. The chain could not confirm the controls.' : 'The chain could not confirm who controls this token.'))
  const flags=[]
  if (c.mintAuthority) flags.push('create more tokens')
  if (c.freezeAuthority) flags.push('freeze accounts')
  if (c.delegates.length) flags.push('move tokens out of accounts')
  if (c.restrictions.length) flags.push('block transfers')
  const rate=Math.max(0,...c.fees.map(fee=>fee.bps))
  if (rate>500) flags.push('charge up to '+pct(rate/100)+' to transfer')
  if (flags.length) return card('control',title,'AVOID','Its rules allow someone to '+flags.join(' and ')+'.')
  if (!c.complete) return card('control',title,'UNKNOWN','Some control settings could not be interpreted.')
  if (rate>0) return card('control',title,'CAUTION','Transfers can cost up to '+pct(rate/100)+' in token fees.')
  return card('control',title,'CLEAR','Nobody can create more units or freeze a token account through these mint controls.')
}
function liquidity(f) {
  const title='Could I sell after buying?'
  if (f.reserve!==null && f.reserve<10000) return card('liquidity',title,'AVOID','The deepest pool found holds only '+usd(f.reserve)+'. Even a small sale may move the price.')
  if (f.ageHours!==null && f.ageHours<24) return card('liquidity',title,'AVOID','The deepest pool found is under a day old. Its exit liquidity has little history.')
  if (f.reserve===null || f.ageHours===null || f.depthToFdv===null) return card('liquidity',title,'UNKNOWN','Pool depth, age or token value could not be fully checked.')
  if (f.reserve<100000 || f.ageHours<168 || (f.depthToFdv<0.001 && f.reserve<250000)) return card('liquidity',title,'CAUTION','The deepest pool found holds '+usd(f.reserve)+' and has traded for '+Math.floor(f.ageHours/24)+' days. A larger sale could move the price.')
  return card('liquidity',title,'CLEAR','The deepest pool found holds '+usd(f.reserve)+' and has traded for '+Math.floor(f.ageHours/24)+' days.')
}
function holders(f) {
  const title='Do a few holders own most of it?', h=f.top
  if (!h) return card('holders',title,'UNKNOWN','The largest balances could not be compared with the token supply.')
  const isRpc=h.basis==='RPC token accounts'
  const group=isRpc ? 'largest token accounts' : 'largest indexed holders'
  const many=h.count ?? 10
  const threshold = x => h.numerator ? BigInt(h.numerator)*100n > BigInt(x)*BigInt(h.denominator) : Number(h.pct)>x
  return card('holders',title,threshold(50)?'AVOID':threshold(33)?'CAUTION':'CLEAR',
    'The '+many+' '+group+' hold '+pct(h.pct)+' of supply. Exchange and pool accounts can be included.')
}
function pressure(f) {
  const title='Are people rushing to sell?', h=f.hour,d=f.day,t=f.trades
  if (h.share!==null && h.share>85) return card('pressure',title,'AVOID',pct(h.share)+' of the last hour’s '+(h.buys+h.sells)+' swaps sold this token in the selected pool.')
  if (h.share===null || d.share===null || h.volume===null || d.volume===null || !t || !t.bought&&!t.sold || t.unknownUsd) return card('pressure',title,'UNKNOWN','There is too little verified trading activity to judge selling pressure.')
  if (t.flagged>0 || h.share>65 || d.share>70 || (t.sold+t.bought>=5 && t.sellUsd>4*t.buyUsd && t.sellUsd>1000) || (f.reserve>0 && t.largestUsd>f.reserve*.1))
    return card('pressure',title,'CAUTION','Selling or an unusual trade stands out. '+pct(h.share)+' of last-hour swaps sold this token.')
  return card('pressure',title,'CLEAR','Sellers made '+pct(h.share)+' of last-hour swaps and '+pct(d.share)+' over the day in this pool.')
}
function identity(f) {
  const title='Does this token have a track record?'
  if (f.security.honeypot===true || f.security.honeypot==='yes') return card('identity',title,'AVOID','CoinGecko flags possible restrictions on selling this token.')
  if (!f.listedId || f.pageCount===null || f.capToFdv===null || f.day.volume===null || f.reserve===null || f.reserve<=0)
    return card('identity',title,'UNKNOWN',!f.listedId ? 'No CoinGecko listing was verified for this exact address. A familiar name can be copied.' : 'The listing matches, but some market evidence is missing.')
  const turnover=f.day.volume/f.reserve
  if (f.pageCount<2 || f.capToFdv<.15 || f.capToFdv>1.25 || turnover>30)
    return card('identity',title,'CAUTION','The address is listed, but the pool count, trading volume or token valuation deserves a closer look.')
  return card('identity',title,'CLEAR','This exact address is listed on CoinGecko. We found '+f.pageCount+' pools on the first page.')
}

export function score(f) {
  const cards=[authority(f),liquidity(f),holders(f),pressure(f),identity(f)]
  const verdict=cards.some(x=>x.status==='AVOID')?'AVOID':cards.every(x=>x.status==='CLEAR')?'CLEAR':'CAUTION'
  const urgent=cards.find(c=>c.status==='AVOID') || cards.find(c=>c.status==='CAUTION') || cards.find(c=>c.status==='UNKNOWN')
  return {verdict,summary:urgent?.answer || 'All five checks passed on the available evidence.',cards}
}
function fieldEvidence(f,records) {
  function reference(check,path) {
    const r=records[check]
    return {check,path,provider:r?.provider ?? null,endpoint:r?.endpoint ?? null,at:r?.at ?? null,
      slot:r?.data?.result?.context?.slot ?? null,sha256:r?.sha256 ?? null}
  }
  const unavailable=()=>({kind:'unavailable',value:null,sources:[]})
  function permission(field,indexField) {
    if (f.chain?.[field+'Known']) {
      return {kind:'on-chain',value:f.chain[field],sources:[reference('mint','result.value.data.parsed.info.'+field)]}
    }
    if (!f.nonMint && ['yes','no'].includes(f.security[indexField])) {
      return {kind:'indexed',value:f.security[indexField],sources:[reference('info','data.attributes.'+indexField+'_authority')]}
    }
    return unavailable()
  }
  let top10=unavailable()
  if (f.top?.basis==='RPC token accounts') {
    const source=f.top.denominatorSource
    top10={kind:'on-chain',value:f.top.pct,sources:[reference('largest','result.value[].amount'),
      reference(source,source==='mint'?'result.value.data.parsed.info.supply':'result.value.amount')]}
  } else if (f.top?.basis==='CoinGecko ranked holders') {
    const attrs=records.holders?.data?.data?.attributes
    const key=Array.isArray(attrs?.holders)?'holders':'token_holders_list'
    top10={kind:'indexed',value:f.top.pct,sources:[reference('holders','data.attributes.'+key+'[].percentage')]}
  } else if (f.top) {
    top10={kind:'indexed',value:f.top.pct,sources:[reference('info','data.attributes.holders.distribution_percentage.top_10')]}
  }
  return {mintAuthority:permission('mintAuthority','mint'),freezeAuthority:permission('freezeAuthority','freeze'),top10}
}

export function makeReport(mint,observations,at,mode,archiveSha256=null) {
  const f=facts(mint,observations,at)
  const sources=Object.entries(observations).flatMap(([key,r])=>[...(r.attempts||[]),r].map(entry=>({
    check:key,provider:entry.provider,endpoint:entry.endpoint,at:entry.at,status:entry.status,ok:entry.ok,detail:entry.detail || null,sha256:entry.sha256 ?? null
  })))
  const evidence=fieldEvidence(f,observations)
  const rawResponses={}
  for (const field of Object.values(evidence)) {
    for (const ref of field.sources) {
      const record=observations[ref.check]
      if (record?.publicRaw) rawResponses[ref.check]=record.publicRaw
    }
  }
  return {schema:1,mode,asOf:at,archiveSha256,...score(f),facts:f,fieldEvidence:evidence,sources,rawResponses,credit:CREDIT}
}
export function markdown(report) {
  const a=report
  const lines=['# SolCheck · '+a.facts.symbol+' · '+a.verdict,'',a.summary,'','Mint: '+a.facts.mint,'','Mode: '+a.mode+' | '+a.asOf,'',
    ...a.cards.map(c=>'- **'+c.title+'** ('+c.status+') '+c.answer),'','['+a.credit.label+']('+a.credit.url+') · ['+a.credit.onchainLabel+']('+a.credit.onchainUrl+')','',
    '## Complete machine-readable card','','```json',JSON.stringify(a,null,2),'```','']
  return lines.join('\n')
}

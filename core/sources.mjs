import {isMintAddress,PROGRAMS,rpcUrl} from './address.mjs'
import {choosePool,number,rawAmount,tokenAttributes} from './metrics.mjs'
import {makeReport} from './report.mjs'

export const GT='https://api.geckoterminal.com/api/v2/networks/solana'
export const PRO='https://pro-api.coingecko.com/api/v3'
export const RPC='https://api.mainnet-beta.solana.com'
export const HOLDERS_RPC='https://moltnode.ag/solana'
const publicRpcUrls=new Set([RPC,HOLDERS_RPC])
export const builtInRpcOrigin=url=>[RPC,HOLDERS_RPC].some(endpoint=>new URL(endpoint).origin===new URL(url).origin)

function validRpcRead(method,result) {
  if (!Number.isSafeInteger(result?.context?.slot) || result.context.slot<0 || !Object.hasOwn(result,'value')) return false
  const v=result.value
  if (method==='getAccountInfo') {
    if (v===null) return true
    if (!isMintAddress(v?.owner) || !Object.hasOwn(v,'data')) return false
    // A supported program can return opaque account data when its RPC parser is unavailable.
    return !PROGRAMS.has(v.owner) || (typeof v.data?.parsed?.type==='string'
      && v.data.parsed.info!==null && typeof v.data.parsed.info==='object')
  }
  if (method==='getTokenLargestAccounts') {
    return Array.isArray(v) && v.every(row=>row && isMintAddress(row.address) && rawAmount(row.amount) && Number.isInteger(row.decimals) && row.decimals>=0 && row.decimals<=255)
  }
  return rawAmount(v?.amount) && Number.isInteger(v.decimals) && v.decimals>=0 && v.decimals<=255
}
export const hexDigest=async text=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text))),b=>b.toString(16).padStart(2,'0')).join('')
const metadata=(key,provider,endpoint)=>({key,provider,endpoint,at:new Date().toISOString(),ok:false,status:null})
export function decodeReceipt(record,raw,status,hash) {
  const result={...record,status,sha256:hash}
  if (status!==200) return {...result,detail:status?'HTTP '+status:'No response'}
  let parsed
  try { parsed=JSON.parse(raw) } catch { return {...result,detail:'Unreadable JSON'} }
  if (parsed?.error) {
    const code=Number.isSafeInteger(parsed.error.code) ? parsed.error.code : 'unknown'
    return {...result,detail:'Provider error '+code}
  }
  if (!parsed || typeof parsed!=='object' || Array.isArray(parsed) || (record.provider==='Solana RPC' && !Object.hasOwn(parsed,'result'))) return {...result,detail:'Unexpected response'}
  return {...result,ok:true,data:parsed}
}
export function fromCapture(key,rec) {
  const provider=rec.method==='POST'?'Solana RPC':'GeckoTerminal'
  return decodeReceipt({...metadata(key,provider,rec.method==='POST'?rec.url+' · '+rec.request.method:rec.url),at:rec.at},
    rec.raw,rec.http ?? null,rec.sha256 ?? null)
}

function validMarketRead(key,body,mint) {
  if (key==='price') return number(body[mint]?.usd)!==null
  if (key==='pools' || key==='trades') return Array.isArray(body.data)
  if (key==='pair') return isMintAddress(body.data?.attributes?.address)
  return tokenAttributes(body.data,mint)!==null
}

async function obtain(key,provider,url,settings,deadline,body=null,credential='') {
  const endpoint=body ? (publicRpcUrls.has(url)?url:'Custom HTTPS RPC')+' · '+body.method : url
  const stamp=metadata(key,provider,endpoint)
  const left=Math.min(settings.perRequestMs ?? 1650,deadline-Date.now())
  if (left<=0) return {...stamp,detail:'Time budget reached'}
  const timer=new AbortController(), stop=setTimeout(()=>timer.abort(),left)
  try {
    const headers={Accept:'application/json'}
    if (body) headers['Content-Type']='application/json'
    if (credential && new URL(url).origin==='https://pro-api.coingecko.com') headers['x-cg-pro-api-key']=credential
    const response=await (settings.fetcher || fetch)(url,{method:body?'POST':'GET',headers,body:body?JSON.stringify(body):undefined,signal:timer.signal,
      credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',cache:'no-store'})
    const raw=await response.text()
    const receipt=decodeReceipt({...stamp,at:new Date().toISOString()},raw,response.status,await hexDigest(raw))
    if (!body && receipt.ok && !validMarketRead(key,receipt.data,settings.mint)) {
      return {...stamp,at:receipt.at,status:response.status,sha256:receipt.sha256,detail:'Unexpected market data'}
    }
    if (body && receipt.ok && (receipt.data.jsonrpc!=='2.0' || receipt.data.id!==body.id || !validRpcRead(body.method,receipt.data.result))) {
      return {...stamp,at:receipt.at,status:response.status,sha256:receipt.sha256,detail:'Invalid RPC envelope, result or slot'}
    }
    // Only successful, public, credential-free field inputs are eligible for the full JSON export.
    if (receipt.ok && raw.length<=131072 && ((body && publicRpcUrls.has(url)) || (key==='info' && provider==='GeckoTerminal'))) {
      receipt.publicRaw=raw
    }
    return receipt
  } catch (e) {
    return {...stamp,detail:e.name==='AbortError' || timer.signal.aborted ? 'Timed out':'Network or browser access unavailable'}
  } finally { clearTimeout(stop) }
}
export async function liveCheck(mint,settings={}) {
  if (!isMintAddress(mint)) throw new Error('Enter a 32-byte Solana mint in Base58. Spaces and look-alike characters are invalid.')
  const normalized=rpcUrl(settings.rpc || RPC)
  const endpoint=normalized===rpcUrl(RPC)?RPC:normalized, started=Date.now()
  const budget=settings.budgetMs ?? 2650, deadline=started+budget
  const rpcDeadline=started+(settings.rpcBudgetMs ?? settings.budgetMs ?? 7200)
  const key=typeof settings.key==='string' ? settings.key.trim() : '', records={}
  async function rpc(name,method,params) {
    const body={jsonrpc:'2.0',id:1,method,params}
    const read=(url,ms)=>obtain(name,'Solana RPC',url,{...settings,perRequestMs:ms},rpcDeadline,body)
    const remaining=settings.perRequestMs ?? Math.max(1,rpcDeadline-Date.now())
    if (endpoint!==RPC) return read(endpoint,remaining)
    // The official public cluster disables largest accounts. Keep balances and their denominator on one provider.
    if (name!=='mint') return read(HOLDERS_RPC,remaining)
    const official=await read(RPC,Math.min(800,remaining))
    if (official.ok) return official
    const alternate=await read(HOLDERS_RPC,remaining)
    return {...alternate,attempts:[official]}
  }
  const get=(name,url,pro=false)=>obtain(name,pro?'CoinGecko Analyst':'GeckoTerminal',url,{...settings,mint},deadline,null,pro?key:'')
  async function market(name,path) {
    if (!key) return get(name,GT+path)
    const first=await get(name,PRO+'/onchain/networks/solana'+path,true)
    if (first.ok) return first
    const next=await get(name,GT+path)
    return {...next,attempts:[first]}
  }
  const tok='/tokens/'+mint, commitment={commitment:'confirmed'}
  const promises={
    mint:rpc('mint','getAccountInfo',[mint,{...commitment,encoding:'jsonParsed'}]),
    largest:rpc('largest','getTokenLargestAccounts',[mint,commitment]),
    supply:rpc('supply','getTokenSupply',[mint,commitment]),
    token:get('token',GT+tok),info:market('info',tok+'/info'),pools:market('pools',tok+'/pools?page=1')
  }
  if (key) {
    promises.holders=get('holders',PRO+'/onchain/networks/solana'+tok+'/top_holders',true)
    promises.price=get('price',PRO+'/simple/token_price/solana?contract_addresses='+mint+'&vs_currencies=usd',true)
  }
  promises.trades=promises.pools.then(async result=>{
    const p=choosePool(result.data?.data,mint)
    if (p) return market('trades','/pools/'+p.attributes.address+'/trades')
    return {...metadata('trades','GeckoTerminal',GT+'/pools/{pool}/trades'),detail:'No verified pool address'}
  })
  const pending=Object.entries(promises).map(async ([name,p])=>{ records[name]=await p })
  function current(stage) {
    const proOkay=Object.values(records).some(r=>r.ok && r.provider==='CoinGecko Analyst')
    const base=proOkay?'Live · Analyst + RPC':key?'Live · public fallback (Analyst unavailable)':'Live · public API + RPC'
    const mode=stage==='checking'?'Live · checks in progress':stage==='provisional'?base+' · provisional':base
    const report=makeReport(mint,records,new Date().toISOString(),mode)
    return {...report,liveStatus:stage,pendingChecks:Object.keys(promises).filter(k=>!Object.hasOwn(records,k))}
  }
  // The fast report stays usable while already-issued, slow mainnet reads are allowed to finish.
  const notify=(stage,ms)=>settings.onProgress ? setTimeout(()=>settings.onProgress(current(stage)),ms) : null
  const preview=notify('checking',Math.min(750,Math.floor(budget/3)))
  const checkpoint=notify('provisional',Math.min(2450,budget))
  try { await Promise.all(pending) } finally { clearTimeout(preview);clearTimeout(checkpoint) }
  return current('complete')
}
export async function resolvePool(address,options={}) {
  if (!isMintAddress(address)) throw new Error('Invalid pool address.')
  const r=await obtain('pair','GeckoTerminal',GT+'/pools/'+address,options,Date.now()+1800)
  const row=r.data?.data
  const id=row?.relationships?.base_token?.data?.id
  const mint=typeof id==='string' && id.startsWith('solana_') ? id.slice(7) : null
  if (row?.attributes?.address!==address || (row.id!==undefined && row.id!=='solana_'+address) || !isMintAddress(mint)) throw new Error('Could not verify this pool’s base token. Paste the token mint instead.')
  return mint
}

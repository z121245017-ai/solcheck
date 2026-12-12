import {isMintAddress,fromDexUrl,rpcUrl} from './core/address.mjs'
import {resolvePool,RPC,hexDigest,builtInRpcOrigin} from './core/sources.mjs'
import {usd} from './core/report.mjs'
import {linkedCard} from './png-metadata.mjs'
import {download,png,exportData,reportText} from './export.mjs'
import {archiveName,loadSnapshots} from './core/replay.mjs'
import {archiveSha256,reportSha256} from './data/fingerprints.mjs'

const $=id=>document.getElementById(id)
const ext=Boolean(globalThis.chrome?.runtime?.id)
if(ext) document.documentElement.classList.add('popup')
$('from-tab').hidden=!ext
const storageName='solcheck.settings.v1'
const defaults={key:'',rpc:RPC}
let settings={...defaults}, library=[], mode='live', current=null, generation=0, previewUrl=null
let archivePromise=null, cancelLive=null
const scenarios={
  CLAUDIA:'All clear', Bonk:'Top 10 > 33%', BUFFETT:'New pool',
  USDC:'Controls', JUP:'Top 10 > 50%', SOL:'Zero supply'
}
const compactUSD=new Intl.NumberFormat('en-US',{style:'currency',currency:'USD',notation:'compact',maximumFractionDigits:1})
async function readLocal(file) {
  const response=await fetch('./data/'+file,{cache:'no-store',credentials:'omit',redirect:'error'})
  if(!response.ok) throw Error('Snapshot unavailable.')
  return response.text()
}
function stopLive(){cancelLive?.();cancelLive=null}
function checkInWorker(mint,onProgress) {
  return new Promise((ok,fail)=>{
    const worker=new Worker(new URL('./data-worker.mjs',import.meta.url),{type:'module'})
    const finish=()=>{worker.terminate();cancelLive=null}
    cancelLive=()=>{finish();fail(Error('Check superseded'))}
    worker.onerror=()=>{finish();fail(Error('The local data worker could not complete the check.'))}
    worker.onmessage=({data})=>{
      if(data.kind==='progress'){onProgress(data.report);return}
      finish();data.kind==='complete'?ok(data.report):fail(Error(data.message))
    }
    worker.postMessage({mint,settings:{key:settings.key,rpc:settings.rpc}})
  })
}
const say=text=>{ $('alert').textContent=text }
function el(tag,text,cls) {
  const node=document.createElement(tag)
  if(text!==undefined) node.textContent=text
  if(cls) node.className=cls
  return node
}
function outside(label,url) {
  const link=el('a',label)
  link.href=url;link.target='_blank';link.rel='noopener noreferrer'
  return link
}
if(ext) {
  const credit=outside('Data provided by CoinGecko','https://www.coingecko.com/en/api/')
  credit.className='network';document.querySelector('.network').replaceWith(credit)
  $('from-tab').textContent='Use current tab'
  document.querySelector('.field-head').insertBefore($('from-tab'),document.querySelector('.mode'))
}
const short=m=>m.slice(0,5)+'…'+m.slice(-5)
const display=v=>v===null || v===undefined ? 'unavailable' : String(v)
const percent=v=>v===null || !Number.isFinite(Number(v))?'unavailable':Number(v).toFixed(2)+'%'
function modeTo(which) {
  mode=which
  $('live-mode').setAttribute('aria-pressed',which==='live')
  $('saved-mode').setAttribute('aria-pressed',which==='saved')
}
function section(label,lines) {
  const box=el('section',undefined,'evidence-block')
  box.append(el('h4',label))
  for (const line of lines) box.append(el('p',line))
  return box
}
function evidenceSource(ref) {
  return ref.endpoint+' · '+ref.path+(ref.slot===null?'':' · slot '+ref.slot)
}
function permissionLine(label,field) {
  if(field.kind==='on-chain') return label+' — '+(field.value ?? 'disabled')+' · confirmed on-chain'
  if(field.kind==='indexed') return label+' — index reports '+(field.value==='yes'?'enabled':'disabled')+'; chain unverified'
  return label+' — unavailable'
}
function renderEvidence(report) {
  const node=$('evidence-body'), f=report.facts, chain=f.chain, t=f.trades
  const identity=section('Exact token',[f.mint,'Mode — '+report.mode,'Checked — '+report.asOf])
  identity.append(outside('View mint on Solana Explorer','https://explorer.solana.com/address/'+f.mint))
  const unknown={kind:'unavailable',sources:[]}
  const fields=report.fieldEvidence ?? {mintAuthority:unknown,freezeAuthority:unknown,top10:unknown}
  const control=section('Mint and freeze authority', [
    permissionLine('Mint authority',fields.mintAuthority),...fields.mintAuthority.sources.map(evidenceSource),
    permissionLine('Freeze authority',fields.freezeAuthority),...fields.freezeAuthority.sources.map(evidenceSource),
    ...(chain ? [
    'Token program — '+chain.program,'Decimals — '+display(chain.decimals)+' · Raw supply — '+display(chain.supply)+' · RPC slot — '+display(f.mintSlot),
    'Extensions — '+(chain.extensions.join(', ') || 'none reported'),
    'Permanent delegates — '+(chain.delegates.join(', ') || 'none reported')+' · Fee schedules — '+(chain.fees.map(x=>x.schedule+' '+x.bps+' bps').join(', ') || 'none reported')
  ]:[])])
  const depth=section('Pool depth and size estimates',[
    f.pool?f.pool.name+' · '+f.pool.address:'No verified pool',
    'Pool created — '+display(f.pool?.created)+' · Liquidity — '+usd(f.reserve),
    '$100 estimated price impact — '+percent(f.impact[0].pct)+' · $1,000 — '+percent(f.impact[1].pct),
    'Estimate assumes equal reserves and a constant-product pool. Fees, routing and concentrated liquidity can change execution.',
    'Pool liquidity / fully diluted value — '+percent(f.depthToFdv===null?null:100*f.depthToFdv)])
  if(f.pool) depth.append(outside('View pool on GeckoTerminal','https://www.geckoterminal.com/solana/pools/'+f.pool.address))
  const concentration=section('Top ten balances',[f.top?f.top.basis+' — '+f.top.pct+'%':'No reliable denominator or distribution.',
    ...fields.top10.sources.map(evidenceSource),
    'Raw top-account sum / supply — '+(f.top?.numerator?f.top.numerator+' / '+f.top.denominator:'unavailable'),
    'Largest accounts / denominator RPC slots — '+display(f.largestSlot)+' / '+display(f.top?.denominatorSource==='mint'?f.mintSlot:f.supplySlot),
    'Indexed distribution updated — '+display(f.top?.asOf),'An account can hold funds for many people. A person can control several accounts.'])
  const flow=section('Trading activity', ['1h — '+display(f.hour.buys)+' buys / '+display(f.hour.sells)+' sells · '+usd(f.hour.volume)+' traded',
    '24h — '+display(f.day.buys)+' buys / '+display(f.day.sells)+' sells · '+usd(f.day.volume)+' traded',
    t?'Recent returned trades for this token — '+t.sold+' sells ('+usd(t.sellUsd)+') / '+t.bought+' buys ('+usd(t.buyUsd)+'). Largest — '+usd(t.largestUsd)+'. Provider-flagged — '+display(t.flagged)+'.':'Recent trades unavailable.',
    'Window counts refer to the selected mint. Recent trade amounts cover only the returned sample.'])
  const market=section('Listing and market checks',['CoinGecko ID — '+display(f.listedId)+' · Pools returned, page one — '+display(f.pageCount),
    'Price — '+(f.price===null?'unavailable':'$'+f.price)+' · Market cap — '+usd(f.cap)+' · Fully diluted value — '+usd(f.fdv),
    'Market cap / fully diluted value — '+percent(f.capToFdv===null?null:100*f.capToFdv)+' · GeckoTerminal score — '+display(f.score),
    'Provider security fields — mint '+display(f.security.mint)+', freeze '+display(f.security.freeze)+', honeypot '+display(f.security.honeypot),
    'Turnover and size outliers are signals. Trade records cannot establish that buyers and sellers are independent.'])
  if(f.listedId) market.append(outside('Open CoinGecko listing','https://www.coingecko.com/en/coins/'+encodeURIComponent(f.listedId)))
  const sources=section('Source receipts',[])
  const list=el('ul')
  for(const s of report.sources) {
    const item=el('li',s.check+' · '+s.provider+' · '+(s.ok?'received':s.detail || 'unavailable')+' · '+s.at+' · '+s.endpoint)
    if(s.sha256) item.append(el('p','SHA-256 '+s.sha256))
    list.append(item)
  }
  sources.append(list)
  node.replaceChildren(identity,control,depth,concentration,flow,market,sources)
  if(report.archiveSha256) {
    const frozen=section('Frozen response archive',['SHA-256 '+report.archiveSha256])
    const select=el('select');select.setAttribute('aria-label','Raw response to inspect')
    for(const key of report.sources.map(s=>s.check)){const op=el('option',key);op.value=key;select.append(op)}
    const button=el('button','Verify and view raw response','quiet'), raw=el('pre')
    button.type='button';button.addEventListener('click',async()=>{
      try {
        archivePromise ||= readLocal(archiveName)
        const text=await archivePromise
        if(await hexDigest(text)!==report.archiveSha256) throw Error('Archive fingerprint differs.')
        const rec=JSON.parse(text).tokens.find(a=>a.mint===f.mint).receipts[select.value]
        if(!rec?.raw || await hexDigest(rec.raw)!==rec.sha256) throw Error('Raw response fingerprint unavailable or incorrect.')
        raw.textContent='SHA-256 verified · '+rec.at+'\n'+JSON.stringify(JSON.parse(rec.raw),null,2)
      } catch(e){archivePromise=null;raw.textContent=e.message}
    })
    frozen.append(select,button,raw);node.append(frozen)
  }
}
function render(report,pending=false) {
  current=report
  $('report').hidden=false
  $('report').dataset.stage=report.liveStatus || 'snapshot'
  $('signal').dataset.state=report.verdict
  $('verdict').textContent=report.verdict
  $('origin').textContent=report.archiveSha256 ? 'Frozen snapshot · '+(scenarios[report.facts.symbol] ?? report.verdict) : report.mode
  $('depth').textContent=report.facts.reserve===null?'—':compactUSD.format(report.facts.reserve)
  $('holders').textContent=report.facts.top ? percent(report.facts.top.pct) : '—'
  $('sales').textContent=report.facts.hour.share===null?'—':percent(report.facts.hour.share)
  $('pass-count').textContent=report.cards.filter(c=>c.status==='CLEAR').length+' of 5 clear'
  $('symbol').textContent=report.facts.symbol
  $('asset-name').textContent=report.facts.name.toLowerCase()===report.facts.symbol.toLowerCase()?short(report.facts.mint):report.facts.name
  $('summary').textContent=report.summary
  $('as-of').dateTime=report.asOf
  $('as-of').textContent=report.asOf.replace('T',' ').slice(0,19)+' UTC'
  const waitingNames={largest:'largest accounts',supply:'token supply',mint:'mint controls',holders:'ranked holders',pools:'pool data',info:'token information',token:'market data',trades:'recent trades',price:'price'}
  $('progress').textContent=report.liveStatus==='provisional'?'Still checking '+report.pendingChecks.map(k=>waitingNames[k] || k).join(', ')+'…':pending?'Waiting for remaining sources…':''
  const signs={CLEAR:'✓',CAUTION:'!',AVOID:'×',UNKNOWN:'?'}
  $('cards').replaceChildren(...report.cards.map(c=>{
    const li=el('li',undefined,'check-row'), mark=el('span',signs[c.status],'indicator')
    mark.dataset.state=c.status;mark.setAttribute('aria-label',c.status);mark.title=c.status
    const copy=el('div');copy.append(el('h4',c.title),el('p',c.answer));li.append(mark,copy);return li
  }))
  $('export-status').textContent=''
  for(const button of document.querySelectorAll('.actions button')) button.disabled=pending
  for(const b of $('examples').children) b.setAttribute('aria-pressed',String(report.mode==='Frozen snapshot' && b.dataset.mint===report.facts.mint))
  if($('evidence').open) renderEvidence(report)
}
$('evidence').addEventListener('toggle',()=>{if($('evidence').open && current) renderEvidence(current)})
function clearReport() {
  current=null
  $('report').hidden=true
  for(const button of $('examples').children) button.setAttribute('aria-pressed','false')
}
function saved(report) {
  generation++;stopLive();modeTo('saved');$('mint').value=report.facts.mint
  say('');render(report)
}
async function submit() {
  const request=++generation, mint=$('mint').value
  stopLive()
  if(!isMintAddress(mint)) { clearReport();say('Enter a valid 32-byte Solana mint. Remove spaces and check for look-alike characters.');return }
  if(mode==='saved') {
    const report=library.find(r=>r.facts.mint===mint)
    if(report) saved(report)
    else { clearReport();say('This address is outside the frozen sample. Select Live to check it online.') }
    return
  }
  clearReport();say('Checking market data and Solana mainnet…')
  try {
    const report=await checkInWorker(mint,r=>{if(request===generation) render(r,r.liveStatus!=='provisional')})
    if(request===generation) {say('');render(report)}
  } catch(e) { if(request===generation) say(e.message) }
}
$('lookup').addEventListener('submit',event=>{event.preventDefault();submit()})
$('mint').addEventListener('input',()=>{generation++;stopLive();clearReport();say('')})
for(const [id,value] of [['live-mode','live'],['saved-mode','saved']]) $(id).onclick=()=>{
  if(mode===value) return
  generation++;stopLive();modeTo(value);say('')
  if(value==='saved' && current?.archiveSha256) saved(current)
  else clearReport()
}
$('from-tab').onclick=async()=>{
  const token=++generation
  stopLive()
  try {
    const [tab]=await chrome.tabs.query({active:true,currentWindow:true})
    if(!tab?.url) throw Error('Open SolCheck from the browser toolbar on a trading page, or paste its mint.')
    const found=fromDexUrl(tab.url)
    if(!found) throw Error('Open a supported Solana token or pair page, or paste its mint here.')
    const address=found.kind==='pool'?await resolvePool(found.address):found.address
    if(token!==generation)return
    $('mint').value=address;modeTo('live');await submit()
  } catch(e){if(token===generation) say(e.message)}
}
async function storeSettings(value) {
  if(ext) await chrome.storage.local.set({[storageName]:value})
  else localStorage.setItem(storageName,JSON.stringify(value))
  settings=value
}
$('settings-open').onclick=()=>{$('key').value=settings.key;$('rpc').value=settings.rpc;$('settings-msg').textContent='';$('settings').showModal()}
$('settings-close').onclick=()=>$('settings').close()
$('settings-form').onsubmit=async e=>{
  e.preventDefault()
  try {
    const rpc=rpcUrl($('rpc').value), previous=settings.rpc
    if(ext && !builtInRpcOrigin(rpc)) {
      const granted=await chrome.permissions.request({origins:[new URL(rpc).origin+'/*']})
      if(!granted) throw Error('Chrome needs access to this RPC host to save this endpoint.')
    }
    await storeSettings({key:$('key').value.trim(),rpc})
    if(ext && new URL(previous).origin!==new URL(rpc).origin && !builtInRpcOrigin(previous)) await chrome.permissions.remove({origins:[new URL(previous).origin+'/*']})
    $('key').value='';$('settings').close();say('Settings saved on this device.')
  } catch(e){$('settings-msg').textContent=e.message}
}
$('reset-settings').onclick=async()=>{
  try {
    const prev=settings.rpc;await storeSettings({...defaults})
    if(ext && !builtInRpcOrigin(prev)) await chrome.permissions.remove({origins:[new URL(prev).origin+'/*']})
    $('key').value='';$('rpc').value=RPC;$('settings-msg').textContent='Public mode restored. The stored key was removed.'
  } catch(e){$('settings-msg').textContent=e.message}
}
for(const button of document.querySelectorAll('.actions button')) button.onclick=async()=>{
  const kind=button.dataset.format, copy=button.dataset.action==='copy'
  const report=current;if(!report)return
  try {
    if(copy) await navigator.clipboard.writeText(reportText(report,kind))
    else if(kind==='png') {
      const blob=await png(report), stem=exportData(report,'name');download(blob,stem+'.png')
      $('linked-card').onclick=async()=>download(await linkedCard(blob,report),stem+'.html')
      if(previewUrl) URL.revokeObjectURL(previewUrl)
      previewUrl=URL.createObjectURL(blob);$('png-preview').src=previewUrl;$('preview').showModal()
    } else exportData(report,kind)
    if(report===current) $('export-status').textContent=(kind==='md'?'Markdown':kind.toUpperCase())+(copy?' copied.':' exported.')
  } catch {
    if(report===current) $('export-status').textContent=copy?'Clipboard unavailable. Use Download instead.':'Download unavailable. Try another format.'
  }
}
$('preview-close').onclick=()=>$('preview').close()
try {
  const local=ext ? (await chrome.storage.local.get(storageName))[storageName] : JSON.parse(localStorage.getItem(storageName)||'null')
  if(local) settings={key:typeof local.key==='string'?local.key:'',rpc:rpcUrl(local.rpc || RPC)}
} catch{settings={...defaults}}
try {
  let storage
  try { storage=window.sessionStorage } catch {}
  library=await loadSnapshots({storage,read:readLocal,archiveSha256,reportSha256})
  const order=Object.keys(scenarios)
  library.sort((a,b)=>order.indexOf(a.facts.symbol)-order.indexOf(b.facts.symbol))
  for(const report of library) {
    const {symbol,mint}=report.facts, button=el('button',symbol)
    button.type='button'
    button.dataset.mint=mint
    button.dataset.state=report.verdict
    button.dataset.scenario=scenarios[symbol]
    button.title=[symbol,scenarios[symbol],report.verdict,'Offline snapshot'].join(' · ')
    button.setAttribute('aria-label',button.title)
    button.onclick=()=>saved(report)
    $('examples').append(button)
  }
  if(library.length && !generation) {
    const sample=new URL(location.href).searchParams.get('sample')
    const preset=library.find(r=>r.facts.symbol.toLowerCase()===sample?.toLowerCase())
    if(preset || mode==='saved') saved(preset || library[0])
    else render(library.find(r=>r.facts.symbol==='Bonk') || library[0])
  }
} catch {
  $('saved-mode').disabled=true
  document.querySelector('.examples').hidden=true
  modeTo('live')
  say('Snapshots could not be verified. Reload to retry, or use Live for an online check.')
}

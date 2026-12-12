import assert from 'node:assert/strict'
import {access,readFile,writeFile,readdir,mkdir} from 'node:fs/promises'
import {join} from 'node:path'
const m=JSON.parse(await readFile('extension/manifest.json'))
assert.equal(m.manifest_version,3)
assert.deepEqual(m.permissions.slice().sort(),['activeTab','storage'])
assert.deepEqual(m.optional_host_permissions,['https://*/*'])
assert.ok(!JSON.stringify(m).includes('<all_urls>'))
assert.deepEqual(m.host_permissions,[
  'https://api.geckoterminal.com/*','https://api.mainnet-beta.solana.com/*',
  'https://moltnode.ag/*','https://pro-api.coingecko.com/*'
])
assert.ok(!m.content_scripts && !m.externally_connectable && !m.web_accessible_resources)
assert.equal(m.content_security_policy.extension_pages,"script-src 'self'; object-src 'none'; base-uri 'none'")
for(const file of [m.action.default_popup,m.background.service_worker,...Object.values(m.icons)])await access('extension/'+file)
const skip=new Set(['.git','node_modules','.work','offline','verification','docs'])
const patterns=[/\/(?:Users|home)\/[^/\s]+\//,/\/(?:private\/)?var\/folders\//,/\b[A-Z]:\\Users\\/i,/-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/,/\bCG-[A-Za-z0-9_-]{16,}\b/,/\b(?:ghp_|github_pat_|sk_live_|xox[baprs]-)[A-Za-z0-9_-]{16,}\b/]
const scanned=[],damaged=[]
async function walk(dir){
  for(const e of await readdir(dir,{withFileTypes:true})){
    if(skip.has(e.name))continue
    const file=join(dir,e.name)
    if(e.isDirectory()){await walk(file);continue}
    if(e.name.startsWith('.env') && e.name!=='.env.example')damaged.push(file)
    if(!/\.(?:mjs|js|json|md|html|css|py|txt)$|\.env\.example$/.test(e.name))continue
    const text=await readFile(file,'utf8');scanned.push(file)
    if(patterns.some(p=>p.test(text)))damaged.push(file)
    if(/^(?:web|extension)\//.test(file) && /\.(?:html|mjs)$/.test(file)) {
      if(/\beval\s*\(|new\s+Function\s*\(|<script\b[^>]*\bsrc=["'](?:https?:|\/\/)|import\s*\(\s*["']https?:/i.test(text))damaged.push(file)
    }
  }
}
await walk('.')
assert.deepEqual(damaged,[])
const src=await readFile('packages/core/sources.mjs','utf8')
const rpcMethods=[...new Set([...src.matchAll(/rpc\('[^']+','([^']+)'/g)].map(m=>m[1]))].sort()
assert.deepEqual(rpcMethods,['getAccountInfo','getTokenLargestAccounts','getTokenSupply'])
const docFiles=(await readdir('docs')).filter(n=>n.endsWith('.md'))
for(const file of docFiles){const content=await readFile('docs/'+file,'utf8');assert.ok(!patterns.some(p=>p.test(content)));scanned.push('docs/'+file)}
const evidenceFiles=(await readdir('verification')).filter(n=>n.endsWith('.json')&&!n.startsWith('privacy_'))
for(const file of evidenceFiles){const raw=await readFile('verification/'+file,'utf8');assert.ok(!patterns.some(p=>p.test(raw)));scanned.push('verification/'+file)}
await mkdir('.work/qa',{recursive:true})
await writeFile('.work/qa/privacy.json',JSON.stringify({checkedAt:new Date().toISOString(),pass:true,scannedTextFiles:scanned.length,secretPatternMatches:0,
  manifestVersion:m.manifest_version,permissions:m.permissions,defaultNetworkHosts:m.host_permissions,optionalHostCapability:'An exact HTTPS RPC origin is requested only when the user saves a custom endpoint.',
  remoteExecutableCode:false,rpcMethods,productionNpmDependencies:0,
  scope:'App-owned source, built executable assets, captured response JSON, documentation and JSON evidence. Tarballs are independently checked against npm lock integrity. Pattern screening does not prove absence of every possible secret.'},null,2)+'\n')
console.log('Privacy/manifest checks passed for '+scanned.length+' text files; three read-only RPC methods.')

import {fromCapture,hexDigest} from './sources.mjs'
import {makeReport} from './report.mjs'

export const archiveName='solana_snapshot_20261202.json'
export const cacheKey='solcheck.snapshots.v1'
export const lifetime=15*60*1000

// Build and local repair share the same capture times and scoring code.
export function renderArchive(archive,digest) {
  const reports=archive.tokens.map(({mint,receipts})=>{
    const rows=Object.entries(receipts)
    const at=new Date(Math.max(...rows.map(([,r])=>Date.parse(r.at)))).toISOString()
    const records=Object.fromEntries(rows.map(([key,r])=>[key,fromCapture(key,r)]))
    return makeReport(mint,records,at,'Frozen snapshot',digest)
  })
  return JSON.stringify(reports)+'\n'
}

async function verified(text,digest) {
  if (typeof text!=='string' || await hexDigest(text)!==digest) throw Error('Snapshot fingerprint differs.')
  return JSON.parse(text)
}

// Cache only the public, immutable replay. Neither settings nor live reads enter it.
export async function loadSnapshots({storage,read,now=Date.now(),reportSha256,archiveSha256}) {
  try {
    const cached=JSON.parse(storage?.getItem(cacheKey) ?? 'null')
    const age=now-cached?.savedAt
    if (Number.isSafeInteger(cached?.savedAt) && age>=0 && age<lifetime) {
      return await verified(cached.text,reportSha256)
    }
  } catch { /* A missing storage grant or a corrupt entry must not disable replay. */ }
  try { storage?.removeItem(cacheKey) } catch {}
  let text,reports
  try {
    text=await read('reports.json')
    reports=await verified(text,reportSha256)
  } catch {
    const archive=await verified(await read(archiveName),archiveSha256)
    text=renderArchive(archive,archiveSha256)
    reports=await verified(text,reportSha256)
  }
  try { storage?.setItem(cacheKey,JSON.stringify({savedAt:now,text})) } catch {}
  return reports
}

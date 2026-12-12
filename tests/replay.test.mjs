import {readFileSync} from 'node:fs'
import {describe,it,expect,vi} from 'vitest'
import {archiveName,cacheKey,lifetime,loadSnapshots,renderArchive} from '../packages/core/replay.mjs'
import {hexDigest} from '../packages/core/sources.mjs'
import {markdown,CREDIT} from '../packages/core/report.mjs'

const raw=readFileSync(new URL('../packages/core/data/'+archiveName,import.meta.url),'utf8')
const archiveSha256=await hexDigest(raw)
const text=renderArchive(JSON.parse(raw),archiveSha256)
const reportSha256=await hexDigest(text)
const now=Date.parse('2026-12-12T12:00:00Z')
const entry=(savedAt=now,textValue=text)=>JSON.stringify({savedAt,text:textValue})
function fixture(cached) {
  const values=new Map([[cacheKey,cached],['other','unrelated']])
  const storage={getItem:key=>values.get(key),setItem:(key,value)=>values.set(key,value),removeItem:key=>values.delete(key)}
  const read=vi.fn(async file=>file===archiveName?raw:text)
  return {values,read,load:(options={})=>loadSnapshots({now,archiveSha256,reportSha256,read,storage,...options})}
}
describe('time-bounded local replay',()=>{
  it('reuses only an unexpired verified entry without sliding its timestamp',async()=>{
    const cached=entry(now-lifetime+1), f=fixture(cached)
    expect(await f.load()).toHaveLength(6)
    expect(f.read).not.toHaveBeenCalled()
    expect(f.values.get(cacheKey)).toBe(cached)
  })
  it.each([
    ['TTL equality',entry(now-lifetime)],['stale data',entry(now-lifetime-1)],['future write',entry(now+1)],
    ['string timestamp',entry(String(now))],['invalid JSON','{'],['missing cache',null],
    ['valid JSON wrong shape','[]'],['truncated report',entry(now,text.slice(0,-3))],
    ['altered verdict',entry(now,text.replace('CLEAR','AVOID'))],['missing body',JSON.stringify({savedAt:now})]
  ])('replaces %s and leaves unrelated settings intact',async(_,cached)=>{
    const f=fixture(cached)
    expect(await f.load()).toEqual(JSON.parse(text))
    expect(f.read.mock.calls).toEqual([['reports.json']])
    expect(f.values.get(cacheKey)).toBe(entry())
    expect(f.values.get('other')).toBe('unrelated')
    await f.load()
    expect(f.read).toHaveBeenCalledTimes(1)
  })
  it('works when the browser blocks storage reads and writes',async()=>{
    const denied=()=>{throw Error('Disabled')}
    expect(await fixture().load({storage:{getItem:denied,removeItem:denied,setItem:denied}})).toHaveLength(6)
  })
  it('still serves reports on quota exhaustion',async()=>{
    const f=fixture()
    expect(await f.load({storage:{setItem:()=>{throw Error('Quota')}}})).toHaveLength(6)
    expect(f.read).toHaveBeenCalledTimes(1)
  })
  it('reconstructs byte-identical reports from the verified local archive',async()=>{
    const f=fixture('bad')
    f.read.mockResolvedValueOnce('[]')
    expect(await f.load()).toEqual(JSON.parse(text))
    expect(f.read.mock.calls).toEqual([['reports.json'],[archiveName]])
    expect(f.values.get(cacheKey)).toBe(entry())
  })
  it('recovers when the report resource is missing',async()=>{
    const f=fixture()
    f.read.mockRejectedValueOnce(Error('not found'))
    expect(await f.load()).toHaveLength(6)
  })
  it('never substitutes a stale or unverified report when both inputs are damaged',async()=>{
    const f=fixture(entry(now-lifetime))
    f.read.mockResolvedValueOnce('broken').mockResolvedValueOnce(raw+' ')
    await expect(f.load()).rejects.toThrow(/fingerprint/)
    expect(f.values.has(cacheKey)).toBe(false)
    expect(await f.load()).toHaveLength(6)
  })
  it('rejects mixed build versions even when raw capture is valid',async()=>{
    await expect(fixture().load({reportSha256:'0'.repeat(64)})).rejects.toThrow(/fingerprint/)
  })
  it.each(JSON.parse(text).map(r=>[r.facts.symbol,r]))('preserves %s credits and source receipts in Markdown',(_,report)=>{
    const md=markdown(report)
    expect(md).toContain(CREDIT.url)
    expect(md).toContain(CREDIT.onchainUrl)
    expect(JSON.parse(md.split('```json\n')[1].split('\n```')[0])).toEqual(report)
    expect(report.archiveSha256).toBe(archiveSha256)
    expect(report.mode).toBe('Frozen snapshot')
  })
})

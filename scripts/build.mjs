import {readFile,writeFile,mkdir,copyFile,readdir} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import {renderArchive,archiveName as filename} from '../packages/core/replay.mjs'
import {icon} from './icons.mjs'
const target=process.argv[2] || 'all'
if(!['web','extension','all'].includes(target)) throw Error('Expected web, extension or all.')
const source='packages/core/data/'+filename
const raw=await readFile(source), archive=JSON.parse(raw)
const hash=x=>createHash('sha256').update(x).digest('hex'), digest=hash(raw)
function verify(rec) {
  if(rec.raw!==undefined && hash(rec.raw)!==rec.sha256) throw Error('Raw response digest mismatch at '+rec.url)
}
verify(archive.discovery)
for(const {receipts} of archive.tokens) for(const rec of Object.values(receipts)) verify(rec)
const reports=renderArchive(archive,digest)
const fingerprints="export const reportSha256='"+hash(reports)+"'\nexport const archiveSha256='"+digest+"'\n"
for(const dest of target==='all'?['web','extension']:[target]) {
  for(const dir of [dest+'/core',dest+'/data',dest+'/assets']) await mkdir(dir,{recursive:true})
  for(const name of await readdir('packages/ui')) {
    if(dest==='extension' && name==='index.html') {
      const html=await readFile('packages/ui/index.html','utf8')
      await writeFile(dest+'/index.html',html.replace('<html lang="en">','<html lang="en" class="popup">'))
    } else await copyFile('packages/ui/'+name,dest+'/'+name)
  }
  for(const name of (await readdir('packages/core')).filter(n=>n.endsWith('.mjs'))) await copyFile('packages/core/'+name,dest+'/core/'+name)
  await copyFile(source,dest+'/data/'+filename)
  await writeFile(dest+'/data/reports.json',reports)
  await writeFile(dest+'/data/fingerprints.mjs',fingerprints)
  await copyFile('node_modules/@fontsource-variable/dm-sans/files/dm-sans-latin-wght-normal.woff2',dest+'/assets/dm-sans.woff2')
  await copyFile('node_modules/@fontsource-variable/dm-sans/LICENSE',dest+'/assets/DM-Sans-LICENSE.txt')
  for(const size of [16,48,128]) await writeFile(dest+'/assets/icon'+size+'.png',icon(size))
  if(dest==='web') await writeFile('web/.nojekyll','')
  console.log(dest+': '+archive.tokens.length+' verified reports, archive '+digest)
}

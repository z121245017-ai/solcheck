// Vendor only original, integrity-checked npm tarball content. No personal npm config or cache indexes.
import {readFile,writeFile,mkdir,copyFile,access} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import {join} from 'node:path'
import {execFileSync} from 'node:child_process'
const lock=JSON.parse(await readFile('package-lock.json'))
const local='.work/npm-cache', out='offline/npm-cache'
const supported=[['darwin','arm64'],['darwin','x64'],['linux','x64'],['win32','x64']]
const inventory=[]
for(const [name,p] of Object.entries(lock.packages)){
  if(!name || !p.resolved || !p.integrity)continue
  if(!supported.some(([os,cpu])=>(!p.os||p.os.includes(os))&&(!p.cpu||p.cpu.includes(cpu))))continue
  if(p.libc?.includes('musl') || /linux-x64-musl/.test(name))continue
  const [algorithm,encoded]=p.integrity.split('-'), bytes=Buffer.from(encoded,'base64').toString('hex')
  const sub=join('_cacache','content-v2',algorithm,bytes.slice(0,2),bytes.slice(2,4)), file=join(sub,bytes.slice(4))
  try{await access(join(local,file))}catch{execFileSync('npm',['cache','add',p.resolved,'--cache',local,'--ignore-scripts','--no-audit','--fund=false'],{stdio:'inherit'})}
  const archive=await readFile(join(local,file))
  if(createHash(algorithm).update(archive).digest('base64')!==encoded)throw Error('Lock integrity mismatch: '+name)
  await mkdir(join(out,sub),{recursive:true});await copyFile(join(local,file),join(out,file))
  inventory.push({name:name.replace(/^node_modules\//,''),version:p.version,license:p.license || null,tarball:p.resolved,integrity:p.integrity,bytes:archive.length})
}
await writeFile('offline/inventory.json',JSON.stringify({platforms:supported,linux:'glibc',packages:inventory},null,2)+'\n')
console.log(inventory.length+' verified npm tarballs, '+inventory.reduce((s,p)=>s+p.bytes,0)+' bytes')

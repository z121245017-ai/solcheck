import {cp,mkdir} from 'node:fs/promises'
import {spawnSync} from 'node:child_process'
await mkdir('.work',{recursive:true})
await cp('offline/npm-cache','.work/install-cache',{recursive:true})
const p=spawnSync('npm',['ci','--offline','--ignore-scripts','--no-audit','--fund=false','--cache','.work/install-cache'],{stdio:'inherit',shell:process.platform==='win32'})
process.exitCode=p.status ?? 1

import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {readdir,readFile} from 'node:fs/promises'
import {join} from 'node:path'
import {hexDigest} from '../packages/core/sources.mjs'
import {archiveName,renderArchive} from '../packages/core/replay.mjs'
import {archiveSha256,reportSha256} from '../web/data/fingerprints.mjs'

const text=file=>readFile(file,'utf8')
let modules=0, python=0, json=0
const fingerprints=await text('web/data/fingerprints.mjs')
const archive=await text('packages/core/data/'+archiveName)
assert.equal(await hexDigest(archive),archiveSha256)
assert.equal(archiveSha256,'514d6971fc866c782650629c31e370b199e6916e22b8bfd7690ae3168c771c49')
const reports=renderArchive(JSON.parse(archive),archiveSha256)
assert.equal(await hexDigest(reports),reportSha256)
assert.equal(JSON.parse(reports).length,6)
for(const target of ['web','extension']) {
  for(const source of ['ui','core']) {
    for(const file of await readdir('packages/'+source,{withFileTypes:true})) {
      if(!file.isFile()) continue
      const name=file.name
      let expected=await text('packages/'+source+'/'+name)
      if(target==='extension' && name==='index.html') expected=expected.replace('<html lang="en">','<html lang="en" class="popup">')
      const dest=join(target,source==='core'?'core':'',name)
      assert.ok(await text(dest)===expected,'Outdated bundle: '+dest)
    }
  }
  assert.equal(await text(target+'/data/fingerprints.mjs'),fingerprints)
  assert.ok(await text(target+'/data/reports.json')===reports,'Report data differs: '+target)
  assert.ok(await text(target+'/data/'+archiveName)===archive,'Archive differs: '+target)
}
async function check(file) {
  if(file.endsWith('.mjs')) {
    execFileSync(process.execPath,['--check',file],{stdio:'inherit'})
    modules++
  } else if(file.endsWith('.py')) {
    execFileSync('python3',['-W','error','-c','import sys; compile(sys.stdin.read(), sys.argv[1], "exec")',file],{input:await text(file)})
    python++
  } else if(file.endsWith('.json')) {
    JSON.parse(await text(file))
    json++
  }
}
async function walk(dir) {
  for(const item of await readdir(dir,{withFileTypes:true})) {
    const file=join(dir,item.name)
    if(item.isDirectory()) await walk(file)
    else await check(file)
  }
}
for(const dir of ['packages','scripts','tests','web','extension','verification']) await walk(dir)
for(const file of ['package.json','package-lock.json']) await check(file)
console.log('Syntax checked:',modules,'ES modules,',python,'Python scripts,',json,'JSON files. Both builds match source and replay.')

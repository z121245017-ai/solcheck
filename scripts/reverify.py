"""Verify exactly the provided ZIP in a new empty temporary directory, then clean it up."""
import argparse
import hashlib
import json
from datetime import datetime, timezone
from pathlib import Path
import subprocess
import tempfile
from zipfile import ZipFile

def utc(): return datetime.now(timezone.utc).isoformat(timespec='seconds')
def sha(path):
    h=hashlib.sha256()
    with path.open('rb') as f:
        for chunk in iter(lambda:f.read(1048576),b''): h.update(chunk)
    return h.hexdigest()
def verify_files(where):
    manifest={}
    for line in (where/'SHA256SUMS').read_text().splitlines():
        digest,name=line.split('  ',1)
        if sha(where/name)!=digest: raise ValueError('Digest mismatch: '+name)
        manifest[name]=digest
    return manifest
def main():
    cli=argparse.ArgumentParser()
    cli.add_argument('--zip',required=True,type=Path)
    cli.add_argument('--receipt',required=True,type=Path)
    cli.add_argument('--offline-cache',type=Path,help='Use a prepared local npm cache and omit both network advisory lookups')
    o=cli.parse_args()
    report={'archive':o.zip.name,'archiveSha256':sha(o.zip),'startedAt':utc(),'steps':[]}
    # Keep the capture revision accessible to the archived evidence verifier.
    Path('.work').mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='SolCheck-unpack-',dir='.work') as temp:
        root=Path(temp);assert list(root.iterdir())==[]
        with ZipFile(o.zip) as z:
            if z.testzip(): raise ValueError('Archive CRC failure')
            if len(z.namelist())!=len(set(z.namelist())): raise ValueError('Duplicate archive entry')
            for name in z.namelist():
                if Path(name).is_absolute() or '..' in Path(name).parts: raise ValueError('Unsafe archive path')
            z.extractall(root)
        expected=verify_files(root)
        unpacked={p.relative_to(root).as_posix() for p in root.rglob('*') if p.is_file()}
        assert unpacked==set(expected)|{'SHA256SUMS'}
        report.update(emptyDirectoryBeforeExtraction=True,checkedFiles=len(expected),registry='https://registry.npmjs.org',node=subprocess.check_output(['node','--version'],text=True).strip(),npm=subprocess.check_output(['npm','--version'],text=True).strip())
        def run(name,cmd):
            p=subprocess.run(cmd,cwd=root,text=True,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,timeout=180)
            report['steps'].append({'name':name,'exitCode':p.returncode,'output':p.stdout.strip().replace(str(root.resolve()),'.')})
            if p.returncode: raise RuntimeError(name+' failed: '+p.stdout[-1600:])
            return p.stdout
        if o.offline_cache:
            run('Install from local lockfile cache',['npm','ci','--offline','--ignore-scripts','--no-fund','--no-audit','--cache',str(o.offline_cache.resolve())])
        else:
            run('Install locked tarballs offline',['node','scripts/install-offline.mjs'])
        # The Vitest JSON includes absolute paths. Keep it in memory and record counts only.
        raw=subprocess.check_output(['npm','test','--silent','--','--reporter=json'],cwd=root,text=True,timeout=180)
        v=json.loads(raw)
        if not v['success'] or v['numPassedTests'] != v['numTotalTests'] or not v['numPassedTests']:
            raise ValueError('Expected all unit tests to pass')
        report['passedTests']=v['numPassedTests']
        report['steps'].append({'name':'All Vitest cases','exitCode':0,'passed':v['numPassedTests']})
        run('Build unpacked Chrome extension',['npm','run','build:extension'])
        run('Build static web app',['npm','run','build:web'])
        for name in expected:
            if name.startswith(('extension/','web/')): assert sha(root/name)==expected[name],name
        report['rebuiltPayloadsByteIdentical']=True
        run('Verify public live field evidence and independent official balances',['node','scripts/verify-live.mjs'])
        report['archivedLiveFieldsRecomputed']=True
        audits=[] if o.offline_cache else [('full',[]),('production',['--omit=dev'])]
        report['networkAdvisories']='offline, not run' if o.offline_cache else 'full and production'
        for key,opts in audits:
            raw=run('npm audit '+key,['npm','audit','--json','--registry=https://registry.npmjs.org','--cache','.work/audit-cache',*opts])
            audit=json.loads(raw);counts=audit['metadata']['vulnerabilities'];assert counts['total']==0;report[key+'Audit']=counts
        run('Static checks, privacy and manifest',['npm','run','check'])
        run('Rebuild and verify MV3 archive',['npm','run','package:mv3'])
        report['mv3Sha256']=sha(root/'artifacts/solcheck-mv3.zip')
        browser=root/'artifacts/browser-checks.json'
        if browser.is_file() and report['mv3Sha256']!=json.loads(browser.read_text())['archiveSha256']:
            raise ValueError('Rebuilt ZIP differs from browser evidence')
        if (root/'node_modules/tinypool').exists(): raise ValueError('Unexpected Tinypool installation')
        report['tinypoolInstalled']=False
    report.update(finishedAt=utc(),outcome='passed')
    o.receipt.write_text(json.dumps(report,indent=2,ensure_ascii=False)+'\n')
    print(report['archive'],report['archiveSha256'],report['passedTests'],'passed, byte-identical builds, advisory checks:',report['networkAdvisories'])
if __name__=='__main__': main()

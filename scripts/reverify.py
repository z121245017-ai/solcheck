"""Verify exactly the provided ZIP in a new empty temporary directory, then clean it up."""
import argparse
import hashlib
import json
from datetime import datetime, timezone
from pathlib import Path
import shutil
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
    cli=argparse.ArgumentParser();cli.add_argument('--zip',required=True,type=Path);cli.add_argument('--receipt',required=True,type=Path);o=cli.parse_args()
    report={'archive':o.zip.name,'archiveSha256':sha(o.zip),'startedAt':utc(),'steps':[]}
    with tempfile.TemporaryDirectory(prefix='SolCheck-unpack-') as temp:
        root=Path(temp);assert list(root.iterdir())==[]
        with ZipFile(o.zip) as z:
            if z.testzip(): raise ValueError('Archive CRC failure')
            for name in z.namelist():
                if Path(name).is_absolute() or '..' in Path(name).parts: raise ValueError('Unsafe archive path')
            z.extractall(root)
        expected=verify_files(root)
        unpacked={p.relative_to(root).as_posix() for p in root.rglob('*') if p.is_file()}
        assert unpacked==set(expected)|{'SHA256SUMS'}
        report.update(emptyDirectoryBeforeExtraction=True,checkedFiles=len(expected),registry='https://registry.npmjs.org',node=subprocess.check_output(['node','--version'],text=True).strip(),npm=subprocess.check_output(['npm','--version'],text=True).strip())
        def run(name,cmd):
            p=subprocess.run(cmd,cwd=root,text=True,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,timeout=180)
            report['steps'].append({'name':name,'exitCode':p.returncode,'output':p.stdout.strip()})
            if p.returncode: raise RuntimeError(name+' failed: '+p.stdout[-1600:])
            return p.stdout
        run('Install locked tarballs offline',['node','scripts/install-offline.mjs'])
        raw=run('All Vitest cases',['npm','test','--','--reporter=json','--outputFile=.work/unpack-tests.json'])
        v=json.loads((root/'.work/unpack-tests.json').read_text());assert v['success'] and v['numFailedTests']==0;report['passedTests']=v['numPassedTests']
        run('Build unpacked Chrome extension',['npm','run','build:extension'])
        run('Build static web app',['npm','run','build:web'])
        for name in expected:
            if name.startswith(('extension/','web/')): assert sha(root/name)==expected[name],name
        report['rebuiltPayloadsByteIdentical']=True
        run('Verify public live field evidence and independent official balances',['node','scripts/verify-live.mjs'])
        report['archivedLiveFieldsRecomputed']=True
        for key,opts in [('full',[]),('production',['--omit=dev'])]:
            raw=run('npm audit '+key,['npm','audit','--json','--registry=https://registry.npmjs.org','--cache','.work/audit-cache',*opts])
            audit=json.loads(raw);counts=audit['metadata']['vulnerabilities'];assert counts['total']==0;report[key+'Audit']=counts
        run('Privacy and manifest',['npm','run','qa:privacy'])
        if (root/'node_modules/tinypool').exists(): raise ValueError('Unexpected Tinypool installation')
        report['tinypoolInstalled']=False
    report.update(finishedAt=utc(),outcome='passed')
    o.receipt.write_text(json.dumps(report,indent=2,ensure_ascii=False)+'\n')
    print(report['archive'],report['archiveSha256'],report['passedTests'],'passed; both audits zero; byte-identical builds')
if __name__=='__main__': main()

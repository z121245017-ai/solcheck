"""Create the review archive and its full per-file SHA256SUMS manifest. Run from the project root."""
import argparse
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED
import hashlib
import os

def sha(path):
    dig=hashlib.sha256()
    with path.open('rb') as f:
        for chunk in iter(lambda:f.read(1048576),b''):
            dig.update(chunk)
    return dig.hexdigest()
def main():
    cli=argparse.ArgumentParser()
    cli.add_argument('--output',required=True,type=Path)
    opt=cli.parse_args()
    root=Path.cwd()
    target=opt.output.resolve()
    if target.exists(): raise SystemExit('Choose a new archive path.')
    ignored={'.git','node_modules','.work','__pycache__','.DS_Store'}
    files=[]
    for directory,folders,names in os.walk(root):
        folders[:]=[name for name in folders if name not in ignored]
        for name in names:
            p=Path(directory)/name; rel=p.relative_to(root).as_posix()
            if name in ignored or rel in ['SHA256SUMS','verification/final_zip_receipt.json']: continue
            if rel.startswith('artifacts/') and p.suffix=='.zip': continue
            if p.is_symlink(): raise SystemExit('Unexpected symlink: '+rel)
            if name.startswith('.env') and name!='.env.example': raise SystemExit('Unexpected local settings file')
            files.append(rel)
    files.sort()
    manifest=root/'SHA256SUMS'
    manifest.write_text(''.join(sha(root/p)+'  '+p+'\n' for p in files))
    target.parent.mkdir(parents=True,exist_ok=True)
    with ZipFile(target,'x',compression=ZIP_DEFLATED,compresslevel=5) as archive:
        for name in files+['SHA256SUMS']: archive.write(root/name,name)
    print(target.name,target.stat().st_size,'bytes',len(files),'payload files',sha(target))
if __name__=='__main__': main()

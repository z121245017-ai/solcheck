"""Create or verify the installable MV3 archive, independently of the source review ZIP."""
import argparse
from hashlib import sha256
from pathlib import Path
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED

ROOT = Path('extension')
OUTPUT = Path('artifacts/solcheck-mv3.zip')
FILES = {
    'manifest.json', 'worker.mjs', 'app.mjs', 'index.html', 'style.css',
    'data-worker.mjs', 'export.mjs', 'png-metadata.mjs',
    'assets/DM-Sans-LICENSE.txt', 'assets/dm-sans.woff2',
    'assets/icon16.png', 'assets/icon48.png', 'assets/icon128.png',
    'core/address.mjs', 'core/metrics.mjs', 'core/replay.mjs',
    'core/report.mjs', 'core/sources.mjs',
    'data/fingerprints.mjs', 'data/reports.json', 'data/solana_snapshot_20261202.json',
}


def contents():
    files = {}
    for path in ROOT.rglob('*'):
        name = path.relative_to(ROOT).as_posix()
        if path.is_symlink():
            raise ValueError('Symlink in extension: ' + name)
        if path.is_dir():
            continue
        if name not in FILES or not path.is_file():
            raise ValueError('Unexpected extension file: ' + name)
        files[name] = path.read_bytes()
    if files.keys() != FILES:
        raise ValueError('Missing extension files: ' + str(FILES - files.keys()))
    for name in ('LICENSE', 'NOTICE'):
        files[name] = Path(name).read_bytes()
    return files


def create(files):
    OUTPUT.parent.mkdir(exist_ok=True)
    with ZipFile(OUTPUT, 'w') as archive:
        for name in sorted(files):
            info = ZipInfo(name, date_time=(1980, 1, 1, 0, 0, 0))
            info.create_system = 3
            info.external_attr = 0o100644 << 16
            archive.writestr(info, files[name], compress_type=ZIP_DEFLATED, compresslevel=9)


def verify(files, unpack):
    with ZipFile(OUTPUT) as archive:
        if archive.namelist() != sorted(files) or archive.testzip() is not None or archive.comment:
            raise ValueError('Unexpected entries, ordering, metadata or CRC failure')
        for item in archive.infolist():
            name = item.filename
            if item.external_attr >> 16 != 0o100644 or item.extra or item.comment:
                raise ValueError('Unexpected metadata: ' + name)
            if not files[name] or archive.read(item) != files[name]:
                raise ValueError('Empty or mismatched entry: ' + name)
        if unpack:
            if any(unpack.iterdir()):
                raise ValueError('Expected an empty destination')
            archive.extractall(unpack)
    print(OUTPUT.as_posix(), len(files), 'files, verified SHA-256', sha256(OUTPUT.read_bytes()).hexdigest())


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--verify', action='store_true')
    parser.add_argument('--unpack', type=Path)
    args = parser.parse_args()
    payload = contents()
    if not args.verify:
        create(payload)
    verify(payload, args.unpack)

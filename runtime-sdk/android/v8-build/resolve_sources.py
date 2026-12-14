# SPDX-License-Identifier: Apache-2.0
"""Fetch pinned V8 inputs on an arm64 Mac. No upload, signing or device access."""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path, PurePosixPath
import argparse, base64, hashlib, json, os, subprocess, tarfile

def sha256(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()

def source_tree(path):
    # Gitiles embeds the request time in its tar headers. Check all member
    # paths, modes, link targets and raw file bytes independently of mtime.
    rows = []
    with tarfile.open(path, 'r:gz') as archive:
        for entry in archive:
            if PurePosixPath(entry.name).is_absolute() or '..' in PurePosixPath(entry.name).parts:
                raise ValueError(entry.name)
            if not (entry.isfile() or entry.isdir() or entry.issym()):
                raise ValueError(entry.name)
            link = entry.linkname if entry.issym() else ''
            digest = hashlib.sha256(archive.extractfile(entry).read()).hexdigest() if entry.isfile() else ''
            rows.append([entry.name,entry.type.decode(),entry.mode,link,digest])
    if len(rows) != len({r[0] for r in rows}):
        raise ValueError('Duplicate members in '+str(path))
    return hashlib.sha256(json.dumps(sorted(rows),separators=(',',':')).encode()).hexdigest()

def obtain(record, cache):
    path = cache / record['name']
    if not path.exists():
        temp = path.with_name(path.name+'.part')
        subprocess.run(['curl','--fail','--silent','--show-error','--location','--proto','=https','--retry','3',record['url'],'-o',temp],check=True)
        if record['format'] == 'base64':
            temp.write_bytes(base64.b64decode(temp.read_bytes(),validate=True))
        temp.rename(path)
    if record.get('treeSha256'):
        valid = source_tree(path) == record['treeSha256']
    else:
        valid = sha256(path) == record['sha256']
    if not valid:
        raise ValueError('Pinned source mismatch: '+path.name)
    return path

def extract(record, source, root):
    dest = root / record['to']
    mode = record['format']
    if mode == 'base64':
        dest.parent.mkdir(parents=True,exist_ok=True)
        dest.write_bytes(source.read_bytes())
        return
    dest.mkdir(parents=True,exist_ok=True)
    if mode == 'zip':
        subprocess.run(['unzip','-qo',source,'-d',dest],check=True)
    else:
        subprocess.run(['tar','xf',source,'-C',dest]+(['--strip-components','1'] if mode=='github' else []),check=True)

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('directory',type=Path)
    parser.add_argument('--cache',type=Path,required=True)
    args = parser.parse_args()
    cache,root = args.cache.resolve(),args.directory.resolve()
    records = json.loads(Path(__file__).with_name('source-index.json').read_text())
    if root.exists():
        raise ValueError('Choose a fresh build directory')
    cache.mkdir(parents=True,exist_ok=True)
    with ThreadPoolExecutor(5) as pool:
        sources = list(pool.map(lambda r: obtain(r,cache),records))
    root.mkdir(parents=True)
    for record,source in zip(records,sources):
        extract(record,source,root)
        print(source.name,sha256(source),flush=True)

if __name__ == '__main__':
    main()

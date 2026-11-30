# SPDX-License-Identifier: Apache-2.0
"""Verify one source kit and optionally extract only its verified regular files."""
import argparse
import hashlib
import json
from pathlib import Path
import re
import stat
import zipfile


def sha(data):
    return hashlib.sha256(data).hexdigest()


def safe_name(name):
    parts = name.split('/')
    if (not name or '\\' in name or ':' in name or '\x00' in name or
            any(part in ('', '.', '..') or part.endswith((' ', '.')) or
                re.fullmatch(r'(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\..*)?', part, re.I)
                for part in parts)):
        raise ValueError('Invalid kit member: ' + name)
    return name


def verify(archive, platform, version, commit):
    members = archive.infolist()
    if not members or len(members) > 8192 or sum(m.file_size for m in members) > 256 * 1024**2:
        raise ValueError('Kit member or size budget exceeded')
    names = {}
    for member in members:
        name = safe_name(member.filename)
        if (name.casefold() in names or stat.S_IFMT(member.external_attr >> 16) != stat.S_IFREG or
                member.compress_type != zipfile.ZIP_STORED or member.file_size > 64 * 1024**2):
            raise ValueError('Refused kit entry: ' + name)
        names[name.casefold()] = name
    raw = archive.read('kit.json')
    if len(raw) > 8 * 1024**2:
        raise ValueError('Kit manifest too large')
    manifest = json.loads(raw)
    if (manifest['schemaVersion'], manifest['platform'], manifest['version'], manifest['sourceCommit']) != (1, platform, version, commit):
        raise ValueError('Kit manifest identity mismatch')
    expected = {'kit.json'}
    content = []
    ordered = []
    for record in manifest['files']:
        name = safe_name(record['path'])
        if name in expected or name.casefold() not in names or names[name.casefold()] != name:
            raise ValueError('Invalid kit manifest member: ' + name)
        raw = archive.read(name)
        if len(raw) != record['bytes'] or sha(raw) != record['sha256']:
            raise ValueError('Kit digest mismatch: ' + name)
        expected.add(name)
        ordered.append(name)
        content.append(record['sha256'] + '  ' + name + '\n')
    # A file cannot also be a parent directory of another file.
    for name in expected:
        parts = name.split('/')
        if any('/'.join(parts[:i]).casefold() in names for i in range(1, len(parts))):
            raise ValueError('File/directory conflict in kit')
    if (set(names.values()) != expected or ordered != sorted(ordered) or
            sha(''.join(content).encode('utf-8')) != manifest['contentSha256']):
        raise ValueError('Unexpected kit file or content digest')
    return manifest


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('archive', type=Path)
    parser.add_argument('platform', choices=('android', 'ios', 'harmonyos'))
    parser.add_argument('version')
    parser.add_argument('commit')
    parser.add_argument('--out', type=Path, help='new output directory')
    args = parser.parse_args()
    if not re.fullmatch(r'[a-f0-9]{40}', args.commit):
        parser.error('Expected a full source commit')
    with zipfile.ZipFile(args.archive) as archive:
        manifest = verify(archive, args.platform, args.version, args.commit)
        if args.out:
            out = args.out.absolute()
            # mkdir(exist_ok=False) will not replace any pre-existing output or symlink.
            out.mkdir(parents=True, exist_ok=False)
            for member in archive.infolist():
                destination = out.joinpath(*member.filename.split('/'))
                destination.parent.mkdir(parents=True, exist_ok=True)
                destination.write_bytes(archive.read(member))
                if member.external_attr >> 16 & stat.S_IXUSR:
                    destination.chmod(destination.stat().st_mode | stat.S_IXUSR)
        print(json.dumps({'platform': args.platform, 'version': args.version,
                          'sourceCommit': args.commit, 'verifiedFiles': len(manifest['files'])}))


if __name__ == '__main__':
    main()

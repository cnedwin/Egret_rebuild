# SPDX-License-Identifier: Apache-2.0
"""Install an already reviewed, content-addressed player build into a kit cache."""
import argparse
import hashlib
import json
import os
from pathlib import Path
from tempfile import NamedTemporaryFile


def stage(source, pin, cache):
    data = source.read_bytes()
    digest = hashlib.sha256(data).hexdigest()
    if len(data) != pin['bytes'] or digest != pin['sha256']:
        raise ValueError(f'Unreviewed build input {source.name} ({digest})')
    target = cache / ('egret-' + digest)
    if target.is_symlink():
        raise ValueError('Refusing a cache link')
    if target.exists():
        if target.read_bytes() != data:
            raise ValueError('Conflicting cache entry')
        return
    with NamedTemporaryFile(dir=cache, delete=False) as file:
        temp = Path(file.name)
        try:
            file.write(data)
            file.close()
            os.link(temp, target)
        finally:
            temp.unlink(missing_ok=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('directory', type=Path)
    parser.add_argument('binary', type=Path)
    parser.add_argument('--cache', type=Path, required=True)
    args = parser.parse_args()
    root = args.directory.resolve(strict=True)
    variants = {'wasm': 'wasm', 'js-size': 'js'}
    variant = variants[(root / 'profile').read_text(encoding='utf-8').strip()]
    ledger = Path(__file__).resolve().parents[1] / 'v8-provenance.json'
    pins = json.loads(ledger.read_text(encoding='utf-8'))['playerBuilds']
    if variant not in pins:
        raise ValueError(f'No reviewed {variant} player build in this kit')
    cache = args.cache.resolve()
    cache.mkdir(parents=True, exist_ok=True)
    # Publish the binary only after the matching attribution is safely present.
    stage(root / 'v8-android.NOTICES', pins['notices'], cache)
    stage(args.binary, pins[variant], cache)
    print(variant, pins[variant]['sha256'])


if __name__ == '__main__':
    main()

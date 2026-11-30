#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// Select and verify a platform kit distributed by the exact matching RSDK package.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';

const root = import.meta.dirname;
const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const own = read(path.join(root, 'package.json'));
const scope = own.name.split('/')[0];
const sdkName = scope === '@egret' ? '@egret/rsdk' : '@cnedwin/egret-rsdk';
assert.equal(own.dependencies[sdkName], own.version);
const sdk = path.dirname(createRequire(import.meta.url).resolve(sdkName + '/package.json'));
assert.equal(read(path.join(sdk, 'package.json')).version, own.version);
const manifest = read(path.join(root, 'rsdk-manifest.json'));
assert.deepEqual(read(path.join(sdk, 'rsdk-manifest.json')), manifest);
assert.equal(manifest.version, own.version);
assert.match(manifest.sourceCommit, /^[a-f0-9]{40}$/);
const [action, platform, target, ...extra] = process.argv.slice(2);
const platforms = ['android', 'harmonyos', 'ios'];
assert.deepEqual(
  manifest.kits.map(k => k.platform),
  platforms
);
if (action === undefined || action === '--help' || action === 'list') {
  console.log('Egret RSDK ' + own.version + ' · ' + manifest.sourceCommit);
  console.log('egret-rsdk verify <android|harmonyos|ios>');
  console.log('egret-rsdk extract <android|harmonyos|ios> <new-directory>');
  console.log('Requires Python 3 on PATH (python on Windows, python3 elsewhere). No toolchains are downloaded.');
} else {
  assert(
    ((action === 'verify' && !target) || (action === 'extract' && target)) &&
      !extra.length &&
      platforms.includes(platform),
    'Unknown command or incomplete arguments'
  );
  const kit = manifest.kits.find(k => k.platform === platform);
  assert.equal(kit.file, `egret-rsdk-${platform}-${manifest.version}.zip`);
  const file = path.join(sdk, 'kits', kit.file);
  assert.equal(fs.statSync(file).size, kit.bytes);
  assert.equal(createHash('sha256').update(fs.readFileSync(file)).digest('hex'), kit.sha256, 'SDK archive digest');
  const args = [path.join(root, 'extract.py'), file, platform, manifest.version, manifest.sourceCommit];
  if (action === 'extract') args.push('--out', path.resolve(target));
  const q = spawnSync(process.platform === 'win32' ? 'python' : 'python3', args, {
    stdio: 'inherit',
    windowsHide: true
  });
  if (q.error || q.status !== 0) throw Error('Source kit verification/extraction failed; ensure Python 3 is installed');
  if (action === 'extract')
    console.log(
      'Next: see knowledge-base/en/docs/rsdk-developer-preview.md in the extracted kit (platform toolchain and signing prerequisites).'
    );
}

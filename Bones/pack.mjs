// SPDX-License-Identifier: Apache-2.0
// Pack the exact playback modules used by Wing. Never copy the editor or another engine into a game.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { canonicalTextBytes, fingerprintFile } from '../tools/lib/file-identity.mjs';
import { archiveFiles } from '../tools/verify-release.mjs';
import { checkProductRelease } from '../tools/publish-registry.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const sha256 = b => createHash('sha256').update(b).digest('hex');
const runtime = ['egret-bones.mjs', 'motionforge/pose.mjs', 'motionforge/atlas.mjs', 'bones-player.mjs'];
const docs = [
  'README.md',
  'README.zh-CN.md',
  'llms.txt',
  'guide/animate.md',
  'guide/animate.zh-CN.md',
  'guide/playback.md',
  'guide/playback.zh-CN.md'
];
const typesAndExamples = ['index.d.ts', 'egret.d.ts', 'examples/kite.mjs', 'examples/kite.d.mts'];
const json = value => canonicalTextBytes(JSON.stringify(value, null, 2));
const output = process.argv[2];
assert.ok(output && process.argv.length === 3, 'Usage: node Bones/pack.mjs <new-directory>');
const directory = path.resolve(output);
const sourceCommit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
// The public source SHA must describe the bytes shipped even in a local release rehearsal.
function committed(source) {
  const identity = fingerprintFile(root, source);
  const bytes = execFileSync('git', ['show', sourceCommit + ':' + source], { cwd: root });
  assert.equal(sha256(bytes), identity.sha256, 'Commit changes to ' + source + ' before packaging');
  return bytes;
}
const manifest = JSON.parse(committed('Bones/manifest.json').toString('utf8'));
const { name, version } = manifest;
assert.equal(name, '@egret/bones');
assert.match(version, /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/);
const stage = fs.mkdtempSync(path.join(os.tmpdir(), 'egret-bones-'));
try {
  const expected = new Map();
  function add(file, bytes) {
    const target = path.join(stage, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, bytes);
    expected.set('package/' + file, sha256(bytes));
  }
  function copy(source, file) {
    add(file, committed(source));
  }
  for (const file of runtime) copy('Wing/public/runtime/' + file, file);
  for (const file of [...typesAndExamples, ...docs]) copy('Bones/' + file, file);
  for (const file of ['LICENSE', 'NOTICE']) copy(file, file);
  add('package.json', json({ ...manifest, sourceCommit }));
  const windows = process.platform === 'win32';
  const args = ['pack', '--ignore-scripts', '--json'];
  if (windows) args.unshift(path.join(path.dirname(process.execPath), 'node_modules/npm/bin/npm-cli.js'));
  const result = spawnSync(windows ? process.execPath : 'npm', args, { cwd: stage, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr || result.error?.message);
  const file = 'egret-bones-' + version + '.tgz';
  assert.equal(JSON.parse(result.stdout)[0].filename, file);
  const archive = path.join(stage, file);
  assert.deepEqual(archiveFiles(archive), expected);
  const bytes = fs.readFileSync(archive);
  const entry = {
    registry: 'npm',
    name,
    file,
    bytes: bytes.length,
    sha256: sha256(bytes),
    integrity: 'sha512-' + createHash('sha512').update(bytes).digest('base64')
  };
  fs.mkdirSync(directory);
  fs.writeFileSync(path.join(directory, file), bytes);
  fs.writeFileSync(
    path.join(directory, 'bones-release.json'),
    json({ schemaVersion: 1, version, sourceCommit, packages: [entry] })
  );
  checkProductRelease(directory, 'bones');
  console.log(JSON.stringify({ version, sourceCommit, ...entry }));
} finally {
  fs.rmSync(stage, { recursive: true, force: true });
}

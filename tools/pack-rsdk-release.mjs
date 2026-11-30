// SPDX-License-Identifier: Apache-2.0
// Build registry archives and a release manifest from the verified, source-bound platform kit ZIPs.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { archiveName } from './pack-release.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const distribution = path.join(root, 'tools/rsdk-distribution');
const platforms = ['android', 'harmonyos', 'ios'];
const writeJson = (file, value) => fs.writeFileSync(file, JSON.stringify(value, null, 2) + '\n');
const hash = (b, algorithm = 'sha256', encoding = 'hex') => createHash(algorithm).update(b).digest(encoding);
function run(program, args, cwd, shell = false) {
  const q = spawnSync(program, args, { cwd, shell, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024, windowsHide: true });
  if (q.error || q.status !== 0) throw Error(program + ' failed: ' + (q.error?.message ?? q.stderr).slice(-500));
  return q.stdout;
}
function copy(from, to) {
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.copyFileSync(from, to);
}

export function packRsdkRelease({ kits, sourceCommit, version, out }) {
  assert.match(version, /^(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})$/, 'Use a stable RSDK version');
  assert.match(sourceCommit, /^[a-f0-9]{40}$/);
  kits = path.resolve(kits);
  out = path.resolve(out);
  assert(!fs.existsSync(out), 'Output directory already exists');
  const names = platforms.map(p => `egret-rsdk-${p}-${version}.zip`);
  assert.deepEqual(fs.readdirSync(kits).sort(), ['SHA256SUMS', ...names].sort(), 'Unexpected source kit output');
  const rows = platforms.map((platform, i) => {
    const file = names[i],
      absolute = path.join(kits, file),
      info = fs.lstatSync(absolute);
    assert(info.isFile() && !info.isSymbolicLink() && info.size > 0 && info.size <= 64 * 1024 ** 2, 'Invalid kit file');
    const data = fs.readFileSync(absolute);
    try {
      run(
        process.platform === 'win32' ? 'python' : 'python3',
        [path.join(distribution, 'extract.py'), absolute, platform, version, sourceCommit],
        root
      );
    } catch (error) {
      throw Error('Source kit verification failed: ' + error.message);
    }
    return { platform, file, bytes: data.length, sha256: hash(data) };
  });
  assert.equal(
    fs.readFileSync(path.join(kits, 'SHA256SUMS'), 'utf8'),
    rows.map(k => k.sha256 + '  ' + k.file + '\n').join(''),
    'Kit checksum list'
  );
  const manifest = { schemaVersion: 1, version, sourceCommit, kits: rows };
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'egret-rsdk-pack-'));
  try {
    const product = path.join(work, 'release');
    fs.mkdirSync(product);
    writeJson(path.join(product, 'rsdk-manifest.json'), manifest);
    const manifestSha256 = hash(fs.readFileSync(path.join(product, 'rsdk-manifest.json')));
    for (const name of ['SHA256SUMS', ...names]) copy(path.join(kits, name), path.join(product, name));
    const packages = [];
    for (const registry of ['npm', 'github']) {
      const prefix = registry === 'npm' ? '@egret/rsdk' : '@cnedwin/egret-rsdk';
      for (const buildTools of [false, true]) {
        const name = prefix + (buildTools ? '-build-tools' : ''),
          stage = fs.mkdtempSync(path.join(work, 'pkg-'));
        const files = ['README.md', 'README.zh-CN.md', 'LICENSE', 'NOTICE', 'rsdk-manifest.json'];
        if (buildTools) files.push('kit.mjs', 'extract.py');
        else files.push('SHA256SUMS', 'kits');
        const packageJson = {
          name,
          version,
          description: buildTools
            ? 'Verify and unpack Egret Runtime SDK source build kits'
            : 'Egret Runtime SDK redistributable native source build kits',
          type: 'module',
          license: 'Apache-2.0',
          repository: { type: 'git', url: 'git+https://github.com/cnedwin/Egret_rebuild.git' },
          homepage: 'https://github.com/cnedwin/Egret_rebuild/releases/tag/rsdk-v' + version,
          engines: { node: '26.7.0' },
          files
        };
        if (registry === 'github') packageJson.publishConfig = { registry: 'https://npm.pkg.github.com' };
        if (buildTools) {
          packageJson.dependencies = { [prefix]: version };
          packageJson.bin = { 'egret-rsdk': 'kit.mjs' };
          for (const f of ['kit.mjs', 'extract.py']) copy(path.join(distribution, f), path.join(stage, f));
        } else {
          copy(path.join(kits, 'SHA256SUMS'), path.join(stage, 'SHA256SUMS'));
          for (const f of names) copy(path.join(kits, f), path.join(stage, 'kits', f));
        }
        for (const f of ['README.md', 'README.zh-CN.md'])
          copy(path.join(distribution, buildTools ? 'build-tools' : '', f), path.join(stage, f));
        for (const f of ['LICENSE', 'NOTICE']) copy(path.join(root, f), path.join(stage, f));
        copy(path.join(product, 'rsdk-manifest.json'), path.join(stage, 'rsdk-manifest.json'));
        writeJson(path.join(stage, 'package.json'), packageJson);
        run('npm', ['pack', '--ignore-scripts', '--json'], stage, process.platform === 'win32');
        const file = archiveName(name, version);
        copy(path.join(stage, file), path.join(product, file));
        const data = fs.readFileSync(path.join(product, file));
        packages.push({
          name,
          registry,
          file,
          bytes: data.length,
          sha256: hash(data),
          integrity: 'sha512-' + hash(data, 'sha512', 'base64')
        });
      }
    }
    const release = { ...manifest, manifestSha256, packages };
    writeJson(path.join(product, 'rsdk-release.json'), release);
    // Allocate the requested directory only after all package inputs and archives are verified.
    fs.mkdirSync(out);
    for (const f of fs.readdirSync(product)) copy(path.join(product, f), path.join(out, f));
    return release;
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const options = {};
  const args = process.argv.slice(2);
  for (let i = 0; i < args.length; i += 2) {
    const key = { '--kits': 'kits', '--version': 'version', '--source-commit': 'sourceCommit', '--out': 'out' }[
      args[i]
    ];
    assert(key && !(key in options) && args[i + 1], 'Invalid option');
    options[key] = args[i + 1];
  }
  assert.equal(Object.keys(options).length, 4, 'Provide --kits, --version, --source-commit, --out');
  console.log(JSON.stringify(packRsdkRelease(options), null, 2));
}

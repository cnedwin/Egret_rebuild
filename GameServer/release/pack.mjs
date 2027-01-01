// SPDX-License-Identifier: Apache-2.0
// Run from the repository root. Only committed, kit-verified bytes are distribution inputs.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { canonicalTextBytes, fingerprintFile, ownerRelativePath } from '../../tools/lib/file-identity.mjs';
import { createSourceKit } from './kit.mjs';

const root = realpathSync(fileURLToPath(new URL('../../', import.meta.url)));
const entries = ['index', 'native', 'scene', 'cloud', 'cloud-native'];
const browserExtensions = new Map([['world', 'worldClient'], ['agora', 'agoraClient']]);
const launcher = 'GameServer/release/launcher.mjs';
const hash = (data, algorithm = 'sha256', format = 'hex') => createHash(algorithm).update(data).digest(format);
const write = (file, text) => writeFileSync(file, canonicalTextBytes(text), { flag: 'wx' });
const json = value => JSON.stringify(value, null, 2);
const git = (...args) => execFileSync('git', args, { cwd: root, maxBuffer: 4 * 1024 * 1024 });

function checkRevision(version) {
  assert.match(version, /^(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})$/, 'Expected a stable EGS version');
  const commit = git('rev-parse', '--verify', 'HEAD^{commit}').toString().trim();
  assert.match(commit, /^[0-9a-f]{40}$/);
  const blob = path => git('show', commit + ':' + path);
  for (const path of ['GameServer/release/pack.mjs', 'GameServer/release/kit.mjs', launcher, 'tools/lib/file-identity.mjs']) {
    assert.equal(fingerprintFile(root, path).sha256, hash(blob(path)), 'Release producer differs from HEAD at ' + path);
  }
  for (const name of ['Cargo.toml', 'Cargo.lock']) {
    const header = name === 'Cargo.toml' ? '[package]' : '[[package]]';
    const packages = blob('GameServer/' + name).toString().split(header).slice(1)
      .map(section => section.split(/^\[/m)[0])
      .filter(section => /^name = "egret-game-server"$/m.test(section));
    assert.equal(packages.length, 1, name + ' must identify egret-game-server exactly once');
    const versions = packages[0].split('\n').filter(line => /^version\s*=/.test(line));
    assert.deepEqual(versions, ['version = "' + version + '"'], name + ' version mismatch');
  }
  // The stock game and both client packages must resolve the same committed Egret release.
  const engine = JSON.parse(blob('GameServer/vendor/package.json'));
  assert.equal(engine.name, '@egret/2d', 'Wrong engine package');
  assert.match(engine.version, /^7\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/, 'Expected a stable Egret 7 engine package');
  // Read the same commit as the source kit. A development snapshot can reuse a release version.
  const studio = JSON.parse(blob('GameServer/vendor/studio-engine.json'));
  assert.equal(studio.profile, 'studio', 'Unexpected Studio receipt profile');
  assert.equal(studio.version, engine.version, 'Studio receipt version mismatch');
  assert.match(studio.sourceCommit, /^[0-9a-f]{40}$/, 'Invalid Studio receipt source commit');
  for (const digest of [studio.releaseJsonSha256, studio.browserZipSha256,
    ...['contracts', 'runtime', 'engine'].map(name => studio.packages?.['@egret/' + name])]) {
    assert.match(digest ?? '', /^[0-9a-f]{64}$/, 'Incomplete Studio receipt for the engine release');
  }
  const module = blob('GameServer/vendor/egret2d.mjs');
  assert.equal(hash(module), studio.sha256?.['egret2d.mjs'], 'Studio module digest mismatch');
  assert.ok(module.toString('utf8', 0, 80).startsWith('/*! Egret engine ' + engine.version + ','),
    'Studio module version mismatch');
  return {
    sourceCommit: commit,
    engine: { version: engine.version, sourceCommit: studio.sourceCommit, moduleSha256: hash(module) }
  };
}

function inventory(dir) {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter(item => !item.isDirectory())
    .map(item => ownerRelativePath(dir, join(item.parentPath, item.name)))
    .sort().map(path => fingerprintFile(dir, path));
}

function packRegistry(work, source, product, version, sourceCommit, registry, client, engine) {
  const stage = mkdtempSync(join(work, 'package-'));
  const name = (registry === 'npm' ? '@egret/egs' : '@cnedwin/egret-egs') + (client ? '-client' : '');
  const files = ['LICENSE', 'NOTICE', 'third-party', 'README.md', 'README.zh-CN.md'];
  const manifest = {
    name, version, sourceCommit, license: 'Apache-2.0', type: 'module', engines: { node: '26.7.0' },
    description: client ? 'Egret Game Server client for Egret 7 and RSDK' : 'Egret Game Server CLI and Rust sources',
    repository: { type: 'git', url: 'git+https://github.com/cnedwin/Egret_rebuild.git', directory: 'GameServer' },
    homepage: 'https://github.com/cnedwin/Egret_rebuild/releases/tag/egs-v' + version,
    files
  };
  if (registry === 'github') manifest.publishConfig = { registry: 'https://npm.pkg.github.com' };
  for (const file of ['LICENSE', 'NOTICE']) copyFileSync(join(source, file), join(stage, file));
  // Preserve the original bytes at both paths referenced by the root NOTICE.
  mkdirSync(join(stage, 'third-party'));
  for (const name of ['robust-predicates-3.0.3.LICENSE', 'jsonc-parser-3.3.1.LICENSE']) {
    copyFileSync(join(source, 'third-party', name), join(stage, 'third-party', name));
  }
  // Both registries render the installation guide outside its original directory.
  const base = 'https://github.com/cnedwin/Egret_rebuild/blob/' + sourceCommit + '/GameServer/release/';
  for (const file of ['README.md', 'README.zh-CN.md']) {
    const guide = readFileSync(join(source, 'GameServer/release', file), 'utf8');
    // Keep section links in both languages. Leave same-page anchors and absolute URLs unchanged.
    const relativeLink = /\]\(([A-Za-z0-9_./-]+(?:#[^\s()]+)?)\)/g;
    write(join(stage, file), guide.replace(relativeLink, (_, path) => '](' + new URL(path, base).href + ')'));
  }
  if (client) {
    manifest.dependencies = { '@egret/engine': engine };
    manifest.types = './index.d.mts';
    manifest.exports = {};
    const modules = ['engine.mjs', 'GameClient.mjs'];
    // Export browser adapters explicitly. Issuers and relays remain in the server kit.
    for (const entry of [...entries, ...browserExtensions.keys()]) {
      const extension = browserExtensions.get(entry);
      for (const suffix of ['.mjs', '.d.mts']) {
        const origin = extension ? 'extensions/' + extension : 'client/' + entry;
        copyFileSync(join(source, 'GameServer', origin + suffix), join(stage, entry + suffix));
        files.push(entry + suffix);
      }
      manifest.exports[entry === 'index' ? '.' : './' + entry] = {
        types: './' + entry + '.d.mts', import: './' + entry + '.mjs'
      };
    }
    for (const module of modules) copyFileSync(join(source, 'GameServer/client', module), join(stage, module));
    files.push(...modules);
  } else {
    manifest.bin = { egs: 'launcher.mjs' };
    files.push('launcher.mjs', 'source');
    copyFileSync(join(source, launcher), join(stage, 'launcher.mjs'));
    chmodSync(join(stage, 'launcher.mjs'), 0o755);
    // npm excludes .gitignore. Keep it in the original source archive.
    cpSync(source, join(stage, 'source'), { recursive: true });
    rmSync(join(stage, 'source/GameServer/.gitignore'), { force: true });
  }
  write(join(stage, 'package.json'), json(manifest));
  const before = inventory(stage);
  const [packed] = JSON.parse(execFileSync('npm', ['pack', '--offline', '--ignore-scripts', '--json'], {
    cwd: stage, shell: process.platform === 'win32', encoding: 'utf8'
  }));
  const file = name.slice(1).replace('/', '-') + '-' + version + '.tgz';
  assert.equal(packed.filename, file);
  const data = join(product, file);
  copyFileSync(join(stage, file), data);
  const check = mkdtempSync(join(work, 'verify-'));
  execFileSync('tar', ['-xzf', data, '-C', check]);
  assert.deepEqual(readdirSync(check), ['package']);
  assert.deepEqual(inventory(join(check, 'package')), before, 'Unexpected registry archive contents for ' + name);
  const { sha256, bytes } = fingerprintFile(product, file);
  const integrity = 'sha512-' + hash(readFileSync(data), 'sha512', 'base64');
  assert.equal(integrity, packed.integrity);
  return { name, registry, file, sha256, bytes, integrity };
}

export function packRelease({ version, out }) {
  const target = resolve(out);
  assert(!existsSync(target), 'Output directory already exists');
  const { sourceCommit, engine } = checkRevision(version);
  const work = realpathSync(mkdtempSync(join(tmpdir(), 'egs-pack-')));
  try {
    const product = join(work, 'release'), source = join(work, 'source');
    mkdirSync(product);
    mkdirSync(source);
    const file = 'egret-egs-' + version + '-source.tar.gz';
    const kit = createSourceKit(root, join(product, file));
    assert.equal(kit.commit, sourceCommit, 'HEAD changed while creating the EGS release');
    execFileSync('tar', ['-xzf', join(product, file), '-C', source]);
    const packages = [];
    for (const registry of ['npm', 'github']) {
      for (const client of [false, true]) {
        packages.push(packRegistry(work, source, product, version, sourceCommit, registry, client, engine.version));
      }
    }
    const record = { schemaVersion: 1, version, sourceCommit, engine, source: { file, bytes: kit.bytes, sha256: kit.sha256 }, packages };
    write(join(product, 'egs-release.json'), json(record));
    write(join(product, 'SHA256SUMS'), inventory(product).map(row => row.sha256 + '  ' + row.path + '\n').join(''));
    mkdirSync(target);
    for (const file of readdirSync(product)) copyFileSync(join(product, file), join(target, file));
    return record;
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

if (import.meta.main) {
  const args = process.argv.slice(2), options = {};
  for (let i = 0; i < args.length; i += 2) {
    assert(['--version', '--out'].includes(args[i]) && args[i + 1], 'Expected --version and --out');
    const key = args[i].slice(2);
    assert(!Object.hasOwn(options, key), 'Duplicate option');
    options[key] = args[i + 1];
  }
  assert(options.version && options.out, 'Expected --version and --out');
  console.log(json(packRelease(options)));
}

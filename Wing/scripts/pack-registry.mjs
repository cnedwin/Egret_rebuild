// SPDX-License-Identifier: Apache-2.0
// node Wing/scripts/pack-registry.mjs <full commit SHA> <new output directory>
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { logicalPath, samePhysicalPath } from '../../tools/lib/file-identity.mjs';

const root = path.resolve(import.meta.dirname, '../..');
const targets = [
  { name: '@egret/wing', registry: 'https://registry.npmjs.org', access: 'public' },
  { name: '@cnedwin/egret-wing', registry: 'https://npm.pkg.github.com' }
];
const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const save = (file, value) => fs.writeFileSync(file, JSON.stringify(value, null, 2) + '\n');
const npmCli = [
  process.env.npm_execpath,
  ...['node_modules', '../lib/node_modules'].map(dir =>
    path.resolve(path.dirname(process.execPath), dir, 'npm/bin/npm-cli.js')
  )
].find(file => file && fs.existsSync(file));
function npm(cwd, args, capture = false) {
  assert.ok(npmCli, 'Use a Node distribution with npm');
  return execFileSync(process.execPath, [npmCli, ...args], {
    cwd,
    stdio: capture ? ['ignore', 'pipe', 'inherit'] : 'inherit',
    encoding: 'utf8',
    maxBuffer: 16 * 1024 ** 2
  });
}

function files(dir, prefix = '') {
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .flatMap(entry => {
      const name = logicalPath(prefix + entry.name);
      if (entry.isDirectory()) return files(path.join(dir, entry.name), name + '/');
      assert.ok(entry.isFile(), 'Unexpected link or special file: ' + name);
      return name;
    })
    .sort();
}

function admitted(name) {
  return (
    !name
      .split('/')
      .some(
        piece =>
          piece.startsWith('.') ||
          ['node_modules', 'coverage', 'test-results', 'playwright-report', '__snapshots__'].includes(piece)
      ) &&
    !/\.(?:exe|dll|node|ps1|tgz|zip|log|map|pem|key|pfx)$/i.test(name) &&
    !/(?:^|\/)assets\/(?:atlas-0\.(?:png|json)|[^/]+\.baked\.png)$/.test(name)
  );
}

/** The files of the template in `dir` that the package holds. */
export function templatePayload(dir) {
  // Authored rule tests belong to editable games. Exclude playtest captures, caches and export output.
  return files(dir).filter(
    file =>
      admitted(file) &&
      (/^(?:assets|src|tests|tools|scripts|checks|store)\//.test(file) || /^[^/]+\.(?:json|md|mjs)$/.test(file))
  );
}

function copy(from, to) {
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.copyFileSync(from, to);
}

// Called only with a fresh archive of the selected commit and that archive's locked build dependencies.
export async function packSnapshot(source, provenance, output, stage) {
  assert.match(provenance.sourceCommit ?? provenance.baseCommit ?? '', /^[a-f0-9]{40}$/);
  fs.mkdirSync(stage);
  const wing = path.join(source, 'Wing');
  const manifest = read(path.join(wing, 'package.json'));
  assert.equal(manifest.name, '@egret/wing');
  assert.match(manifest.version, /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/);
  assert.equal(process.version, 'v' + manifest.engines.node);
  npm(wing, ['run', 'build']);
  const load = relative => import(pathToFileURL(path.join(wing, relative)).href);
  const { verifyBuiltHighlights } = await load('scripts/release-highlights.mjs');
  verifyBuiltHighlights(wing);
  const { OFFICIAL_TEMPLATE_IDS, templateCovers } = await load('server/workspace-manager.mjs');
  const { packEngineKnowledge } = await load('server/engine-knowledge.mjs');
  const { verifyDesktopEngine } = await load('scripts/verify-desktop-engine.mjs');
  const engineVersion = read(path.join(wing, 'vendor/egret3d/package.json')).version;
  const { SPINE_LICENSE_FILE, SPINE_RUNTIME_VERSION } = await load('server/spine-runtime.mjs');
  assert.equal(new Set(OFFICIAL_TEMPLATE_IDS).size, 12);
  const fromWing = (name, dest = name) => copy(path.join(wing, name), path.join(stage, dest));
  function folder(name, include = () => true) {
    for (const file of files(path.join(wing, name))) {
      if (admitted(file) && include(file)) fromWing(name + '/' + file);
    }
  }
  const bin = { ...manifest.bin, 'wing-wechat': './bin/wing-wechat.mjs', 'wing-douyin': './bin/wing-douyin.mjs' };
  for (const file of Object.values(bin)) {
    fromWing(file);
    assert.ok(fs.readFileSync(path.join(stage, file), 'utf8').startsWith('#!/usr/bin/env node\n'), file);
  }
  // Older launchers import server/index.mjs directly after extracting an OTA
  // package. Resolve hoisted dependencies before loading the ordinary server.
  folder('server', file => file !== 'index.mjs' && (/\.(?:mjs|ts|json)$/.test(file) || file === 'mobile/worker.rs'));
  fromWing('server/index.mjs', 'server/wing-server.mjs');
  fromWing('npm/registry-entry.mjs', 'server/index.mjs');
  folder('public', file => !file.startsWith('brand/source/'));
  // The workbench serves public/ first. Keep only Vite's new assets and legal originals in dist/.
  fromWing('dist/index.html');
  fromWing('vendor/studio-engine.json');
  fromWing('dist/runtime/wing-sdk.mjs');
  folder('dist/vendor/egret');
  // The source editor ships the formatter in its Vite chunks. Keep both upstream notices byte-for-byte.
  for (const original of ['LICENSE', 'THIRD-PARTY-NOTICES.md']) {
    const emitted = 'dist/vendor/prettier/' + (original === 'LICENSE' ? 'LICENSE.txt' : original);
    const bytes = fs.readFileSync(path.join(wing, 'node_modules/prettier', original));
    assert.ok(fs.readFileSync(path.join(wing, emitted)).equals(bytes), emitted);
    fromWing(emitted);
  }
  folder('dist/assets', file => /\.(?:js|css)$/.test(file));
  for (const file of ['LICENSE', 'NOTICE']) copy(path.join(source, file), path.join(stage, file));
  for (const file of ['README.md', 'README.zh-CN.md']) fromWing('npm/' + file, file);
  for (const mode of ['egret2d', 'egret3d']) {
    folder('vendor/' + mode);
  }
  // Legal originals live once in the checkout. Verify Vite's emitted copies before placing the
  // same bytes at each path read by the preview server, engine bundles and export adapters.
  const legalFiles = {
    'vendor/egret/LICENSE': 'LICENSE',
    'vendor/egret/NOTICE': 'NOTICE',
    'vendor/egret/robust-predicates.LICENSE':
      'third-party/robust-predicates-' + manifest.dependencies['robust-predicates'] + '.LICENSE',
    [SPINE_LICENSE_FILE]: 'third-party/spine-core-' + SPINE_RUNTIME_VERSION + '.LICENSE'
  };
  for (const [relative, original] of Object.entries(legalFiles)) {
    const emitted = 'dist/' + relative;
    assert.ok(fs.readFileSync(path.join(wing, emitted)).equals(fs.readFileSync(path.join(source, original))), relative);
    fromWing(emitted);
    fromWing(emitted, 'public/' + relative);
    if (relative.startsWith('vendor/egret/')) {
      for (const mode of ['egret2d', 'egret3d']) fromWing(emitted, 'vendor/' + mode + '/' + path.basename(relative));
    }
  }
  for (const component of ['react', 'react-dom', 'scheduler']) {
    fromWing('node_modules/' + component + '/LICENSE', 'licenses/' + component + '/LICENSE');
  }
  for (const id of OFFICIAL_TEMPLATE_IDS) {
    for (const file of templatePayload(path.join(wing, 'games', id))) fromWing('games/' + id + '/' + file);
  }
  for (const [file, name] of templateCovers()) fromWing(file, name);
  packEngineKnowledge(path.join(stage, 'vendor/egret-knowledge'), source);
  verifyDesktopEngine(stage, engineVersion, true);
  const dependencies = { ...manifest.dependencies };
  delete dependencies.react;
  delete dependencies['react-dom'];
  for (const pin of Object.values(dependencies)) assert.match(pin, /^\d+\.\d+\.\d+$/);
  const common = {
    version: manifest.version,
    description: manifest.description,
    type: 'module',
    license: manifest.license,
    engines: manifest.engines,
    bin,
    dependencies,
    repository: { type: 'git', url: 'git+https://github.com/cnedwin/Egret_rebuild.git', directory: 'Wing' },
    homepage: 'https://github.com/cnedwin/Egret_rebuild/releases/tag/wing-v' + manifest.version
  };
  const payload = files(stage);
  assert.ok(payload.every(admitted), 'Forbidden file in staged payload');
  // Keep commit identity in the external receipt. A candidate built before the release commit
  // must reproduce both tarballs if the tagged application and package metadata are identical.
  const digest = createHash('sha256');
  for (const file of payload) {
    const bytes = fs.readFileSync(path.join(stage, file));
    digest.update(file + '\0' + bytes.length + '\0').update(bytes);
  }
  common.wingRelease = { tag: 'wing-v' + manifest.version, payloadSha256: digest.digest('hex') };
  const packages = [];
  for (const { name, registry, access } of targets) {
    save(path.join(stage, 'package.json'), { name, ...common, publishConfig: { registry, ...(access && { access }) } });
    const [packed] = JSON.parse(npm(stage, ['pack', '--json', '--ignore-scripts', '--pack-destination', output], true));
    assert.equal(packed.name, name);
    assert.deepEqual(packed.files.map(item => item.path).sort(), [...payload, 'package.json'].sort());
    const bytes = fs.readFileSync(path.join(output, packed.filename));
    const integrity = 'sha512-' + createHash('sha512').update(bytes).digest('base64');
    assert.equal(packed.integrity, integrity);
    assert.ok(bytes.length < 256_000_000, 'Compressed npm archive exceeds the Wing upload budget');
    if (name === '@egret/wing') {
      const { readWingNpmUpdate } = await load('server/desktop-runtime.mjs');
      const update = readWingNpmUpdate(bytes, manifest.version);
      for (const file of [...payload, 'package.json']) {
        assert.ok(
          update.get(file)?.equals(fs.readFileSync(path.join(stage, file))),
          'Desktop update mismatch: ' + file
        );
      }
    }
    // Read back each archive. Every non-manifest file must equal the shared stage byte for byte.
    const inspection = fs.mkdtempSync(path.join(path.dirname(stage), 'readback-'));
    execFileSync('tar', ['-xzf', path.join(output, packed.filename), '-C', inspection]);
    const extracted = path.join(inspection, 'package');
    assert.deepEqual(files(extracted), [...payload, 'package.json'].sort());
    for (const file of [...payload, 'package.json']) {
      assert.ok(fs.readFileSync(path.join(extracted, file)).equals(fs.readFileSync(path.join(stage, file))), file);
    }
    // Search the extracted kit in isolation. A complete archive can still contain a stale router or area.
    const kit = path.join(extracted, 'vendor/egret-knowledge');
    const guide = await import(pathToFileURL(path.join(kit, 'tools/egret-guide.mjs')).href);
    const cards = guide.loadCards();
    for (const [query, id] of [
      ['Wing Android APK', 'wing-mobile-runtime'],
      ['玩法基因', 'wing-gameplay-genes'],
      ['renderer.info.textureResidency', 'texture-residency']
    ])
      assert.equal(guide.answer(cards, query).ids[0], id, name + ' / ' + query);
    packages.push({
      name,
      registry,
      file: packed.filename,
      integrity,
      bytes: bytes.length,
      files: packed.files.length
    });
  }
  const receipt = { version: manifest.version, ...provenance, ...common.wingRelease, packages };
  save(path.join(output, 'wing-packages.json'), receipt);
  console.log(JSON.stringify(receipt, null, 2));
  return receipt;
}

if (process.argv[1] && samePhysicalPath(path.resolve(process.argv[1]), fileURLToPath(import.meta.url))) {
  const [sha, dest, ...extra] = process.argv.slice(2);
  assert.match(sha || '', /^[a-f0-9]{40}$/);
  assert.ok(dest && !extra.length, 'Provide a commit SHA and a new output directory');
  const output = path.resolve(dest);
  fs.mkdirSync(output); // Refuse to replace an earlier candidate.
  const temporary = fs.realpathSync(os.tmpdir());
  const work = fs.mkdtempSync(path.join(temporary, 'egret-wing-pack-'));
  try {
    const archive = path.join(work, 'source.tar');
    execFileSync(
      'git',
      [
        'archive',
        '--format=tar',
        '--output',
        archive,
        sha,
        '--',
        'Wing',
        'guide',
        'examples',
        'knowledge-base/en/docs',
        'knowledge-base/Cns/docs/error-codes.md',
        'tools',
        'LICENSE',
        'NOTICE',
        'third-party'
      ],
      { cwd: root }
    );
    execFileSync('tar', ['-xf', archive, '-C', work]);
    npm(path.join(work, 'Wing'), ['ci', '--ignore-scripts', '--no-audit', '--no-fund']);
    await packSnapshot(work, { sourceCommit: sha }, output, path.join(work, 'stage'));
  } finally {
    assert.ok(samePhysicalPath(path.dirname(fs.realpathSync(work)), temporary));
    fs.rmSync(work, { recursive: true, force: true });
  }
}

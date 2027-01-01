// SPDX-License-Identifier: Apache-2.0
// The engine each game runs on: the newest releases offered with those Wing cannot run greyed, a release downloaded
// from npm or, when npm cannot be reached, from GitHub, checked against its record and packed once, a download that
// does not match refused, a game's own choice that its stage, exports and types follow, a failed build that leaves
// the game as it was, and Wing's own engine when nothing else is here. Everything is served by a stand-in npm and
// GitHub on this computer (`fixtures/engine-releases.mjs`); nothing is downloaded from the internet.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import zlib from 'node:zlib';
import { unzipSync, strFromU8 } from 'fflate';
import {
  ENGINE_MINIMUM,
  EngineVersions,
  builtinEngine,
  compatibilityOf,
  extractPackage,
  newestReleases,
  projectEngineVersion
} from '../server/engine-versions.mjs';
import { verifyDesktopEngine } from '../scripts/verify-desktop-engine.mjs';
import { engineGuideSection } from '../server/agent-orchestrator.mjs';
import { STUDIO_ENTRIES, WING_ENGINE_EXPORTS } from '../server/engine-packer.mjs';
import { FEATURED_TEMPLATE_IDS } from '../server/workspace-manager.mjs';
import { createWingServer } from '../server/index.mjs';
import { upgradeProjectToModularTs } from '../server/ts-modular.mjs';
import { standInDependency, standInRelease, startEngineSources, tarGz } from './fixtures/engine-releases.mjs';

const wingDir = path.resolve(import.meta.dirname, '..');
const repoDir = path.resolve(wingDir, '..');
const fixtureGames = path.join(wingDir, 'tests', 'fixtures', 'games');
const browserSkip = !process.env.WING_TEST_BROWSER_EXE && 'Set WING_TEST_BROWSER_EXE to run the workbench in Chromium';

function tempDir(t, name) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `wing-${name}-`));
  t.after(() => {
    try {
      fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    } catch {}
  });
  return dir;
}

/** Stand-in sources for `releases` (`[version, options]`, options null for a release only listed). */
async function sources(t, releases, dependencies) {
  const made = [];
  for (const [version, options] of releases)
    made.push({ version, packages: options ? await standInRelease(version, options) : null });
  const served = await startEngineSources({ releases: made, dependencies });
  t.after(() => served.close());
  return served;
}

async function waitFor(check, what, timeoutMs = 60_000) {
  const until = Date.now() + timeoutMs;
  for (;;) {
    const value = await check();
    if (value) return value;
    if (Date.now() > until) throw new Error('Timed out waiting for ' + what);
    await new Promise(resolve => setTimeout(resolve, 150));
  }
}

test('the official games, offline previews, exports and types use the same Studio build', () => {
  const { version, label } = builtinEngine();
  assert.equal(version, '7.7.0');
  verifyDesktopEngine(wingDir, version);
  assert.ok(label.includes(version));
  for (const base of ['egret2d', 'egret3d']) {
    const dir = path.join(wingDir, 'vendor', base);
    assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')).version, version);
    for (const ext of ['js', 'mjs']) {
      const name = base + '.' + ext;
      const code = fs.readFileSync(path.join(dir, name));
      assert.ok(code.toString('utf8', 0, 96).includes('Egret engine ' + version + ','), name);
      assert.ok(code.equals(fs.readFileSync(path.join(wingDir, 'public/vendor/egret', name))), name);
    }
    for (const suffix of ['.d.ts', '.ambient.d.ts']) assert.ok(fs.statSync(path.join(dir, base + suffix)).size > 0);
  }
  assert.equal(FEATURED_TEMPLATE_IDS.length, 12);
  assert.equal(new Set(FEATURED_TEMPLATE_IDS).size, 12);
  for (const id of FEATURED_TEMPLATE_IDS) {
    const meta = JSON.parse(fs.readFileSync(path.join(wingDir, 'games', id, 'wing.project.json'), 'utf8'));
    assert.equal(meta.engineVersion, version, id);
    assert.equal(meta.engine, 'builtin', id);
  }
});

test('both Studio bundles expose the Engine 7.3.2 compressed image API', async () => {
  for (const base of ['egret2d', 'egret3d']) {
    const engine = await import(pathToFileURL(path.join(wingDir, 'vendor', base, base + '.mjs')).href);
    const blocks = new Uint8Array(16).fill(42);
    const image = engine.createCompressedImageData2D({ width: 4, height: 4, format: 'bc7', blocks });
    assert.ok(engine.isCompressedImageData2D(image), base);
    blocks.fill(0);
    assert.deepEqual(engine.copyCompressedImageData2DBlocks(image), new Uint8Array(16).fill(42), base);
  }
});

test('both standard Studio bundles leave the optional 7.6 display APIs out of the runtime and declarations', async () => {
  for (const base of ['egret2d', 'egret3d']) {
    const dir = path.join(wingDir, 'vendor', base);
    const engine = await import(pathToFileURL(path.join(dir, base + '.mjs')).href);
    const types = fs.readFileSync(path.join(dir, base + '.d.ts'), 'utf8');
    for (const name of [
      'createRenderTexture2D',
      'cacheAsBitmap',
      'setSortableChildren',
      'enablePixelHit',
      'observeDisplay'
    ]) {
      assert.equal(Object.hasOwn(engine, name), false, base + ' exports ' + name);
      assert.doesNotMatch(types, new RegExp('\\b' + name + '\\b'), base);
    }
  }
});

test('the bundled World3D models and checks a swept part and a custom field', async () => {
  const { sdfSweep, sdfField, checkSdfGeometry3D } = await import('../vendor/egret3d/egret3d.mjs');
  const rod = sdfSweep(
    [
      [-1, 0, 0],
      [1, 0, 0]
    ],
    0.25
  );
  assert.ok(rod.distance(0, 0, 0) < 0);
  assert.ok(rod.distance(0, 1, 0) > 0);
  const ball = sdfField((x, y, z) => Math.hypot(x, y, z) - 0.5, [-1, -1, -1, 1, 1, 1]);
  assert.ok(ball.distance(0, 0, 0) < 0);
  assert.ok(ball.distance(0.75, 0, 0) > 0);
  for (const shape of [rod, ball]) {
    const report = checkSdfGeometry3D(shape, { resolution: 24 });
    assert.equal(report.resolution, 24);
    assert.ok(report.cell > 0);
  }
});

test('both Studio bundles hold the skin interface of Engine 7.5.0, and turn a gradient box before it is scaled', async () => {
  for (const base of ['egret2d', 'egret3d']) {
    const engine = await import(pathToFileURL(path.join(wingDir, 'vendor', base, base + '.mjs')).href);
    assert.equal(typeof engine.createSkinUi, 'function', base);
    assert.deepEqual(
      engine.textRuns('灯<font color="0xffcc66" size="28">火</font>'),
      [{ text: '灯' }, { text: '火', color: 0xffcc66, size: 28 }],
      base
    );
    const night = new engine.Matrix();
    night.createGradientBox(720, 1280, Math.PI / 2);
    const [top, bottom] = [-819.2, 819.2].map(x => night.transformPoint(x, 0).y);
    assert.ok(Math.abs(top) < 1e-9 && Math.abs(bottom - 1280) < 1e-9, base + ' runs from ' + top + ' to ' + bottom);
    const types = fs.readFileSync(path.join(wingDir, 'vendor', base, base + '.d.ts'), 'utf8');
    for (const name of ['createSkinUi', 'textRuns', 'SkinUi'])
      assert.match(types, new RegExp('\\b' + name + '\\b'), base);
  }
});

test('the bundled World3D transform handles stay out of shadows', async () => {
  const { Mesh3D, createPerspectiveCamera3D, createTransformGizmo3D } = await import('../vendor/egret3d/egret3d.mjs');
  const camera = createPerspectiveCamera3D({ fov: 50, aspect: 1, near: 0.1, far: 100 });
  let handles = 0;
  createTransformGizmo3D(camera).traverse(node => {
    if (!(node instanceof Mesh3D)) return;
    handles++;
    assert.equal(node.castShadow, false);
    assert.equal(node.receiveShadow, false);
  });
  assert.equal(handles, 19);
});

test('the minimum, the order of releases and what makes one incompatible', () => {
  assert.deepEqual(
    newestReleases(['7.0.2', '7.0.10', '7.0.6', '0.0.0-stage', '7.0.1-rc.3', '7.0.6', '7.1.0', '7.0.9']),
    ['7.1.0', '7.0.10', '7.0.9', '7.0.6', '7.0.2']
  );
  const old = compatibilityOf('7.0.6');
  assert.equal(old.compatible, false);
  assert.match(old.reason, new RegExp(ENGINE_MINIMUM.replaceAll('.', '\\.')));
  assert.match(old.reason, /game\.fontFamily/);
  assert.equal(compatibilityOf(ENGINE_MINIMUM).compatible, true);
  const lacking = compatibilityOf('7.0.9', {
    missingEntries: ['@egret/engine/ui'],
    missingExports: { egret3d: ['play3d'] }
  });
  assert.equal(lacking.compatible, false);
  assert.match(lacking.reason, /@egret\/engine\/ui/);
  assert.match(lacking.reason, /play3d/);
  // The engine Wing ships names the release its files are numbered as.
  assert.ok(builtinEngine().label.includes('Wing 自带引擎（' + builtinEngine().version));
});

test('what Wing packs is what the repository packs, and the names its runtime reads are the engine it ships', async () => {
  // The repository's packer is the authority for the entries a studio file holds.
  const repository = await import(pathToFileURL(path.join(repoDir, 'tools', 'pack-single-file.mjs')).href);
  assert.deepEqual([...STUDIO_ENTRIES], [...repository.STUDIO_ENTRIES]);
  assert.deepEqual(
    [...(await import('../server/engine-packer.mjs')).SINGLE_FILE_ENTRIES_3D],
    [...repository.SINGLE_FILE_ENTRIES_3D]
  );
  // Every name Wing checks a release for is one its runtime or stage reads, and one the engine it ships gives.
  const sdk = fs.readFileSync(path.join(wingDir, 'public', 'runtime', 'wing-sdk.mjs'), 'utf8');
  const modelCheck = fs.readFileSync(path.join(wingDir, 'server', 'model-check.mjs'), 'utf8');
  for (const [base, names] of Object.entries(WING_ENGINE_EXPORTS)) {
    const shipped = await import(pathToFileURL(path.join(wingDir, 'vendor', base, base + '.mjs')).href);
    for (const name of names) {
      assert.ok(name in shipped, `${base} of Wing gives ${name}`);
      assert.ok(sdk.includes(name) || modelCheck.includes(name), `Wing reads ${name}`);
    }
  }
});

test('an archive is unpacked without its first folder, and one that leaves it or holds a link is refused', t => {
  const dir = tempDir(t, 'engine-tar');
  extractPackage(
    tarGz([
      ['package.json', '{}'],
      ['dist/a/b.js', 'x']
    ]),
    path.join(dir, 'ok')
  );
  assert.equal(fs.readFileSync(path.join(dir, 'ok', 'dist', 'a', 'b.js'), 'utf8'), 'x');
  assert.throws(() => extractPackage(tarGz([['../escape.js', 'x']]), path.join(dir, 'bad')), /越界/);
  const link = zlibTarWithLink();
  assert.throws(() => extractPackage(link, path.join(dir, 'link')), /链接/);
  assert.equal(fs.existsSync(path.join(dir, 'escape.js')), false);
});

/** A tar whose one entry is a symbolic link. */
function zlibTarWithLink() {
  const archive = tarGz([['link', '']]);
  const tar = Buffer.from(zlib.gunzipSync(archive));
  tar[156] = '2'.charCodeAt(0);
  let sum = 0;
  tar.fill(' ', 148, 156);
  for (const byte of tar.subarray(0, 512)) sum += byte;
  tar.write(sum.toString(8).padStart(6, '0') + '\0 ', 148);
  return zlib.gzipSync(tar);
}

test('the workbench is offered the five newest releases, newest first, those below the minimum greyed', async t => {
  const served = await sources(t, [
    ['7.0.2', null],
    ['7.0.3', null],
    ['7.0.4', null],
    ['7.0.5', null],
    ['7.0.6', null],
    ['7.0.7', null],
    ['7.0.8', null]
  ]);
  const engines = new EngineVersions({ root: tempDir(t, 'engines'), sources: served.sources });
  const { releases, list } = await engines.releases();
  assert.equal(list.source, 'npm');
  assert.deepEqual(
    releases.map(item => item.version),
    ['7.0.8', '7.0.7', '7.0.6', '7.0.5', '7.0.4']
  );
  assert.deepEqual(
    releases.map(item => item.compatible),
    [true, true, false, false, false]
  );
  for (const item of releases.filter(release => !release.compatible))
    assert.match(item.reason, /低于 Wing 需要的 7\.0\.7/);
  assert.ok(releases.every(item => item.state === 'absent'));
  // The list is kept: within its time it is not read again, and refreshing reads it.
  const asked = served.requests.length;
  await engines.releases();
  assert.equal(served.requests.length, asked);
  await engines.releases({ refresh: true });
  assert.equal(served.requests.length, asked + 1);
});

test('npm unreachable, the list comes from GitHub; offline, from the last list read', async t => {
  const served = await sources(t, [
    ['7.0.6', null],
    ['7.0.7', null]
  ]);
  served.state.npm = 'down';
  const root = tempDir(t, 'engines');
  const engines = new EngineVersions({ root, sources: served.sources });
  const { releases, list } = await engines.releases();
  assert.equal(list.source, 'github');
  assert.match(list.error, /^$/);
  // Tags of other products and drafts are not engine releases.
  assert.deepEqual(
    releases.map(item => item.version),
    ['7.0.7', '7.0.6']
  );
  // Wing without sources offers what it last read, however old, and the engine it ships.
  const offline = new EngineVersions({ root });
  const kept = await offline.releases({ refresh: true });
  assert.deepEqual(
    kept.releases.map(item => item.version),
    ['7.0.7', '7.0.6']
  );
  assert.equal(kept.list.online, false);
  assert.equal(offline.resolveChoice('default').builtin, true);
  await assert.rejects(offline.prepare('7.0.7'), { code: 'ENGINE_OFFLINE' });
  // Both sources down: the last list stays, with what failed.
  served.state.github = 'down';
  const failing = await engines.releases({ refresh: true });
  assert.deepEqual(
    failing.releases.map(item => item.version),
    ['7.0.7', '7.0.6']
  );
  assert.match(failing.list.error, /npm.*GitHub/);
});

test('a release is downloaded from npm, checked, packed once, and its third-party package taken from Wing', async t => {
  const served = await sources(t, [['7.9.0', {}]]);
  const root = tempDir(t, 'engines');
  const steps = [];
  const engines = new EngineVersions({ root, sources: served.sources, onChange: job => steps.push(job.state) });
  const [record, again] = await Promise.all([engines.prepare('7.9.0'), engines.prepare('7.9.0')]);
  assert.equal(record, again, 'two who ask share one download');
  assert.equal(record.source, 'npm');
  assert.equal(record.verified, true);
  assert.deepEqual(Object.keys(record.packages).sort(), [
    '@egret/contracts',
    '@egret/engine',
    '@egret/project',
    '@egret/runtime',
    '@egret/spine'
  ]);
  for (const item of Object.values(record.packages)) assert.match(item.integrity, /^sha512-/);
  assert.deepEqual(record.thirdParty, { 'robust-predicates': { version: '3.0.3', from: 'wing' } });
  assert.equal(record.compatible, true);
  assert.deepEqual(record.missingEntries, []);
  assert.deepEqual([...new Set(steps)], ['downloading', 'verifying', 'building', 'ready']);
  // The files Wing serves, their declarations, the guide and the licences.
  const dir = path.join(root, '7.9.0');
  for (const file of [
    'egret2d/egret2d.js',
    'egret2d/egret2d.mjs',
    'egret2d/egret2d.d.ts',
    'egret2d/egret2d.ambient.d.ts',
    'egret2d/llms.txt',
    'egret3d/egret3d.mjs',
    'LICENSE',
    'NOTICE',
    'robust-predicates.LICENSE',
    'packages/engine/package.json',
    'packages/spine/package.json'
  ])
    assert.ok(fs.existsSync(path.join(dir, file)), file);
  const packed = await import(pathToFileURL(path.join(dir, 'egret3d', 'egret3d.mjs')).href);
  assert.equal(packed.standInMark, 'stand-in 7.9.0');
  assert.equal(typeof packed.standInOrient, 'function');
  assert.equal(packed.play3d(), 'play3d 7.9.0');
  assert.match(
    fs.readFileSync(path.join(dir, 'egret2d', 'egret2d.mjs'), 'utf8'),
    /^\/\*! Egret engine 7\.9\.0, the 2D engine/
  );
  assert.match(fs.readFileSync(path.join(dir, 'egret2d', 'egret2d.d.ts'), 'utf8'), /standInMark/);
  // Nothing is fetched again for the next game on it, and the work folders are gone.
  const asked = served.requests.length;
  assert.equal((await engines.prepare('7.9.0')).version, '7.9.0');
  assert.equal(served.requests.length, asked);
  assert.deepEqual(
    fs.readdirSync(root).filter(name => name.startsWith('.work-')),
    []
  );
  assert.ok(
    served.requests.every(request => request.startsWith('/npm/')),
    'GitHub is not asked while npm answers'
  );
});

test('npm unreachable, a release from GitHub requires its digest or a hash in release.json', async t => {
  const served = await sources(t, [
    ['7.9.1', {}],
    ['7.9.2', {}],
    ['7.9.3', {}]
  ]);
  served.state.npm = 'down';
  const engines = new EngineVersions({ root: tempDir(t, 'engines'), sources: served.sources });
  const byDigest = await engines.prepare('7.9.1');
  assert.equal(byDigest.source, 'github');
  assert.equal(byDigest.verified, true);
  assert.equal(byDigest.packages['@egret/engine'].by, 'github-digest');
  assert.ok(!served.requests.some(request => request.endsWith('/release.json')), 'the digests suffice');
  served.state.digest = false;
  const byRecord = await engines.prepare('7.9.2');
  assert.equal(byRecord.verified, true);
  assert.equal(byRecord.packages['@egret/engine'].by, 'release.json');
  served.state.releaseJson = false;
  await assert.rejects(engines.prepare('7.9.3'), { code: 'ENGINE_UNVERIFIED' });
  assert.ok(!served.requests.some(request => request.includes('/v7.9.3/') && request.endsWith('.tgz')));
  assert.equal(engines.readyRecord('7.9.3'), null);
  assert.equal(engines.describe('7.9.3').state, 'failed');
});

test('default projects only request a newer engine while a missing explicit pin still asks for that release', t => {
  const root = tempDir(t, 'engines');
  const engines = new EngineVersions({ root });
  const { version } = builtinEngine();
  const [major, minor, patch] = version.split('.');
  const newer = [major, minor, Number(patch) + 1].join('.');
  const list = versions => fs.writeFileSync(path.join(root, 'versions.json'), JSON.stringify({ versions }));
  list(['7.6.0']);
  assert.equal(engines.resolveChoice('default').wants, null);
  assert.equal(engines.resolveChoice('7.6.0').wants, '7.6.0');
  list([version, '7.6.0']);
  assert.equal(engines.resolveChoice('default').wants, null);
  assert.equal(engines.resolveChoice(version).wants, null);
  list([newer, version]);
  assert.equal(engines.resolveChoice('default').wants, newer);
  assert.equal(engines.resolveChoice('builtin').wants, null);
  const dir = engines.versionDir(newer);
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, 'engine.json'), JSON.stringify({ version: newer, verified: true }));
  assert.equal(engines.resolveChoice('default').version, newer);
  assert.equal(engines.resolveChoice('default').wants, null);
});

test('an unchecked cached release is unavailable to pinned and default games', t => {
  const root = tempDir(t, 'engines');
  const version = '7.9.3';
  const dir = path.join(root, version);
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, 'engine.json'), JSON.stringify({ version, verified: false }));
  const engines = new EngineVersions({ root });
  assert.equal(engines.readyRecord(version), null);
  assert.equal(engines.resolveChoice(version).builtin, true);
  assert.equal(engines.resolveChoice('default').builtin, true);
});

test('a download that does not match its record is refused, and not fetched again elsewhere', async t => {
  const served = await sources(t, [['7.9.4', {}]]);
  served.state.tamper.add('@egret/runtime@7.9.4');
  const root = tempDir(t, 'engines');
  const engines = new EngineVersions({ root, sources: served.sources });
  await assert.rejects(engines.prepare('7.9.4'), error => {
    assert.equal(error.code, 'ENGINE_INTEGRITY');
    assert.match(error.message, /@egret\/runtime@7\.9\.4 下载的内容与 npm 记录的校验值不符/);
    return true;
  });
  assert.ok(!served.requests.some(request => request.startsWith('/github/')));
  assert.equal(engines.readyRecord('7.9.4'), null);
  assert.equal(engines.describe('7.9.4').state, 'failed');
  assert.deepEqual(
    fs.readdirSync(root).filter(name => name !== 'versions.json'),
    []
  );
  // GitHub's digest refuses a file that does not match it, as npm's integrity does.
  served.state.npm = 'down';
  served.state.tamper.add('@egret/engine@7.9.4');
  await assert.rejects(engines.prepare('7.9.4'), /与发布记录的 SHA-256 不符/);
});

test('a third-party package the engine needs and Wing lacks comes from npm, checked', async t => {
  const served = await sources(t, [['7.9.5', { dependencies: { 'tiny-geometry': '1.2.3' } }]], {
    'tiny-geometry': { '1.2.3': standInDependency('tiny-geometry', '1.2.3') }
  });
  const root = tempDir(t, 'engines');
  const engines = new EngineVersions({ root, sources: served.sources });
  const record = await engines.prepare('7.9.5');
  assert.equal(record.thirdParty['tiny-geometry'].from, 'npm');
  assert.match(record.thirdParty['tiny-geometry'].integrity, /^sha512-/);
  assert.ok(fs.existsSync(path.join(root, '7.9.5', 'tiny-geometry.LICENSE')));
  const packed = await import(pathToFileURL(path.join(root, '7.9.5', 'egret2d', 'egret2d.mjs')).href);
  assert.equal(packed.standInExtra0, 'tiny-geometry 1.2.3');
  assert.match(
    fs.readFileSync(path.join(root, '7.9.5', 'egret2d', 'egret2d.js'), 'utf8'),
    /Includes robust-predicates 3\.0\.3 \(Unlicense\), tiny-geometry 1\.2\.3 \(MIT\)/
  );
});

test('a release predating the background layer, the skins and custom shaders still runs in Wing', async t => {
  const served = await sources(t, [
    ['7.9.5', { drop: ['@egret/engine/shader2d', '@egret/engine/web/background', '@egret/engine/web/skin'] }]
  ]);
  const engines = new EngineVersions({ root: tempDir(t, 'engines'), sources: served.sources });
  const release = await engines.prepare('7.9.5');
  assert.deepEqual(release.missingEntries, []);
  assert.equal(release.compatible, true);
  assert.equal(engines.resolveChoice('7.9.5').builtin, false);
});

test('an engine without a required Wing entry is kept and called incompatible, and a missing core entry fails', async t => {
  const served = await sources(t, [
    ['7.9.6', { drop: ['@egret/engine/ui'] }],
    ['7.9.7', { drop: ['@egret/engine/play'] }]
  ]);
  const engines = new EngineVersions({ root: tempDir(t, 'engines'), sources: served.sources });
  const lacking = await engines.prepare('7.9.6');
  assert.deepEqual(lacking.missingEntries, ['@egret/engine/ui']);
  assert.equal(lacking.compatible, false);
  assert.equal(engines.resolveChoice('7.9.6').builtin, true);
  assert.match(engines.resolveChoice('7.9.6').fallback, /@egret\/engine\/ui/);
  await assert.rejects(engines.prepare('7.9.7'), error => {
    assert.equal(error.code, 'ENGINE_BUILD');
    assert.match(error.message, /@egret\/engine\/play is not in the engine 7\.9\.7/);
    return true;
  });
  assert.equal(engines.readyRecord('7.9.7'), null);
});

/** A Wing with its own home, stand-in sources and copies of the given fixture games and templates. */
async function wingWith(t, { served = null, games = [], templates = [] } = {}) {
  const home = tempDir(t, 'engine-home');
  const previousHome = process.env.EGRET_WING_HOME;
  process.env.EGRET_WING_HOME = home;
  const gamesRoot = path.join(home, 'games');
  for (const [from, as] of games)
    fs.cpSync(path.join(fixtureGames, from), path.join(gamesRoot, as), { recursive: true });
  for (const [from, as] of games) {
    const meta = path.join(gamesRoot, as, 'wing.project.json');
    fs.writeFileSync(meta, JSON.stringify({ ...JSON.parse(fs.readFileSync(meta, 'utf8')), id: as }, null, 2));
  }
  for (const template of templates)
    fs.cpSync(path.join(wingDir, 'games', template), path.join(gamesRoot, template), { recursive: true });
  const app = await createWingServer({
    homeDir: home,
    gamesRoot,
    port: 0,
    protectTemplates: true,
    engineSources: served?.sources ?? null
  });
  t.after(async () => {
    await app.close();
    if (previousHome === undefined) delete process.env.EGRET_WING_HOME;
    else process.env.EGRET_WING_HOME = previousHome;
  });
  const api = async (pathname, body) => {
    const res = await fetch(app.url + pathname, {
      method: body === undefined ? 'GET' : 'POST',
      headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    return { status: res.status, body: await res.json() };
  };
  const bootstrap = (await api('/api/bootstrap')).body;
  return { app, api, home, gamesRoot, preview: bootstrap.previewOrigin };
}

test('each game keeps its own engine: its stage, exports and types follow it, and another game is untouched', async t => {
  const served = await sources(t, [
    ['7.0.6', null],
    ['7.9.0', { engine: 'wing' }],
    ['7.9.1', { drop: ['@egret/engine/play'] }]
  ]);
  const { app, api, gamesRoot, preview } = await wingWith(t, {
    served,
    games: [
      ['catch-the-moon', 'moon-a'],
      ['catch-the-moon', 'moon-b']
    ]
  });
  // Game A's types follow its engine: it is a modular project.
  upgradeProjectToModularTs(path.join(gamesRoot, 'moon-a'));
  // B keeps Wing's own engine whatever comes out.
  assert.equal((await api('/api/projects/moon-b/engine', { engine: 'builtin' })).status, 200);

  const listed = (await api('/api/engines?project=moon-a')).body;
  assert.deepEqual(
    listed.releases.map(item => [item.version, item.compatible]),
    [
      ['7.9.1', true],
      ['7.9.0', true],
      ['7.0.6', false]
    ]
  );
  assert.equal(listed.project.choice, 'default');
  assert.equal(listed.builtin.version, builtinEngine().version);

  // A greyed release cannot be chosen.
  const refused = await api('/api/projects/moon-a/engine', { engine: '7.0.6' });
  assert.equal(refused.status, 409);
  assert.equal(refused.body.code, 'ENGINE_INCOMPATIBLE');
  assert.match(refused.body.error, /低于 Wing 需要的 7\.0\.7/);
  assert.equal((await api('/api/projects/moon-a/engine', { engine: '7.0.99' })).status, 404);

  // A game that never chose follows the newest compatible release once it is here: 7.9.1 does not build, so 7.9.0.
  // Asking for the list started their downloads.
  await waitFor(async () => {
    const now = (await api('/api/engines?project=moon-a')).body;
    return now.releases.find(item => item.version === '7.9.1')?.state === 'failed' && now;
  }, '7.9.1 to fail');
  const followed = await waitFor(async () => {
    const now = (await api('/api/engines?project=moon-a')).body;
    return now.project.engine.version === '7.9.0' && now;
  }, 'moon-a to follow 7.9.0');
  assert.equal(followed.project.choice, 'default');
  assert.match(followed.releases.find(item => item.version === '7.9.1').error, /@egret\/engine\/play/);

  // Choosing it pins it.
  const chosen = await api('/api/projects/moon-a/engine', { engine: '7.9.0' });
  assert.equal(chosen.status, 200);
  assert.equal(chosen.body.engine.version, '7.9.0');
  assert.equal(
    JSON.parse(fs.readFileSync(path.join(gamesRoot, 'moon-a', 'wing.project.json'), 'utf8')).engine,
    '7.9.0'
  );
  assert.equal(
    JSON.parse(fs.readFileSync(path.join(gamesRoot, 'moon-b', 'wing.project.json'), 'utf8')).engine,
    'builtin'
  );
  // An agent's task names the version its game runs on, and reads that engine's guide.
  assert.equal(projectEngineVersion(path.join(gamesRoot, 'moon-a')), '7.9.0');
  assert.equal(projectEngineVersion(path.join(gamesRoot, 'moon-b')), builtinEngine().version);
  assert.match(engineGuideSection(path.join(gamesRoot, 'moon-a')), /<egret_engine_guide>/);

  // Its stage loads the release's files in place of Wing's own; B's stage is the page as it is.
  const stageA = await (await fetch(preview + '/stage.html?project=moon-a')).text();
  assert.match(
    stageA,
    /<script type="importmap">\{"imports":\{"\/vendor\/egret\/egret2d\.mjs":"\/engines\/7\.9\.0\/egret2d\.mjs"/
  );
  const stageB = await (await fetch(preview + '/stage.html?project=moon-b')).text();
  assert.doesNotMatch(stageB, /importmap/);
  const served2d = Buffer.from(await (await fetch(preview + '/engines/7.9.0/egret2d.mjs')).arrayBuffer());
  const home = path.join(gamesRoot, '..');
  assert.ok(served2d.equals(fs.readFileSync(path.join(home, 'engines', '7.9.0', 'egret2d', 'egret2d.mjs'))));
  assert.equal((await fetch(preview + '/engines/7.9.1/egret2d.mjs')).status, 404);

  // Its types are the release's declarations.
  assert.ok(
    fs
      .readFileSync(path.join(gamesRoot, 'moon-a', 'types', 'egret', 'egret2d.d.ts'))
      .equals(fs.readFileSync(path.join(home, 'engines', '7.9.0', 'egret2d', 'egret2d.d.ts')))
  );

  // Its exports carry the release and its notices; B's carry Wing's own engine.
  const download = async (id, kind) =>
    Buffer.from(await (await fetch(`${app.url}/api/projects/${id}/export/${kind}`)).arrayBuffer());
  const playableA = (await download('moon-a', 'playable.html')).toString('utf8');
  // A modular game's page holds the file of either dimension, as its code reads.
  const base = /Egret engine 7\.9\.0, the 2D and the 3D engine/.test(playableA) ? 'egret3d' : 'egret2d';
  const releaseScript = fs.readFileSync(path.join(home, 'engines', '7.9.0', base, base + '.js'), 'utf8');
  assert.match(playableA, /Egret engine 7\.9\.0, the 2D/);
  assert.ok(playableA.includes(releaseScript.slice(-3000).replace(/<\/script>/gi, '<\\/script>')));
  assert.match(playableA, /Apache License 2\.0 \(stand-in for a test\)/);
  const playableB = (await download('moon-b', 'playable.html')).toString('utf8');
  assert.ok(playableB.includes('Egret engine ' + builtinEngine().version + ', the 2D'));
  assert.doesNotMatch(playableB, /stand-in for a test/);
  const sourceA = unzipSync(await download('moon-a', 'source.zip'));
  assert.ok(
    Buffer.from(sourceA['vendor/egret/egret2d.mjs']).equals(
      fs.readFileSync(path.join(home, 'engines', '7.9.0', 'egret2d', 'egret2d.mjs'))
    )
  );
  assert.match(strFromU8(sourceA['vendor/egret/NOTICE']), /stand-in release/);
  assert.ok(sourceA['vendor/egret/robust-predicates.LICENSE']);
  assert.equal(JSON.parse(strFromU8(sourceA['wing.project.json'])).engine, '7.9.0');
  const weappA = unzipSync(await download('moon-a', 'wechat-minigame.zip'));
  assert.match(strFromU8(weappA['vendor/egret.js']), /^\/\*! Egret engine 7\.9\.0/);
  assert.match(strFromU8(weappA['game.js']), /Egret Engine 7\.9\.0/);

  // Wing's own engine is chosen at once, and the stage and the types go back to it.
  const back = await api('/api/projects/moon-a/engine', { engine: 'builtin' });
  assert.equal(back.status, 200);
  assert.equal(back.body.engine.builtin, true);
  assert.doesNotMatch(await (await fetch(preview + '/stage.html?project=moon-a')).text(), /importmap/);
  assert.ok(
    fs
      .readFileSync(path.join(gamesRoot, 'moon-a', 'types', 'egret', 'egret2d.d.ts'))
      .equals(fs.readFileSync(path.join(wingDir, 'vendor', 'egret2d', 'egret2d.d.ts')))
  );
});

test('a release chosen before it is here is downloaded first; the game moves only when it is ready, and not on failure', async t => {
  const served = await sources(t, [
    ['7.9.2', {}],
    ['7.9.3', {}]
  ]);
  const { api, gamesRoot, app } = await wingWith(t, { served, games: [['catch-the-moon', 'moon']] });
  // The list is read first, as the workbench reads it; the game is pinned to Wing's own engine meanwhile.
  await api('/api/projects/moon/engine', { engine: 'builtin' });
  await api('/api/engines?project=moon');
  served.state.tamper.add('@egret/engine@7.9.3');
  const events = [];
  const socket = new WebSocket(app.url.replace('http', 'ws') + '/ws');
  await new Promise(resolve => socket.addEventListener('open', resolve));
  socket.addEventListener('message', event => events.push(JSON.parse(event.data)));
  t.after(() => socket.close());

  const failing = await api('/api/projects/moon/engine', { engine: '7.9.3' });
  assert.equal(failing.status, 202);
  assert.equal(failing.body.pending, '7.9.3');
  await waitFor(
    () => events.some(event => event.event === 'engine-progress' && event.job.state === 'failed'),
    'the failure'
  );
  const failed = events.find(event => event.event === 'engine-progress' && event.job.state === 'failed').job;
  assert.match(failed.error, /校验值不符/);
  assert.equal(
    JSON.parse(fs.readFileSync(path.join(gamesRoot, 'moon', 'wing.project.json'), 'utf8')).engine,
    'builtin'
  );
  assert.ok(!events.some(event => event.event === 'project-updated' && event.reason === 'engine-changed'));

  const moving = await api('/api/projects/moon/engine', { engine: '7.9.2' });
  assert.equal(moving.status, 202);
  assert.equal(moving.body.engine.builtin, true, 'the game stays on its engine while the release is prepared');
  await waitFor(
    () =>
      events.some(
        event => event.event === 'project-updated' && event.projectId === 'moon' && event.reason === 'engine-changed'
      ),
    'the game to move'
  );
  const steps = events
    .filter(event => event.event === 'engine-progress' && event.job.version === '7.9.2')
    .map(event => event.job.state);
  assert.deepEqual([...new Set(steps)], ['downloading', 'verifying', 'building', 'ready']);
  assert.equal(JSON.parse(fs.readFileSync(path.join(gamesRoot, 'moon', 'wing.project.json'), 'utf8')).engine, '7.9.2');
  const health = (await api('/api/projects/moon/health')).body.health;
  assert.equal(health.engine.version, '7.9.2');
});

test('an incompatible download keeps the project engine it had', async t => {
  const served = await sources(t, [['7.9.6', { drop: ['@egret/engine/ui'] }]]);
  const { api, gamesRoot } = await wingWith(t, { served, games: [['catch-the-moon', 'moon']] });
  await api('/api/projects/moon/engine', { engine: 'builtin' });
  await api('/api/engines?project=moon');

  const selection = await api('/api/projects/moon/engine', { engine: '7.9.6' });
  assert.equal(selection.status, 202);
  const finished = await waitFor(async () => {
    const info = (await api('/api/engines?project=moon')).body;
    const release = info.releases.find(item => item.version === '7.9.6');
    if (release?.state === 'ready' && !info.project.pending) return info;
  }, 'the incompatible download to finish');
  assert.equal(finished.project.choice, 'builtin');
  assert.equal(
    JSON.parse(fs.readFileSync(path.join(gamesRoot, 'moon', 'wing.project.json'), 'utf8')).engine,
    'builtin'
  );
  assert.match(finished.project.selectionError?.error ?? '', /@egret\/engine\/ui/);
});

test('deleting a project during download cancels its engine selection', async t => {
  const served = await sources(t, [['7.9.2', {}]]);
  const { api, home } = await wingWith(t, { served, games: [['catch-the-moon', 'moon']] });
  await api('/api/projects/moon/engine', { engine: 'builtin' });
  await api('/api/engines?project=moon');
  const gate = Promise.withResolvers();
  served.state.tarballGate = gate.promise;

  let deleted;
  try {
    const selection = await api('/api/projects/moon/engine', { engine: '7.9.2' });
    assert.equal(selection.status, 202);
    const deletion = await api('/api/projects/moon/delete', {});
    assert.equal(deletion.status, 200);
    deleted = deletion.body.trashed;
  } finally {
    gate.resolve();
  }
  await waitFor(async () => {
    const info = (await api('/api/engines?project=moon')).body;
    return info.releases.find(item => item.version === '7.9.2')?.state === 'ready';
  }, 'the shared download to finish after deletion');
  const meta = path.join(home, 'trash', deleted.entryId, 'project', 'wing.project.json');
  assert.equal(JSON.parse(fs.readFileSync(meta, 'utf8')).engine, 'builtin');
});

test('a template is copied before its engine changes, as every change of one is', async t => {
  const served = await sources(t, [['7.9.4', {}]]);
  const { api, gamesRoot } = await wingWith(t, { served, templates: ['five-lanterns'] });
  // An official game stays on the tested engine even when a newer one is available.
  const listed = (await api('/api/engines?project=five-lanterns')).body;
  assert.equal(listed.project.choice, 'builtin');
  assert.equal(listed.project.engine.builtin, true);
  assert.equal(listed.project.engine.wants, null);
  const chosen = await api('/api/projects/five-lanterns/engine', { engine: '7.9.4' });
  assert.equal(chosen.status, 202);
  assert.equal(chosen.body.pending, '7.9.4');
  assert.equal(chosen.body.autoForked, true);
  assert.notEqual(chosen.body.projectId, 'five-lanterns');
  assert.equal(
    JSON.parse(fs.readFileSync(path.join(gamesRoot, 'five-lanterns', 'wing.project.json'), 'utf8')).engine,
    'builtin'
  );
  await waitFor(async () => {
    const now = (await api('/api/engines?project=' + chosen.body.projectId)).body;
    return now.project.choice === '7.9.4' && now.project.engine.version === '7.9.4';
  }, 'the copy to run on 7.9.4');
  assert.equal((await api('/api/engines?project=five-lanterns')).body.project.engine.builtin, true);
});

test('offline with nothing kept, a game runs on the engine Wing ships, and says why', async t => {
  const { api, gamesRoot, preview, app } = await wingWith(t, { games: [['catch-the-moon', 'moon']] });
  const meta = path.join(gamesRoot, 'moon', 'wing.project.json');
  fs.writeFileSync(meta, JSON.stringify({ ...JSON.parse(fs.readFileSync(meta, 'utf8')), engine: '7.9.9' }, null, 2));
  const listed = (await api('/api/engines?project=moon')).body;
  assert.equal(listed.list.online, false);
  assert.deepEqual(
    listed.releases.map(item => item.version),
    ['7.9.9'],
    "the game's own choice is shown"
  );
  assert.equal(listed.project.choice, '7.9.9');
  assert.equal(listed.project.engine.builtin, true);
  assert.match(listed.project.engine.fallback, /7\.9\.9 还没有下载到这台电脑，暂用 Wing 自带引擎/);
  assert.doesNotMatch(await (await fetch(preview + '/stage.html?project=moon')).text(), /importmap/);
  const offline = await api('/api/projects/moon/engine', { engine: '7.9.9' });
  assert.equal(offline.status, 409);
  assert.equal(offline.body.code, 'ENGINE_OFFLINE');
  const playable = Buffer.from(await (await fetch(`${app.url}/api/projects/moon/export/playable.html`)).arrayBuffer());
  assert.ok(
    playable.toString('utf8').includes('Egret engine ' + builtinEngine().version + ', the 2D engine in one file')
  );
  // The very release Wing ships is here already: nothing is lacking, and nothing has to be downloaded.
  const { version } = builtinEngine();
  fs.writeFileSync(meta, JSON.stringify({ ...JSON.parse(fs.readFileSync(meta, 'utf8')), engine: version }, null, 2));
  const { choice, engine } = (await api('/api/engines?project=moon')).body.project;
  assert.deepEqual([choice, engine.builtin, engine.fallback, engine.wants], [version, true, '', null]);
});

test('Wing packs the repository built packages into the files the repository packer gives', {
  skip:
    !fs.existsSync(path.join(repoDir, 'packages', 'engine', 'dist', 'index.js')) &&
    'Build the repository packages first'
}, async t => {
  const { installedModules, packStudioEngine, PACKAGES_TSCONFIG } = await import('../server/engine-packer.mjs');
  const esbuild = (await import('esbuild')).default;
  // esbuild uses the physical package root for configuration lookup. macOS may spell the temporary directory through /var.
  const scratch = fs.realpathSync(tempDir(t, 'engine-equal'));
  const packagesDir = path.join(scratch, 'packages');
  for (const name of ['contracts', 'runtime', 'engine']) {
    fs.cpSync(path.join(repoDir, 'packages', name, 'dist'), path.join(packagesDir, name, 'dist'), { recursive: true });
    fs.copyFileSync(path.join(repoDir, 'packages', name, 'package.json'), path.join(packagesDir, name, 'package.json'));
  }
  fs.cpSync(
    path.join(wingDir, 'node_modules', 'robust-predicates'),
    path.join(packagesDir, 'node_modules', 'robust-predicates'),
    {
      recursive: true
    }
  );
  fs.writeFileSync(path.join(packagesDir, 'tsconfig.json'), JSON.stringify(PACKAGES_TSCONFIG));
  const { builtinEngineVersion } = await import('../server/engine-versions.mjs');
  const version = builtinEngineVersion();
  const report = await packStudioEngine({ packagesDir, out: path.join(scratch, 'wing'), version, esbuild });
  assert.deepEqual(report.missingEntries, []);
  assert.deepEqual(report.missingExports, { egret2d: [], egret3d: [] });
  const { spawnSync } = await import('node:child_process');
  const packed = spawnSync(
    process.execPath,
    [
      path.join(repoDir, 'tools', 'pack-single-file.mjs'),
      '--esbuild',
      path.join(wingDir, 'node_modules', 'esbuild'),
      '--out',
      path.join(scratch, 'repository'),
      '--with',
      'studio',
      '--version',
      version
    ],
    { encoding: 'utf8' }
  );
  assert.equal(packed.status, 0, packed.stderr);
  // A relative import of a private module must reach the same resolver as its # alias.
  // Fail deterministically even if esbuild happens to scan the alias first on this run.
  const frame = installedModules(packagesDir).get('#egret-textured-frame-state');
  assert.ok(frame);
  const guard = {
    name: 'check-private-import',
    setup(build) {
      build.onResolve({ filter: /\/texturedFrameState\.js$/ }, args => {
        assert.notEqual(path.resolve(args.resolveDir, args.path), frame, 'relative import fell through to esbuild');
      });
    }
  };
  const checked = {
    version: esbuild.version,
    build: options => esbuild.build({ ...options, plugins: [...options.plugins, guard] })
  };
  const repeat = await packStudioEngine({ packagesDir, out: path.join(scratch, 'repeat'), version, esbuild: checked });
  assert.deepEqual(repeat.files, report.files);
  for (const base of ['egret2d', 'egret3d'])
    for (const ext of ['.mjs', '.d.ts', '.ambient.d.ts', '.js']) {
      const ours = fs.readFileSync(path.join(scratch, 'wing', base, base + ext));
      const theirs = fs.readFileSync(path.join(scratch, 'repository', base + ext));
      assert.ok(ours.equals(theirs), base + ext);
    }
});

test('a failed pin outside the recent list can be retried only for its own editable project', async t => {
  const served = await sources(t, [['7.5.0', { engine: 'wing' }]]);
  const { api, home, gamesRoot } = await wingWith(t, {
    served,
    games: [
      ['catch-the-moon', 'pinned'],
      ['catch-the-moon', 'other']
    ],
    templates: ['five-lanterns']
  });
  // Releases beyond the 50 cached versions can still be downloaded by their exact version.
  const versions = Array.from({ length: 50 }, (_, i) => '7.6.' + i);
  const dir = path.join(home, 'engines');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'versions.json'), JSON.stringify({ versions, fetchedAt: new Date().toISOString() }));
  for (const id of ['pinned', 'five-lanterns']) {
    const file = path.join(gamesRoot, id, 'wing.project.json');
    fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(fs.readFileSync(file, 'utf8')), engine: '7.5.0' }));
  }
  const pin = { engine: '7.5.0' };
  const retry = id => api('/api/projects/' + id + '/engine', pin);
  assert.equal((await retry('pinned')).body.code, 'ENGINE_UNKNOWN');
  served.state.tamper.add('@egret/engine@7.5.0');
  const route = '/api/engines?project=pinned';
  await waitFor(async () => {
    const { releases } = (await api(route)).body;
    return releases.some(item => item.version === pin.engine && item.state === 'failed');
  }, 'the old pin to fail verification');
  served.state.tamper.clear();
  for (const id of ['other', 'five-lanterns']) assert.equal((await retry(id)).body.code, 'ENGINE_UNKNOWN');
  assert.equal((await retry('pinned')).status, 202);
  await waitFor(async () => (await api(route)).body.project.engine.version === pin.engine, 'the restored pin');
});

async function assertStageEngine(page, version) {
  const stage = await waitFor(async () => {
    const frame = page.frames().find(item => /\/stage\.html\?project=catch-the-moon/.test(item.url()));
    if (!frame) return null;
    try {
      const engine = await frame.evaluate(async () => ({
        meta: document.querySelector('meta[name="egret-engine"]')?.getAttribute('content') ?? null,
        mark: (await import('/vendor/egret/egret2d.mjs')).standInMark ?? null,
        error: window.__stageBootError ?? null,
        canvas: document.querySelectorAll('canvas').length,
        mounted: window.__wingController?.runtime?.rawGame?.canvas?.isConnected ?? false
      }));
      return engine.meta === version && (engine.mounted || engine.error) ? engine : null;
    } catch {
      return null;
    }
  }, 'the stage on ' + version);
  assert.equal(stage.mark, 'stand-in ' + version);
  assert.equal(stage.error, null);
  assert.ok(stage.canvas > 0);
  assert.ok(stage.mounted, 'the game canvas must be mounted alongside the annotation overlay');
}

test('the engine menu lists the releases, greys those Wing cannot run, and moves the stage to the one chosen', {
  skip: browserSkip
}, async t => {
  const served = await sources(t, [
    ['7.0.4', null],
    ['7.0.5', null],
    ['7.0.6', null],
    ['7.9.0', { engine: 'wing' }],
    ['7.9.1', { engine: 'wing' }]
  ]);
  const { app, api } = await wingWith(t, { served, games: [['catch-the-moon', 'catch-the-moon']] });
  // The game keeps Wing's own engine until the creator picks another, so nothing moves it meanwhile.
  await api('/api/projects/catch-the-moon/engine', { engine: 'builtin' });
  const { chromium } = await import('playwright-core');
  const browser = await chromium.launch({ executablePath: process.env.WING_TEST_BROWSER_EXE, headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const posted = [];
  page.on('request', request => {
    if (request.method() === 'POST' && request.url().endsWith('/engine')) posted.push(request.postData());
  });
  await page.goto(app.url);
  await page.getByTestId('project-select').selectOption('catch-the-moon');
  await page.getByTestId('main-stage-iframe').waitFor();
  const picker = page.getByTestId('engine-picker');
  await page.waitForFunction(() =>
    document.querySelector('[data-testid="engine-picker"]')?.textContent?.includes('自带')
  );
  await picker.click();
  const panel = page.getByTestId('engine-picker-panel');
  await panel.waitFor();
  const options = await panel.locator('[role="option"]').evaluateAll(items =>
    items.map(item => ({
      id: item.dataset.testid,
      disabled: item.getAttribute('aria-disabled') === 'true',
      selected: item.getAttribute('aria-selected') === 'true',
      title: item.getAttribute('title') || ''
    }))
  );
  assert.deepEqual(
    options.map(item => [item.id, item.disabled, item.selected]),
    [
      ['engine-option-7.9.1', false, false],
      ['engine-option-7.9.0', false, false],
      ['engine-option-7.0.6', true, false],
      ['engine-option-7.0.5', true, false],
      ['engine-option-7.0.4', true, false],
      ['engine-option-builtin', false, true]
    ]
  );
  for (const item of options.filter(option => option.disabled)) assert.match(item.title, /低于 Wing 需要的 7\.0\.7/);
  assert.match(await panel.getByTestId('engine-option-7.0.6').innerText(), /不可选/);
  assert.ok((await panel.getByTestId('engine-option-builtin').innerText()).includes(builtinEngine().label));
  assert.match(await panel.getByTestId('engine-list-source').innerText(), /版本列表来自 npm/);

  // A greyed release cannot be chosen: nothing is asked of the server.
  await panel.getByTestId('engine-option-7.0.6').click({ force: true });
  await page.waitForTimeout(300);
  assert.deepEqual(posted, []);

  // The release chosen is downloaded and packed; then the stage reloads on it.
  await panel.getByTestId('engine-option-7.9.0').click();
  assert.deepEqual(
    posted.map(body => JSON.parse(body).engine),
    ['7.9.0']
  );
  await page.waitForFunction(
    () => document.querySelector('[data-testid="engine-picker"]')?.textContent?.includes('7.9.0'),
    null,
    {
      timeout: 90_000
    }
  );
  await assertStageEngine(page, '7.9.0');
  if (!(await panel.isVisible())) await picker.click();
  await panel.getByTestId('engine-option-7.9.0').waitFor();
  assert.equal(await panel.getByTestId('engine-option-7.9.0').getAttribute('aria-selected'), 'true');
  assert.match(await panel.getByTestId('engine-option-7.9.0').innerText(), /已下载（来自 npm，已校验）/);

  // The default follows the latest prepared release, which can then be pinned explicitly.
  assert.equal((await api('/api/projects/catch-the-moon/engine', { engine: 'default' })).status, 200);
  // It is downloaded and packed for that first, which a busy computer needs as long for as it did for 7.9.0.
  const followed = panel.getByTestId('engine-option-7.9.1');
  await followed
    .getByText('默认', { exact: true })
    .waitFor({ timeout: 90_000 })
    .catch(async error => {
      const { project, jobs, releases } = (await api('/api/engines?project=catch-the-moon')).body;
      throw new Error('The game does not follow 7.9.1: ' + JSON.stringify({ project, jobs, releases }), {
        cause: error
      });
    });
  assert.equal(await followed.getAttribute('aria-selected'), 'true');
  const [pinned] = await Promise.all([
    page.waitForResponse(response => response.url().endsWith('/engine') && response.request().method() === 'POST', {
      timeout: 4000
    }),
    followed.click()
  ]);
  assert.equal(pinned.status(), 200);
  assert.equal((await api('/api/engines?project=catch-the-moon')).body.project.choice, '7.9.1');
});

test('the engine menu retries a failed download without unpinning the game', { skip: browserSkip }, async t => {
  const served = await sources(t, [['7.5.0', { engine: 'wing' }]]);
  const { app, api, gamesRoot } = await wingWith(t, {
    served,
    games: [['catch-the-moon', 'catch-the-moon']],
    templates: ['five-lanterns']
  });
  const file = id => path.join(gamesRoot, id, 'wing.project.json');
  const readMeta = id => JSON.parse(fs.readFileSync(file(id), 'utf8'));
  for (const id of ['catch-the-moon', 'five-lanterns'])
    fs.writeFileSync(file(id), JSON.stringify({ ...readMeta(id), engine: '7.5.0' }));
  const template = fs.readFileSync(file('five-lanterns'));
  served.state.tamper.add('@egret/engine@7.5.0');
  const route = '/api/engines?project=catch-the-moon';
  const failed = await waitFor(async () => {
    const { project, releases } = (await api(route)).body;
    return releases[0].state === 'failed' && project;
  }, 'the first download to fail verification');
  assert.equal(failed.engine.builtin, true);
  assert.equal(failed.engine.wants, '7.5.0');
  served.state.tamper.clear();

  const { chromium } = await import('playwright-core');
  const browser = await chromium.launch({ executablePath: process.env.WING_TEST_BROWSER_EXE, headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const posted = [];
  page.on('request', request => {
    if (request.method() === 'POST' && request.url().endsWith('/engine')) posted.push(new URL(request.url()).pathname);
  });
  await page.goto(app.url);
  const select = page.getByTestId('project-select');
  const picker = page.getByTestId('engine-picker');
  const option = page.getByTestId('engine-option-7.5.0');
  // Asking to download the same pin must not fork a protected template.
  await select.selectOption('five-lanterns');
  await picker.click();
  await page
    .getByTestId('engine-picker-panel')
    .getByText(/官方模板是只读的/)
    .waitFor();
  await option.getByText(/校验值不符/).waitFor();
  assert.doesNotMatch(await option.innerText(), /重试下载/);
  await option.click();
  await page.keyboard.press('Escape');

  await select.selectOption('catch-the-moon');
  await picker.click();
  await option.getByText(/校验值不符/).waitFor();
  assert.equal(await option.getAttribute('aria-selected'), 'true');
  const failedText = await option.innerText();
  assert.equal(readMeta('catch-the-moon').engine, '7.5.0');
  const [retry] = await Promise.all([
    page.waitForResponse(response => response.url().endsWith('/projects/catch-the-moon/engine'), { timeout: 4000 }),
    option.press('Enter')
  ]);
  assert.equal(retry.status(), 202);
  assert.deepEqual(retry.request().postDataJSON(), { engine: '7.5.0' });
  assert.match(failedText, /重试下载/);
  await option.getByText(/已下载（来自 npm，已校验）/).waitFor({ timeout: 90_000 });
  assert.doesNotMatch(await option.innerText(), /重试下载/);
  assert.deepEqual(posted, ['/api/projects/catch-the-moon/engine']);
  assert.deepEqual(fs.readFileSync(file('five-lanterns')), template);
  assert.equal(readMeta('catch-the-moon').engine, '7.5.0');
  assert.equal((await api(route)).body.project.engine.version, '7.5.0');
  await assertStageEngine(page, '7.5.0');
});

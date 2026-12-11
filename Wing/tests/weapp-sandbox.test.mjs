// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { exportWechatMiniGameZip } from '../server/exporter.mjs';
import { verifyWeappBundleInJsvmSandbox as verify } from '../server/weapp-adapter.mjs';

const wing = fileURLToPath(new URL('../', import.meta.url));
const options = { vendorDir: path.join(wing, 'vendor'), sdkPath: path.join(wing, 'public/runtime/wing-sdk.mjs') };
const asset = 'subpackages/assets/art/light.baked.png';

function temporaryGame(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-wechat-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const put = (file, text) => {
    const target = path.join(dir, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, typeof text === 'string' ? text : JSON.stringify(text));
  };
  put('wing.project.json', { id: 'test-light', title: 'Light', mode: '2d', aspect: '9:16' });
  put('slots.json', {
    slots: [
      { id: 'light', file: 'assets/art/light.svg', kind: 'sprite2d' },
      { id: 'sheet', url: '/games-live/test-light/assets/star.sheet.json?v=2', kind: 'sprite2d' }
    ]
  });
  put('assets/star.sheet.json', { frames: ['/games-live/test-light/assets/art/light.svg'] });
  put('assets/art/light.svg', '<svg viewBox="0 0 32 32"><circle cx="16" cy="16" r="12" fill="#fff"/></svg>');
  put('src/a.ts', 'const value = 1; export const a = await Promise.resolve(value);');
  put('src/b.ts', 'const value = 2; export const b = value;');
  put(
    'src/main.ts',
    `
    import { wingPlay as start } from '@egret/wing/runtime';
    import { a } from './a.ts';
    const { b } = await import('./b.ts');
    if (a + b !== 3 || !new URL('../', import.meta.url).href) throw Error('module scope');
    await start({ width: 360, height: 640, async setup(game, wing) {
      await game.image(wing.asset('light'), { x: 100, y: 100, width: 60, height: 60 });
    } });
  `
  );
  return dir;
}

test('real modular export starts on canvas one, keeps nested assets and has no project side effects', async t => {
  const projectDir = temporaryGame(t);
  const zip = exportWechatMiniGameZip({ ...options, projectDir });
  const entries = unzipSync(zip);
  const report = await verify(zip);
  assert.equal(report.ok, true, JSON.stringify(report));
  assert.equal(report.adapterMounted, true);
  assert.equal(report.mainCanvasIndex, 1);
  assert.equal(report.subpackageLoaded, true);
  assert.equal(report.controllerReady, true);
  assert.equal(report.bootPhase, 'ready');
  assert.ok(report.frameCount >= 3 && report.drawnFrames >= 3 && report.drawCalls > 0);
  assert.deepEqual(report.missingAssets, []);
  assert.deepEqual(
    report.warnings.filter(message => message.includes('UI_SEMANTICS_SURFACE_INVALID')),
    []
  );
  assert.ok(entries[asset]?.length);
  class Canvas {
    getContext() {
      return this;
    }
    requestAnimationFrame() {
      return 42;
    }
  }
  const context = { wx: { createCanvas: () => new Canvas() } };
  vm.runInNewContext(strFromU8(entries['egret7-weapp-adapter.js']), context);
  const screen = context.__WING_WEAPP_MAIN_CANVAS__;
  assert.equal(screen.getContext('2d'), screen);
  assert.equal(
    context.requestAnimationFrame(() => {}),
    42
  );
  assert.deepEqual(JSON.parse(strFromU8(entries['subpackages/assets/star.sheet.json'])).frames, [asset]);
  assert.doesNotMatch(strFromU8(entries['wing-bundle.js']), /\bimport\s*(?:\(|\.meta)/);
  assert.deepEqual(fs.readdirSync(path.join(projectDir, 'assets')).sort(), ['art', 'star.sheet.json']);
});

test('dropped images ride with the exported layout and host-only hint actions can use the page path', async t => {
  const projectDir = temporaryGame(t);
  const original = {
    props: [{ id: 'drop', kind: 'custom-sprite', imageUrl: '/games-live/test-light/assets/art/banner.svg?v=8' }]
  };
  fs.writeFileSync(path.join(projectDir, 'layout.json'), JSON.stringify(original));
  fs.writeFileSync(
    path.join(projectDir, 'assets/art/banner.svg'),
    '<svg viewBox="0 0 32 32"><circle cx="16" cy="16" r="12" fill="#0f0"/></svg>'
  );
  const program = path.join(projectDir, 'src/main.ts');
  fs.appendFileSync(
    program,
    `
    window.addEventListener('pointerdown', () => {
      if (window.location.pathname.endsWith('/stage.html')) throw Error('studio preview must stay off');
      globalThis.__hintWasChecked = true;
    });
    const off = () => {
      if (window.__wingController.runtime.frameCount >= 3 && !globalThis.__hintWasChecked) throw Error('no simulated input');
      if (!globalThis.__hintWasChecked) requestAnimationFrame(off);
    };
    requestAnimationFrame(off);
  `
  );
  const bytes = exportWechatMiniGameZip({ ...options, projectDir });
  const entries = unzipSync(bytes);
  const image = 'subpackages/assets/art/banner.baked.png';
  assert.equal(JSON.parse(strFromU8(entries['layout.json'])).props[0].imageUrl, image);
  assert.ok(entries[image]?.length);
  assert.match(strFromU8(entries['game.js']), /subpackages\/assets\/art\/banner\.baked\.png/);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(projectDir, 'layout.json'))), original);
  const report = await verify(bytes);
  assert.equal(report.ok, true, JSON.stringify(report.errors));
  delete entries[image];
  assert.equal((await verify(zipSync(entries))).ok, false);
});

test('Spine atlas and page references stay in the package even when the slot is not shown at startup', async t => {
  const projectDir = temporaryGame(t);
  const file = path.join(projectDir, 'slots.json');
  const slots = JSON.parse(fs.readFileSync(file, 'utf8'));
  const live = '/games-live/test-light/assets/';
  slots.slots.push({ id: 'actor', url: live + 'actor.spine.json', kind: 'spine2d' });
  fs.writeFileSync(file, JSON.stringify(slots));
  const writeAsset = (name, value) => fs.writeFileSync(path.join(projectDir, 'assets', name), value);
  writeAsset(
    'actor.spine.json',
    JSON.stringify({
      skeleton: { spine: '4.3.0' },
      _wingSpineMeta: {
        atlasUrl: live + 'actor.atlas?v=1',
        textureUrl: live + 'art/light.svg',
        pageUrls: { 'extra.png': live + 'art/extra.svg' }
      }
    })
  );
  writeAsset('actor.atlas', 'extra.png\nsize:32,32\n');
  writeAsset('art/extra.svg', '<svg viewBox="0 0 32 32"><rect width="20" height="20" fill="#fff"/></svg>');
  const zip = exportWechatMiniGameZip({ ...options, projectDir });
  const files = unzipSync(zip);
  const meta = JSON.parse(strFromU8(files['subpackages/assets/actor.spine.json']))._wingSpineMeta;
  const page = 'subpackages/assets/art/extra.baked.png';
  assert.equal(meta.atlasUrl, 'subpackages/assets/actor.atlas');
  assert.equal(meta.textureUrl, asset);
  assert.equal(meta.pageUrls['extra.png'], page);
  assert.ok(files[meta.atlasUrl]?.length && files[page]?.length && files['vendor/spine/LICENSE']?.length);
  assert.equal((await verify(zip)).ok, true);
  delete files[page];
  const missing = await verify(zipSync(files, { level: 0 }));
  assert.equal(missing.ok, false);
  assert.ok(missing.missingAssets.includes(page));
});

test('a failed, absent or repeated subpackage callback cannot start the game by mistake', t => {
  const files = unzipSync(exportWechatMiniGameZip({ ...options, projectDir: temporaryGame(t) }));
  for (const mode of ['fail', 'absent', 'success']) {
    const loaded = [];
    const errors = [];
    const wx =
      mode === 'absent'
        ? {}
        : {
            loadSubpackage(options) {
              assert.equal(options.name, 'assets_subpkg');
              const result = { errMsg: 'network down' };
              options[mode]?.(result);
              options.complete?.(result);
              options.success?.();
            }
          };
    vm.runInNewContext(strFromU8(files['game.js']), {
      wx,
      console: { error: (...args) => errors.push(args.join(' ')) },
      require: file => {
        loaded.push(file);
      }
    });
    assert.equal(loaded.filter(file => file === './wing-bundle.js').length, mode === 'success' ? 1 : 0);
    assert.equal(errors.length, mode === 'success' ? 0 : 1);
    if (mode === 'fail') assert.match(errors[0], /network down/);
  }
});

test('preflight rejects incomplete exports, stalled games and errors after startup', async t => {
  const files = unzipSync(exportWechatMiniGameZip({ ...options, projectDir: temporaryGame(t) }));
  const broken = async changes => {
    const entries = { ...files };
    for (const [key, value] of Object.entries(changes)) {
      if (value === null) delete entries[key];
      else entries[key] = strToU8(value);
    }
    const report = await verify(zipSync(entries, { level: 0 }));
    assert.equal(report.ok, false, Object.keys(changes).join(','));
    assert.ok(report.errors.length);
    return report;
  };
  await broken({ 'game.js': "require('./egret7-weapp-adapter.js');" });
  await broken({ 'wing-bundle.js': '' });
  await broken({ 'game.json': '{}' });
  await broken({ 'subpackages/assets/game.js': null });
  await broken({
    'subpackages/assets/game.js': null,
    'game.js': strFromU8(files['game.js']).replaceAll('__WING_WEAPP_BOOT__', '__TEST_NO_MARKER__')
  });
  assert.match(
    (await broken({ 'subpackages/assets/game.js': 'throw Error("broken entry")' })).errors.join(),
    /broken entry/
  );
  await broken({ 'subpackages/assets/atlas-0.png': null });
  assert.ok((await broken({ [asset]: null })).missingAssets.includes(asset));
  await broken({ 'subpackages/assets/leftover.SVG': '<svg/>' });
  const inject = code => broken({ 'wing-bundle.js': code });
  const stopped = await inject('window.__wingController={runtime:{errors:["stopped"],frameCount:4}};');
  assert.deepEqual(stopped.gameErrors, ['stopped']);
  await inject('window.__wingController={runtime:{errors:[],frameCount:0}};');
  assert.match((await inject('setTimeout(() => {throw Error("late")}, 0);')).errors.join(), /late/);
  const original = strFromU8(files['wing-bundle.js']);
  const runtimeError = await inject(
    original + '\nmodule.exports.then(() => window.__wingController.runtime.errors.push("game stopped"));'
  );
  assert.ok(runtimeError.gameErrors.includes('game stopped'));
  const late = original + '\nrequestAnimationFrame(() => { new Image().src = "absent.png"; });';
  assert.ok((await inject(late)).missingAssets.includes('absent.png'));
});

for (const name of ['catch-the-moon', 'snow-shrine-3d']) {
  test('the single-file ' + name + ' export boots without loose SDK dependencies', async t => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-wechat-legacy-'));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    const projectDir = path.join(root, name);
    fs.cpSync(path.join(wing, 'tests/fixtures/games', name), projectDir, { recursive: true });
    const zip = exportWechatMiniGameZip({ ...options, projectDir });
    const report = await verify(zip);
    assert.equal(report.ok, true, JSON.stringify(report));
    assert.deepEqual(report.gameErrors, []);
    const files = unzipSync(zip);
    const script = strFromU8(files['wing-bundle.js']);
    assert.deepEqual(script.match(/\brequire\(["'][^"']+\.mjs["']\)/g) ?? [], []);
    if (name === 'snow-shrine-3d') {
      // Updates and offscreen draws alone must not pass when presentation is disconnected.
      const disconnect = 'globalThis.__WING_WEAPP_MAIN_CANVAS__.getContext("2d").drawImage = () => {};\n';
      files['wing-bundle.js'] = strToU8(disconnect + script);
      const hidden = await verify(zipSync(files, { level: 0 }));
      assert.equal(hidden.ok, false);
      assert.ok(hidden.frameCount > 0 && hidden.drawnFrames === 0);
    }
  });
}

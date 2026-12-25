// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { parse } from 'acorn';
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
    requestAnimationFrame(time => {
      if (time !== performance.now()) throw Error('Unaligned simulation clock');
    });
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
  const realWindow = Object.freeze({ document: Object.freeze({}) });
  const context = { wx: { createCanvas: () => new Canvas() } };
  Object.defineProperty(context, 'window', { get: () => realWindow });
  vm.runInNewContext(strFromU8(entries['egret7-weapp-adapter.js']), context);
  assert.equal(context.window, realWindow);
  assert.equal(context.document, undefined);
  const host = context.__WING_WECHAT_HOST__;
  const screen = host.__WING_WEAPP_MAIN_CANVAS__;
  assert.equal(screen.getContext('2d'), screen);
  const bytes = new Uint8ClampedArray([3, 4, 5, 255]);
  const pixels = { data: bytes, width: 1, height: 1, colorSpace: 'srgb' };
  context.wx.createCanvas = () => ({ getContext: () => ({ drawImage() {}, getImageData: () => pixels }) });
  const pen = host.document.createElement('canvas').getContext('2d');
  const result = pen.getImageData(0, 0, 1, 1);
  assert.deepEqual([...result.data], [3, 4, 5, 255]);
  assert.equal(result.data instanceof vm.runInNewContext('Uint8ClampedArray', context), true);
  assert.equal(result.colorSpace, 'srgb');
  pixels.data = new Uint8Array(bytes);
  assert.equal(pen.getImageData(0, 0, 1, 1), pixels);
  assert.equal(
    host.requestAnimationFrame(() => {}),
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

test('a game that paints a picture of its own while it starts passes the sandbox', async t => {
  const projectDir = temporaryGame(t);
  fs.writeFileSync(
    path.join(projectDir, 'src/main.ts'),
    `
    import { wingPlay } from '@egret/wing/runtime';
    const canvas = document.createElement('canvas'),
      pen = canvas.getContext('2d')!;
    canvas.width = canvas.height = 8;
    for (const ground of [pen.createLinearGradient(0, 0, 8, 0), pen.createRadialGradient(4, 4, 0, 4, 4, 4)]) {
      ground.addColorStop(0, '#ffffff');
      ground.addColorStop(1, '#204060');
      pen.fillStyle = ground;
      pen.fillRect(0, 0, 8, 8);
    }
    pen.save();
    pen.beginPath();
    pen.rect(1, 1, 6, 6);
    pen.clip();
    pen.setLineDash([2, 1]);
    pen.moveTo(0, 4);
    pen.bezierCurveTo(2, 0, 6, 8, 8, 4);
    pen.ellipse(4, 4, 3, 2, 0, 0, Math.PI * 2);
    pen.arcTo(8, 8, 4, 8, 2);
    pen.stroke();
    pen.restore();
    pen.fillStyle = pen.createPattern(canvas, 'repeat')!;
    const dots = pen.createImageData(2, 3);
    if (dots.data.length !== 24 || pen.createImageData(dots).height !== 3) throw Error('image data');
    pen.putImageData(dots, 0, 0);
    await wingPlay({ width: 360, height: 640, async setup(game, wing) {
      await game.image(wing.asset('light'), { x: 100, y: 100, width: 60, height: 60 });
    } });
  `
  );
  const report = await verify(exportWechatMiniGameZip({ ...options, projectDir }));
  assert.equal(report.ok, true, JSON.stringify(report));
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
  const inject = code =>
    broken({
      'wing-bundle.js':
        '(function(window,globalThis,requestAnimationFrame,Image){' +
        code +
        '\n})(GameGlobal.__WING_WECHAT_HOST__,GameGlobal.__WING_WECHAT_HOST__,GameGlobal.__WING_WECHAT_HOST__.requestAnimationFrame,GameGlobal.__WING_WECHAT_HOST__.Image);'
    });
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
    const mode = name === 'snow-shrine-3d' ? 'egret3d' : 'egret2d';
    const vendor = fs.readFileSync(path.join(options.vendorDir, mode, mode + '.js'), 'utf8');
    const notice = vendor.split(/\r?\n/, 1)[0];
    const engine = strFromU8(files['vendor/egret.js']);
    assert.match(notice, /^\/\*! Egret engine /);
    assert.ok(engine.startsWith(notice), 'Keep the selected engine version and license first');
    assert.equal(engine.lastIndexOf(notice), 0);
    // Node accepts class fields that the preview service rejects after upload.
    for (const [name, bytes] of Object.entries(files)) {
      if (name.endsWith('.js')) assert.doesNotThrow(() => parse(strFromU8(bytes), { ecmaVersion: 2018 }), name);
    }
    const script = strFromU8(files['wing-bundle.js']);
    assert.deepEqual(script.match(/\brequire\(["'][^"']+\.mjs["']\)/g) ?? [], []);
    if (name === 'snow-shrine-3d') {
      // Updates and offscreen draws alone must not pass when presentation is disconnected.
      const disconnect =
        'GameGlobal.__WING_WECHAT_HOST__.__WING_WEAPP_MAIN_CANVAS__.getContext("2d").drawImage = () => {};\n';
      files['wing-bundle.js'] = strToU8(disconnect + script);
      const hidden = await verify(zipSync(files, { level: 0 }));
      assert.equal(hidden.ok, false);
      assert.ok(hidden.frameCount > 0 && hidden.drawnFrames === 0);
    }
  });
}

// Break caught: the microseconds of a phone's counter handed to the game as milliseconds. The engine lets a frame wait
// thirty seconds for the GPU, and thirty looks at one slow frame then ended the game.
test('an exported game counts milliseconds, whatever its phone counts', t => {
  const projectDir = temporaryGame(t);
  for (const [platform, name, realm] of [
    ['wechat', 'wx', '__WING_WECHAT_HOST__'],
    ['douyin', 'tt', '__WING_DOUYIN_HOST__']
  ]) {
    const files = unzipSync(exportWechatMiniGameZip({ ...options, projectDir, platform }));
    const adapter = strFromU8(files['egret7-weapp-adapter.js']);
    const counts = api => {
      const canvas = { getContext: () => canvas };
      const context = { [name]: { createCanvas: () => canvas, ...api }, setTimeout };
      vm.runInNewContext(adapter, context);
      return context[realm].performance.now();
    };
    const window = { windowWidth: 390, windowHeight: 844 };
    const counter = value => ({ getPerformance: () => ({ now: () => value }) });
    assert.equal(counts({ ...counter(250_000), getSystemInfoSync: () => ({ ...window, platform: 'ios' }) }), 250);
    assert.equal(
      counts({ ...counter(250_000), getWindowInfo: () => window, getDeviceInfo: () => ({ platform: 'android' }) }),
      250
    );
    // The developer tools count as a page does.
    assert.equal(counts({ ...counter(250), getSystemInfoSync: () => ({ ...window, platform: 'devtools' }) }), 250);
    const before = Date.now();
    assert.ok(counts({ getSystemInfoSync: () => window }) >= before, 'a phone without a counter has the date');
  }
});

test('an exported game knows the memory of its phone and hears when it runs short', t => {
  const projectDir = temporaryGame(t);
  for (const [platform, name, realm] of [
    ['wechat', 'wx', '__WING_WECHAT_HOST__'],
    ['douyin', 'tt', '__WING_DOUYIN_HOST__']
  ]) {
    const files = unzipSync(exportWechatMiniGameZip({ ...options, projectDir, platform }));
    const install = api => {
      const canvas = { getContext: () => canvas };
      const context = { [name]: { createCanvas: () => canvas, ...api }, setTimeout };
      vm.runInNewContext(strFromU8(files['egret7-weapp-adapter.js']), context);
      return context[realm];
    };
    const memoryOf = memorySize => install({ getDeviceInfo: () => ({ memorySize }) }).navigator.deviceMemory;
    // The phone tells megabytes, as text or as a number, and a page rounds gigabytes to a power of two.
    assert.deepEqual(['3800', 1900, 5700, 16000, undefined, 'unknown'].map(memoryOf), [
      4,
      2,
      4,
      8,
      undefined,
      undefined
    ]);
    let warn;
    const game = install({ onMemoryWarning: listener => (warn = listener) });
    const heard = [];
    warn({ level: 15 });
    game[Symbol.for('egret.engine.memoryPressure')] = level => heard.push(level);
    for (const level of [5, 10, 15]) warn({ level });
    warn();
    assert.deepEqual(heard, ['moderate', 'moderate', 'critical', 'critical']);
  }
});

test('WeChat projects native image uploads and touch input into the same safe viewport', async t => {
  const files = unzipSync(exportWechatMiniGameZip({ ...options, projectDir: temporaryGame(t) }));
  let down, frame;
  const draws = [],
    uploads = [];
  const wx = {
    getWindowInfo: () => ({
      windowWidth: 390,
      windowHeight: 844,
      pixelRatio: 2,
      safeArea: { top: 47, left: 0, right: 390, bottom: 810 }
    }),
    getMenuButtonBoundingClientRect: () => ({ top: 50, bottom: 82 }),
    onTouchStart: fn => {
      down = fn;
    },
    createCanvas: () => ({
      requestAnimationFrame(fn) {
        frame = fn;
        return 1;
      },
      getContext: type =>
        type === '2d'
          ? { drawImage: (...args) => draws.push(args) }
          : { texImage2D: (...args) => uploads.push(args), texSubImage2D: (...args) => uploads.push(args) }
    })
  };
  const context = { wx };
  vm.runInNewContext(strFromU8(files['egret7-weapp-adapter.js']), context);
  const host = context.__WING_WECHAT_HOST__;
  const view = host.__WING_WEAPP_PLAY_CANVAS__;
  view.width = 900;
  view.height = 1600;
  const gl = view.getContext('webgl2');
  const nativeImage = { width: 2, height: 3 };
  const bitmap = await host.createImageBitmap(nativeImage);
  gl.texImage2D(1, 2, 3, 4, 5, bitmap);
  gl.texSubImage2D(1, 2, 3, 4, 5, 6, bitmap);
  const bytes = new Uint8Array(4);
  gl.texImage2D(1, 2, 3, 1, 1, 0, 4, 5, bytes);
  assert.deepEqual(
    uploads.map(call => call.at(-1)),
    [nativeImage, nativeImage, bytes]
  );
  bitmap.close();
  assert.throws(() => gl.texImage2D(1, 2, 3, 4, 5, bitmap), /Closed/);
  host.requestAnimationFrame(() => {});
  frame(10);
  const rect = host.Element.prototype.getBoundingClientRect.call(view);
  assert.ok(rect.top >= 82 && rect.bottom <= 810);
  assert.deepEqual(draws[0], [view, 2 * rect.x, 2 * rect.y, 2 * rect.width, 2 * rect.height]);
  let pointer;
  view.addEventListener('pointerdown', event => {
    pointer = event;
  });
  down({ changedTouches: [{ clientX: 256, clientY: 696, identifier: 5 }] });
  assert.deepEqual([pointer.clientX, pointer.clientY, pointer.pointerId], [256, 696, 6]);
  const flat = {
    wx: {
      ...wx,
      getWindowInfo: () => ({ windowWidth: 360, windowHeight: 640 }),
      getMenuButtonBoundingClientRect: () => ({ bottom: 0 })
    }
  };
  vm.runInNewContext(strFromU8(files['egret7-weapp-adapter.js']), flat);
  const direct = flat.__WING_WECHAT_HOST__;
  assert.equal(direct.__WING_WEAPP_PLAY_CANVAS__, undefined);
  const directGL = direct.__WING_WEAPP_MAIN_CANVAS__.getContext('webgl2');
  directGL.texImage2D(1, 2, 3, 4, 5, await direct.createImageBitmap(nativeImage));
  assert.equal(uploads.at(-1).at(-1), nativeImage);
});

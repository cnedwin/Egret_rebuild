// SPDX-License-Identifier: Apache-2.0
// The WeChat mini game export: the adapter run in a context that holds only what a mini game's global holds (wx, the
// console, timers and frames), and the export of a small game folder. A real phone's WeChat is not run here.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import {
  PAGE_NAMES,
  assetFiles,
  bundleGame,
  exportWechat,
  gameScript,
  namesFile,
  readImportMap,
  readPageSkeleton
} from '../../tools/wechat/export-wechat.mjs';
import { PACKAGE_TYPES, packageServer } from '../../tools/wechat/check-minigame.mjs';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const ADAPTER = fs.readFileSync(path.join(ROOT, 'tools', 'wechat', 'adapter.js'), 'utf8');

/** A WebGL2 context that answers every call and keeps the ones the backdrop's checks read. */
function fakeGl(canvas) {
  const calls = [],
    constants = new Map();
  const state = { blend: false, drawFramebuffer: null, program: 'game-program' };
  const constant = name => {
    if (!constants.has(name)) constants.set(name, 0x1000 + constants.size);
    return constants.get(name);
  };
  const methods = {
    canvas,
    drawingBufferWidth: 4,
    drawingBufferHeight: 8,
    isContextLost: () => false,
    getParameter(p) {
      if (p === constant('VIEWPORT')) return [0, 0, 4, 8];
      if (p === constant('COLOR_WRITEMASK')) return [true, true, true, true];
      if (p === constant('DRAW_FRAMEBUFFER_BINDING')) return state.drawFramebuffer;
      if (p === constant('CURRENT_PROGRAM')) return state.program;
      return null;
    },
    isEnabled: p => (p === constant('BLEND') ? state.blend : false),
    useProgram(program) {
      state.program = program;
      calls.push(['useProgram', program]);
    },
    enable(p) {
      if (p === constant('BLEND')) state.blend = true;
      calls.push(['enable', p]);
    },
    disable(p) {
      if (p === constant('BLEND')) state.blend = false;
      calls.push(['disable', p]);
    },
    bindFramebuffer(target, framebuffer) {
      state.drawFramebuffer = framebuffer;
      calls.push(['bindFramebuffer', framebuffer]);
    }
  };
  const gl = new Proxy(methods, {
    get(target, name) {
      if (name in target) return target[name];
      if (typeof name === 'string' && /^[A-Z][A-Z0-9_]+$/.test(name)) return constant(name);
      if (typeof name !== 'string' || name.startsWith('_')) return undefined;
      return (target[name] = (...args) => {
        calls.push([name, ...args]);
        return /^create/.test(name) ? { made: name } : null;
      });
    },
    set(target, name, value) {
      target[name] = value;
      return true;
    }
  });
  return { gl, calls, constant, state };
}

/** A 2D context that records what is painted on it. */
function fake2d() {
  const calls = [];
  return {
    calls,
    context: new Proxy(
      {},
      {
        get(target, name) {
          if (name in target) return target[name];
          if (typeof name !== 'string' || name.startsWith('_')) return undefined;
          if (name === 'createLinearGradient')
            return (...args) => {
              calls.push(['createLinearGradient', ...args]);
              return { addColorStop: (at, colour) => calls.push(['stop', at, colour]) };
            };
          return (...args) => {
            calls.push([name, ...args]);
            return name === 'getImageData' ? { width: 1, height: 1, data: new Uint8ClampedArray(4) } : undefined;
          };
        },
        set(target, name, value) {
          target[name] = value;
          calls.push(['set', name, value]);
          return true;
        }
      }
    )
  };
}

/**
 * GameGlobal as WeChat makes it, with a wx that keeps what the adapter asked of it. Frames run when the test says.
 * `files` are the package's files by path. Given `windowInfo`, wx has `getWindowInfo`, which gives the window and
 * what `windowInfo` holds. `calls` counts the calls of wx's storage and of what tells of the system and the window.
 */
function miniGame({ files = {}, width = 390, height = 844, safeArea, windowInfo } = {}) {
  const handlers = {},
    storage = new Map(),
    written = new Map(),
    canvases = [],
    images = [],
    frames = [];
  const on = name => fn => (handlers[name] ??= []).push(fn);
  const wx = {
    env: { USER_DATA_PATH: 'wxfile://usr' },
    getSystemInfoSync: () => ({
      windowWidth: width,
      windowHeight: height,
      screenWidth: width,
      screenHeight: height,
      pixelRatio: 2,
      language: 'zh_CN',
      platform: 'ios',
      SDKVersion: '3.6.0',
      ...(safeArea === undefined ? {} : { safeArea })
    }),
    getLaunchOptionsSync: () => ({ query: { level: '2' } }),
    createCanvas() {
      const canvas = { width: 300, height: 150, contexts: {} };
      canvas.getContext = type => {
        if (canvas.contexts[type]) return canvas.contexts[type].gl ?? canvas.contexts[type].context;
        canvas.contexts[type] = type === '2d' ? fake2d() : fakeGl(canvas);
        return canvas.contexts[type].gl ?? canvas.contexts[type].context;
      };
      canvases.push(canvas);
      return canvas;
    },
    createImage() {
      const image = { width: 0, height: 0, src: '' };
      images.push(image);
      return image;
    },
    getFileSystemManager: () => ({
      readFile({ filePath, encoding, success, fail }) {
        setTimeout(() => {
          if (!(filePath in files)) return fail({ errMsg: 'readFile:fail no such file ' + filePath });
          const bytes = Buffer.from(files[filePath]);
          success({
            data: encoding
              ? bytes.toString(encoding)
              : bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length)
          });
        }, 0);
      },
      writeFile({ filePath, data, success }) {
        written.set(filePath, new Uint8Array(data));
        setTimeout(() => success({}), 0);
      }
    }),
    getStorageSync: key => (storage.has(key) ? storage.get(key) : ''),
    setStorageSync: (key, value) => storage.set(key, value),
    removeStorageSync: key => storage.delete(key),
    getStorageInfoSync: () => ({ keys: [...storage.keys()] }),
    getPerformance: () => ({ now: () => performance.now() * 1000 }),
    onTouchStart: on('touchstart'),
    onTouchMove: on('touchmove'),
    onTouchEnd: on('touchend'),
    onTouchCancel: on('touchcancel'),
    onKeyDown: on('keydown'),
    onKeyUp: on('keyup'),
    onShow: on('show'),
    onHide: on('hide'),
    onWindowResize: on('resize'),
    ...(windowInfo === undefined
      ? {}
      : {
          getWindowInfo: () => ({
            windowWidth: width,
            windowHeight: height,
            screenWidth: width,
            screenHeight: height,
            pixelRatio: 2,
            ...windowInfo
          })
        })
  };
  const calls = {};
  for (const name of [
    'getSystemInfoSync',
    'getWindowInfo',
    'getStorageInfoSync',
    'getStorageSync',
    'setStorageSync',
    'removeStorageSync'
  ]) {
    const original = wx[name];
    if (typeof original === 'function')
      wx[name] = (...args) => {
        calls[name] = (calls[name] ?? 0) + 1;
        return original(...args);
      };
  }
  const G = vm.createContext({
    wx,
    console,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    requestAnimationFrame: callback => frames.push(callback),
    cancelAnimationFrame() {}
  });
  vm.runInContext('var GameGlobal = this;', G);
  return {
    G,
    wx,
    canvases,
    images,
    storage,
    written,
    calls,
    emit: (name, value) => (handlers[name] ?? []).forEach(fn => fn(value)),
    frame() {
      const due = frames.splice(0);
      due.forEach(callback => callback(1000));
    }
  };
}

/** Runs a game's code, as game.js runs it, in a mini game; the game leaves what it found in GameGlobal.result. */
async function run(world, code, page = { body: [{ tag: 'div', id: 'frame' }] }) {
  vm.runInContext(gameScript({ adapter: ADAPTER, page, bundle: code }), world.G);
  for (let i = 0; i < 50 && world.G.result === undefined && world.G.failed === undefined; i++)
    await new Promise(r => setTimeout(r, 5));
  if (world.G.failed) throw world.G.failed;
  return world.G.result;
}
const finish = body =>
  `try { GameGlobal.result = await (async () => { ${body} })(); } catch (e) { GameGlobal.failed = e; }`;

// Break caught: an engine that reads a page's accessors from the prototypes (as its input does) finds none.
test('WX01 the page has its classes, with their properties on the prototypes', async () => {
  const world = miniGame();
  const result = await run(
    world,
    finish(`
      const get = (C, name) => typeof Object.getOwnPropertyDescriptor(C.prototype, name)?.get;
      const canvas = document.createElement('canvas');
      document.querySelector('#frame').appendChild(canvas);
      const style = getComputedStyle(canvas);
      const rect = canvas.getBoundingClientRect();
      return {
        accessors: [get(PointerEvent, 'pointerId'), get(MouseEvent, 'clientX'), get(KeyboardEvent, 'key'), get(Event, 'target'),
          get(Node, 'isConnected'), get(Node, 'ownerDocument'), get(HTMLElement, 'style'), get(HTMLCanvasElement, 'width'),
          get(Document, 'defaultView'), get(DOMRectReadOnly, 'left')],
        methods: typeof CSSStyleDeclaration.prototype.getPropertyValue + typeof Element.prototype.setPointerCapture,
        connected: canvas.isConnected && canvas.ownerDocument === document && document.defaultView === window,
        computed: [style.getPropertyValue('transform'), style.getPropertyValue('padding-left'), style.getPropertyValue('border-top-width'), style.getPropertyValue('zoom')],
        rect: [rect instanceof DOMRectReadOnly, rect.left, rect.width, rect.height],
        location: location.href,
        query: new URLSearchParams(location.search).get('level'),
        windowIsGlobal: window === globalThis && self === window
      };
    `)
  );
  assert.deepEqual([...result.accessors], Array(10).fill('function'));
  assert.equal(result.methods, 'functionfunction');
  assert.ok(result.connected);
  assert.deepEqual([...result.computed], ['none', '0px', '0px', '1']);
  assert.deepEqual([...result.rect], [true, 0, 390, 844]);
  assert.match(result.location, /^https:\/\/game\.local\//);
  assert.equal(result.query, '2');
  assert.ok(result.windowIsGlobal);
});

// Break caught: the engine's WebGL2 host refuses a context whose canvas is not the element it was given, or a second
// canvas takes the screen.
test('WX02 the first WebGL canvas is the screen; others draw in 2D off it', async () => {
  const world = miniGame();
  const result = await run(
    world,
    finish(`
      const stage = document.createElement('canvas');
      stage.width = 780; stage.height = 1688;
      const gl = stage.getContext('webgl2', { alpha: true });
      const other = document.createElement('canvas');
      const second = other.getContext('webgl2');
      const flat = other.getContext('2d');
      return { same: gl.canvas === stage, second, flatCanvas: flat.canvas === other, size: [stage.width, stage.height] };
    `)
  );
  assert.ok(result.same);
  assert.equal(result.second, null);
  assert.ok(result.flatCanvas);
  assert.deepEqual([...result.size], [780, 1688]);
  assert.equal(world.canvases[0].width, 780, 'the screen canvas takes the stage size');
  assert.ok(world.canvases[0].contexts.webgl2 && !world.canvases[0].contexts['2d']);
  assert.ok(world.canvases[1].contexts['2d'], 'the 2D canvas is one of its own, off the screen');
});

// Break caught: touches that never reach the game as pointer events, or reach it without a pointer id.
test('WX03 touches arrive as pointer events and a tap as a click; keys as keyboard events', async () => {
  const world = miniGame();
  await run(
    world,
    finish(`
      const stage = document.createElement('canvas');
      document.querySelector('#frame').appendChild(stage);
      stage.getContext('webgl2');
      GameGlobal.seen = [];
      for (const type of ['pointerdown', 'pointermove', 'pointerup', 'click'])
        stage.addEventListener(type, e => GameGlobal.seen.push([e.type, e.pointerId, e.pointerType, e.clientX, e.clientY, e.target === stage, e instanceof PointerEvent]));
      document.addEventListener('pointerdown', e => GameGlobal.seen.push(['bubbled', e.currentTarget === document]));
      window.addEventListener('keydown', e => GameGlobal.seen.push(['key', e.key, e.code, e instanceof KeyboardEvent]));
      return true;
    `)
  );
  const touch = { identifier: 0, clientX: 100, clientY: 200 };
  world.emit('touchstart', { touches: [touch], changedTouches: [touch] });
  world.emit('touchend', { touches: [], changedTouches: [touch] });
  world.emit('keydown', { key: 'a', code: 'KeyA' });
  assert.deepEqual(JSON.parse(JSON.stringify(world.G.seen)), [
    ['pointerdown', 1, 'touch', 100, 200, true, true],
    ['bubbled', true],
    ['pointerup', 1, 'touch', 100, 200, true, true],
    ['click', null, null, 100, 200, true, false],
    ['key', 'a', 'KeyA', true]
  ]);
});

// Break caught: the game's saves mixed with WeChat's own keys, files renamed by the export not found, or pictures
// decoded from bytes never loaded.
test('WX04 storage, package files, renamed pictures and decoded bytes', async () => {
  const world = miniGame({ files: { 'levels/one.json': '{"stars":3}', 'art/road.jpg': 'jpg' } });
  const result = await run(
    world,
    finish(`
      localStorage.setItem('best', 12);
      const level = await (await fetch(new URL('levels/one.json', location.href))).json();
      const missing = (await fetch('levels/none.json')).status;
      const picture = new Image();
      picture.src = 'https://game.local/art/road.webp';
      const made = createImageBitmap(new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' }));
      return { best: localStorage.getItem('best'), level, missing, picture: picture, made };
    `),
    { body: [], renamed: { 'art/road.webp': 'art/road.jpg' } }
  );
  assert.deepEqual([...world.storage.keys()], ['ls:best']);
  assert.equal(result.best, '12');
  assert.equal(result.level.stars, 3);
  assert.equal(result.missing, 404);
  assert.equal(world.images[0].src, 'art/road.jpg');
  // The decoded bytes go to a file of the game's own and are loaded from there.
  await new Promise(r => setTimeout(r, 10));
  const [file] = world.written.keys();
  assert.match(file, /^wxfile:\/\/usr\/egret-picture-0\.png$/);
  assert.equal(world.images[1].src, file);
  world.images[1].width = 2;
  world.images[1].height = 3;
  world.images[1].onload();
  const bitmap = await result.made;
  assert.deepEqual([bitmap.width, bitmap.height, typeof bitmap.close], [2, 3, 'function']);
});

// Break caught: scenery a game paints as the CSS background under its canvas missing from the mini game's screen,
// or the game's WebGL state left changed by painting it.
test('WX05 the backgrounds under the stage are drawn under each frame that reached the screen', async () => {
  const world = miniGame({ width: 2, height: 4 });
  await run(
    world,
    finish(`
      const frame = document.querySelector('#frame');
      const road = frame.appendChild(document.createElement('div'));
      road.style.background = 'linear-gradient(to bottom, #000, #222 60%, #444), url(art/road.jpg) center bottom / cover no-repeat, #05060c';
      const stage = frame.appendChild(document.createElement('canvas'));
      frame.appendChild(document.createElement('div')).style.background = 'red';
      GameGlobal.gl = stage.getContext('webgl2');
      return true;
    `)
  );
  const screen = world.canvases[0].contexts.webgl2;
  // A frame drawn into the game's own framebuffer alone is not finished with the backdrop.
  vm.runInContext(
    "requestAnimationFrame(() => { gl.bindFramebuffer(gl.FRAMEBUFFER, 'target'); gl.drawArrays(gl.TRIANGLES, 0, 3); })",
    world.G
  );
  world.frame();
  assert.ok(!screen.calls.some(c => c[0] === 'blendFunc'));
  vm.runInContext(
    'requestAnimationFrame(() => { gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.drawArrays(gl.TRIANGLES, 0, 3); })',
    world.G
  );
  world.frame();
  const backdrop = world.canvases.find(c => c.contexts['2d']).contexts['2d'].calls;
  assert.ok(backdrop.some(c => c[0] === 'createLinearGradient'));
  assert.deepEqual(
    backdrop.filter(c => c[0] === 'stop').map(c => [c[1], c[2]]),
    [
      [0, '#000'],
      [0.6, '#222'],
      [1, '#444']
    ]
  );
  assert.ok(backdrop.some(c => c[0] === 'set' && c[1] === 'fillStyle' && c[2] === '#05060c'));
  assert.ok(
    !backdrop.some(c => c[2] === 'red'),
    'an element after the stage would cover it on a page, not lie under it'
  );
  assert.equal(world.images[0].src, 'art/road.jpg');
  const blend = screen.calls.find(c => c[0] === 'blendFunc');
  assert.deepEqual(blend.slice(1), [screen.constant('ONE_MINUS_DST_ALPHA'), screen.constant('ONE')]);
  assert.ok(screen.calls.some(c => c[0] === 'drawArrays' && c[1] === screen.constant('TRIANGLE_STRIP')));
  assert.equal(screen.state.program, 'game-program', 'the game finds its own program bound again');
  assert.equal(screen.state.blend, false);
  // Once the picture loads, the next frame paints it, covering the window from its bottom edge.
  const image = world.images[0];
  image.width = 4;
  image.height = 4;
  image.onload();
  vm.runInContext('requestAnimationFrame(() => { gl.clear(gl.COLOR_BUFFER_BIT); })', world.G);
  world.frame();
  const drawn = backdrop.find(c => c[0] === 'drawImage');
  assert.deepEqual(drawn.slice(2), [-1, 0, 4, 4]);
});

function gameFolder() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'egret-wechat-game-'));
  fs.mkdirSync(path.join(dir, 'src'));
  fs.mkdirSync(path.join(dir, 'assets'));
  fs.mkdirSync(path.join(dir, 'vendor'));
  fs.writeFileSync(
    path.join(dir, 'index.html'),
    '<!doctype html><html><head><script type="importmap">{ "imports": { "@egret/engine": "./vendor/engine.js" } }</script></head>' +
      '<body><main id="frame" class="tall"><p>Loading <b>now</b></p><img id="logo" src="assets/logo.png"></main><script type="module" src="src/main.mjs"></script></body></html>'
  );
  fs.writeFileSync(path.join(dir, 'src', 'main.mjs'), 'export {};');
  fs.writeFileSync(path.join(dir, 'assets', 'road.webp'), 'webp');
  fs.writeFileSync(path.join(dir, 'assets', 'level.json'), '{}');
  fs.writeFileSync(path.join(dir, 'assets', 'cover.psd'), 'psd');
  fs.writeFileSync(path.join(dir, 'vendor', 'engine.js'), '');
  fs.writeFileSync(path.join(dir, 'README.md'), '');
  return dir;
}

// Break caught: elements the game looks up by id missing from the mini game, or code and pages packaged as files.
test('WX06 the page gives the import map and the elements the game looks up', () => {
  const dir = gameFolder();
  try {
    assert.deepEqual(readImportMap(dir), { '@egret/engine': path.join(dir, 'vendor', 'engine.js') });
    assert.deepEqual(readPageSkeleton(dir), {
      body: [
        {
          tag: 'main',
          id: 'frame',
          className: 'tall',
          children: [
            { tag: 'p', text: 'Loading', children: [{ tag: 'b', text: 'now' }] },
            { tag: 'img', id: 'logo' }
          ]
        }
      ]
    });
    assert.deepEqual(
      assetFiles(dir)
        .map(a => [a.rel.split(path.sep).join('/'), a.uploadable])
        .sort(),
      [
        ['assets/cover.psd', false],
        ['assets/level.json', true],
        ['assets/road.webp', true]
      ]
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// Break caught: a project WeChat DevTools does not open as a game, files WeChat refuses packed without a word, or a
// picture written in another format that the game then cannot find.
test('WX07 the export writes a mini game project and says what it could not carry', async () => {
  const dir = gameFolder(),
    out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'egret-wechat-out-')), 'project');
  // esbuild itself is a tool the caller installs; here a stand-in gives a bundle and passes the script through.
  const esbuild = {
    build: async options => {
      assert.equal(options.format, 'esm');
      return { outputFiles: [{ text: 'GameGlobal.started = true;\nexport {};\n' }], warnings: [] };
    },
    transform: async (code, options) => {
      assert.equal(options.target, 'es2017');
      return { code };
    }
  };
  try {
    const plain = await exportWechat({ esbuild, gameDir: dir, out, appid: 'wx0123456789abcdef', name: 'Test' });
    assert.deepEqual(
      plain.refused.map(p => p.split(path.sep).join('/')),
      ['assets/cover.psd']
    );
    assert.deepEqual(
      plain.webp.map(p => p.split(path.sep).join('/')),
      ['assets/road.webp']
    );
    assert.ok(plain.withinMainPackage && plain.withinTotal);
    const json = JSON.parse(fs.readFileSync(path.join(out, 'game.json'), 'utf8'));
    assert.equal(json.deviceOrientation, 'portrait');
    assert.equal(json.iOSHighPerformance, true);
    const project = JSON.parse(fs.readFileSync(path.join(out, 'project.config.json'), 'utf8'));
    assert.equal(project.compileType, 'game');
    assert.equal(project.appid, 'wx0123456789abcdef');
    assert.ok(!fs.existsSync(path.join(out, 'assets', 'cover.psd')));
    const script = fs.readFileSync(path.join(out, 'game.js'), 'utf8');
    for (const name of ['document', 'PointerEvent', 'requestAnimationFrame'])
      assert.ok(PAGE_NAMES.includes(name) && script.includes(name));
    // The script runs in a mini game's global.
    const world = miniGame();
    vm.runInContext(script, world.G);
    await new Promise(r => setTimeout(r, 5));
    assert.equal(world.G.started, true);
    await assert.rejects(exportWechat({ esbuild, gameDir: dir, out }), /must be new or empty/);
    // With a transcoder the WebP is written again and the game finds it under its new name.
    const again = out + '-webp';
    const converted = await exportWechat({
      esbuild,
      gameDir: dir,
      out: again,
      transcode: async (bytes, ext) => ({ bytes: Buffer.from('jpg:' + ext), ext: 'jpg' })
    });
    assert.deepEqual(converted.webp, []);
    assert.equal(fs.readFileSync(path.join(again, 'assets', 'road.jpg'), 'utf8'), 'jpg:webp');
    assert.ok(!fs.existsSync(path.join(again, 'assets', 'road.webp')));
    assert.ok(
      fs.readFileSync(path.join(again, 'game.js'), 'utf8').includes('"renamed":{"assets/road.webp":"assets/road.jpg"}')
    );
    fs.rmSync(again, { recursive: true, force: true });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
    fs.rmSync(path.dirname(out), { recursive: true, force: true });
  }
});

// Break caught: a game fitted with the page's safe-area insets reading none in a mini game, and so placing buttons
// under the notch and the home bar.
test("WX08 the page's safe-area insets are WeChat's safe area", async () => {
  const world = miniGame({
    width: 390,
    height: 844,
    safeArea: { top: 47, left: 0, right: 390, bottom: 810, width: 390, height: 763 }
  });
  const result = await run(
    world,
    finish(`
      const probe = document.createElement('div');
      probe.style.cssText = 'position:fixed;padding:env(safe-area-inset-top,0px) env(safe-area-inset-right,0px) env(safe-area-inset-bottom,0px) env(safe-area-inset-left,0px)';
      document.body.appendChild(probe);
      const style = getComputedStyle(probe);
      const plain = getComputedStyle(document.createElement('div'));
      return [style.position, style.paddingTop, style.paddingRight, style.paddingBottom, style.paddingLeft, plain.paddingTop];
    `)
  );
  assert.deepEqual([...result], ['fixed', '47px', '0px', '34px', '0px', '0px']);
});

// Break caught: a game that finds the 2D context class or WebAssembly in the stand-in, a real browser that has both,
// and so works there and fails on a phone, whose global has neither.
test('WX09 names a phone lacks are bound to nothing inside the game, even where the page has them', async () => {
  const world = miniGame();
  // As in the stand-in: the page under the game has the names.
  world.G.CanvasRenderingContext2D = function CanvasRenderingContext2D() {};
  world.G.FontFace = function FontFace() {};
  const lacking = ['CanvasRenderingContext2D', 'TextMetrics', 'WebAssembly', 'FontFace', 'CSS', 'HTMLInputElement'];
  assert.equal(typeof vm.runInContext('WebAssembly', world.G), 'object', 'the context itself has WebAssembly');
  const result = await run(world, finish(`return [${lacking.map(name => `typeof ${name}`).join(', ')}];`));
  assert.deepEqual(
    [...result],
    lacking.map(() => 'undefined')
  );
  for (const name of lacking) assert.ok(PAGE_NAMES.includes(name), name);
  // A canvas still gives a 2D context that draws text.
  const drawn = await run(
    miniGame(),
    finish(`const context = document.createElement('canvas').getContext('2d');
      return [typeof context.measureText, typeof context.fillText];`)
  );
  assert.deepEqual([...drawn], ['function', 'function']);
});

// Break caught: a folder of pictures packaged with the main package past its 4 MB, a subpackage with no entry for
// WeChat to run, or sizes counted together so that the limits say nothing.
test('WX10 subpackages: game.json names them, each has an entry, and the main package is counted apart', async () => {
  const dir = gameFolder(),
    out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'egret-wechat-out-')), 'project');
  fs.mkdirSync(path.join(dir, 'assets', 'art'));
  fs.writeFileSync(path.join(dir, 'assets', 'art', 'seal.png'), Buffer.alloc(5000, 1));
  const esbuild = {
    build: async () => ({ outputFiles: [{ text: 'export {};\n' }], warnings: [] }),
    transform: async code => ({ code })
  };
  try {
    const report = await exportWechat({
      esbuild,
      gameDir: dir,
      out,
      subpackages: [{ name: 'art', root: 'assets/art/' }]
    });
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(out, 'game.json'), 'utf8')).subpackages, [
      { name: 'art', root: 'assets/art/' }
    ]);
    assert.match(fs.readFileSync(path.join(out, 'assets', 'art', 'game.js'), 'utf8'), /wx\.loadSubpackage/);
    assert.equal(report.subpackages.length, 1);
    assert.equal(report.subpackages[0].root, 'assets/art');
    assert.ok(report.subpackages[0].bytes >= 5000);
    assert.equal(report.mainPackageBytes + report.subpackages[0].bytes, report.totalBytes);
    assert.ok(report.withinMainPackage && report.withinTotal);
    assert.equal(report.totalLimit, 30 * 1024 * 1024);
    const again = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'egret-wechat-out-')), 'project');
    for (const [subpackages, why] of [
      [[{ name: 'a rt', root: 'assets/art' }], /name/],
      [[{ name: 'art', root: 'assets/none' }], /not in the game/],
      [[{ name: 'art', root: '../outside' }], /not a folder of the game/],
      [[{ name: 'src', root: 'src' }], /bundled/],
      [
        [
          { name: 'art', root: 'assets' },
          { name: 'more', root: 'assets/art' }
        ],
        /hold one another/
      ],
      [
        [
          { name: 'art', root: 'assets/art' },
          { name: 'art', root: 'vendor' }
        ],
        /Two subpackages/
      ]
    ])
      await assert.rejects(exportWechat({ esbuild, gameDir: dir, out: again(), subpackages }), why);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
    fs.rmSync(path.dirname(out), { recursive: true, force: true });
  }
});

// Break caught: a response of a package file with no body, which the engine reads its pictures from, so that no picture
// of a mini game could load.
test('WX11 a package file fetched in a mini game can be read as a stream', async () => {
  const world = miniGame({ files: { 'assets/level.json': '{"level":1}' } });
  const result = await run(
    world,
    finish(`
      const response = await fetch('assets/level.json');
      const reader = response.body.getReader();
      const first = await reader.read(), second = await reader.read();
      reader.releaseLock();
      return [response.ok, first.done, new TextDecoder().decode(first.value), second.done];
    `)
  );
  assert.deepEqual([...result], [true, false, '{"level":1}', true]);
});

test('WX12 readImportMap accepts vendored importmap.js starter pages, pools >8 concurrent decodes safely and bridges WebSocket', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'egret-wechat-vendored-'));
  try {
    fs.mkdirSync(path.join(dir, 'vendor'));
    fs.writeFileSync(
      path.join(dir, 'index.html'),
      '<!doctype html><html><head><script src="vendor/importmap.js"></script></head><body><script type="module" src="src/main.mjs"></script></body></html>'
    );
    fs.writeFileSync(
      path.join(dir, 'vendor', 'importmap.json'),
      JSON.stringify({ imports: { '@egret/engine/play': './vendor/engine/play.js' } }, null, 2) + '\n'
    );
    assert.deepEqual(readImportMap(dir), {
      '@egret/engine/play': path.join(dir, 'vendor', 'engine', 'play.js')
    });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }

  const unlinked = [],
    sockets = [];
  const world = miniGame();
  const baseFs = world.wx.getFileSystemManager;
  world.wx.getFileSystemManager = () => ({
    ...baseFs(),
    unlink({ filePath }) {
      unlinked.push(filePath);
    }
  });
  world.wx.connectSocket = options => {
    const task = {
      options,
      sent: [],
      closed: null,
      handlers: {},
      onOpen(fn) {
        this.handlers.open = fn;
      },
      onMessage(fn) {
        this.handlers.message = fn;
      },
      onError(fn) {
        this.handlers.error = fn;
      },
      onClose(fn) {
        this.handlers.close = fn;
      },
      send({ data }) {
        this.sent.push(data);
      },
      close(info) {
        this.closed = info;
      }
    };
    sockets.push(task);
    return task;
  };

  const pending = run(
    world,
    finish(`
      const decodes = Array.from({ length: 10 }, (_, i) =>
        createImageBitmap(new Blob([new Uint8Array([137, 80, 78, 71, i])], { type: 'image/png' }))
      );
      const ws = new WebSocket('wss://example.test/room');
      ws.binaryType = 'arraybuffer';
      const messages = [];
      ws.addEventListener('open', () => ws.send('hello'));
      ws.onmessage = e => messages.push(typeof e.data === 'string' ? e.data : [...new Uint8Array(e.data)]);
      GameGlobal.testSocket = { ws, messages, decodes };
      return true;
    `)
  );
  await pending;
  await new Promise(r => setTimeout(r, 15));

  assert.equal(world.images.length, 10);
  const paths = world.images.map(img => img.src);
  assert.equal(new Set(paths).size, 10, '10 concurrent decodes must not overwrite in-flight temp slots');
  for (const img of world.images) {
    img.width = 4;
    img.height = 4;
    img.onload();
  }
  await new Promise(r => setTimeout(r, 5));
  assert.deepEqual(unlinked.sort(), ['wxfile://usr/egret-picture-8.png', 'wxfile://usr/egret-picture-9.png']);

  assert.equal(sockets.length, 1);
  assert.equal(sockets[0].options.url, 'wss://example.test/room');
  sockets[0].handlers.open({ protocol: 'game.v1' });
  assert.deepEqual(sockets[0].sent, ['hello']);
  sockets[0].handlers.message({ data: 'welcome' });
  sockets[0].handlers.message({ data: new Uint8Array([1, 2, 3]).buffer });
  assert.deepEqual(JSON.parse(JSON.stringify(world.G.testSocket.messages)), ['welcome', [1, 2, 3]]);
  world.G.testSocket.ws.close(1000, 'bye');
  assert.deepEqual(JSON.parse(JSON.stringify(sockets[0].closed)), { code: 1000, reason: 'bye' });
});

// Break caught: a game's M4A sound served by the stand-in without a sound's type, while MP3, WAV and OGG had theirs.
test('WX13 the stand-in serves MP3, WAV, OGG and M4A sounds under their own types', () => {
  assert.deepEqual(
    ['.mp3', '.wav', '.ogg', '.m4a'].map(extension => PACKAGE_TYPES[extension]),
    ['audio/mpeg', 'audio/wav', 'audio/ogg', 'audio/mp4']
  );
});

// Break caught: read the safe area from wx.getSystemInfoSync, which WeChat has deprecated, where wx.getWindowInfo gives
// it; or find no safe area on a WeChat that has only the old call.
test('WX14 the safe-area insets come from wx.getWindowInfo, and from wx.getSystemInfoSync only without it', async () => {
  const probe = finish(`
      const probe = document.createElement('div');
      probe.style.cssText = 'position:fixed;padding:env(safe-area-inset-top,0px) env(safe-area-inset-right,0px) env(safe-area-inset-bottom,0px) env(safe-area-inset-left,0px)';
      const style = getComputedStyle(probe);
      return [style.paddingTop, style.paddingRight, style.paddingBottom, style.paddingLeft];
    `);
  const old = { top: 20, left: 0, right: 390, bottom: 844, width: 390, height: 824 };
  const current = miniGame({
    safeArea: old,
    windowInfo: { safeArea: { top: 47, left: 0, right: 390, bottom: 810, width: 390, height: 763 } }
  });
  // The adapter asks once as it starts, for the window's size and the language.
  const started = () => current.calls.getSystemInfoSync;
  assert.deepEqual([...(await run(current, probe))], ['47px', '0px', '34px', '0px']);
  assert.deepEqual([started(), current.calls.getWindowInfo], [1, 1]);
  const before = miniGame({ safeArea: old });
  assert.deepEqual([...(await run(before, probe))], ['20px', '0px', '0px', '0px']);
  assert.deepEqual([before.calls.getSystemInfoSync, before.calls.getWindowInfo], [2, undefined]);
});

// Break caught: ask wx for the list of every stored key at each read of localStorage, a synchronous call over the
// whole storage that a game may make every frame; or keep a list that a write, a removal or a clear made wrong.
test('WX15 localStorage asks wx for its keys once, and again only after it writes or removes', async () => {
  const world = miniGame();
  world.storage.set('ls:best', '12');
  world.storage.set('ls:empty', '');
  world.storage.set('wx-own', 'x');
  const result = await run(
    world,
    finish(`
      const read = () => [localStorage.getItem('best'), localStorage.getItem('empty'), localStorage.getItem('none')];
      const seen = [read(), read(), read()];
      localStorage.setItem('none', 'now');
      seen.push(read(), [localStorage.length, localStorage.key(0), localStorage.key(5)]);
      localStorage.removeItem('best');
      seen.push(read(), [localStorage.length, localStorage.key(0)]);
      localStorage.clear();
      seen.push(read(), [localStorage.length, localStorage.key(0)]);
      return seen;
    `)
  );
  assert.deepEqual(JSON.parse(JSON.stringify(result)), [
    ['12', '', null],
    ['12', '', null],
    ['12', '', null],
    ['12', '', 'now'],
    [3, 'best', null],
    [null, '', 'now'],
    [2, 'empty'],
    [null, null, null],
    [0, null]
  ]);
  // Once for the first reads, and once after each of the write, the removal and the clear.
  assert.equal(world.calls.getStorageInfoSync, 4);
  assert.deepEqual([...world.storage.keys()], ['wx-own']);
});

// Break caught: every export failing on Windows with "The page has no import map entry for C:\...\src\main.mjs",
// because esbuild hands the plugins the entry point as an absolute path, which there begins with a drive letter and so
// looks like a bare module name.
test('WX16 the entry point is never looked up in the import map, whatever its absolute path begins with', async () => {
  const dir = gameFolder();
  // A stand-in for esbuild that resolves as esbuild does on Windows: the entry point first, then the game's imports.
  const esbuild = {
    build: async options => {
      const resolvers = [];
      options.plugins[0].setup({ onResolve: (o, f) => resolvers.push([o.filter, f]), onLoad: () => {} });
      const resolve = args => {
        for (const [filter, f] of resolvers) if (filter.test(args.path)) return f(args) ?? { path: args.path };
        return { path: args.path };
      };
      const entry = resolve({ path: 'C:\\game\\src\\main.mjs', kind: 'entry-point', importer: '' });
      const engine = resolve({ path: '@egret/engine', kind: 'import-statement', importer: entry.path });
      assert.throws(
        () => resolve({ path: 'left-pad', kind: 'import-statement', importer: entry.path }),
        /no import map entry for left-pad/
      );
      return { outputFiles: [{ text: JSON.stringify([entry.path, engine.path]) }], warnings: [] };
    }
  };
  try {
    const { code } = await bundleGame({ esbuild, gameDir: dir, entry: 'src/main.mjs' });
    assert.deepEqual(JSON.parse(code), ['C:\\game\\src\\main.mjs', path.join(dir, 'vendor', 'engine.js')]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

/** Writes the files of a game folder, making their folders. */
function writeFiles(dir, files) {
  for (const [rel, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), text);
  }
}

/** The files of a folder, as paths with forward slashes, sorted. */
function filesOf(dir) {
  return fs
    .readdirSync(dir, { recursive: true })
    .map(String)
    .filter(rel => fs.lstatSync(path.join(dir, rel)).isFile())
    .map(rel => rel.split(path.sep).join('/'))
    .sort();
}

// Break caught: a picture written again in another format over a file of the game with that name, so that one of the
// two is lost without a word, or a package half written before the export finds it cannot be made.
test('WX17 no path of the package is written twice', async () => {
  const dir = gameFolder(),
    base = fs.mkdtempSync(path.join(os.tmpdir(), 'egret-wechat-out-'));
  writeFiles(dir, {
    'assets/hero.webp': 'WEBP-HERO',
    'assets/hero.png': 'PNG-HERO',
    'assets/Boat.webp': 'WEBP-BOAT',
    'assets/boat.jpg': 'JPG-BOAT'
  });
  const esbuild = {
    build: async () => ({ outputFiles: [{ text: 'export {};\n' }], warnings: [] }),
    transform: async code => ({ code })
  };
  // As the Chromium transcoder does: a picture with transparency becomes a PNG, an opaque one a JPEG.
  const transcode = async bytes => ({
    bytes: Buffer.concat([Buffer.from('from '), bytes]),
    ext: String(bytes) === 'WEBP-HERO' ? 'png' : 'jpg'
  });
  try {
    const out = path.join(base, 'pictures');
    const report = await exportWechat({ esbuild, gameDir: dir, out, transcode });
    const read = rel => fs.readFileSync(path.join(out, ...rel.split('/')), 'utf8');
    // A name that is taken keeps the picture's whole name with the new extension after it. Names that differ only in
    // case are one file where the package is opened on a volume that folds case, as macOS and Windows do.
    assert.equal(read('assets/hero.png'), 'PNG-HERO');
    assert.equal(read('assets/hero.webp.png'), 'from WEBP-HERO');
    assert.equal(read('assets/boat.jpg'), 'JPG-BOAT');
    assert.equal(read('assets/Boat.webp.jpg'), 'from WEBP-BOAT');
    assert.equal(read('assets/road.jpg'), 'from webp');
    assert.deepEqual(filesOf(path.join(out, 'assets')), [
      'Boat.webp.jpg',
      'boat.jpg',
      'hero.png',
      'hero.webp.png',
      'level.json',
      'road.jpg'
    ]);
    assert.deepEqual(report.transcoded.map(line => line.split(path.sep).join('/')).sort(), [
      'assets/Boat.webp -> assets/Boat.webp.jpg',
      'assets/hero.webp -> assets/hero.webp.png',
      'assets/road.webp -> assets/road.jpg'
    ]);
    assert.equal(report.assets, 6);
    const script = read('game.js');
    for (const pair of [
      '"assets/hero.webp":"assets/hero.webp.png"',
      '"assets/Boat.webp":"assets/Boat.webp.jpg"',
      '"assets/road.webp":"assets/road.jpg"'
    ])
      assert.ok(script.includes(pair), pair);
    // With both names taken there is no name left: the export stops, names the two files, and has written nothing.
    writeFiles(dir, { 'assets/hero.webp.png': 'PNG-TAKEN' });
    const refused = path.join(base, 'refused');
    await assert.rejects(
      exportWechat({ esbuild, gameDir: dir, out: refused, transcode }),
      error =>
        error.code === 'WECHAT_EXPORT' &&
        /assets[\\/]hero\.webp(?!\.png)/.test(error.message) &&
        /assets[\\/]hero\.webp\.png/.test(error.message)
    );
    assert.ok(!fs.existsSync(refused));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
    fs.rmSync(base, { recursive: true, force: true });
  }
});

/**
 * Every entry of the game folder is accounted for once: a file the package carries under its own path, a file written
 * again under a name `transcoded` gives, or an entry of `left`, which for a folder stands for everything in it.
 */
function assertConserved(dir, out, report) {
  const left = new Map(report.left.map(row => [row.path, row]));
  const renamed = new Map(report.transcoded.map(line => line.split(' -> ').map(p => p.split(path.sep).join('/'))));
  const carried = new Set(filesOf(out));
  const walk = rel => {
    for (const name of fs.readdirSync(path.join(dir, rel))) {
      const child = rel ? rel + '/' + name : name;
      const accounted = [left.has(child), carried.has(child) && !renamed.has(child), renamed.has(child)].filter(
        Boolean
      );
      if (fs.lstatSync(path.join(dir, child)).isDirectory() && !left.has(child)) walk(child);
      else assert.equal(accounted.length, 1, child + ' is accounted for once');
      left.delete(child);
    }
  };
  walk('');
  assert.deepEqual([...left.keys()], [], 'every row of left is an entry of the game');
}

// Break caught: a data file at the game's root or beside its code that the game loads, left out of the package without a
// word, or any file left out with no reason given.
test('WX18 each file of the game is carried or left out with its reason, and data the code names is carried', async () => {
  const dir = gameFolder(),
    out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'egret-wechat-out-')), 'project');
  writeFiles(dir, {
    'levels.json': '{"levels":[1,2,3]}',
    'strings.txt': 'hello',
    'package.json': '{}',
    'src/levels/one.json': '{"one":1}',
    'src/notes.md': '# notes',
    'src/shaders/glow.glsl': 'void main() {}',
    'data/more.json': '{}',
    'assets/libs/lib.js': '',
    'assets/ui/skin.css': '',
    'assets/main.js.map': '{}',
    'assets/.DS_Store': '',
    'assets/art/game.js': '// The entry of the subpackage art.\n',
    'assets/art/seal.png': 'png',
    '.hidden/secret.json': '{}',
    'node_modules/x/package.json': '{}',
    'tools/atlas.json': '{}'
  });
  // A link to nothing. Making a link may need a privilege on Windows, and is skipped where it fails.
  let dangling = false;
  try {
    fs.symlinkSync(path.join(dir, 'nowhere.png'), path.join(dir, 'assets', 'gone.png'));
    dangling = true;
  } catch {}
  // The game fetches levels.json beside its page and finds levels/one.json beside its module.
  const bundle =
    "const levels = await (await fetch('./levels.json')).json();\n" +
    'const one = new URL("./levels/one.json", "https://game.local/src/main.mjs");\nexport {};\n';
  const esbuild = {
    build: async () => ({ outputFiles: [{ text: bundle }], warnings: [] }),
    transform: async code => ({ code })
  };
  try {
    const report = await exportWechat({
      esbuild,
      gameDir: dir,
      out,
      subpackages: [{ name: 'art', root: 'assets/art' }]
    });
    assert.deepEqual(filesOf(out), [
      'assets/art/game.js',
      'assets/art/seal.png',
      'assets/level.json',
      'assets/road.webp',
      'data/more.json',
      'game.js',
      'game.json',
      'levels.json',
      'project.config.json',
      'src/levels/one.json'
    ]);
    assert.equal(fs.readFileSync(path.join(out, 'levels.json'), 'utf8'), '{"levels":[1,2,3]}');
    assert.equal(fs.readFileSync(path.join(out, 'src', 'levels', 'one.json'), 'utf8'), '{"one":1}');
    // A subpackage's own entry is carried as it is; the stand-in entry is for a folder without one.
    assert.equal(
      fs.readFileSync(path.join(out, 'assets', 'art', 'game.js'), 'utf8'),
      '// The entry of the subpackage art.\n'
    );
    const byPath = (a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
    assert.deepEqual([...report.left].sort(byPath), [
      { path: '.hidden', reason: 'hidden', folder: true },
      { path: 'README.md', reason: 'not-named' },
      { path: 'assets/.DS_Store', reason: 'hidden' },
      { path: 'assets/cover.psd', reason: 'not-uploadable' },
      ...(dangling ? [{ path: 'assets/gone.png', reason: 'not-a-file' }] : []),
      { path: 'assets/libs/lib.js', reason: 'code' },
      { path: 'assets/main.js.map', reason: 'source-map' },
      { path: 'assets/ui/skin.css', reason: 'page' },
      { path: 'index.html', reason: 'page' },
      { path: 'node_modules', reason: 'tool-folder', folder: true },
      { path: 'package.json', reason: 'not-named' },
      { path: 'src/main.mjs', reason: 'code' },
      { path: 'src/notes.md', reason: 'not-named' },
      { path: 'src/shaders/glow.glsl', reason: 'not-uploadable' },
      { path: 'strings.txt', reason: 'not-named' },
      { path: 'tools', reason: 'tool-folder', folder: true },
      { path: 'vendor', reason: 'tool-folder', folder: true }
    ]);
    assert.deepEqual(report.leftCounts, {
      code: 2,
      hidden: 2,
      'not-named': 4,
      'not-uploadable': 2,
      page: 2,
      'source-map': 1,
      'tool-folder': 3,
      ...(dangling ? { 'not-a-file': 1 } : {})
    });
    assert.deepEqual(report.refused.map(p => p.split(path.sep).join('/')).sort(), [
      'assets/cover.psd',
      'src/shaders/glow.glsl'
    ]);
    assert.equal(report.assets, 7);
    assertConserved(dir, out, report);
    // A game.json of the game is left out while the code does not name it. Named, it would be the export's own
    // game.json in the package, so the export stops, naming both, and writes nothing.
    writeFiles(dir, { 'game.json': '{"level":1}' });
    const unnamed = out + '-unnamed';
    const quiet = await exportWechat({ esbuild, gameDir: dir, out: unnamed });
    assert.ok(quiet.left.some(row => row.path === 'game.json' && row.reason === 'not-named'));
    assert.equal(JSON.parse(fs.readFileSync(path.join(unnamed, 'game.json'), 'utf8')).deviceOrientation, 'portrait');
    const naming = {
      build: async () => ({ outputFiles: [{ text: "await fetch('game.json');\nexport {};\n" }], warnings: [] }),
      transform: async code => ({ code })
    };
    const refused = out + '-named';
    await assert.rejects(
      exportWechat({ esbuild: naming, gameDir: dir, out: refused }),
      error => error.code === 'WECHAT_EXPORT' && /^game\.json and the game\.json the export writes/.test(error.message)
    );
    assert.ok(!fs.existsSync(refused));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
    fs.rmSync(path.dirname(out), { recursive: true, force: true });
  }
});

// Break caught: files left out of a package with neither egret export nor the exporter's own command saying so.
test('WX19 the commands name the files left out that the game may load', async () => {
  const dir = gameFolder(),
    scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'egret-wechat-cli-'));
  writeFiles(dir, { 'strings.txt': 'hello', 'src/levels/two.json': '{}' });
  // A stand-in for esbuild as the commands load it: a CommonJS module with build and transform.
  const standIn = path.join(scratch, 'esbuild.cjs');
  fs.writeFileSync(
    standIn,
    "module.exports = { build: async () => ({ outputFiles: [{ text: 'export {};\\n' }], warnings: [] }), transform: async code => ({ code }) };\n"
  );
  try {
    const { exportProject, engineContext } = await import('../../tools/egret-commands.mjs');
    const result = await exportProject(
      { target: 'wechat', project: dir, out: path.join(scratch, 'cli'), esbuild: standIn },
      engineContext({ cwd: scratch })
    );
    assert.equal(result.exitCode, 0);
    const named = result.diagnostics.filter(d => d.code === 'EGRET_CLI_DELEGATE_WARNING');
    assert.equal(named.length, 1);
    assert.equal(named[0].severity, 'warning');
    for (const file of ['README.md', 'src/levels/two.json', 'strings.txt'])
      assert.ok(named[0].message.includes(file), file);
    assert.ok(!named[0].message.includes('src/main.mjs'), 'code left out as intended is counted, not named');
    assert.deepEqual(result.details.leftCounts, {
      code: 1,
      'not-named': 3,
      'not-uploadable': 1,
      page: 1,
      'tool-folder': 1
    });
    const { spawnSync } = await import('node:child_process');
    const ran = spawnSync(
      process.execPath,
      [
        path.join(ROOT, 'tools', 'wechat', 'export-wechat.mjs'),
        '--esbuild',
        standIn,
        '--game',
        dir,
        '--out',
        path.join(scratch, 'tool')
      ],
      { encoding: 'utf8' }
    );
    assert.equal(ran.status, 0, ran.stderr);
    const line = ran.stderr.split('\n').find(text => text.includes('strings.txt'));
    assert.ok(line && line.includes('README.md') && line.includes('src/levels/two.json'), ran.stderr);
    assert.deepEqual(JSON.parse(ran.stdout).leftCounts, result.details.leftCounts);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
    fs.rmSync(scratch, { recursive: true, force: true });
  }
});

// Break caught: the stand-in's server reading a file beside the package, in a folder whose name begins as the package
// folder's does, or through a link out of the package, or ending the check when a request's path holds a broken escape.
test('WX20 the stand-in serves the files of the package folder and nothing beside it', async () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'egret-wechat-serve-'));
  const folder = path.join(base, 'wx');
  writeFiles(base, { 'wx/game.js': '// game', 'wx/assets/level.json': '{}', 'wx-keys/secret.txt': 'secret' });
  // A link out of the package. Making a link may need a privilege on Windows, and is skipped where it fails.
  let linked = false;
  try {
    fs.symlinkSync(path.join(base, 'wx-keys', 'secret.txt'), path.join(folder, 'assets', 'key.txt'));
    linked = true;
  } catch {}
  const server = packageServer({ folder });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  // The path is sent as it is written, escapes and all. A server that stopped answering fails the request after ten
  // seconds instead of holding the test.
  const get = requestPath =>
    new Promise((resolve, reject) => {
      const request = http.get({ host: '127.0.0.1', port: server.address().port, path: requestPath }, response => {
        let body = '';
        response.setEncoding('utf8');
        response.on('data', chunk => (body += chunk));
        response.on('end', () => resolve({ status: response.statusCode, body }));
      });
      request.setTimeout(10000, () => request.destroy(new Error('No answer to ' + requestPath)));
      request.on('error', reject);
    });
  try {
    assert.deepEqual(await get('/pkg/game.js'), { status: 200, body: '// game' });
    assert.equal((await get('/pkg/assets/level.json')).status, 200);
    for (const requestPath of [
      '/pkg/..%2fwx-keys%2fsecret.txt',
      '/pkg/%2e%2e/wx-keys/secret.txt',
      '/pkg/..%2f..%2f..%2fetc%2fpasswd',
      '/pkg/%E0%A4%A',
      '/pkg/assets',
      '/pkg/',
      '/game.js',
      ...(linked ? ['/pkg/assets/key.txt'] : [])
    ])
      assert.equal((await get(requestPath)).status, 404, requestPath);
    // The server still answers after a broken escape.
    assert.equal((await get('/pkg/game.js')).status, 200);
    assert.equal((await get('/')).status, 200);
  } finally {
    await new Promise(resolve => server.close(resolve));
    fs.rmSync(base, { recursive: true, force: true });
  }
});

/**
 * A stand-in for esbuild 0.28 bundling a game. Each module of `modules`, a path in the game with the code it becomes,
 * opens with the comment esbuild writes above it, which names its file as the metafile does: relative to the working
 * directory and with links resolved. `tail` follows the modules, and the metafile is given only when asked for.
 */
function bundlingEsbuild(dir, modules, tail) {
  return {
    build: async options => {
      const files = Object.entries(modules).map(([rel, body]) => [fs.realpathSync(path.join(dir, rel)), body]);
      const name = file =>
        path
          .relative(options.absWorkingDir ?? process.cwd(), file)
          .split(path.sep)
          .join('/');
      const text = files.map(([file, body]) => `// ${name(file)}\n${body}\n`).join('\n') + tail;
      const inputs = Object.fromEntries(
        files.map(([file]) => [name(file), { bytes: fs.statSync(file).size, imports: [] }])
      );
      return {
        outputFiles: [{ text }],
        warnings: [],
        ...(options.metafile ? { metafile: { inputs, outputs: {} } } : {})
      };
    },
    transform: async code => ({ code })
  };
}

// Break caught: a data file the game imports, which esbuild bundles into game.js, copied into the package as well and
// counted twice against WeChat's limits, because the comment that opens its module in the bundle names its file.
test('WX21 a data file the code imports reaches the package once, bundled into game.js', async () => {
  const dir = gameFolder(),
    out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'egret-wechat-out-')), 'project');
  writeFiles(dir, {
    'src/main.mjs': "import levels from './data/levels.json';\nimport words from '../words.json';\n",
    'src/data/levels.json': '{"count":3}',
    'src/data/hints.json': '{"hint":1}',
    'words.json': '{"hello":"ni hao"}'
  });
  // The game fetches hints.json at run time, which no module imports.
  const esbuild = bundlingEsbuild(
    dir,
    {
      'src/data/levels.json': 'var levels_default = { count: 3 };',
      'words.json': 'var words_default = { hello: "ni hao" };',
      'src/main.mjs': ''
    },
    "const hints = await (await fetch('./data/hints.json')).json();\nexport {};\n"
  );
  try {
    const report = await exportWechat({ esbuild, gameDir: dir, out });
    assert.deepEqual(
      filesOf(out).filter(rel => rel.endsWith('.json')),
      ['assets/level.json', 'game.json', 'project.config.json', 'src/data/hints.json'],
      'the files imported are not copied; the one fetched at run time is'
    );
    const reasons = Object.fromEntries(report.left.map(row => [row.path, row.reason]));
    assert.equal(reasons['src/data/levels.json'], 'bundled');
    assert.equal(reasons['words.json'], 'bundled');
    assert.equal(report.leftCounts.bundled, 2);
    assert.equal(report.leftCounts['not-named'], 1, 'README.md alone is not named');
    assertConserved(dir, out, report);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
    fs.rmSync(path.dirname(out), { recursive: true, force: true });
  }
});

// Break caught: a data file the game imports and also fetches by name at run time left out as bundled, so the fetch
// finds nothing in WeChat. Only the comment esbuild writes above a module does not count as the game naming its file.
test('WX22 a data file the code imports and also fetches by name is copied', async () => {
  const dir = gameFolder(),
    out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'egret-wechat-out-')), 'project');
  writeFiles(dir, {
    'src/main.mjs': "import levels from './data/levels.json';\n",
    'src/data/levels.json': '{"count":3}',
    'src/data/words.json': '{"hello":"ni hao"}'
  });
  const esbuild = bundlingEsbuild(
    dir,
    {
      'src/data/levels.json': 'var levels_default = { count: 3 };',
      'src/data/words.json': 'var words_default = { hello: "ni hao" };',
      'src/main.mjs': ''
    },
    "const again = await (await fetch('./data/levels.json')).json();\nexport {};\n"
  );
  try {
    const report = await exportWechat({ esbuild, gameDir: dir, out });
    assert.ok(filesOf(out).includes('src/data/levels.json'), 'the file the game fetches is in the package');
    assert.equal(fs.readFileSync(path.join(out, 'src', 'data', 'levels.json'), 'utf8'), '{"count":3}');
    assert.ok(!filesOf(out).includes('src/data/words.json'), 'the file only imported is not copied');
    assert.deepEqual(
      report.left.filter(row => row.path.startsWith('src/data/')),
      [{ path: 'src/data/words.json', reason: 'bundled' }]
    );
    assertConserved(dir, out, report);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
    fs.rmSync(path.dirname(out), { recursive: true, force: true });
  }
});

// Break caught: game.js that differs with the folder the export runs from and carries its path segments, because the
// bundler's working directory was the process's, not the game's.
test('WX23 the bundle is made relative to the game folder, whatever the working directory', async () => {
  const dir = gameFolder();
  const seen = [];
  const esbuild = {
    build: async options => {
      seen.push(options.absWorkingDir);
      return { outputFiles: [{ text: 'export {};\n' }], warnings: [] };
    }
  };
  try {
    await bundleGame({ esbuild, gameDir: dir, entry: 'src/main.mjs' });
    assert.deepEqual(seen, [fs.realpathSync(dir)]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// Break caught: a data file the game loads with a dynamic import() counted as named, so that it is copied as well as
// bundled, because esbuild keys the module's wrapper with the file's name: `"src/data/lazy.json"(exports, module) {`.
test('WX24 the wrapper key of a bundled data file is not the game naming the file', async () => {
  const dir = gameFolder();
  writeFiles(dir, { 'src/data/lazy.json': '{"a":1}' });
  const esbuild = bundlingEsbuild(
    dir,
    {
      'src/data/lazy.json':
        'var require_lazy = __commonJS({\n  "src/data/lazy.json"(exports, module) {\n    module.exports = { a: 1 };\n  }\n});',
      'src/main.mjs': 'var m = await Promise.resolve().then(() => __toESM(require_lazy(), 1));'
    },
    'export {};\n'
  );
  try {
    const { references, inputs } = await bundleGame({ esbuild, gameDir: dir, entry: 'src/main.mjs' });
    assert.equal(inputs.length, 2);
    assert.equal(namesFile(references, 'src/data/lazy.json'), false, references);
    assert.match(references, /module\.exports = \{ a: 1 \}/, 'the code itself is kept');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// Break caught: a page that says it turned an element. A game with an `orientation` tries one before it turns its canvas,
// and WeChat shows the canvas as it is whatever its style says: every touch would be read a quarter off.
test('WX25 no element of the page is said to be turned, so a game made for one orientation is left to WeChat', async () => {
  const world = miniGame({ width: 390, height: 844 });
  const result = await run(
    world,
    finish(`
      const trial = document.createElement('div');
      trial.style.cssText = 'position:fixed;left:0;top:0;width:1px;height:1px;transform:matrix(0, 1, -1, 0, 0, 0)';
      document.body.appendChild(trial);
      const said = getComputedStyle(trial).transform;
      trial.remove();
      return [said, matchMedia('(pointer: coarse)').matches];
    `)
  );
  assert.deepEqual([...result], ['none', true]);
});

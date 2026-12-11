// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { exportWechatMiniGameZip } from '../server/exporter.mjs';
import { generateEgret7WeappAdapterJs, verifyWeappBundleInJsvmSandbox as verify } from '../server/weapp-adapter.mjs';

const wing = fileURLToPath(new URL('../', import.meta.url));
const json = file => JSON.parse(strFromU8(file));
for (const id of ['five-lanterns', 'inkfeather-seven']) {
  test(id + ' starts on tt alone and requires each deferred directory entry', async t => {
    const projectDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-tt-'));
    t.after(() => fs.rmSync(projectDir, { recursive: true, force: true }));
    fs.cpSync(path.join(wing, 'games', id), projectDir, { recursive: true });
    const local = f => path.join(projectDir, f);
    const release = JSON.parse(fs.readFileSync(local('release.json')));
    release.wechat = { appId: 'wx0123456789abcdef', rewardedAdUnit: 'adunit-private' };
    delete release.douyin;
    fs.writeFileSync(local('release.json'), JSON.stringify(release));
    fs.writeFileSync(local('wechat.loading.json'), 'INVALID');
    const settings = local('douyin.loading.json');
    const options = {
      projectDir,
      platform: 'douyin',
      vendorDir: path.join(wing, 'vendor'),
      sdkPath: path.join(wing, 'public/runtime/wing-sdk.mjs')
    };
    const files = unzipSync(exportWechatMiniGameZip(options));
    const config = json(files['project.config.json']);
    if (id === 'five-lanterns') await checkHostCanvas(files);
    assert.equal(config.appid, 'testappid');
    assert.equal(config.libVersion, undefined);
    const game = json(files['game.json']);
    assert.equal(game.subpackages, undefined);
    assert.ok(game.subPackages.length >= 2);
    for (const name of ['game.js', 'project.config.json', 'weapp-commercial-bridge.js', 'README-DOUYIN.md']) {
      assert.doesNotMatch(strFromU8(files[name]), /wx0123456789abcdef|adunit-private/);
    }
    // A mixed mock would silently accept calls to the wrong host.
    files['game.js'] = strToU8(
      "if(typeof wx!=='undefined'||typeof tt==='undefined')throw Error('wrong host');\n" + strFromU8(files['game.js'])
    );
    const result = await verify(zipSync(files, { level: 0 }), 'douyin');
    assert.equal(result.ok, true, JSON.stringify(result.errors));
    assert.equal(result.mainCanvasIndex, 1);
    assert.equal(result.drawnFrames >= 3, true);
    assert.deepEqual(result.startupPackages, ['assets_subpkg']);
    assert.deepEqual(result.earlyPackages, []);
    assert.deepEqual(new Set(result.loadedSubpackages), new Set(game.subPackages.map(p => p.name)));
    if (id === 'five-lanterns') {
      const second = game.subPackages.find(p => p.name !== 'assets_subpkg');
      delete files[second.root + 'game.js'];
      const broken = await verify(zipSync(files, { level: 0 }), 'douyin');
      assert.equal(broken.ok, false);
      assert.ok(broken.errors.join(' ').includes(second.root));
      fs.writeFileSync(settings, JSON.stringify({ version: 1, startup: ['missing-key'] }));
      assert.throws(() => exportWechatMiniGameZip(options), /douyin.loading.json.*missing-key/);
    }
  });
}

// Exercise the exported adapter without a browser decoder or any WeChat global.
test('Douyin reads capsule coordinates in logical units and large UTF-8 documents from tt', async () => {
  const source = JSON.stringify({ city: '港口', route: '夜路🌙'.repeat(31000) });
  const payload = new TextEncoder().encode('\uFEFF' + source).buffer;
  const tt = {
    createCanvas: () => ({
      getContext() {
        return this;
      }
    }),
    getSystemInfoSync: () => ({ windowWidth: 390, windowHeight: 844, pixelRatio: 3 }),
    getMenuButtonLayout: () => ({ top: 24, bottom: 56, left: 282, right: 372, width: 90, height: 32 }),
    getFileSystemManager: () => ({
      readFile({ success }) {
        success({ data: payload });
      }
    }),
    request({ success }) {
      success({ data: payload, statusCode: 200 });
    }
  };
  const host = { tt, ArrayBuffer };
  vm.runInNewContext(generateEgret7WeappAdapterJs('douyin'), host);
  assert.equal(host.__WING_WEAPP_CAPSULE__.bottom, 56);
  for (const url of ['levels/city.json', 'https://cdn.example.org/levels/city.json']) {
    const response = await host.fetch(url);
    assert.equal((await response.text()) === source, true);
    assert.equal((await response.json()).city, '港口');
    assert.equal((await response.arrayBuffer()).byteLength, payload.byteLength);
  }
});

// The official host retains its own canvas prototype and exposes a different, read-only GL surface.
function checkHostCanvas(files) {
  const canvases = [];
  const draws = [];
  const uploads = [];
  let frame;
  class NativeCanvas {
    constructor() {
      this.surface = {};
      canvases.push(this);
    }
    contextFor(type) {
      if (type === '2d') return { drawImage: image => draws.push(image) };
      const gl = (this.gl ??= {
        texImage2D(...args) {
          assert.equal(this, gl);
          uploads.push(args.at(-1));
        },
        getContextAttributes() {
          return { alpha: true };
        }
      });
      if (!('canvas' in gl)) Object.defineProperty(gl, 'canvas', { get: () => this.surface });
      return gl;
    }
    getContext(type) {
      return this.contextFor(type);
    }
    set width(n) {
      this.surface.width = n;
    }
    get width() {
      return this.surface.width;
    }
    set height(n) {
      this.surface.height = n;
    }
    get height() {
      return this.surface.height;
    }
  }
  const context = {
    tt: {
      createCanvas: () => new NativeCanvas(),
      getSystemInfoSync: () => ({
        windowWidth: 852,
        windowHeight: 393,
        pixelRatio: 3,
        safeArea: { left: 16, top: 59, right: 377, bottom: 818 }
      }),
      getMenuButtonLayout: () => ({ left: 765, bottom: 101 })
    },
    queueMicrotask() {
      throw new TypeError('Illegal invocation');
    },
    requestAnimationFrame(fn) {
      frame = fn;
      return 1;
    }
  };
  vm.runInNewContext(strFromU8(files['egret7-weapp-adapter.js']), context);
  const host = context.__WING_DOUYIN_HOST__;
  const view = host.__WING_WEAPP_PLAY_CANVAS__;
  assert.ok(canvases[0] instanceof NativeCanvas);
  assert.equal(host.__WING_SAFE_INSETS__.right, 59);
  assert.equal(host.__WING_SAFE_INSETS__.left, 59);
  assert.equal(host.__WING_SAFE_INSETS__.top, 16);
  assert.equal(host.__WING_SAFE_INSETS__.bottom, 16);
  view.width = 800;
  view.height = 450;
  const box = view.getBoundingClientRect();
  assert.ok(
    box.width > 630 &&
      box.top >= 16 &&
      box.bottom <= 377 &&
      box.right <= 765 &&
      Math.abs(box.x + box.width / 2 - 426) < 0.01
  );
  assert.equal(canvases[1].width, 800);
  const gl = view.getContext('webgl2', { alpha: true });
  assert.equal(gl.canvas, view);
  assert.equal(gl, view.getContext('webgl2'));
  assert.equal(canvases[1].gl.canvas, canvases[1].surface);
  const image = { _img: {}, width: 2, height: 2 };
  gl.texImage2D(1, 2, 3, 4, 5, new host.ImageBitmap(image));
  assert.equal(uploads[0], image);
  const pen = host.document.createElement('canvas').getContext('2d');
  pen.drawImage(image, 0, 0);
  assert.equal(draws[0], image);
  host.requestAnimationFrame(() => {});
  frame(16);
  assert.equal(draws.at(-1), canvases[1]);
  return new Promise(resolve => host.queueMicrotask(resolve));
}

test('Douyin positions a portrait capsule below the status bar without adding the inset twice', () => {
  for (const top of [10, 69]) {
    const tt = {
      getSystemInfoSync: () => ({
        windowWidth: 393,
        windowHeight: 852,
        safeArea: { left: 0, top: 59, right: 393, bottom: 818 }
      }),
      getMenuButtonLayout: () => ({ left: 306, top, bottom: top + 32 }),
      createCanvas: () => ({
        getContext() {
          return this;
        }
      })
    };
    const host = { tt };
    vm.runInNewContext(generateEgret7WeappAdapterJs('douyin'), host);
    assert.equal(host.__WING_WEAPP_CAPSULE__.bottom, 101);
  }
});

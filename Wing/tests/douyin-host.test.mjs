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

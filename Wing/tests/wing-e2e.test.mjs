// SPDX-License-Identifier: Apache-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import { once } from 'node:events';
import os from 'node:os';
import path from 'node:path';
import { builtinEngineVersion } from '../server/engine-versions.mjs';
import { createWingServer, ROOT_DIR } from '../server/index.mjs';

// QR success fixtures bind a local test socket without requiring a physical LAN adapter.
const testLanHosts = () => ['127.0.0.1'];
// Early single-file Wing games, kept as fixtures of games the creator works on.
const FIXTURE_GAMES = path.join(ROOT_DIR, 'tests', 'fixtures', 'games');

// The running server reads the checkout version even when a fixture supplies a separate factory install.
// Keep the simulated feeds newer than each release, without changing the updater's version checks.
const currentVersion = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'package.json'), 'utf8')).version;
const [major, minor, patch] = currentVersion.split('.').map(Number);
const zipVersion = `${major}.${minor}.${patch + 1}`;
const npmVersion = `${major}.${minor + 1}.0`;

function copyDirRecursive(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, entry.name);
    const d = path.join(dest, entry.name);
    if (entry.isDirectory()) copyDirRecursive(s, d);
    else fs.copyFileSync(s, d);
  }
}

test('Workbench authority and isolated read-only stage and QR previews', async () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-boundary-'));
  const previousHome = process.env.EGRET_WING_HOME;
  process.env.EGRET_WING_HOME = path.join(tmpRoot, 'home');
  let app;
  try {
    const gamesRoot = path.join(tmpRoot, 'games');
    copyDirRecursive(path.join(FIXTURE_GAMES, 'catch-the-moon'), path.join(gamesRoot, 'catch-the-moon'));
    app = await createWingServer({ gamesRoot, port: 0, getLanHosts: testLanHosts });
    assert.equal(app.server.address().address, '127.0.0.1');
    const health = app.url + '/api/health';
    const local = await fetch(health, { headers: { Origin: app.url } });
    assert.equal(local.status, 200);
    assert.equal(local.headers.get('access-control-allow-origin'), null);
    const { previewOrigin, lanUrl } = await (await fetch(app.url + '/api/bootstrap')).json();
    assert.equal(lanUrl, null);
    assert.notEqual(previewOrigin, app.url);
    for (const headers of [{ Origin: previewOrigin }, { Origin: 'null' }, { 'Sec-Fetch-Site': 'same-site' }]) {
      assert.equal((await fetch(health, { headers })).status, 403);
    }
    const hostStatus = await new Promise((resolve, reject) => {
      http
        .get(health, { headers: { Host: 'unrelated.invalid' } }, response => {
          response.resume();
          resolve(response.statusCode);
        })
        .on('error', reject);
    });
    assert.equal(hostStatus, 403);
    const preflight = await fetch(health, { method: 'OPTIONS', headers: { Origin: previewOrigin } });
    assert.equal(preflight.status, 403);
    assert.equal(preflight.headers.get('access-control-allow-origin'), null);

    const { WebSocket } = await import('ws');
    const rejected = new WebSocket(app.url.replace(/^http/, 'ws') + '/ws', { origin: previewOrigin });
    await assert.rejects(once(rejected, 'open'), /403/);

    const { mobileUrl } = await (await fetch(app.url + '/api/mobile-qr?project=catch-the-moon')).json();
    const mobile = new URL(mobileUrl);
    const subscriber = new WebSocket(mobile.origin.replace(/^http/, 'ws') + '/ws?project=catch-the-moon', {
      origin: mobile.origin
    });
    await once(subscriber, 'open');
    const closed = once(subscriber, 'close');
    subscriber.send('{}');
    assert.equal((await closed)[0], 1008);
    assert.equal(mobile.pathname, '/play/catch-the-moon');
    assert.notEqual(mobile.origin, app.url);
    assert.notEqual(mobile.origin, previewOrigin);
    for (const origin of [previewOrigin, mobile.origin]) {
      for (const route of [
        '/play/catch-the-moon',
        '/stage.html?project=catch-the-moon',
        '/games-live/catch-the-moon/game.mjs',
        '/runtime/wing-sdk.mjs',
        '/vendor/egret/egret2d.mjs'
      ]) {
        const resource = await fetch(origin + route);
        assert.equal(resource.status, 200, route);
        assert.ok((await resource.arrayBuffer()).byteLength > 0, route);
      }
      const boot = await (await fetch(origin + '/games-live/catch-the-moon/boot.json')).json();
      assert.ok(Object.keys(boot.tuning).length);
      assert.equal((await fetch(origin + boot.slots['seal-hero'])).status, 200);
      for (const route of ['/', '/api/health', '/mcp', '/games-live/catch-the-moon/wing.project.json']) {
        assert.equal((await fetch(origin + route)).status, 404, route);
      }
      assert.equal((await fetch(origin + '/stage.html', { method: 'POST' })).status, 405);
    }
    copyDirRecursive(path.join(FIXTURE_GAMES, 'mist-ferry'), path.join(gamesRoot, 'mist-ferry'));
    assert.equal((await fetch(mobile.origin + '/games-live/mist-ferry/boot.json')).status, 404);
    const forkResponse = await fetch(app.url + '/api/projects/catch-the-moon/fork', { method: 'POST' });
    const { project: fork } = await forkResponse.json();
    await fetch(app.url + '/api/mobile-qr?project=' + encodeURIComponent(fork.id));
    const sourceDir = path.join(gamesRoot, 'catch-the-moon');
    const inherited = JSON.parse(fs.readFileSync(path.join(fork.diskPath, 'slots.json'), 'utf8')).slots[0].url;
    const sheetFile = path.join(fork.diskPath, 'assets', path.basename(inherited));
    const frameName = path.basename(JSON.parse(fs.readFileSync(sheetFile, 'utf8')).frames[0]);
    const forkFrame = '<svg xmlns="http://www.w3.org/2000/svg"><title>Fork frame</title></svg>';
    fs.writeFileSync(path.join(fork.diskPath, 'assets', frameName), forkFrame);
    fs.writeFileSync(
      path.join(fork.diskPath, 'layout.json'),
      JSON.stringify({
        props: [{ kind: 'custom-sprite', imageUrl: '/games-live/catch-the-moon/assets/' + frameName }]
      })
    );
    async function checkForkAssets() {
      for (const origin of [previewOrigin, mobile.origin]) {
        const base = '/games-live/' + fork.id + '/';
        const boot = await (await fetch(origin + base + 'boot.json')).json();
        assert.equal(boot.layout.props[0].imageUrl, base + 'assets/' + frameName);
        assert.equal(await (await fetch(origin + boot.layout.props[0].imageUrl)).text(), forkFrame);
        assert.ok(boot.slots['seal-hero'].startsWith(base + 'assets/'));
        const sheet = await (await fetch(origin + boot.slots['seal-hero'])).json();
        assert.ok(sheet.frames[0].startsWith(base + 'assets/'));
        assert.equal(await (await fetch(origin + sheet.frames[0])).text(), forkFrame);
      }
    }
    await checkForkAssets();
    fs.renameSync(sourceDir, path.join(tmpRoot, 'removed-source'));
    await checkForkAssets();
    assert.equal((await fetch(mobile.origin + '/games-live/catch-the-moon/game.mjs')).status, 404);
    const next = await fetch(app.url + '/api/mobile-qr?project=mist-ferry');
    assert.equal(next.status, 200);
    assert.equal((await fetch(mobile.origin + '/games-live/mist-ferry/boot.json')).status, 200);
    assert.equal((await fetch(mobile.origin + '/games-live/catch-the-moon/boot.json')).status, 404);
  } finally {
    await app?.close();
    if (previousHome === undefined) delete process.env.EGRET_WING_HOME;
    else process.env.EGRET_WING_HOME = previousHome;
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('Stage modules follow same-project imports outside src', async t => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-shared-module-'));
  t.after(() => fs.rmSync(tmpRoot, { recursive: true, force: true }));
  const home = path.join(tmpRoot, 'home');
  const previousHome = process.env.EGRET_WING_HOME;
  process.env.EGRET_WING_HOME = home;
  t.after(() => {
    if (previousHome === undefined) delete process.env.EGRET_WING_HOME;
    else process.env.EGRET_WING_HOME = previousHome;
  });
  const gamesRoot = path.join(tmpRoot, 'games');
  const dir = path.join(gamesRoot, 'example');
  for (const folder of [
    'src',
    'shared/math',
    'private',
    '.wing',
    'node_modules/pkg',
    'backups',
    'nested',
    'unrelated'
  ]) {
    fs.mkdirSync(path.join(dir, folder), { recursive: true });
  }
  fs.writeFileSync(path.join(dir, 'wing.project.json'), '{"id":"example"}');
  fs.writeFileSync(path.join(dir, 'game.mjs'), "import './src/main.ts';");
  fs.writeFileSync(path.join(dir, 'src/main.ts'), "export { score } from '../shared/score.ts';");
  fs.writeFileSync(path.join(dir, 'shared/score.ts'), "export { score } from './math/score.ts';");
  fs.writeFileSync(path.join(dir, 'shared/math/score.ts'), 'export const score: number = 42;');
  fs.writeFileSync(path.join(dir, 'nested/wing.project.json'), '{"id":"other"}');
  for (const relative of [
    'private/notes.js',
    '.wing/notes.js',
    'node_modules/pkg/notes.js',
    'backups/notes.js',
    'nested/notes.js',
    'unrelated/notes.js'
  ]) {
    fs.writeFileSync(path.join(dir, relative), 'export const note = 1;');
  }
  const outside = path.join(tmpRoot, 'outside');
  fs.mkdirSync(outside);
  fs.writeFileSync(path.join(outside, 'score.ts'), 'export const score = 1;');
  fs.symlinkSync(outside, path.join(dir, 'src/linked'), 'junction');
  const app = await createWingServer({ gamesRoot, homeDir: home, port: 0, getLanHosts: testLanHosts });
  try {
    const { previewOrigin } = await (await fetch(app.url + '/api/bootstrap')).json();
    const { mobileUrl } = await (await fetch(app.url + '/api/mobile-qr?project=example')).json();
    for (const origin of [previewOrigin, new URL(mobileUrl).origin]) {
      const base = origin + '/games-live/example/';
      for (const name of ['game.mjs', 'src/main.ts', 'shared/score.ts', 'shared/math/score.ts']) {
        const response = await fetch(base + name);
        assert.equal(response.status, 200, name);
        if (name === 'shared/math/score.ts') assert.match(await response.text(), /export const score = 42/);
      }
      for (const relative of [
        'src/linked/score.ts',
        'private/notes.js',
        '.wing/notes.js',
        'node_modules/pkg/notes.js',
        'backups/notes.js',
        'nested/notes.js',
        'unrelated/notes.js'
      ]) {
        assert.equal((await fetch(base + relative)).status, 404, relative);
      }
    }
  } finally {
    await app.close();
  }
});

test('Preview origins survive restart and retain their reservations during conflicts', async () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-origin-'));
  const previousHome = process.env.EGRET_WING_HOME;
  process.env.EGRET_WING_HOME = path.join(tmpRoot, 'home');
  const gamesRoot = path.join(tmpRoot, 'games');
  copyDirRecursive(path.join(FIXTURE_GAMES, 'catch-the-moon'), path.join(gamesRoot, 'catch-the-moon'));
  const start = () => createWingServer({ gamesRoot, port: 0, getLanHosts: testLanHosts });
  async function origins(app) {
    const { previewOrigin } = await (await fetch(app.url + '/api/bootstrap')).json();
    const qr = await fetch(app.url + '/api/mobile-qr?project=catch-the-moon');
    assert.equal(qr.status, 200);
    return [previewOrigin, new URL((await qr.json()).mobileUrl).origin];
  }
  let app;
  let other;
  let blocker;
  try {
    app = await start();
    const saved = await origins(app);
    await app.close();
    app = undefined;
    const secondRoot = path.join(tmpRoot, 'second-games');
    copyDirRecursive(gamesRoot, secondRoot);
    other = await createWingServer({ gamesRoot: secondRoot, port: 0, getLanHosts: testLanHosts });
    const independent = await origins(other);
    assert.ok(independent.every(origin => !saved.includes(origin)));

    for (const [role, origin] of saved.entries()) {
      const { hostname, port } = new URL(origin);
      blocker = http.createServer();
      await new Promise((resolve, reject) => blocker.once('error', reject).listen(Number(port), hostname, resolve));
      if (role === 0) {
        await assert.rejects(start(), error => error.message.includes(origin));
      } else {
        app = await start();
        const qr = await fetch(app.url + '/api/mobile-qr?project=catch-the-moon');
        assert.equal(qr.status, 409);
        assert.ok((await qr.json()).error.includes(origin));
      }
      await new Promise(resolve => blocker.close(resolve));
      blocker = undefined;
    }
    assert.deepEqual(await origins(app), saved);
    await app.close();
    app = await start();
    assert.deepEqual(await origins(app), saved);
  } finally {
    if (blocker) await new Promise(resolve => blocker.close(resolve));
    await app?.close();
    await other?.close();
    if (previousHome === undefined) delete process.env.EGRET_WING_HOME;
    else process.env.EGRET_WING_HOME = previousHome;
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('Desktop and phone games restore SDK saves after restarting Wing', {
  skip: !process.env.WING_TEST_BROWSER_EXE && 'Set WING_TEST_BROWSER_EXE to run Chromium'
}, async () => {
  const { chromium } = await import('playwright-core');
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-save-restart-'));
  const previousHome = process.env.EGRET_WING_HOME;
  process.env.EGRET_WING_HOME = path.join(tmpRoot, 'home');
  const gamesRoot = path.join(tmpRoot, 'games');
  copyDirRecursive(path.join(FIXTURE_GAMES, 'catch-the-moon'), path.join(gamesRoot, 'catch-the-moon'));
  let app;
  let browser;
  try {
    browser = await chromium.launch({ executablePath: process.env.WING_TEST_BROWSER_EXE, headless: true });
    const desktop = await browser.newPage();
    const phone = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    let savedOrigins;
    for (const firstRun of [true, false]) {
      app = await createWingServer({ gamesRoot, port: 0, getLanHosts: testLanHosts });
      const { mobileUrl } = await (await fetch(app.url + '/api/mobile-qr?project=catch-the-moon')).json();
      await desktop.goto(app.url);
      await desktop.getByTestId('project-select').selectOption('catch-the-moon');
      await phone.goto(mobileUrl);
      const origins = [];
      for (const [page, frame, value] of [
        [desktop, '[data-testid="main-stage-iframe"]', 21],
        [phone, '#stage-frame', 42]
      ]) {
        const canvas = page.frameLocator(frame).locator('canvas').first();
        await canvas.waitFor({ state: 'visible' });
        // The first canvas can be visible before the asynchronous SDK setup
        // installs its save controller. Wait in the game frame on both visits.
        const game = await (await page.locator(frame).elementHandle()).contentFrame();
        await game.waitForFunction(() => typeof window.__wingController?.wing?.save?.get === 'function');
        const result = await canvas.evaluate(
          (_, { firstRun, value }) => {
            const save = window.__wingController.wing.save;
            if (firstRun) save.set('checkpoint', value);
            return { origin: location.origin, checkpoint: save.get('checkpoint') };
          },
          { firstRun, value }
        );
        assert.equal(result.checkpoint, value);
        origins.push(result.origin);
        await page.goto('about:blank');
      }
      if (firstRun) savedOrigins = origins;
      else assert.deepEqual(origins, savedOrigins);
      await app.close();
      app = undefined;
    }
  } finally {
    await browser?.close();
    await app?.close();
    if (previousHome === undefined) delete process.env.EGRET_WING_HOME;
    else process.env.EGRET_WING_HOME = previousHome;
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('Main and comparison frames run games on the read-only origin', {
  skip: !process.env.WING_TEST_BROWSER_EXE && 'Set WING_TEST_BROWSER_EXE to run the built workbench in Chromium'
}, async () => {
  const { chromium } = await import('playwright-core');
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-browser-boundary-'));
  const previousHome = process.env.EGRET_WING_HOME;
  process.env.EGRET_WING_HOME = path.join(tmpRoot, 'home');
  let app;
  let browser;
  try {
    const gamesRoot = path.join(tmpRoot, 'games');
    copyDirRecursive(path.join(FIXTURE_GAMES, 'catch-the-moon'), path.join(gamesRoot, 'catch-the-moon'));
    fs.mkdirSync(process.env.EGRET_WING_HOME, { recursive: true });
    fs.writeFileSync(
      path.join(process.env.EGRET_WING_HOME, 'providers.local.json'),
      JSON.stringify({ preferredBrain: 'builtin-synth' })
    );
    app = await createWingServer({ gamesRoot, port: 0 });
    const { previewOrigin } = await (await fetch(app.url + '/api/bootstrap')).json();
    assert.notEqual(previewOrigin, app.url);
    browser = await chromium.launch({ executablePath: process.env.WING_TEST_BROWSER_EXE, headless: true });
    const page = await browser.newPage();
    const seen = [];
    page.on('request', request => {
      const url = new URL(request.url());
      if (url.pathname === '/stage.html' && url.searchParams.has('rev')) seen.push(url.searchParams.get('rev'));
    });
    await page.goto(app.url);
    await page.getByTestId('project-select').selectOption('catch-the-moon');
    await page.getByTestId('mode-pro').click();
    const compare = page.getByRole('button', { name: /双版对比/ });
    await compare.waitFor();
    assert.ok(await compare.isDisabled());
    assert.match(await compare.getAttribute('title'), /历史版本/);
    assert.equal(await page.getByTitle('历史对照版本舞台').count(), 0);
    assert.deepEqual(seen, []);
    assert.equal((await fetch(previewOrigin + '/stage.html?project=catch-the-moon&rev=1')).status, 409);

    // A real first edit records the existing revision, which need not start at one.
    const change = (action, body) =>
      fetch(app.url + '/api/projects/catch-the-moon/' + action, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      });
    const edit = await change('iterate', { prompt: '把接球判定调宽一些' });
    assert.equal(edit.status, 200);
    assert.equal((await edit.json()).project.revision, 3);
    await compare.click();
    for (const title of ['Egret 7 主舞台', '历史对照版本舞台']) {
      const frame = page.frameLocator(`iframe[title="${title}"]`);
      await frame.locator('canvas').first().waitFor({ state: 'visible' });
      const state = await frame.locator('body').evaluate(async (_, workbench) => {
        const health = await fetch('/api/health');
        const canReadWorkbench = await fetch(workbench + '/api/health').then(
          r => r.ok,
          () => false
        );
        return { origin: location.origin, previewStatus: health.status, canReadWorkbench };
      }, app.url);
      assert.deepEqual(state, { origin: previewOrigin, previewStatus: 404, canReadWorkbench: false });
    }
    assert.deepEqual(seen, ['2']);
    // An edit from another client must reach the already-running stage through the editor socket.
    const updated = page.waitForRequest(request =>
      request.url().startsWith(previewOrigin + '/games-live/catch-the-moon/assets/seal-hero-upload-')
    );
    const upload = await fetch(app.url + '/api/projects/catch-the-moon/slots/seal-hero/upload', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        dataUrl:
          'data:image/svg+xml;base64,' +
          Buffer.from(
            '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16"><rect width="16" height="16"/></svg>'
          ).toString('base64')
      })
    });
    assert.equal(upload.status, 200);
    await updated;
    await page.getByTestId('btn-pause-resume').click();
    await page
      .frameLocator('[data-testid="main-stage-iframe"]')
      .locator('#inspect-layer.active')
      .waitFor({ state: 'attached' });

    // Editing the older version must not silently replace an existing comparison.
    await page.close();
    const history = () =>
      JSON.parse(fs.readFileSync(path.join(gamesRoot, 'catch-the-moon', '.wing/revisions.json'), 'utf8')).revisions;
    const kept = history();
    assert.deepEqual(
      kept.map(row => row.revision),
      [2, 3]
    );
    assert.equal((await change('rollback', { revision: 2 })).status, 200);
    const branch = await change('iterate', { prompt: '把接球判定收紧一些' });
    assert.equal((await branch.json()).project.revision, 4);
    assert.deepEqual(history().slice(0, 2), kept);
  } finally {
    await browser?.close();
    await app?.close();
    if (previousHome === undefined) delete process.env.EGRET_WING_HOME;
    else process.env.EGRET_WING_HOME = previousHome;
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('Egret Wing end-to-end server, zero-template-wall synthesis, pin guard, memory, MCP and exporter', async () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'egret-wing-test-'));
  const tmpGames = path.join(tmpRoot, 'games');
  const tmpHome = path.join(tmpRoot, 'home');
  process.env.EGRET_WING_HOME = tmpHome;
  // These games come from the offline engine; an agent installed on the test machine must not write them.
  fs.mkdirSync(tmpHome, { recursive: true });
  fs.writeFileSync(path.join(tmpHome, 'providers.local.json'), JSON.stringify({ preferredBrain: 'builtin-synth' }));
  copyDirRecursive(path.join(ROOT_DIR, 'games'), tmpGames);
  copyDirRecursive(FIXTURE_GAMES, tmpGames);

  const app = await createWingServer({ gamesRoot: tmpGames, port: 0, host: '127.0.0.1', getLanHosts: testLanHosts });
  try {
    // 1. Bootstrap returns the official templates and the games beside them + taste profile + MCP endpoint
    const bootRes = await fetch(`${app.url}/api/bootstrap`);
    assert.equal(bootRes.status, 200);
    const boot = await bootRes.json();
    assert.equal(boot.engineVersion, builtinEngineVersion());
    assert.ok(boot.projects.length >= 4);
    const moonProj = boot.projects.find(p => p.id === 'catch-the-moon');
    assert.ok(moonProj);
    assert.ok(boot.mcpEndpoint.endsWith('/mcp'));

    // 2. Pin Guard: pin catchWindowPx = 68, then iterate asking to make it harder/smaller -> verify pinned value is protected!
    const pinRes = await fetch(`${app.url}/api/projects/catch-the-moon/pins`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'pin', key: 'catchWindowPx', label: '鼻尖接球判定半径', value: 68 })
    });
    assert.equal(pinRes.status, 200);

    // Also update tuning to 68 first
    await fetch(`${app.url}/api/projects/catch-the-moon/tuning`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ values: { catchWindowPx: 68 }, authorDirect: true })
    });

    const iterRes = await fetch(`${app.url}/api/projects/catch-the-moon/iterate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        prompt: '把判定变难收紧一点，并且记住：以后所有游戏都不要开场长篇弹窗教程！'
      })
    });
    assert.equal(iterRes.status, 200);
    const iter = await iterRes.json();
    assert.equal(iter.project.revision, (moonProj.revision || 1) + 1);
    assert.ok(iter.protectedKeys.includes('catchWindowPx'), 'Pinned catchWindowPx must be mathematically protected');
    const guardedParam = iter.tuning.parameters.find(p => p.key === 'catchWindowPx');
    assert.equal(guardedParam.value, 68);
    assert.ok(iter.learnedTraits.length >= 1, 'Should automatically learn creator preference from prompt');

    // 3. Zero-Template-Wall Spark Creation (2D + reference image AND 3D!)
    const fakePng =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    const spark2dRes = await fetch(`${app.url}/api/projects/spark-create`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        brief: '做一款深海荧光潜艇寻宝游戏，按空格释放声呐脉冲照亮金珠并震退赤焰乌贼',
        attachments: [{ name: 'sub-sketch.png', mimeType: 'image/png', dataUrl: fakePng }]
      })
    });
    assert.equal(spark2dRes.status, 200);
    const spark2d = await spark2dRes.json();
    assert.equal(spark2d.project.mode, '2d');
    assert.ok(spark2d.bundle.code.includes('wingPlay'));
    assert.ok(
      spark2d.bundle.code.includes('wing.juice.draftCards'),
      'Must synthesize mid-run 3-choice roguelite build'
    );
    assert.ok(spark2d.bundle.code.includes('wing.juice.rankFromScore'), 'Must synthesize S/A/B rank endgame');
    // A picture the creator gave says what the game is to look like. It is kept beside the game, not put into it.
    const sparkDir = path.join(tmpGames, spark2d.project.id);
    assert.ok(fs.existsSync(path.join(sparkDir, 'design', 'reference-1.png')));
    assert.ok(!spark2d.bundle.slots.some(slot => /reference-1|ref-1/.test(slot.url || '')));
    assert.deepEqual(
      fs.readdirSync(path.join(sparkDir, 'assets')).filter(name => name.endsWith('.png')),
      []
    );

    // One they want in the game as it is stands as its main character. A video is refused, and they are told.
    const attach = attachments =>
      fetch(`${app.url}/api/projects/spark-create`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ brief: '赛博弹球打砖块破阵，接球重扣引爆炸药砖', attachments })
      });
    const own = await (
      await attach([{ name: 'my-cat.png', mimeType: 'image/png', dataUrl: fakePng, use: 'asset' }])
    ).json();
    assert.ok(own.bundle.slots.some(slot => slot.url?.endsWith('/assets/asset-1.png')));
    const video = await attach([{ name: '试玩.mp4', mimeType: 'video/mp4', dataUrl: 'data:video/mp4;base64,AA==' }]);
    assert.equal(video.status, 400);
    const refusal = await video.json();
    assert.equal(refusal.code, 'ATTACHMENT_UNSUPPORTED');
    assert.match(refusal.error, /试玩\.mp4/);

    // Verify all remaining distinct genre DNA archetypes (Ricochet, Rhythm, Survivor, Stealth, 3D Boss)!
    const genreBriefs = [
      '赛博弹球打砖块破阵，接球重扣引爆炸药砖',
      '太虚剑仙三轨节奏音游，识破半空假动作节拍',
      '竖屏单手星际幸存者割草，自动开火吸晶升级',
      '古堡夜影潜行盗宝，躲避探照灯视线投掷声波诱饵',
      '做一个 3D 赛博霓虹悬浮滑板世界，穿梭冲刺点亮能量信标'
    ];
    for (const gb of genreBriefs) {
      const gRes = await fetch(`${app.url}/api/projects/spark-create`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ brief: gb })
      });
      assert.equal(gRes.status, 200);
      const gJson = await gRes.json();
      assert.ok(gJson.bundle.code.includes('wing.juice.draftCards'), `Genre "${gb}" must include 3-choice perk draft`);
      assert.ok(gJson.bundle.code.includes('rankFromScore'), `Genre "${gb}" must include endgame rank evaluation`);
    }

    // Verify universal Roguelite 3-Choice Perk Injector on an existing classic game (`mist-ferry`)
    const injectPerkRes = await fetch(`${app.url}/api/projects/mist-ferry/iterate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt: '在局中突破时弹出三选一肉鸽战技觉醒卡牌，并注入街机暴击飘字打击感' })
    });
    assert.equal(injectPerkRes.status, 200);
    const injectPerk = await injectPerkRes.json();
    assert.ok(
      injectPerk.bundle.code.includes('draftCards'),
      'Surgical editor must inject draftCards into existing game'
    );
    assert.ok(injectPerk.bundle.code.includes('wing.juice.popup'), 'Surgical editor must inject arcade popups');

    // 4. Built-in Streamable HTTP MCP Server (`POST /mcp`)
    const mcpInit = await (
      await fetch(`${app.url}/mcp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26' } })
      })
    ).json();
    assert.equal(mcpInit.result.serverInfo.name, 'egret-wing-mcp');

    const mcpTools = await (
      await fetch(`${app.url}/mcp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' })
      })
    ).json();
    assert.ok(mcpTools.result.tools.length >= 6);

    const mcpGuide = await (
      await fetch(`${app.url}/mcp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 3,
          method: 'tools/call',
          params: { name: 'wing_search_egret_guide', arguments: { query: 'save data in a private window' } }
        })
      })
    ).json();
    // The guide's search answers with its cards, as `egret guide` ranks them.
    assert.match(mcpGuide.result.content[0].text, /^=== save-data · /);

    // 5. Slot Asset Generation (2D SVG + 44.1kHz WAV Audio SFX + Dynamic Slot Add) & Exporters
    const genRes = await fetch(`${app.url}/api/projects/catch-the-moon/slots/seal-hero/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt: 'Circus baby seal' })
    });
    assert.equal(genRes.status, 200);
    const genData = await genRes.json();
    assert.ok(genData.url?.endsWith('.svg'));

    const sfxRes = await fetch(`${app.url}/api/projects/catch-the-moon/slots/sfx-coin/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt: 'Starlight harp chime' })
    });
    assert.equal(sfxRes.status, 200);
    const sfxData = await sfxRes.json();
    assert.ok(sfxData.url?.endsWith('.wav'), 'Should synthesize 44.1kHz WAV game SFX out of the box');
    const wavBytes = Buffer.from(await (await fetch(`${app.url}${sfxData.url}`)).arrayBuffer());
    assert.equal(wavBytes.subarray(0, 4).toString('ascii'), 'RIFF');

    const addSlotRes = await fetch(`${app.url}/api/projects/catch-the-moon/slots`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ label: '马戏团欢快圆舞曲 BGM', kind: 'audio_bgm', prompt: 'Whimsical circus waltz loop' })
    });
    assert.equal(addSlotRes.status, 200);
    const addedSlot = await addSlotRes.json();
    assert.equal(addedSlot.slot.kind, 'audio_bgm');

    // 6. Expanded 13-Provider BYOK Catalog, Full Model Switching, Custom Endpoint ID & Live Ping
    assert.equal(boot.byokStatus.catalog.length, 13);
    const providerIds = boot.byokStatus.catalog.map(c => c.id);
    for (const expectedId of [
      'gemini',
      'claude',
      'openai',
      'deepseek',
      'qwen',
      'doubao',
      'fal',
      'tripo',
      'hunyuan3d',
      'meshy',
      'rodin',
      'elevenlabs',
      'minimax'
    ]) {
      assert.ok(providerIds.includes(expectedId), `Catalog must include ${expectedId}`);
    }

    // Spin up a local mock OpenAI-compatible server to test Single-Primary Omni Mode (1 DeepSeek key -> SVG + GLB + WAV)!
    const httpMod = await import('node:http');
    const mockGateway = httpMod.createServer((req, res) => {
      const chunks = [];
      req.on('data', c => chunks.push(c));
      req.on('end', () => {
        const bodyStr = Buffer.concat(chunks).toString('utf8');
        let reply = 'pong';
        if (bodyStr.includes('vector artist')) {
          reply =
            '<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256"><circle cx="128" cy="128" r="90" fill="#38bdf8"/></svg>';
        } else if (bodyStr.includes('3D game asset')) {
          reply =
            '```json\n{"parts":[{"name":"body","shape":"cone","pos":[0,0.7,0],"scale":[0.6,1.4,0.6],"color":"#38bdf8","emissive":0.1},{"name":"head","shape":"sphere","pos":[0,1.5,0],"scale":[0.35,0.35,0.35],"color":"#fde047","emissive":0.6}]}\n```';
        } else if (bodyStr.includes('audio synthesizer')) {
          reply =
            '```json\n{"durationSec":1.0,"layers":[{"wave":"triangle","startSec":0,"durationSec":0.5,"freqFrom":523,"freqTo":880,"gain":0.5,"vibratoHz":5}]}\n```';
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ id: 'mock-1', choices: [{ message: { content: reply } }] }));
      });
    });
    await new Promise(r => mockGateway.listen(0, '127.0.0.1', r));
    const mockPort = mockGateway.address().port;

    try {
      const saveByokRes = await fetch(`${app.url}/api/byok`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          byokMode: 'single-primary',
          preferredBrain: 'deepseek',
          preferredImageProvider: 'auto',
          preferred3dProvider: 'auto',
          preferredAudioProvider: 'auto',
          providers: {
            deepseek: {
              apiKey: 'sk-deepseek-demo-key-9988',
              baseUrl: `http://127.0.0.1:${mockPort}/v1`,
              textModel: 'deepseek-v4-pro'
            },
            doubao: {
              textModel: 'ep-20261203-custom-ark'
            },
            gemini: {
              textModel: 'gemini-3.1-pro-preview',
              imageModel: 'gemini-3-pro-image'
            }
          }
        })
      });
      assert.equal(saveByokRes.status, 200);
      const savedByok = (await saveByokRes.json()).byokStatus;
      assert.equal(savedByok.byokMode, 'single-primary');
      assert.equal(savedByok.preferredBrain, 'deepseek');
      assert.equal(savedByok.providers.deepseek.configured, true);
      assert.ok(savedByok.providers.deepseek.maskedKey.includes('••••'));
      assert.equal(savedByok.providers.deepseek.textModel, 'deepseek-v4-pro');
      assert.equal(savedByok.providers.doubao.textModel, 'ep-20261203-custom-ark');
      assert.equal(savedByok.providers.gemini.textModel, 'gemini-3.1-pro-preview');
      assert.equal(savedByok.omniPlan.activeBrainId, 'deepseek');

      const pingRes = await (
        await fetch(`${app.url}/api/byok/ping`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ providerId: 'deepseek' })
        })
      ).json();
      assert.equal(pingRes.ok, true);
      assert.equal(pingRes.modelTested, 'deepseek-v4-pro');

      // Prove 1 Single Primary Model (`deepseek` ONLY!) handles 2D SVG + 3D GLB + Audio WAV!
      const omni2d = await (
        await fetch(`${app.url}/api/projects/catch-the-moon/slots/seal-hero/generate`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ prompt: 'Circus seal hero' })
        })
      ).json();
      assert.ok(omni2d.provider.includes('DeepSeek'), 'Single primary model must compensate 2D sprite');
      assert.ok(omni2d.url.endsWith('.svg'));

      const omni3d = await (
        await fetch(`${app.url}/api/projects/snow-shrine-3d/slots/lantern-bearer-3d/generate`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ prompt: 'Winter lantern traveler' })
        })
      ).json();
      assert.ok(omni3d.provider.includes('DeepSeek'), 'Single primary model must compensate 3D mesh');
      assert.ok(omni3d.glbUrl?.endsWith('.glb'), 'Must compile standard binary .glb file');
      const glbBytes = Buffer.from(await (await fetch(`${app.url}${omni3d.glbUrl}`)).arrayBuffer());
      assert.equal(glbBytes.subarray(0, 4).toString('ascii'), 'glTF', 'Must have valid glTF 2.0 binary magic header');

      const omniAudio = await (
        await fetch(`${app.url}/api/projects/catch-the-moon/slots/sfx-coin/generate`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ prompt: 'Magical starlight chime' })
        })
      ).json();
      assert.ok(omniAudio.provider.includes('DeepSeek'), 'Single primary model must compensate audio SFX');
      assert.ok(omniAudio.url.endsWith('.wav'));
    } finally {
      await new Promise(r => mockGateway.close(r));
    }

    // Reset brain preference after mock gateway closes so subsequent local tests run deterministically
    await fetch(`${app.url}/api/byok`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ preferredBrain: 'builtin-synth', providers: { deepseek: { clearKey: true } } })
    });

    // 7. Milestone A: 4-State Animated Sprite Sheet (`.sheet.json` + 4 pose frames + strip preview)
    const animRes = await fetch(`${app.url}/api/projects/catch-the-moon/slots/seal-hero/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt: 'Circus baby seal acrobat', animate: true })
    });
    assert.equal(animRes.status, 200);
    const animData = await animRes.json();
    assert.equal(animData.animated, true, 'Must mark slot as 4-state animated');
    assert.ok(animData.url.endsWith('.sheet.json'), 'Animated slot URL must point to .sheet.json manifest');
    assert.ok(animData.previewUrl?.endsWith('-strip.svg'), 'Must generate 4-pose contact strip preview');
    const sheetDoc = await (await fetch(`${app.url}${animData.url}`)).json();
    assert.equal(sheetDoc.frames.length, 4, 'Sprite sheet manifest must contain 4 pose frames');
    for (const frameUrl of sheetDoc.frames) {
      const fRes = await fetch(`${app.url}${frameUrl}`);
      assert.equal(fRes.status, 200);
      const fSvg = await fRes.text();
      assert.ok(fSvg.includes('<svg'), `Pose frame ${frameUrl} must be valid SVG`);
    }

    // 8. Milestone B & C: WebSocket Streaming Progress + 0ms Mobile Cross-Screen Sync + Mobile QR Companion
    const { WebSocket } = await import('ws');
    const wsBase = app.url.replace(/^http/, 'ws') + '/ws';
    const qrRes = await fetch(`${app.url}/api/mobile-qr?project=catch-the-moon`);
    assert.equal(qrRes.status, 200);
    const qrJson = await qrRes.json();
    const phoneOrigin = new URL(qrJson.mobileUrl).origin;
    const pcWs = new WebSocket(wsBase, { origin: app.url });
    const phoneWs = new WebSocket(phoneOrigin.replace(/^http/, 'ws') + '/ws?project=catch-the-moon', {
      origin: phoneOrigin
    });
    const phoneEvents = [];
    const progressEvents = [];
    phoneWs.on('message', raw => phoneEvents.push(JSON.parse(raw)));
    pcWs.on('message', raw => {
      const event = JSON.parse(raw);
      if (event.event === 'agent-progress') progressEvents.push(event);
    });
    await Promise.all([
      new Promise((resolve, reject) => {
        pcWs.once('open', resolve);
        pcWs.once('error', reject);
      }),
      new Promise((resolve, reject) => {
        phoneWs.once('open', resolve);
        phoneWs.once('error', reject);
      })
    ]);

    try {
      // Verify QR endpoint & Mobile Play Companion HTML

      assert.ok(qrJson.qrSvg.includes('<svg'), 'Must return pure zero-dependency QR SVG');
      assert.ok(qrJson.mobileUrl.includes('/play/catch-the-moon'));
      const connections = await (await fetch(`${app.url}/api/mobile-qr?project=catch-the-moon`)).json();
      assert.ok(connections.connectedClients >= 2);

      const playPageRes = await fetch(qrJson.mobileUrl);
      assert.equal(playPageRes.status, 200);
      const playHtml = await playPageRes.text();
      assert.ok(
        playHtml.includes('tuning-live') && playHtml.includes('战技'),
        'Mobile companion HTML must include live WS tuning + thumb action FAB'
      );

      // The phone receives live changes only for the shared project.
      pcWs.send(JSON.stringify({ event: 'tuning-live', projectId: 'catch-the-moon', patch: { sealSpeed: 645 } }));
      pcWs.send(JSON.stringify({ event: 'active-project-sync', projectId: 'mist-ferry' }));
      await new Promise(r => setTimeout(r, 90));
      assert.ok(
        phoneEvents.some(
          e => e.event === 'tuning-live' && e.projectId === 'catch-the-moon' && e.patch?.sealSpeed === 645
        ),
        'Phone companion must receive 0ms tuning-live patch over WebSocket'
      );
      assert.ok(
        !phoneEvents.some(e => e.projectId === 'mist-ferry'),
        'An editor tab switch must not share a different project'
      );

      // Verify Silent Auto-Heal + Streaming Progress + Hard @pinned Lock Preservation!
      const moonCodePath = path.join(tmpGames, 'catch-the-moon', 'game.mjs');
      const originalMoonCode = fs.readFileSync(moonCodePath, 'utf8');
      const brokenCode =
        originalMoonCode +
        '\n// Injected defect\nfunction _badPatch(g) { ghostDriftOffset = 42; g.beginFill("#ff3366"); g.closePath(); }\n';
      fs.writeFileSync(moonCodePath, brokenCode, 'utf8');

      const healRes = await fetch(`${app.url}/api/projects/catch-the-moon/auto-heal`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ errorMessage: 'ReferenceError: ghostDriftOffset is not defined' })
      });
      assert.equal(healRes.status, 200);
      const healed = await healRes.json();
      assert.equal(healed.healed, true);
      assert.ok(
        healed.bundle.code.includes('0xff3366'),
        'Auto-heal must deterministically convert CSS hex string to numeric 0xRRGGBB'
      );
      assert.ok(!healed.bundle.code.includes('.closePath()'), 'Auto-heal must strip Canvas2D .closePath()');
      assert.ok(
        healed.bundle.code.includes('let ghostDriftOffset = 0;'),
        'Auto-heal must hoist missing variable declaration'
      );
      const pinnedAfterHeal = healed.bundle.tuning.parameters.find(p => p.key === 'catchWindowPx');
      assert.equal(pinnedAfterHeal.value, 68, 'Auto-heal MUST strictly preserve @pinned catchWindowPx = 68');
      assert.ok(progressEvents.length >= 1, 'The workbench receives agent progress');
      assert.ok(!phoneEvents.some(e => e.event === 'agent-progress'), 'The phone receives only gameplay updates');
    } finally {
      pcWs.close();
      phoneWs.close();
    }

    // 9. Milestone D: One-Click Egret 5.x Legacy Project Import & AI Remaster (`star-wing` + `gold-claw`)
    const migStarRes = await fetch(`${app.url}/api/projects/import-egret5`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ demoPreset: 'star-wing' })
    });
    assert.equal(migStarRes.status, 200);
    const migStar = await migStarRes.json();
    assert.equal(migStar.project.migratedFrom, '5.2.33');
    assert.ok(migStar.scanSummary.tsFileCount >= 1);
    assert.ok(migStar.scanSummary.copiedAssetCount >= 1);
    assert.ok(migStar.bundle.slots[0].url?.includes('/assets/'), 'Must copy and mount legacy Egret 5 sprite asset');
    const legacySpriteRes = await fetch(`${app.url}${migStar.bundle.slots[0].url}`);
    assert.equal(legacySpriteRes.status, 200);
    assert.ok(migStar.bundle.code.includes('wingPlay') && migStar.bundle.code.includes('draftCards'));
    assert.ok(migStar.bundle.bible.includes('5.2.33'), 'Living bible must store Egret 5 -> 7 migration audit report');

    const migClawRes = await fetch(`${app.url}/api/projects/import-egret5`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ demoPreset: 'gold-claw' })
    });
    assert.equal(migClawRes.status, 200);
    const migClaw = await migClawRes.json();
    assert.ok(migClaw.scanSummary.exmlFileCount >= 1, 'Gold-claw EUI fixture must scan .exml skins');

    // 10. Commercial Multi-Scene Project (`starforge-saga`, an early Wing game kept as a fixture), Data Tables (`tables.json`), Direct Canvas Layout (`layout.json`), and WeChat Mini-Game Subpackage Export!
    const sagaBundle = await (await fetch(`${app.url}/api/projects/starforge-saga`)).json();
    assert.ok(sagaBundle.code.includes('wing.scenes.register'), 'Starforge Saga must register multi-scene router');
    assert.ok(Array.isArray(sagaBundle.tables?.monsters?.rows), 'Starforge Saga must expose monsters data table');
    assert.ok(Array.isArray(sagaBundle.tables?.upgrades?.rows), 'Starforge Saga must expose upgrades data table');

    // Edit monster HP in `tables.json` and verify persistence in `/boot`
    const nextTables = JSON.parse(JSON.stringify(sagaBundle.tables));
    nextTables.monsters.rows[0].hp = 48;
    const saveTableRes = await fetch(`${app.url}/api/projects/starforge-saga/tables`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tables: nextTables })
    });
    assert.equal(saveTableRes.status, 200);

    // Save direct-canvas placed prop & dragged hero override in `layout.json`
    const saveLayoutRes = await fetch(`${app.url}/api/projects/starforge-saga/layout`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        layout: {
          overrides: { 'forge-hero': { x: 520, y: 180 } },
          props: [{ id: 'prop_bumper_test', kind: 'bumper', x: 340, y: 310, sceneId: 'battle' }]
        }
      })
    });
    assert.equal(saveLayoutRes.status, 200);

    const sagaBoot = await (await fetch(`${app.url}/api/projects/starforge-saga/boot`)).json();
    assert.equal(sagaBoot.tables.monsters.rows[0].hp, 48, 'Boot endpoint must serve updated tables.json');
    assert.equal(sagaBoot.layout.props.length, 1, 'Boot endpoint must serve persisted layout.json props');
    assert.equal(sagaBoot.layout.overrides['forge-hero'].x, 520);

    // Verify WeChat / Douyin Mini-Game Subpackage Export (`wechat-minigame.zip`)
    const { unzipSync, strFromU8 } = await import('fflate');
    const wxRes = await fetch(`${app.url}/api/projects/starforge-saga/export/wechat-minigame.zip`);
    assert.equal(wxRes.status, 200);
    const wxZip = unzipSync(new Uint8Array(await wxRes.arrayBuffer()));
    assert.ok(wxZip['project.config.json'], 'WeChat bundle must include project.config.json');
    assert.ok(wxZip['game.json'], 'WeChat bundle must include game.json');
    assert.ok(wxZip['weapp-commercial-bridge.js'], 'WeChat bundle must include commercial ad & storage bridge');
    const wxGameJson = JSON.parse(strFromU8(wxZip['game.json']));
    assert.equal(wxGameJson.subpackages[0].name, 'assets_subpkg', 'Must configure subpackages for <4MB main pkg');
    const wxBridgeCode = strFromU8(wxZip['weapp-commercial-bridge.js']);
    assert.ok(wxBridgeCode.includes('createRewardedVideoAd'), 'Must bridge rewarded video ads to wx/tt API');

    const htmlRes = await fetch(`${app.url}/api/projects/starforge-saga/export/playable.html`);
    assert.equal(htmlRes.status, 200);
    const htmlBody = await htmlRes.text();
    assert.ok(htmlBody.includes('triggerPlayableCta'));
    assert.ok(htmlBody.includes('prop_bumper_test'), 'Standalone playable HTML must inline persisted level layout');
    assert.ok(Buffer.byteLength(htmlBody, 'utf8') < 3 * 1024 * 1024, 'Single-file playable ad HTML must fit <3MB');

    // 11. Local CLI Auto-Detect Catalog, Explicit CLI Selection (`preferredCli`), Custom Path & CLI Version Ping!
    assert.ok(Array.isArray(boot.byokStatus.cliCatalog) && boot.byokStatus.cliCatalog.length >= 6);
    const codexCatalogItem = boot.byokStatus.cliCatalog.find(c => c.id === 'codex');
    assert.equal(codexCatalogItem.npmPackage, '@openai/codex');

    const saveCliRes = await (
      await fetch(`${app.url}/api/byok`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          preferredBrain: 'local-cli',
          preferredCli: 'codex',
          customCliPaths: { codex: process.execPath }
        })
      })
    ).json();
    assert.equal(saveCliRes.byokStatus.preferredBrain, 'local-cli');
    assert.equal(saveCliRes.byokStatus.preferredCli, 'codex');
    assert.equal(saveCliRes.byokStatus.cliCatalog.find(c => c.id === 'codex').ready, true);

    const cliPingRes = await (
      await fetch(`${app.url}/api/byok/ping-cli`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cliId: 'codex' })
      })
    ).json();
    assert.equal(cliPingRes.ok, true, 'Pointing CLI to valid executable must pass version ping');

    const zipRes = await fetch(`${app.url}/api/projects/catch-the-moon/export/source.zip`);
    assert.equal(zipRes.status, 200);
    const zipBytes = Buffer.from(await zipRes.arrayBuffer());
    assert.ok(zipBytes.length > 50_000);

    // 12. Official Egret 7 Visual Identity v1.0 ("墨羽智能 · 白鹭引擎 7") Assets & Tokens
    for (const brandPath of [
      '/favicon.ico',
      '/brand/svg/egret7-favicon.svg',
      '/brand/svg/egret7-compact-mark-reverse.svg',
      '/brand/svg/egret7-compact-mark.svg',
      '/brand/svg/egret7-horizontal-zh-reverse.svg',
      '/brand/svg/egret7-mark-reverse.svg',
      '/brand/brand-tokens.css',
      '/brand/brand-guide.html'
    ]) {
      const bRes = await fetch(`${app.url}${brandPath}`);
      assert.equal(bRes.status, 200, `Brand asset ${brandPath} must be served cleanly`);
    }

    // Reset preferredBrain back to fast deterministic builtin-synth after Section 11's CLI test
    await fetch(`${app.url}/api/byok`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ preferredBrain: 'builtin-synth', preferredCli: 'auto' })
    });

    // 13. P0-1: Project Hub, Custom User Workspace Root, Isolated Fork, Rename, External Disk Folder & Snapshot Backup
    const customWsDir = path.join(tmpRoot, 'my-custom-games-drive');
    const wsCfgRes = await (
      await fetch(`${app.url}/api/workspace/config`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userWorkspaceRoot: customWsDir })
      })
    ).json();
    assert.equal(wsCfgRes.userWorkspaceRoot, path.resolve(customWsDir));

    const forkRes = await (
      await fetch(`${app.url}/api/projects/starforge-saga/fork`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: '星穹铁匠铺 · 独立商业分支' })
      })
    ).json();
    const forkedId = forkRes.project.id;
    assert.ok(forkedId.startsWith('starforge-saga-'), 'Forked ID must derive cleanly from its source');
    assert.equal(forkRes.project.isTemplate, false);
    assert.equal(forkRes.project.isModularTs, true, 'Forked project must automatically scaffold Modular TypeScript');
    assert.ok(
      forkRes.project.diskPath.startsWith(path.resolve(customWsDir)),
      'Forked project must live inside custom user workspace'
    );

    const renameRes = await (
      await fetch(`${app.url}/api/projects/${forkedId}/rename`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: '星穹铁匠铺 · 正式版 v1' })
      })
    ).json();
    assert.equal(renameRes.project.title, '星穹铁匠铺 · 正式版 v1');

    const extDir = path.join(tmpRoot, 'external-d-drive-game');
    fs.mkdirSync(extDir, { recursive: true });
    const extOpenRes = await (
      await fetch(`${app.url}/api/projects/open-external`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ folderPath: extDir, upgradeModular: true })
      })
    ).json();
    assert.equal(extOpenRes.project.storageSource, 'external');
    assert.equal(extOpenRes.project.isModularTs, true);

    const backupZipRes = await fetch(`${app.url}/api/projects/${forkedId}/export/backup.zip`);
    assert.equal(backupZipRes.status, 200);
    const backupEntries = unzipSync(new Uint8Array(await backupZipRes.arrayBuffer()));
    assert.ok(backupEntries['src/main.ts'], 'Backup ZIP must preserve modular TypeScript tree');

    // 14. P0-2: Multi-File Modular TypeScript Live Transpilation, Syntax Guard & Surgical Diff Patching
    const filesList = await (await fetch(`${app.url}/api/projects/${forkedId}/files`)).json();
    assert.equal(filesList.isModularTs, true);
    for (const expectedMod of [
      'tsconfig.json',
      'types/egret7-wing.d.ts',
      'src/main.ts',
      'src/scenes/stage.scene.ts',
      'src/entities/actors.ts',
      'src/ui/hud.ts',
      'src/systems/gameplay.ts'
    ]) {
      assert.ok(
        filesList.files.some(f => f.path === expectedMod),
        `Modular project must include ${expectedMod}`
      );
    }

    // Live HTTP TypeScript -> ES Module transpilation
    const liveTsRes = await fetch(`${app.url}/games-live/${forkedId}/src/entities/actors.ts`);
    assert.equal(liveTsRes.status, 200);
    assert.ok(liveTsRes.headers.get('content-type').includes('javascript'));
    const transpiledActors = await liveTsRes.text();
    assert.ok(
      !transpiledActors.includes('interface StageActorConfig'),
      'TypeScript interfaces must be stripped cleanly for browser ES modules'
    );

    // Invalid TypeScript syntax must be intercepted before corrupting disk
    const badTsRes = await fetch(`${app.url}/api/projects/${forkedId}/files`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ filePath: 'src/ui/hud.ts', content: 'export const broken = (((;' })
    });
    assert.equal(badTsRes.status, 400, 'Broken TypeScript syntax must be rejected with HTTP 400');

    // Surgical Diff Iteration: must touch ONLY relevant modules (`gameplay.ts` / `hud.ts`), leaving `stage.scene.ts` untouched!
    const sceneBefore = filesList.files.find(f => f.path === 'src/scenes/stage.scene.ts').content;
    const modIterRes = await (
      await fetch(`${app.url}/api/projects/${forkedId}/iterate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: '加入暴击飘字打击感与三选一肉鸽觉醒卡' })
      })
    ).json();
    assert.ok(
      Array.isArray(modIterRes.patchedFiles) && modIterRes.patchedFiles.length >= 1,
      'Modular iteration must report surgical patchedFiles'
    );
    assert.ok(
      modIterRes.patchedFiles.every(pf => pf.file !== 'src/scenes/stage.scene.ts'),
      'Unrelated scene module must remain 100% untouched'
    );
    const filesAfter = await (await fetch(`${app.url}/api/projects/${forkedId}/files`)).json();
    const sceneAfter = filesAfter.files.find(f => f.path === 'src/scenes/stage.scene.ts').content;
    assert.equal(sceneAfter, sceneBefore, 'Stage scene file bytes must be identical after surgical system/UI patch');

    // 15. P0-3: MotionForge Spine 4.3 Synthesis, Local Spine Bundle Import & DOM-Free Pre-Baked PNG Texture Atlas
    const spineGenRes = await (
      await fetch(`${app.url}/api/projects/${forkedId}/slots/hero-forge/generate-spine`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: '光青墨羽圣剑铁匠英雄' })
      })
    ).json();
    assert.equal(spineGenRes.ok, true);
    assert.equal(spineGenRes.format, 'spine-4.3');
    assert.ok(spineGenRes.url.endsWith('.spine.json'));
    const spineDoc = await (await fetch(`${app.url}${spineGenRes.url}`)).json();
    assert.ok(spineDoc.bones.length >= 8, 'Generated Spine 4.3 rig must have articulated multi-bone hierarchy');
    assert.ok(
      spineDoc.animations.idle && spineDoc.animations.move && spineDoc.animations.attack,
      'Must include idle/move/attack animations'
    );

    // Test dropping an external Spine `.atlas` + `.json` + `.png` bundle
    const spineTexBytes = Buffer.from(await (await fetch(`${app.url}${spineGenRes.textureUrl}`)).arrayBuffer());
    const spineAtlasText = await (await fetch(`${app.url}${spineGenRes.atlasUrl}`)).text();
    const dropSpineRes = await (
      await fetch(`${app.url}/api/projects/${forkedId}/assets/import`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          files: [
            { name: 'knight.atlas', dataBase64: Buffer.from(spineAtlasText, 'utf8').toString('base64') },
            { name: 'knight.json', dataBase64: Buffer.from(JSON.stringify(spineDoc), 'utf8').toString('base64') },
            { name: 'knight.png', dataBase64: spineTexBytes.toString('base64') }
          ]
        })
      })
    ).json();
    assert.equal(dropSpineRes.ok, true);
    assert.equal(dropSpineRes.importedItems[0].type, 'spine');

    // Bake PNG Texture Atlas & verify DOM-free WeChat Mini-Game export (ZERO raw .svg files in subpackage!)
    const bakeRes = await (await fetch(`${app.url}/api/projects/${forkedId}/bake-atlas`, { method: 'POST' })).json();
    assert.equal(bakeRes.ok, true);
    assert.equal(bakeRes.drawCallsAfter, 1);
    const atlasPngBuf = Buffer.from(await (await fetch(`${app.url}${bakeRes.atlasUrl}`)).arrayBuffer());
    assert.deepEqual(
      [...atlasPngBuf.subarray(0, 4)],
      [137, 80, 78, 71],
      'Baked atlas-0.png must have valid PNG magic header'
    );

    const wechatForkZip = unzipSync(
      new Uint8Array(
        await (await fetch(`${app.url}/api/projects/${forkedId}/export/wechat-minigame.zip`)).arrayBuffer()
      )
    );
    assert.ok(wechatForkZip['subpackages/assets/atlas-0.png'], 'WeChat export must bundle pre-baked atlas-0.png');
    assert.ok(wechatForkZip['subpackages/assets/atlas-0.json'], 'WeChat export must bundle atlas-0.json UV manifest');
    const leakedSvgs = Object.keys(wechatForkZip).filter(
      k => k.startsWith('subpackages/assets/') && k.endsWith('.svg')
    );
    assert.equal(leakedSvgs.length, 0, 'WeChat Mini-Game subpackage must contain ZERO raw DOM-dependent .svg files');

    // 16. P1-4: 2D Game UI Prefab Assembly (`layout.uiWidgets`), Scale9 Red-Dot Badges & WeChat Capsule Safe-Area Anchors
    const uiSaveRes = await fetch(`${app.url}/api/projects/${forkedId}/layout`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        layout: {
          overrides: {},
          props: [],
          uiWidgets: [
            {
              id: 'ui_currency_1',
              kind: 'currency-bar',
              text: '🪙 2880  ⚡ 30/30',
              anchor: 'top-left-safe',
              action: 'none',
              x: 140,
              y: 42
            },
            {
              id: 'ui_btn_gift',
              kind: 'scale9-btn',
              text: '🎁 每日福利',
              anchor: 'top-right-capsule-safe',
              badge: '免费',
              action: 'open-popup',
              x: 760,
              y: 42
            },
            {
              id: 'ui_popup_bag',
              kind: 'popup-panel',
              text: '🪟 战利品补给箱',
              anchor: 'center',
              badge: 'NEW',
              action: 'claim-popup',
              x: 480,
              y: 270
            }
          ]
        }
      })
    });
    assert.equal(uiSaveRes.status, 200);
    const uiBoot = await (await fetch(`${app.url}/api/projects/${forkedId}/boot`)).json();
    assert.equal(uiBoot.layout.uiWidgets.length, 3, 'Boot payload must persist all 3 assembled UI widgets');
    assert.equal(
      uiBoot.layout.uiWidgets[1].anchor,
      'top-right-capsule-safe',
      'Must preserve WeChat top-right capsule avoidance anchor'
    );
    assert.equal(uiBoot.layout.uiWidgets[1].badge, '免费', 'Must preserve red-dot notification badge text');

    // 17. P1-5: Egret 7 WeChat/Douyin `egret7-weapp-adapter.js` Isolated JSVM Sandbox Zero-Error Boot + DevTools Unpack
    assert.ok(wechatForkZip['egret7-weapp-adapter.js'], 'WeChat export must include hardened egret7-weapp-adapter.js');
    assert.ok(wechatForkZip['wing-bundle.js'], 'WeChat export must include CommonJS-compatible wing-bundle.js');
    const wxEntryJs = strFromU8(wechatForkZip['game.js']);
    assert.ok(
      wxEntryJs.includes("require('./egret7-weapp-adapter.js')"),
      'game.js must boot egret7-weapp-adapter.js first'
    );
    assert.ok(
      !wxEntryJs.includes('import('),
      'WeChat game.js must use pure CommonJS require() with zero dynamic ESM import()'
    );

    const jsvmVerifyRes = await (
      await fetch(`${app.url}/api/projects/${forkedId}/verify-weapp`, { method: 'POST' })
    ).json();
    assert.equal(
      jsvmVerifyRes.ok,
      true,
      `Isolated WeChat JSVM sandbox must boot Egret 7 with 0 errors: ${JSON.stringify(jsvmVerifyRes.report?.errors)}`
    );
    assert.equal(jsvmVerifyRes.report.adapterMounted, true);
    assert.equal(
      jsvmVerifyRes.report.mainCanvasIndex,
      1,
      'Primary screen canvas must be reserved as wx.createCanvas() #1'
    );
    assert.equal(jsvmVerifyRes.report.leakedSvgCount, 0);
    assert.equal(jsvmVerifyRes.report.errors.length, 0);

    const dtStatus = await (await fetch(`${app.url}/api/devtools/status`)).json();
    assert.equal(typeof dtStatus.wechat?.installed, 'boolean');
    assert.equal(typeof dtStatus.douyin?.installed, 'boolean');

    const launchRes = await (
      await fetch(`${app.url}/api/projects/${forkedId}/launch-devtools`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ platform: 'wechat' })
      })
    ).json();
    assert.ok(
      launchRes.buildDir && fs.existsSync(path.join(launchRes.buildDir, 'project.config.json')),
      'Launch endpoint must unpack ready-to-open WeChat mini-game directory'
    );
    assert.ok(
      fs.existsSync(path.join(launchRes.buildDir, 'egret7-weapp-adapter.js')),
      'Unpacked mini-game folder must contain egret7-weapp-adapter.js'
    );
    assert.equal(launchRes.sandboxReport.ok, true, 'Launch unpack must pass JSVM preflight smoke test');

    // 18. P2-6: Zero-Environment Desktop Installer (.exe), Native OS Dialogs, Crash Watchdog & SHA-256 OTA Hot-Update
    const desktopSt = await (await fetch(`${app.url}/api/desktop/status`)).json();
    assert.equal(desktopSt.appVersion, currentVersion);
    assert.equal(desktopSt.artifacts.tauriConfigured, true, 'Tauri v2 cross-platform config must be present');
    assert.equal(
      desktopSt.artifacts.electronConfigured,
      true,
      'Electron Builder cross-platform config must be present'
    );
    assert.ok(Array.isArray(desktopSt.shortcuts) && desktopSt.shortcuts.length >= 4);

    // Native OS folder/file dialog & Explorer reveal APIs (using mock override so headless CI never blocks)
    const pickFolderRes = await (
      await fetch(`${app.url}/api/desktop/pick-folder`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: '测试选择目录', mockPath: extDir })
      })
    ).json();
    assert.equal(pickFolderRes.ok, true);
    assert.equal(pickFolderRes.path, path.resolve(extDir));

    process.env.EGRET_WING_NO_OPEN_EXPLORER = '1';
    const revealRes = await (
      await fetch(`${app.url}/api/desktop/reveal`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ targetPath: extDir })
      })
    ).json();
    assert.equal(revealRes.ok, true);

    // SHA-256 Verified Atomic OTA Hot-Update + Tamper Rejection + Snapshot Rollback
    const { buildSignedHotUpdateBundle } = await import('../server/desktop-runtime.mjs');
    const otaStageRoot = path.join(tmpRoot, 'ota-apply-target');
    fs.mkdirSync(path.join(otaStageRoot, 'public'), { recursive: true });
    fs.writeFileSync(path.join(otaStageRoot, 'public', 'ota-marker.txt'), 'v1.0.0-initial', 'utf8');

    const signedBundle = buildSignedHotUpdateBundle(
      { 'public/ota-marker.txt': `v${zipVersion}-hotpatched-ok` },
      { version: zipVersion, channel: 'stable', notes: '新增桌面端热更新能力' }
    );

    let patchRequests = 0;
    const otaHttp = http.createServer((req, res) => {
      if (req.url === '/manifest.json') {
        const addr = otaHttp.address();
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(
          JSON.stringify({
            ...signedBundle.manifest,
            patchUrl: `http://127.0.0.1:${addr.port}/patch.zip`
          })
        );
        return;
      }
      if (req.url === '/patch.zip') {
        patchRequests++;
        res.writeHead(200, { 'Content-Type': 'application/zip' });
        res.end(signedBundle.zipBuffer);
        return;
      }
      res.writeHead(404);
      res.end();
    });
    await new Promise(resolve => otaHttp.listen(0, '127.0.0.1', resolve));
    try {
      const otaPort = otaHttp.address().port;
      const checkOta = await (
        await fetch(`${app.url}/api/desktop/check-update`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ customFeedUrl: `http://127.0.0.1:${otaPort}/manifest.json` })
        })
      ).json();
      assert.equal(checkOta.updateAvailable, true);
      assert.equal(checkOta.latestVersion, zipVersion);

      // Feed discovery is read-only. A publisher signature is required before either write route can open.
      assert.equal(checkOta.patchUrl, '');
      assert.equal(fs.existsSync(path.join(tmpHome, 'ota-state.json')), false);
      for (const action of ['apply-update', 'rollback-update']) {
        const denied = await fetch(`${app.url}/api/desktop/${action}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            patchUrl: `http://127.0.0.1:${otaPort}/patch.zip`,
            expectedSha256: signedBundle.sha256,
            targetDirOverride: otaStageRoot
          })
        });
        assert.equal(denied.status, 403);
        assert.match((await denied.json()).error, /可信发布者签名/);
      }
      assert.equal(patchRequests, 0);
      assert.equal(fs.readFileSync(path.join(otaStageRoot, 'public', 'ota-marker.txt'), 'utf8'), 'v1.0.0-initial');
      assert.equal(fs.existsSync(path.join(tmpHome, 'ota-rollback')), false);
    } finally {
      await new Promise(r => otaHttp.close(r));
    }

    // Verify compiled Windows Standalone Setup `.exe` + Zero-Node `EgretWing.exe` Crash Auto-Guardian on Windows!
    if (process.platform === 'win32' && desktopSt.artifacts.windowsSetupExe) {
      const { spawnSync } = await import('node:child_process');
      const { verifyInstalledTemplates } = await import('../scripts/build-desktop.mjs');

      const silentInstallDir = path.join(tmpRoot, 'installed-egret-wing');
      const runSetup = spawnSync(desktopSt.artifacts.windowsSetupExe, ['--silent', `--dir=${silentInstallDir}`], {
        encoding: 'utf8'
      });
      assert.equal(runSetup.status, 0, `Silent Setup.exe install must succeed: ${runSetup.stderr}`);

      const installedLauncher = path.join(silentInstallDir, 'EgretWing.exe');
      const installedNode = path.join(silentInstallDir, 'runtime', 'node.exe');
      assert.ok(fs.existsSync(installedLauncher), 'Setup.exe must extract EgretWing.exe');
      assert.ok(fs.existsSync(installedNode), 'Setup.exe must extract portable runtime/node.exe');

      verifyInstalledTemplates(silentInstallDir, desktopSt.artifacts.windowsSetupExe);
      const installed = JSON.parse(fs.readFileSync(path.join(silentInstallDir, 'package.json'), 'utf8'));
      assert.equal(installed.version, JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'package.json'), 'utf8')).version);

      const watchdogReportFile = path.join(tmpRoot, 'watchdog-self-test.json');
      const runWatchdog = spawnSync(installedLauncher, ['--verify-watchdog-json', `--out=${watchdogReportFile}`], {
        cwd: silentInstallDir,
        env: {
          ...process.env,
          PATH: 'C:\\Windows\\System32;C:\\Windows',
          EGRET_WING_HOME: path.join(tmpRoot, 'desktop-home')
        },
        encoding: 'utf8'
      });
      assert.equal(
        runWatchdog.status,
        0,
        `Installed EgretWing.exe must boot without system Node and recover from sidecar crash: ${runWatchdog.stderr}`
      );
      const wdReport = JSON.parse(fs.readFileSync(watchdogReportFile, 'utf8').replace(/^\uFEFF/, ''));
      assert.equal(wdReport.ok, true);
      assert.ok(
        wdReport.initialPid > 0 && wdReport.recoveredPid > 0 && wdReport.initialPid !== wdReport.recoveredPid,
        'Watchdog must resurrect crashed portable node.exe on a fresh PID'
      );
      assert.ok(wdReport.watchdogRestarts >= 1);
    }
  } finally {
    await app.close();
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

// Offline fixture bytes and a temporary installation exercise the updater without a listener.
test('OTA fixture checks the digest and restores a snapshot while the product refuses writes', async t => {
  const { buildSignedHotUpdateBundle, createDesktopRuntimeManager } = await import('../server/desktop-runtime.mjs');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-ota-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const rootDir = path.join(tmp, 'install');
  const homeDir = path.join(tmp, 'home');
  const marker = path.join(rootDir, 'public', 'marker.txt');
  fs.mkdirSync(path.dirname(marker), { recursive: true });
  fs.writeFileSync(marker, 'original');
  const bundle = buildSignedHotUpdateBundle({ 'public/marker.txt': 'updated' }, { version: '1.1.0' });
  const fixture = createDesktopRuntimeManager({ rootDir, homeDir, otaFixtureBytes: bundle.zipBuffer });
  for (const expectedSha256 of ['', '0'.repeat(64)]) {
    await assert.rejects(fixture.applyHotUpdate({ expectedSha256 }), /SHA-256/);
    assert.equal(fs.readFileSync(marker, 'utf8'), 'original');
    assert.equal(fs.existsSync(path.join(homeDir, 'ota-rollback')), false);
  }

  const applied = await fixture.applyHotUpdate({ expectedSha256: bundle.sha256, targetVersion: '1.1.0' });
  assert.equal(applied.installedVersion, '1.1.0');
  assert.equal(fs.readFileSync(marker, 'utf8'), 'updated');
  const product = createDesktopRuntimeManager({ rootDir, homeDir });
  const priorState = fs.readFileSync(path.join(homeDir, 'ota-state.json'));
  await assert.rejects(product.applyHotUpdate({ expectedSha256: bundle.sha256 }), /可信发布者签名/);
  assert.throws(() => product.rollbackHotUpdate(), /可信发布者签名/);
  const status = product.getStatus().ota;
  assert.equal(status.writesEnabled, false);
  assert.match(status.writeDisabledReason, /可信发布者签名/);
  assert.equal(status.hasRollback, false);
  assert.deepEqual(fs.readFileSync(path.join(homeDir, 'ota-state.json')), priorState);
  assert.equal(fs.readFileSync(marker, 'utf8'), 'updated');

  const restored = fixture.rollbackHotUpdate();
  assert.equal(restored.restoredVersion, '1.0.0');
  assert.equal(fs.readFileSync(marker, 'utf8'), 'original');
});

test('Signed Ed25519 & trusted npm OTA hot-update materializes user-space slots, verifies boot, and auto-rolls back broken trials', async t => {
  const zlib = await import('node:zlib');
  const crypto = await import('node:crypto');
  const {
    generateOtaSigningKeyPair,
    buildSignedHotUpdateBundle,
    verifySignedOtaManifest,
    resolveBootWingRoot,
    recordBootFailureAndRollback,
    packAppLayerHotUpdate
  } = await import('../server/desktop-runtime.mjs');

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-signed-ota-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

  const baseInstallDir = path.join(tmp, 'base-install');
  const homeDir = path.join(tmp, 'user-home');
  fs.mkdirSync(path.join(baseInstallDir, 'public', 'runtime'), { recursive: true });
  fs.mkdirSync(path.join(baseInstallDir, 'games', 'starforge-td', 'assets'), { recursive: true });
  const baseArt = path.join(baseInstallDir, 'games', 'starforge-td', 'assets', 'portrait.png');
  fs.writeFileSync(baseArt, 'OLD-ART');
  fs.mkdirSync(path.join(baseInstallDir, 'node_modules', 'dummy-pkg'), { recursive: true });
  fs.mkdirSync(path.join(baseInstallDir, 'server'), { recursive: true });
  fs.mkdirSync(path.join(baseInstallDir, 'dist', 'assets'), { recursive: true });
  fs.mkdirSync(path.join(baseInstallDir, 'bin'), { recursive: true });
  fs.writeFileSync(
    path.join(baseInstallDir, 'package.json'),
    JSON.stringify({ name: '@egret/wing', version: '1.0.3', type: 'module', engines: { node: process.versions.node } }),
    'utf8'
  );
  fs.writeFileSync(path.join(baseInstallDir, 'public', 'stage.html'), '<html>base-1.0.3</html>', 'utf8');
  fs.writeFileSync(path.join(baseInstallDir, 'public', 'mobile-play.html'), '<html>mobile</html>', 'utf8');
  fs.writeFileSync(path.join(baseInstallDir, 'public', 'runtime', 'wing-sdk.mjs'), 'export const v = 1;\n', 'utf8');
  fs.writeFileSync(path.join(baseInstallDir, 'dist', 'index.html'), '<html>ui-1.0.3</html>', 'utf8');
  fs.writeFileSync(path.join(baseInstallDir, 'dist', 'assets', 'app.js'), 'console.log("1.0.3");\n', 'utf8');
  fs.writeFileSync(path.join(baseInstallDir, 'bin', 'egret-wing.mjs'), '// entry\n', 'utf8');
  fs.writeFileSync(path.join(baseInstallDir, 'server', 'index.mjs'), 'export const slotVer = "1.0.3";\n', 'utf8');
  fs.writeFileSync(path.join(baseInstallDir, 'games', 'starforge-td', 'heavy.glb'), 'GLB-HEAVY-MEDIA', 'utf8');
  fs.writeFileSync(path.join(baseInstallDir, 'node_modules', 'dummy-pkg', 'index.js'), 'export default 42;\n', 'utf8');

  const publisherKey = generateOtaSigningKeyPair();
  const wrongKey = generateOtaSigningKeyPair();

  const notices = ['LICENSE.txt', 'THIRD-PARTY-NOTICES.md'];
  const noticeDir = path.join(baseInstallDir, 'dist/vendor/prettier');
  fs.mkdirSync(noticeDir, { recursive: true });
  for (const name of notices) fs.writeFileSync(path.join(noticeDir, name), name + '\n');

  // Verify `packAppLayerHotUpdate` packs lightweight app-layer (<5MB) and excludes heavy games/node_modules!
  const packed = packAppLayerHotUpdate(baseInstallDir, {
    version: zipVersion,
    privateKeyPem: publisherKey.privateKeyPem,
    notes: '轻量应用层热更新验证'
  });
  assert.equal(verifySignedOtaManifest(packed.manifest, [publisherKey.publicKeyPem]).ok, true);
  assert.equal(verifySignedOtaManifest(packed.manifest, [wrongKey.publicKeyPem]).ok, false);
  assert.equal(
    packed.manifest.files.some(f => f.path.startsWith('games/') || f.path.startsWith('node_modules/')),
    false
  );

  for (const name of notices) assert.ok(packed.manifest.files.some(f => f.path === 'dist/notices/prettier/' + name));
  assert.equal(
    packed.manifest.files.some(f => f.path.startsWith('dist/vendor/')),
    false
  );

  // Build a signed update and a tampered ZIP.
  const signedZip = buildSignedHotUpdateBundle(
    {
      'package.json': JSON.stringify({ name: '@egret/wing', version: zipVersion, type: 'module' }, null, 2) + '\n',
      'server/index.mjs': `export const slotVer = "${zipVersion}";\n`,
      'dist/index.html': `<html>ui-${zipVersion}-hotpatched</html>`
    },
    {
      version: zipVersion,
      channel: 'stable',
      notes: '增量修复与视觉升级',
      nodeEngine: process.versions.node,
      privateKeyPem: publisherKey.privateKeyPem
    }
  );

  const zipPath = `/EgretWing-OTA-${zipVersion}.zip`;
  const tgzPath = `/@egret/wing/-/wing-${npmVersion}.tgz`;
  const sameVersion = buildSignedHotUpdateBundle(
    { 'public/ota-marker.txt': 'same version' },
    { version: currentVersion, privateKeyPem: publisherKey.privateKeyPem }
  );
  let corruptZipMode = false;
  let npmCase = 'normal';
  const feedServer = http.createServer((req, res) => {
    const addr = feedServer.address();
    if (req.url === '/wing-ota.json' || req.url === '/current.json') {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(
        JSON.stringify({
          ...(req.url === '/current.json' ? sameVersion : signedZip).manifest,
          patchUrl: `http://127.0.0.1:${addr.port}${zipPath}`
        })
      );
      return;
    }
    if (req.url === '/tampered-sig.json') {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(
        JSON.stringify({
          ...signedZip.manifest,
          notes: '攻击者篡改了未签名覆盖外的版本或哈希',
          version: '9.9.9',
          patchUrl: `http://127.0.0.1:${addr.port}${zipPath}`
        })
      );
      return;
    }
    if (req.url === zipPath) {
      res.writeHead(200, { 'Content-Type': 'application/zip' });
      if (corruptZipMode) {
        const bad = Buffer.from(signedZip.zipBuffer);
        bad[bad.length - 1] ^= 0xff;
        res.end(bad);
      } else {
        res.end(signedZip.zipBuffer);
      }
      return;
    }
    if (req.url === '/@egret/wing') {
      // Build a minimal USTAR tar.gz representing an official npm registry tarball for the next update.
      const makeTarBlock = (fileName, contentStr) => {
        const body = Buffer.from(contentStr, 'utf8');
        const hdr = Buffer.alloc(512, 0);
        hdr.write(`package/${fileName}`, 0, 'utf8');
        hdr.write('0000644\0', 100, 'ascii');
        hdr.write('0000000\0', 108, 'ascii');
        hdr.write('0000000\0', 116, 'ascii');
        hdr.write(body.length.toString(8).padStart(11, '0') + '\0', 124, 'ascii');
        hdr.write(
          Math.floor(Date.now() / 1000)
            .toString(8)
            .padStart(11, '0') + '\0',
          136,
          'ascii'
        );
        hdr.fill(0x20, 148, 156);
        hdr[156] = 48; // '0' normal file
        hdr.write('ustar\0', 257, 'ascii');
        hdr.write('00', 263, 'ascii');
        let sum = 0;
        for (let i = 0; i < 512; i++) sum += hdr[i];
        hdr.write(sum.toString(8).padStart(6, '0') + '\0 ', 148, 'ascii');
        const pad = Buffer.alloc((512 - (body.length % 512)) % 512, 0);
        return Buffer.concat([hdr, body, pad]);
      };
      const tarBuf = Buffer.concat([
        makeTarBlock(
          'package.json',
          JSON.stringify({
            name: npmCase === 'wrong package' ? 'other' : '@egret/wing',
            version: npmVersion,
            type: 'module'
          })
        ),
        ...(npmCase === 'bad path' ? [makeTarBlock('../projects/my-game/scene.ts', 'unrelated')] : []),
        makeTarBlock('server/index.mjs', `export const slotVer = "${npmVersion}";\n`),
        makeTarBlock('games/starforge-td/assets/portrait.png', 'UPDATED-ART'),
        makeTarBlock('licenses/react/LICENSE', 'STAGED-NOTICE'),
        makeTarBlock('games/starforge-td/ignored.glb', 'SHOULD-BE-SKIPPED-BY-APP-EXTRACTOR'),
        Buffer.alloc(1024, 0)
      ]);
      const tgz = zlib.gzipSync(tarBuf);
      feedServer._tgz = tgz;
      const integrity = 'sha512-' + crypto.createHash('sha512').update(tgz).digest('base64');
      const shasum = crypto.createHash('sha1').update(tgz).digest('hex');
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(
        JSON.stringify({
          name: npmCase === 'wrong feed' ? 'other' : '@egret/wing',
          'dist-tags': { latest: npmVersion },
          versions: {
            [npmVersion]: {
              name: '@egret/wing',
              version: npmVersion,
              engines: { node: process.versions.node },
              dist: {
                tarball: `http://127.0.0.1:${addr.port}${tgzPath}`,
                integrity,
                shasum,
                unpackedSize: tarBuf.length
              }
            }
          }
        })
      );
      return;
    }
    if (req.url === tgzPath) {
      if (npmCase === 'too large') return res.writeHead(200, { 'Content-Length': '256000000' }).end();
      res.end(npmCase === 'wrong digest' ? Buffer.from('incomplete') : feedServer._tgz);
      return;
    }
    res.writeHead(404).end();
  });
  await new Promise(r => feedServer.listen(0, '127.0.0.1', r));
  t.after(() => new Promise(r => feedServer.close(r)));
  const feedOrigin = `http://127.0.0.1:${feedServer.address().port}`;

  const app = await createWingServer({
    port: 0,
    // Exercise the actual fixture installation. The repository games would
    // start an unrelated 3D title behind the update dialog on a clean boot.
    gamesRoot: path.join(baseInstallDir, 'games'),
    homeDir,
    baseRootDir: baseInstallDir,
    trustedPublicKeys: [publisherKey.publicKeyPem],
    trustedNpmOrigins: [feedOrigin]
  });
  t.after(() => app.close());

  // 1. Tampered manifest signature must be rejected and keep write capability locked
  const tamperedCheck = await (
    await fetch(`${app.url}/api/desktop/check-update`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ customFeedUrl: `${feedOrigin}/tampered-sig.json` })
    })
  ).json();
  assert.equal(tamperedCheck.signatureVerified, false);
  assert.equal(tamperedCheck.patchUrl, '');
  const tamperedApply = await fetch(`${app.url}/api/desktop/apply-update`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ targetVersion: '9.9.9' })
  });
  assert.equal(tamperedApply.status, 403);

  // A valid signature permits discovery but cannot turn a reinstall into an upgrade.
  const unchanged = await (
    await fetch(`${app.url}/api/desktop/check-update`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ customFeedUrl: `${feedOrigin}/current.json` })
    })
  ).json();
  assert.equal(unchanged.signatureVerified, true);
  assert.equal(unchanged.currentVersion, currentVersion);
  assert.equal(unchanged.latestVersion, currentVersion);
  assert.equal(unchanged.updateAvailable, false);
  assert.equal(unchanged.patchUrl, '');

  // 2. Valid Ed25519 signature unlocks apply, and corrupted ZIP bytes are rejected before touching slots
  const validCheck = await (
    await fetch(`${app.url}/api/desktop/check-update`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ customFeedUrl: `${feedOrigin}/wing-ota.json` })
    })
  ).json();
  assert.equal(validCheck.signatureVerified, true);
  assert.equal(validCheck.latestVersion, zipVersion);
  assert.ok(validCheck.patchUrl.endsWith(zipPath));

  corruptZipMode = true;
  const corruptApply = await fetch(`${app.url}/api/desktop/apply-update`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ expectedSha256: signedZip.sha256, targetVersion: zipVersion })
  });
  assert.equal(corruptApply.status, 400);
  assert.match((await corruptApply.json()).error, /SHA-256/);
  corruptZipMode = false;

  // 3. Apply clean signed OTA slot -> immutable base stays untouched, junctions share heavy assets!
  const cleanApply = await (
    await fetch(`${app.url}/api/desktop/apply-update`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ expectedSha256: signedZip.sha256, targetVersion: zipVersion })
    })
  ).json();
  assert.equal(cleanApply.ok, true);
  assert.equal(cleanApply.installedVersion, zipVersion);
  assert.equal(cleanApply.restartRequired, true);
  assert.equal(fs.readFileSync(path.join(baseInstallDir, 'dist', 'index.html'), 'utf8'), '<html>ui-1.0.3</html>');

  const zipSlot = path.join(homeDir, 'ota', 'slots', zipVersion);
  assert.equal(
    fs.readFileSync(path.join(zipSlot, 'dist', 'index.html'), 'utf8'),
    `<html>ui-${zipVersion}-hotpatched</html>`
  );
  assert.equal(fs.readFileSync(path.join(zipSlot, 'games', 'starforge-td', 'heavy.glb'), 'utf8'), 'GLB-HEAVY-MEDIA');
  assert.equal(
    fs.readFileSync(path.join(zipSlot, 'node_modules', 'dummy-pkg', 'index.js'), 'utf8'),
    'export default 42;\n'
  );

  // 4. Trampoline boot resolver picks the ZIP slot (trial attempt 1 -> 2 -> auto-rollback on 3rd unverified boot!)
  const boot1 = resolveBootWingRoot({ baseRootDir: baseInstallDir, homeDir });
  assert.equal(boot1.isOtaSlot, true);
  assert.equal(path.resolve(boot1.activeRootDir), path.resolve(zipSlot));

  const boot2 = resolveBootWingRoot({ baseRootDir: baseInstallDir, homeDir });
  assert.equal(boot2.isOtaSlot, true);

  // Third boot without `markBootVerified()` triggers automatic health-gate rollback to factory base!
  const boot3 = resolveBootWingRoot({ baseRootDir: baseInstallDir, homeDir });
  assert.equal(boot3.isOtaSlot, false);
  assert.equal(path.resolve(boot3.activeRootDir), path.resolve(baseInstallDir));
  assert.match(boot3.autoRolledBack.reason, /自动回滚/);

  // A normal update never writes into a personal project, even when a package fails verification.
  const projectFile = path.join(homeDir, 'projects', 'my-game', 'scene.ts');
  fs.mkdirSync(path.dirname(projectFile), { recursive: true });
  fs.writeFileSync(projectFile, 'my changes');
  const post = async (action, body) =>
    fetch(app.url + '/api/desktop/' + action, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
  for (const [scenario, reason] of [
    ['wrong feed', /未验签/],
    ['too large', /大小安全上限/],
    ['wrong digest', /SHA-512/],
    ['wrong package', /名称或版本/],
    ['bad path', /路径不安全/]
  ]) {
    npmCase = scenario;
    const checked = await (await post('check-update', { customFeedUrl: feedOrigin + '/@egret/wing' })).json();
    assert.equal(checked.signatureVerified, scenario !== 'wrong feed', scenario);
    const denied = await post('apply-update', { targetVersion: npmVersion });
    assert.equal(denied.status, scenario === 'wrong feed' ? 403 : 400, scenario);
    assert.match((await denied.json()).error, reason, scenario);
    assert.equal(fs.existsSync(path.join(homeDir, 'ota', 'slots', npmVersion)), false, scenario);
    assert.equal(fs.readFileSync(projectFile, 'utf8'), 'my changes');
  }
  npmCase = 'normal';
  // 5. Trusted npm registry SHA-512 tarball hot-update + manual rollback
  const npmCheck = await (
    await fetch(`${app.url}/api/desktop/check-update`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ customFeedUrl: `${feedOrigin}/@egret/wing` })
    })
  ).json();
  assert.equal(npmCheck.signatureVerified, true);
  assert.equal(npmCheck.latestVersion, npmVersion);

  const npmApply = await (
    await fetch(`${app.url}/api/desktop/apply-update`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ targetVersion: npmVersion })
    })
  ).json();
  assert.equal(npmApply.ok, true);
  assert.equal(npmApply.installedVersion, npmVersion);
  const npmSlot = path.join(homeDir, 'ota', 'slots', npmVersion);
  assert.equal(fs.existsSync(path.join(npmSlot, 'games', 'starforge-td', 'ignored.glb')), false);
  assert.equal(
    fs.readFileSync(path.join(npmSlot, 'games', 'starforge-td', 'assets', 'portrait.png'), 'utf8'),
    'UPDATED-ART'
  );
  assert.equal(fs.readFileSync(path.join(npmSlot, 'licenses', 'react', 'LICENSE'), 'utf8'), 'STAGED-NOTICE');
  assert.equal(fs.readFileSync(baseArt, 'utf8'), 'OLD-ART');
  assert.equal(fs.readFileSync(path.join(npmSlot, 'games', 'starforge-td', 'heavy.glb'), 'utf8'), 'GLB-HEAVY-MEDIA');

  // Direct boot failure rollback helper immediately restores factory base
  const fallbackDir = recordBootFailureAndRollback({
    baseRootDir: baseInstallDir,
    homeDir,
    error: new Error('Simulated syntax crash')
  });
  assert.equal(path.resolve(fallbackDir), path.resolve(baseInstallDir));

  // Re-apply the npm update and test explicit `/api/desktop/rollback-update` route
  await fetch(`${app.url}/api/desktop/check-update`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ customFeedUrl: `${feedOrigin}/@egret/wing` })
  });
  await fetch(`${app.url}/api/desktop/apply-update`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ targetVersion: npmVersion })
  });
  const manualRb = await (
    await fetch(`${app.url}/api/desktop/rollback-update`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}'
    })
  ).json();
  assert.equal(manualRb.ok, true);
  assert.equal(manualRb.restoredVersion, '1.0.3');
  assert.equal(manualRb.restoredToFactoryBase, true);

  if (process.env.WING_TEST_BROWSER_EXE) {
    const { chromium } = await import('playwright-core');
    const browser = await chromium.launch({ executablePath: process.env.WING_TEST_BROWSER_EXE, headless: true });
    try {
      const page = await browser.newPage({ viewport: { width: 1500, height: 1024 } });
      await page.goto(app.url);
      await page.getByTestId('open-more-menu').click();
      await page.getByTestId('open-desktop-modal').click();
      assert.equal(
        await page.getByTestId('main-stage-iframe').getAttribute('src'),
        null,
        'OTA must not boot an unrelated game'
      );
      const feed = page.getByPlaceholder(/更新源地址/);
      const apply = page.getByTestId('btn-apply-ota');
      const banner = page.getByTestId('ota-status-banner');
      async function checkFeed() {
        const started = performance.now();
        const [result] = await Promise.all([
          page.waitForResponse(
            r => r.request().method() === 'POST' && r.url() === app.url + '/api/desktop/check-update'
          ),
          page.getByTestId('btn-check-ota').click()
        ]);
        assert.equal(result.status(), 200);
        const checked = await result.json();
        assert.equal(checked.signatureVerified, true);
        assert.equal(checked.latestVersion, npmVersion);
        t.diagnostic('Verified the signed feed in ' + Math.round(performance.now() - started) + ' ms.');
      }
      await feed.fill(feedOrigin + '/@egret/wing');
      await checkFeed();
      await banner.waitFor();
      await feed.fill(feedOrigin + '/wing-ota.json');
      assert.ok(await apply.isDisabled(), 'A changed feed requires a new check');
      await feed.fill(feedOrigin + '/@egret/wing');
      await checkFeed();
      await apply.click();
      // Separate the real rollback transaction from the five-second UI deadline.
      const rollbackStarted = performance.now();
      const [rollback] = await Promise.all([
        page.waitForResponse(
          response =>
            response.url() === new URL('/api/desktop/rollback-update', app.url).href &&
            response.request().method() === 'POST',
          { timeout: 30000 }
        ),
        page.getByTestId('btn-rollback-ota').click()
      ]);
      assert.equal(rollback.status(), 200);
      assert.equal(await rollback.finished(), null);
      t.diagnostic(`Rollback response completed after ${Math.round(performance.now() - rollbackStarted)} ms.`);
      await banner.waitFor({ state: 'hidden', timeout: 5000 });
      assert.equal(resolveBootWingRoot({ baseRootDir: baseInstallDir, homeDir }).isOtaSlot, false);
    } finally {
      await browser.close();
    }
  }
  assert.equal(fs.readFileSync(projectFile, 'utf8'), 'my changes');
});

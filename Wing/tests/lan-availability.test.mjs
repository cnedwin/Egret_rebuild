// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createWingServer, ROOT_DIR } from '../server/index.mjs';

async function workbench(t, getLanHosts) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-lan-availability-'));
  const home = path.join(root, 'home');
  const oldHome = process.env.EGRET_WING_HOME;
  process.env.EGRET_WING_HOME = home;
  let app;
  t.after(async () => {
    try {
      await app?.close();
    } finally {
      if (oldHome === undefined) delete process.env.EGRET_WING_HOME;
      else process.env.EGRET_WING_HOME = oldHome;
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
  const gamesRoot = path.join(root, 'games');
  // Two early single-file Wing games, kept as fixtures.
  for (const id of ['starforge-saga', 'mist-ferry']) {
    fs.cpSync(path.join(ROOT_DIR, 'tests', 'fixtures', 'games', id), path.join(gamesRoot, id), { recursive: true });
  }
  app = await createWingServer({ gamesRoot, homeDir: home, port: 0, getLanHosts });
  const qr = (id = 'starforge-saga') => fetch(app.url + '/api/mobile-qr?project=' + id);
  return { app, qr, registry: path.join(home, 'preview-origins') };
}

test('Loopback alone never creates a phone URL or a LAN origin reservation', async t => {
  t.mock.method(os, 'networkInterfaces', () => ({
    loopback: [{ family: 'IPv4', address: '127.0.0.1', internal: true }]
  }));
  const { app, qr, registry } = await workbench(t);
  const before = fs.readdirSync(registry);
  const res = await qr();
  assert.equal(res.status, 409);
  const body = await res.json();
  assert.equal(body.code, 'LAN_UNAVAILABLE');
  assert.equal(body.mobileUrl, undefined);
  assert.equal(body.qrSvg, undefined);
  assert.deepEqual(fs.readdirSync(registry), before);
  const boot = await (await fetch(app.url + '/api/bootstrap')).json();
  assert.equal(boot.lanUrl, null);
  assert.equal((await fetch(boot.previewOrigin + '/play/starforge-saga')).status, 200);
});

test('QR retries discover the LAN and preserve the previous share and origin across disconnects', async t => {
  let hosts = [];
  const { qr, registry } = await workbench(t, () => hosts);
  assert.equal((await qr()).status, 409);
  hosts = ['127.0.0.1']; // Explicit test transport, independent of physical adapters.
  const first = await qr();
  assert.equal(first.status, 200);
  const { mobileUrl, qrSvg } = await first.json();
  const origin = new URL(mobileUrl).origin;
  assert.match(qrSvg, /<svg/);
  const record = path.join(
    registry,
    fs.readdirSync(registry).find(name => name.endsWith('-lan.json'))
  );
  const saved = fs.readFileSync(record);

  for (const unavailable of [[], ['192.0.2.1']]) {
    hosts = unavailable;
    const failed = await qr('mist-ferry');
    assert.equal(failed.status, 409);
    assert.equal((await failed.json()).mobileUrl, undefined);
    assert.deepEqual(fs.readFileSync(record), saved);
    assert.equal((await fetch(origin + '/games-live/starforge-saga/boot.json')).status, 200);
    assert.equal((await fetch(origin + '/games-live/mist-ferry/boot.json')).status, 404);
  }

  hosts = ['127.0.0.1'];
  const next = await qr('mist-ferry');
  assert.equal(next.status, 200);
  assert.equal((await next.json()).mobileUrl, origin + '/play/mist-ferry');
  assert.deepEqual(fs.readFileSync(record), saved);
  assert.equal((await fetch(origin + '/games-live/starforge-saga/boot.json')).status, 404);
});

test('A previously saved loopback QR cannot block the first available LAN share', async t => {
  let hosts = [];
  const { qr, registry } = await workbench(t, () => hosts);
  const local = fs.readdirSync(registry).find(name => name.endsWith('-local.json'));
  const legacy = path.join(registry, local.replace('-local.json', '-lan.json'));
  const previous = JSON.stringify({ host: '127.0.0.1', port: 4778 }) + '\n';
  fs.writeFileSync(legacy, previous);
  assert.equal((await qr()).status, 409);
  // The new origin needs a different host from the saved IPv4 literal. A stock macOS
  // loopback interface cannot bind 127.0.0.2, so use its local hostname there.
  hosts = [process.platform === 'darwin' ? 'localhost' : '127.0.0.2'];
  const online = await qr();
  assert.equal(online.status, 200);
  const address = new URL((await online.json()).mobileUrl);
  assert.equal(address.hostname, hosts[0]);
  const current = legacy.replace(/-lan\.json$/, '-lan-ipv4.json');
  assert.deepEqual(JSON.parse(fs.readFileSync(current, 'utf8')), { host: hosts[0], port: Number(address.port) });
  assert.equal(fs.readFileSync(legacy, 'utf8'), previous);
});

test('QR panel shows an actionable offline state and recovers without reopening', {
  skip: !process.env.WING_TEST_BROWSER_EXE && 'Set WING_TEST_BROWSER_EXE to run the Wing UI'
}, async t => {
  const { chromium } = await import('playwright-core');
  let hosts = [];
  const { app } = await workbench(t, () => hosts);
  const browser = await chromium.launch({ executablePath: process.env.WING_TEST_BROWSER_EXE, headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage();
  // Exercise this checkout's UI without replacing another build in Wing/dist.
  const { build } = await import('vite');
  const { output } = await build({ root: ROOT_DIR, configFile: false, logLevel: 'silent', build: { write: false } });
  const ui = new Map(output.map(file => [file.fileName, file]));
  await page.route(app.url + '/**', route => {
    const pathname = new URL(route.request().url()).pathname.slice(1);
    const file = ui.get(pathname || 'index.html');
    if (!file) return route.continue();
    if (file.type === 'chunk') return route.fulfill({ contentType: 'text/javascript', body: file.code });
    return route.fulfill({ contentType: file.fileName.endsWith('.css') ? 'text/css' : 'text/html', body: file.source });
  });
  await page.goto(app.url);
  await page.getByTestId('open-mobile-qr').click();
  const error = page.getByTestId('mobile-qr-error');
  await error.waitFor();
  assert.match(await error.innerText(), /局域网/);
  assert.equal(await page.getByTestId('mobile-play-url').count(), 0);
  assert.equal(await page.getByTestId('mobile-qr-svg').count(), 0);
  hosts = ['127.0.0.1'];
  await page.getByTestId('retry-mobile-qr').click();
  const url = page.getByTestId('mobile-play-url');
  await url.waitFor();
  assert.match(await url.inputValue(), /\/play\/starforge-saga$/);
  assert.equal(await error.count(), 0);
  assert.equal(await page.getByTestId('mobile-qr-svg').locator('svg').count(), 1);

  const savedUrl = await url.inputValue();
  hosts = [];
  await page.getByRole('button', { name: '关闭手机试玩' }).click();
  await page.getByTestId('open-mobile-qr').click();
  await error.waitFor();
  assert.equal(await url.count(), 0);
  assert.equal(await page.getByTestId('mobile-qr-svg').count(), 0);
  assert.ok((await page.getByTestId('mobile-qr-last-share').innerText()).includes(savedUrl));
  hosts = ['127.0.0.1'];
  await page.getByTestId('retry-mobile-qr').click();
  await url.waitFor();
  assert.equal(await url.inputValue(), savedUrl);
});

// SPDX-License-Identifier: Apache-2.0
// An exported game once players play it: what it tells its maker, and what a player sees when an error stops it. A
// game had frozen on its last picture when an error stopped it, and its maker never learned where players stopped.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { unzipSync } from 'fflate';
import { exportProjectSourceZip } from '../server/exporter.mjs';
import { privacyNote, readRelease, releaseBoot, writeRelease } from '../server/release-kit.mjs';

const wing = fileURLToPath(new URL('../', import.meta.url));
const skip = !process.env.WING_TEST_BROWSER_EXE && 'Set WING_TEST_BROWSER_EXE to play the exported game in Chromium';

const GAME = `import { wingPlay } from '/runtime/wing-sdk.mjs';
await wingPlay({
  width: 960,
  height: 540,
  async setup(game, wing) {
    wing.scenes.register('title', {
      pause: false,
      setup(g, w) { g.text('潮汐', { x: 480, y: 200 }); }
    });
    wing.scenes.register('beach', {
      setup(g, w) {
        g.text('海湾', { x: 480, y: 200 });
        w.commercial.track('level_start', { level: 1, name: '海湾' });
      }
    });
    await wing.scenes.start('title', game);
    globalThis.__goBeach = () => wing.scenes.goto('beach');
  },
  update() {
    if (globalThis.__boom) throw new Error('boom in the tide');
  }
});
`;

function project(t, release) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-live-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dir, 'wing.project.json'), JSON.stringify({ id: 'tide', title: '潮汐', mode: '2d' }));
  fs.writeFileSync(path.join(dir, 'slots.json'), JSON.stringify({ slots: [] }));
  fs.writeFileSync(path.join(dir, 'tables.json'), JSON.stringify({}));
  fs.writeFileSync(path.join(dir, 'game.mjs'), GAME);
  if (release) fs.writeFileSync(path.join(dir, 'release.json'), JSON.stringify(release));
  return dir;
}

test('a report address is https, or http on this machine, and the privacy note says where the record goes', t => {
  const dir = project(t, { version: '1.0.0' });
  assert.throws(() => writeRelease(dir, { analyticsUrl: 'http://example.com/collect' }), /https:\/\//);
  assert.equal(
    writeRelease(dir, { analyticsUrl: 'http://127.0.0.1:9/collect' }).analyticsUrl,
    'http://127.0.0.1:9/collect'
  );
  const release = writeRelease(dir, { analyticsUrl: 'https://stats.example.com/tide' });
  assert.deepEqual(releaseBoot(release), { version: '1.0.0', analytics: { url: 'https://stats.example.com/tide' } });
  const note = privacyNote(release, { network: false }, 'zh');
  assert.match(note, /游戏会把匿名的游玩记录发送到 stats\.example\.com/);
  assert.doesNotMatch(note, /游戏不连接网络/);
  assert.match(privacyNote(release, {}, 'en'), /anonymous record of play to stats\.example\.com/);
  // Without an address the game reports nothing, and its boot says so.
  assert.deepEqual(releaseBoot(readRelease(project(t, null))), { version: '1.0.0' });
});

test('an exported game reports its screens, moments and errors, and a stopped game offers to start again', {
  skip
}, async t => {
  // A site serving the exported game from its root, which also collects its reports.
  const site = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-live-site-'));
  t.after(() => fs.rmSync(site, { recursive: true, force: true }));
  const batches = [];
  const types = { '.html': 'text/html; charset=utf-8', '.mjs': 'text/javascript', '.js': 'text/javascript' };
  const server = http.createServer((req, res) => {
    if (req.url === '/collect' && req.method === 'POST') {
      let body = '';
      req.on('data', chunk => (body += chunk));
      req.on('end', () => {
        batches.push(JSON.parse(body));
        res.writeHead(204);
        res.end();
      });
      return;
    }
    const url = decodeURIComponent(new URL(req.url, 'http://site').pathname);
    const file = path.join(site, url === '/' ? 'index.html' : url);
    if (!file.startsWith(site) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.writeHead(404);
      res.end();
      return;
    }
    res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream' });
    res.end(fs.readFileSync(file));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const origin = `http://127.0.0.1:${server.address().port}`;

  const dir = project(t, { version: '2.1.0', analyticsUrl: `${origin}/collect` });
  const files = unzipSync(
    await exportProjectSourceZip({
      projectDir: dir,
      vendorDir: path.join(wing, 'vendor'),
      sdkPath: path.join(wing, 'public/runtime/wing-sdk.mjs')
    })
  );
  for (const [name, bytes] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(site, name)), { recursive: true });
    fs.writeFileSync(path.join(site, name), bytes);
  }

  const { chromium } = await import('playwright-core');
  const browser = await chromium.launch({ executablePath: process.env.WING_TEST_BROWSER_EXE, headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.goto(origin + '/');
  await page.waitForFunction(() => typeof globalThis.__goBeach === 'function', null, { timeout: 30000 });
  await page.evaluate(() => globalThis.__goBeach());
  await page.waitForTimeout(300);
  // An error stops the game: the report is sent at once, and the player is told their saves are safe.
  await page.evaluate(() => {
    globalThis.__boom = true;
  });
  await page.waitForSelector('#wing-crash-screen', { timeout: 10000 });
  assert.equal(
    await page.textContent('#wing-crash-screen'),
    '游戏出了点问题你的存档和设置都还在。重新开始就能接着玩。重新开始'
  );
  const reported = async name => {
    const deadline = Date.now() + 10000;
    while (Date.now() < deadline) {
      const found = batches.flatMap(batch => batch.events).find(event => event.event === name);
      if (found) return found;
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    return null;
  };
  const error = await reported('error');
  assert.ok(error, JSON.stringify(batches));
  assert.equal(error.props.message, 'boom in the tide');
  assert.equal(error.props.screen, 'beach');
  const events = batches.flatMap(batch => batch.events).map(event => event.event);
  assert.deepEqual(events.slice(0, 4), ['session_start', 'screen', 'screen', 'level_start']);
  assert.deepEqual(
    batches
      .flatMap(batch => batch.events)
      .filter(event => event.event === 'screen')
      .map(event => event.props.id),
    ['title', 'beach']
  );
  assert.deepEqual(batches.flatMap(batch => batch.events).find(event => event.event === 'level_start').props, {
    level: 1,
    name: '海湾'
  });
  for (const batch of batches) {
    assert.equal(batch.game, 'tide');
    assert.equal(batch.version, '2.1.0');
    assert.match(batch.session, /^[a-z0-9]+-[a-z0-9]+$/);
  }
  // Starting again reloads the page, and the game plays on.
  await Promise.all([page.waitForEvent('load'), page.click('#wing-crash-screen button')]);
  await page.waitForFunction(() => typeof globalThis.__goBeach === 'function', null, { timeout: 30000 });
  assert.equal(await page.$('#wing-crash-screen'), null);
});

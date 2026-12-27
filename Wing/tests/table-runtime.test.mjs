// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { once } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { WebSocket } from 'ws';
import { unzipSync, strFromU8 } from 'fflate';
import { createWingServer } from '../server/index.mjs';
import { verifyWeappBundleInJsvmSandbox } from '../server/weapp-adapter.mjs';

const base = {
  items: {
    label: '商品',
    rows: [
      { id: 'tea', price: 8, bonus: { rate: 1 }, rare: true },
      { id: 'water', price: 2 }
    ]
  },
  strings: [{ id: 'title', zh: '茶馆', en: 'Tea room' }]
};
const next = {
  items: {
    label: '商品',
    rows: [
      { id: 'water', price: 2 },
      { id: 'tea', price: 3, bonus: { rate: 2 } }
    ]
  },
  strings: [{ id: 'sale', zh: '特价 </script >', en: 'Sale' }]
};
const game = `import { wingPlay } from '@egret/wing/runtime';
await wingPlay({
  width: 360, height: 640,
  setup(game, wing) {
    const items = wing.table('items');
    const tea = items.find(row => row.id === 'tea');
    const deal = { items, tea, bonus: tea.bonus, total: tea.price * tea.bonus.rate };
    if (window.__WING_INLINE_BOOT__ && deal.total !== 6) throw Error('Stale price in export');
    game.text(String(deal.total), { x: 50, y: 50 });
    wing.table('extras', [{ id: 'milk', price: 1 }]);
    wing.onTable('items', rows => {
      deal.change = [rows === items, items.includes(tea), tea.price, deal.bonus.rate, wing.text('sale')];
    });
    wing.text('title');
    window.deal = deal;
  }
});`;

async function project(t, template = false, linked = false) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-table-'));
  const previous = process.env.EGRET_WING_HOME;
  let app;
  t.after(async () => {
    try {
      await app?.close();
    } finally {
      if (previous === undefined) delete process.env.EGRET_WING_HOME;
      else process.env.EGRET_WING_HOME = previous;
      fs.rmSync(home, { recursive: true, force: true });
    }
  });
  process.env.EGRET_WING_HOME = home;
  const gamesRoot = path.join(home, 'games');
  if (linked) {
    const physical = path.join(home, 'physical');
    fs.mkdirSync(physical);
    fs.symlinkSync(physical, gamesRoot, 'junction');
  }
  const id = template ? 'five-lanterns' : 'tea-room';
  const dir = path.join(gamesRoot, id);
  const file = path.join(dir, 'tables.json');
  fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'wing.project.json'),
    JSON.stringify({ id, title: 'Tea room', mode: '2d', revision: 1 })
  );
  fs.writeFileSync(path.join(dir, 'tuning.json'), '{"parameters":[]}');
  fs.writeFileSync(path.join(dir, 'game.mjs'), "import './src/main.ts';");
  fs.writeFileSync(path.join(dir, 'src/main.ts'), game);
  fs.writeFileSync(file, JSON.stringify(base));
  // The phone preview runs over a local test socket, without opening a real network interface.
  app = await createWingServer({ gamesRoot, protectTemplates: template, port: 0, getLanHosts: () => ['127.0.0.1'] });
  const { previewOrigin } = await (await fetch(app.url + '/api/bootstrap')).json();
  const url = (key = id) => app.url + '/api/projects/' + key;
  const save = (data, key) =>
    fetch(url(key) + '/tables', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: typeof data === 'string' ? data : JSON.stringify(data)
    });
  return { home, id, file, url, save, previewOrigin, workbench: app.url };
}

test('table edits validate before copying, preserve omitted sheets and refuse stale writes', async t => {
  const { home, id, file, url, save, previewOrigin } = await project(t, true);
  for (const bad of [
    '{',
    {},
    { tables: [] },
    { tables: {} },
    { tables: { items: { rows: false } } },
    '{"tables":{"items":[{"price":1e999}]}}',
    '{"tables":{"items":[{"__proto__":{"x":1}}]}}'
  ]) {
    const response = await save(bad);
    assert.equal(response.status, 400);
    assert.equal((await response.json()).code, 'TABLES_INVALID');
  }
  assert.equal((await save({ tables: next, baseTables: {} })).status, 409);
  assert.deepEqual(fs.readdirSync(path.join(home, 'projects')), []);
  const saved = await (await save({ tables: { items: next.items }, baseTables: base })).json();
  const copy = saved.projectId;
  assert.equal(saved.autoForked, true);
  assert.notEqual(copy, id);
  assert.ok(saved.projects.some(p => p.id === copy));
  assert.equal(fs.readFileSync(file, 'utf8'), JSON.stringify(base));
  const expected = { ...base, items: next.items };
  assert.deepEqual(saved.tables, expected);
  const stale = await save({ tables: base, baseTables: base }, copy);
  assert.equal(stale.status, 409);
  assert.equal((await stale.json()).code, 'TABLES_CONFLICT');
  for (const route of [url(copy), url(copy) + '/boot', previewOrigin + '/games-live/' + copy + '/boot.json']) {
    assert.deepEqual((await (await fetch(route)).json()).tables, expected, route);
  }
});

test('unsafe integers are refused before a save can round an unrelated identifier', async t => {
  const { file, save, url } = await project(t);
  const original = fs.readFileSync(file);
  // Keep the JSON token literal here. Stringifying a JavaScript number would round it before it reaches Wing.
  const unsafe = '{"items":[{"id":9007199254740993,"price":8}]}';
  const invalid = await save('{"tables":' + unsafe + '}');
  assert.equal(invalid.status, 400);
  assert.equal((await invalid.json()).code, 'TABLES_INVALID');
  assert.deepEqual(fs.readFileSync(file), original);
  fs.writeFileSync(file, unsafe);
  const result = await save({ tables: { strings: next.strings } });
  assert.equal(result.ok, false);
  assert.match((await result.json()).error, /字符串/);
  assert.deepEqual(fs.readFileSync(file), Buffer.from(unsafe));

  const safe = {
    items: [{ id: '9007199254740993', price: 8.25, limits: [Number.MIN_SAFE_INTEGER, Number.MAX_SAFE_INTEGER] }]
  };
  fs.writeFileSync(file, JSON.stringify(safe));
  assert.equal((await save({ tables: { strings: next.strings } })).status, 200);
  assert.deepEqual((await (await fetch(url() + '/boot')).json()).tables.items, safe.items);
});

test('table nesting is bounded before project serialization', async t => {
  const { file, save } = await project(t);
  // The root object, row array and row object add three levels of their own.
  const body = n => '{"tables":{"items":[{"bonus":' + '['.repeat(n) + '1' + ']'.repeat(n) + '}]}}';
  assert.equal((await save(body(61))).status, 200);
  const before = fs.readFileSync(file);
  for (const levels of [62, 10000]) {
    assert.equal((await save(body(levels))).status, 400);
    assert.deepEqual(fs.readFileSync(file), before);
  }
});

test('browser and mini-game exports all use the saved rows', async t => {
  const { url, save } = await project(t);
  assert.equal((await save({ tables: next })).status, 200);
  const exported = name => fetch(url() + '/export/' + name);
  const boot = html => JSON.parse(/window\.__WING_INLINE_BOOT__ = (.*);\n/.exec(html)[1]);
  const html = await (await exported('playable.html')).text();
  assert.deepEqual(boot(html).tables, next);
  for (const archive of ['source.zip', 'wechat-minigame.zip', 'douyin-minigame.zip']) {
    const response = await exported(archive);
    assert.equal(response.status, 200, archive);
    const bytes = new Uint8Array(await response.arrayBuffer());
    const files = unzipSync(bytes);
    assert.deepEqual(JSON.parse(strFromU8(files['tables.json'])), next, archive);
    if (archive === 'source.zip') assert.deepEqual(boot(strFromU8(files['index.html'])).tables, next);
    else {
      const result = await verifyWeappBundleInJsvmSandbox(bytes, archive.startsWith('douyin') ? 'douyin' : 'wechat');
      assert.ok(result.ok, JSON.stringify(result.errors));
    }
  }
});

test('a broken table file is neither overwritten nor exported as an empty game', async t => {
  const { file, url, save, previewOrigin, id } = await project(t);
  for (const invalid of ['{"items":', '{"items":{"rows":42}}']) {
    fs.writeFileSync(file, invalid);
    assert.equal((await save({ tables: next })).ok, false);
    assert.equal(fs.readFileSync(file, 'utf8'), invalid);
    assert.equal((await fetch(previewOrigin + '/games-live/' + id + '/boot.json')).ok, false);
    for (const archive of ['playable.html', 'source.zip', 'wechat-minigame.zip']) {
      const response = await fetch(url() + '/export/' + archive);
      assert.equal(response.ok, false);
      assert.match((await response.json()).error, /tables\.json/);
    }
  }
  fs.unlinkSync(file);
  assert.deepEqual((await (await fetch(url() + '/boot')).json()).tables, {});
  assert.equal((await save({ baseTables: {}, tables: next })).status, 200);
});

test('a phone snapshot follows a workspace alias but cannot follow its replacement', async t => {
  const { workbench, id, home, url } = await project(t, false, true);
  const share = await fetch(workbench + '/api/mobile-qr?project=' + id);
  assert.equal(share.status, 200);
  const { mobileUrl } = await share.json();
  const boot = new URL('/games-live/' + id + '/boot.json?sync=1', mobileUrl);
  assert.deepEqual((await (await fetch(boot)).json()).tables, base);
  const endpoint = new URL('/ws?project=' + id + '&sync=1', mobileUrl);
  endpoint.protocol = 'ws:';
  const socket = new WebSocket(endpoint);
  try {
    const signal = AbortSignal.timeout(5000);
    const [payload] = await Promise.race([once(socket, 'message', { signal }), once(socket, 'close', { signal })]);
    assert.notEqual(typeof payload, 'number', 'the preview closed before sending its snapshot: ' + payload);
    const snapshot = JSON.parse(payload);
    assert.equal(snapshot.event, 'slot-snapshot');
    assert.equal(snapshot.projectId, id);
    assert.ok(snapshot.epoch);

    const alias = path.join(home, 'games');
    const replacement = path.join(home, 'replacement');
    fs.cpSync(fs.realpathSync.native(alias), replacement, { recursive: true });
    fs.writeFileSync(path.join(replacement, id, 'tables.json'), JSON.stringify(next));
    fs.unlinkSync(alias);
    fs.symlinkSync(replacement, alias, 'junction');
    // The next four-second watermark must revoke an already connected preview.
    const [[code], local, remote] = await Promise.all([
      once(socket, 'close', { signal: AbortSignal.timeout(8000) }),
      fetch(url() + '/boot'),
      fetch(boot)
    ]);
    assert.deepEqual((await local.json()).tables, next);
    assert.equal(remote.status, 404);
    assert.equal(code, 1008);
  } finally {
    socket.terminate();
  }
});

const skip = !process.env.WING_TEST_BROWSER_EXE && 'Set WING_TEST_BROWSER_EXE to play the stage in Chromium';

test('a live edit reaches cached rows before callbacks and setup recomputes on restart and export', {
  skip
}, async t => {
  const { id, url, previewOrigin, save, home, file } = await project(t);
  const { chromium } = await import('playwright-core');
  const browser = await chromium.launch({ executablePath: process.env.WING_TEST_BROWSER_EXE, headless: true });
  try {
    const page = await browser.newPage();
    await page.addInitScript(() =>
      window.addEventListener('wing-stage-event', ({ detail }) => {
        if (detail.type === 'tables-discovered') window.discovered = detail;
      })
    );
    const stage = previewOrigin + '/stage.html?project=' + id;
    await page.goto(stage);
    await page.waitForFunction(() => window.deal || window.__stageBootError);
    assert.equal(await page.evaluate(() => window.deal?.total), 8, await page.evaluate(() => window.__stageBootError));
    const seen = await page.evaluate(tables => {
      window.__wingController.patchTables(tables);
      return { items: window.deal.items, change: window.deal.change, discovered: window.discovered };
    }, next);
    assert.deepEqual(seen.change, [true, true, 3, 2, '特价 </script >']);
    assert.deepEqual(seen.items, next.items.rows);
    assert.equal(seen.discovered.tableId, 'extras');
    assert.deepEqual(seen.discovered.rows, [{ id: 'milk', price: 1 }]);
    assert.equal((await save({ tables: next, baseTables: base })).status, 200);
    const exported = path.join(home, 'playable.html');
    fs.writeFileSync(exported, await (await fetch(url() + '/export/playable.html')).text());
    for (const target of [stage, pathToFileURL(exported).href]) {
      await page.goto(target);
      await page.waitForFunction(() => window.deal || window.__stageBootError);
      assert.equal(await page.evaluate(() => window.deal?.total), 6);
    }
    fs.writeFileSync(file, '{');
    await page.goto(stage);
    await page.waitForFunction(() => window.__stageBootError || window.deal);
    assert.match(await page.evaluate(() => window.__stageBootError), /boot\.json/);
  } finally {
    await browser.close();
  }
});

test('saving from the workbench restarts both the local game and the paired phone preview', { skip }, async t => {
  const { workbench, id, file } = await project(t);
  const { mobileUrl } = await (await fetch(workbench + '/api/mobile-qr?project=' + id)).json();
  const { chromium } = await import('playwright-core');
  const browser = await chromium.launch({ executablePath: process.env.WING_TEST_BROWSER_EXE, headless: true });
  try {
    const desk = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const phone = await browser.newPage({ viewport: { width: 390, height: 844 } });
    const stage = page =>
      page.waitForEvent('framenavigated', frame => frame.url().includes('/stage.html?project=' + id));
    const total = async (frame, expected) => {
      await frame.waitForFunction(() => window.deal || window.__stageBootError);
      assert.equal(await frame.evaluate(() => window.deal?.total), expected);
    };
    const [local, remote] = await Promise.all([stage(desk), stage(phone), desk.goto(workbench), phone.goto(mobileUrl)]);
    await Promise.all([total(local, 8), total(remote, 8)]);
    await phone.waitForFunction(() => document.querySelector('#hud-status').textContent.includes('跨屏同步'));
    const get = id => desk.getByTestId(id);
    await get('dock-tab-tuning').click();
    await get('subtab-tables').click();
    await get('table-select').locator('option[value="extras"]').waitFor({ state: 'attached' });
    await get('table-select').selectOption('items');
    await get('cell-items-0-price').fill('3');
    await get('cell-items-0-bonus.rate').fill('2');
    await Promise.all([total(local, 8), total(remote, 8)]);
    const [edited, synced] = await Promise.all([stage(desk), stage(phone), get('table-save').click()]);
    await Promise.all([total(edited, 6), total(synced, 6)]);
    const stored = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.equal(Object.hasOwn(stored, 'extras'), false);
    assert.deepEqual(stored.strings, base.strings);
    await get('table-undo-save').click();
    assert.equal(await get('cell-items-0-price').inputValue(), '8');
  } finally {
    await browser.close();
  }
});

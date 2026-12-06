// Exercise the actual Wing entry, texture mounts and touch input in a fresh browser.
// Set WING_RUNTIME_ROOT to a Wing export containing runtime/ and vendor/, and
// WING_STUDIO_ROOT to the Egret Wing installation. CHROME_PATH is optional.
// --new-dish also uses its native Preview server. WING_PREVIEW_ROOT may point
// to a separate Wing installation containing public/, server/ and its dependencies.
import assert from 'node:assert/strict';
import http from 'node:http';
import { gzipSync } from 'node:zlib';
import { readFile, stat } from 'node:fs/promises';
import { resolve, extname, dirname, relative, isAbsolute } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';

const root = fileURLToPath(new URL('../', import.meta.url));
const studio = process.env.WING_STUDIO_ROOT;
const runtime = process.env.WING_RUNTIME_ROOT;
if (!studio || !runtime) throw Error('Set WING_STUDIO_ROOT and WING_RUNTIME_ROOT.');
const { transpileModuleForLiveStage } = await import(pathToFileURL(resolve(studio, 'server/ts-modular.mjs')).href);
const require = createRequire(import.meta.url);
const { chromium } = require(
  require.resolve('playwright', { paths: [root, resolve(dirname(process.execPath), '..')] })
);
const extension = process.argv.includes('--new-dish');
const readJson = async name => JSON.parse(await readFile(resolve(root, name), 'utf8'));
const [meta, tables, tuning] = await Promise.all(['wing.game.json', 'tables.json', 'tuning.json'].map(readJson));
const boot = {
  projectId: 'night-market-opening-check',
  seed: 'opening',
  title: meta.title,
  language: 'zh',
  kinds: [],
  slots: Object.fromEntries(meta.slots.filter(s => s.file).map(s => [s.id, '/' + s.file])),
  tables,
  layout: { overrides: {}, props: [] },
  tuning: Object.fromEntries(tuning.parameters.map(p => [p.key, p.value])),
  sounds: Object.fromEntries(meta.slots.filter(s => s.sounds).map(s => [s.id, s.sounds]))
};
const imports = { '@egret/wing/runtime': '/runtime/wing-sdk.mjs', '@egret/2d': '/vendor/egret/egret2d.mjs' };
const html =
  '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,"><style>html,body{margin:0;overflow:hidden}</style></head><body><script>window.__WING_STANDALONE_EGRET__=true;window.__WING_INLINE_BOOT__=' +
  JSON.stringify(boot).replaceAll('<', '\\u003c') +
  ';</script><script type="importmap">' +
  JSON.stringify({ imports }) +
  '</script><script type="module" src="/game.mjs"></script></body></html>';
const mime = {
  '.ts': 'application/javascript',
  '.mjs': 'application/javascript',
  '.png': 'image/png',
  '.wav': 'audio/wav'
};
const errors = [];
const server = http.createServer(async (req, res) => {
  try {
    const route = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    if (route === '/') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Encoding': 'gzip' });
      res.end(gzipSync(html));
      return;
    }
    const base = /^\/(vendor|runtime)\//.test(route) ? runtime : root;
    const file = resolve(base, '.' + route);
    const inside = relative(base, file);
    if (!inside || isAbsolute(inside) || inside.startsWith('..')) throw Error('Invalid path');
    let body;
    if (base === root && (file.endsWith('.ts') || file.endsWith('.mjs')))
      body = transpileModuleForLiveStage(file, root);
    else body = await readFile(file);
    const code = /\.(?:ts|mjs)$/.test(file);
    res.writeHead(200, {
      'Content-Type': mime[extname(file)] ?? 'application/octet-stream',
      'Cache-Control': 'no-store',
      ...(code ? { 'Content-Encoding': 'gzip' } : {})
    });
    res.end(code ? gzipSync(body) : body);
  } catch (e) {
    errors.push(String(e));
    res.writeHead(404);
    res.end();
  }
});
await new Promise((ok, fail) => server.once('error', fail).listen(0, '127.0.0.1', ok));
let browser;
try {
  browser = await chromium.launch({
    headless: true,
    executablePath: process.env.CHROME_PATH || undefined,
    args: [
      '--use-gl=angle',
      '--use-angle=swiftshader',
      '--enable-unsafe-swiftshader',
      '--autoplay-policy=no-user-gesture-required'
    ]
  });
  const page = await browser.newPage({
    viewport: { width: 450, height: 800 },
    deviceScaleFactor: 1,
    hasTouch: true,
    isMobile: true
  });
  page.on('pageerror', e => errors.push(String(e)));
  page.on('console', m => {
    if (m.type() === 'error' || (m.type() === 'warning' && /dispose|late slot/i.test(m.text()))) errors.push(m.text());
  });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
  await cdp.send('Network.emulateNetworkConditions', {
    offline: false,
    latency: 30,
    downloadThroughput: 2_000_000 / 8,
    uploadThroughput: 1_000_000 / 8
  });
  await page.goto('http://127.0.0.1:' + server.address().port, { waitUntil: 'commit' });
  await page.waitForFunction(() => window.__wingController?.runtime.latestState?.scene === 'title', null, {
    timeout: 60000
  });
  const starter = tables.items.rows.find(i => i.id === tables.openingStock.rows[0].item).slot;
  await page.waitForFunction(
    ids => {
      const art = window.__wingController.getSlotArt();
      return ids.every(id => art.shown.includes(id) && !art.standIns.includes(id));
    },
    ['prep-board', 'bay-skyline', 'bay-quay', 'pier-lamp-lit', 'stall-a1', starter]
  );
  const stats = await page.evaluate(() => {
    const assets = performance
      .getEntriesByType('resource')
      .filter(r => r.name.includes('/assets/') && r.name.endsWith('.png'));
    return {
      network: { downloadMbps: 2, uploadMbps: 1, latencyMs: 30, cache: 'disabled', textCompression: 'gzip' },
      readyMs: Math.round(performance.now()),
      openingPngCount: assets.length,
      openingPngBytes: assets.reduce((n, r) => n + r.encodedBodySize, 0),
      files: assets.map(r => r.name.split('/').pop())
    };
  });
  for (const later of ['receipt-paper.png', 'calendar-paper.png', 'finale-frame.png', 'stall-a2.png', 'food-a10.png'])
    assert.ok(!stats.files.includes(later), later);
  if (!extension) {
    const { loadData } = await import('../src/data.ts');
    const { createState } = await import('../src/state.ts');
    const { openingArt, sceneArt } = await import('../src/scene-art.ts');
    const data = loadData({ table: id => tables[id].rows }),
      initial = createState(data);
    const files = new Map(meta.slots.map(s => [s.id, s.file]));
    const totalBytes = async ids =>
      (await Promise.all(ids.map(id => stat(resolve(root, files.get(id)))))).reduce((n, f) => n + f.size, 0);
    assert.ok((await totalBytes(openingArt(initial, data))) < 320_000, 'blocking PNG budget');
    assert.ok((await totalBytes(sceneArt('title', initial, data))) < 400_000, 'all title PNGs');
    assert.ok(stats.openingPngBytes < 400_000, 'fresh counter PNG transfer budget');
  }
  const [a, b] = await page.evaluate(
    ({ positions, layout }) => {
      const r = document.querySelector('canvas').getBoundingClientRect();
      return positions.map(p => ({
        x: r.left + ((layout.x + (p.col - 0.5) * layout.cellWidth) * r.width) / 450,
        y: r.top + ((layout.y + (p.row - 0.5) * layout.cellHeight) * r.height) / 800
      }));
    },
    { positions: tables.openingStock.rows.slice(0, 2), layout: tables.boardLayouts.rows[0] }
  );
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [a] });
  for (let i = 1; i <= 8; i++)
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{ x: a.x + ((b.x - a.x) * i) / 8, y: a.y + ((b.y - a.y) * i) / 8 }]
    });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.waitForFunction(() => window.__wingController.wing.progress.load('auto')?.tutorialStep >= 1);
  stats.firstSuccessfulDragMs = await page.evaluate(() => Math.round(performance.now()));
  await page.waitForFunction(() => window.__wingController.runtime.latestState?.scene === 'market');
  const saved = await page.evaluate(() => window.__wingController.wing.progress.load('auto'));
  const layout = tables.boardLayouts.rows[0];
  const cell = pos => (pos.row - 1) * layout.columns + pos.col - 1;
  const [from, to] = tables.openingStock.rows;
  assert.equal(saved.board[cell(from)], null);
  assert.equal(saved.board[cell(to)], tables.items.rows.find(row => row.id === to.item).next);
  const merged = tables.items.rows.find(row => row.id === saved.board[cell(to)]).slot;
  await page.waitForFunction(id => {
    const art = window.__wingController.getSlotArt();
    return (
      !art.standIns.length &&
      [id, 'bay-skyline', 'bay-quay', 'prep-board', 'keeper-ruo', 'guest-zhou'].every(slot => art.shown.includes(slot))
    );
  }, merged);
  if (process.env.WING_CAPTURE_DIR)
    await page.screenshot({ path: resolve(process.env.WING_CAPTURE_DIR, 'mobile-opening-merged.png') });
  const warnings = await page.evaluate(() => window.__wingController.runtime.warnings);
  assert.deepEqual(warnings, []);
  assert.deepEqual(errors, []);
  if (extension) {
    const { checkNewDishPreview } = await import('../tests/new-dish-preview.mjs');
    stats.displayedDish = await checkNewDishPreview(browser, root, process.env.WING_PREVIEW_ROOT || studio);
  }
  if (process.argv.includes('--phone')) {
    const { checkPhoneCounter } = await import('../tests/phone-counter.mjs');
    const origin = 'http://127.0.0.1:' + server.address().port;
    for (const language of ['zh', 'en']) await checkPhoneCounter(browser, origin, language);
    assert.deepEqual(errors, []);
  }
  if (process.argv.includes('--showcase')) {
    const tour = await browser.newPage({ viewport: { width: 450, height: 800 }, deviceScaleFactor: 1 });
    tour.on('pageerror', e => errors.push(String(e)));
    await tour.clock.install();
    await tour.goto('http://127.0.0.1:' + server.address().port + '/?autoplay=1');
    await tour.waitForFunction(() => window.__wingController?.runtime.latestState?.scene === 'title');
    const { captureFirstFireworks } = await import('../tests/capture-first-fireworks.mjs');
    stats.showcase = await captureFirstFireworks(tour, process.env.WING_CAPTURE_DIR || resolve(root, '.wing/check'));
    assert.deepEqual(await tour.evaluate(() => window.__wingController.runtime.warnings), []);
    assert.deepEqual(errors, []);
    await tour.close();
  }
  console.log(JSON.stringify(stats, null, 2));
} finally {
  await browser?.close();
  server.closeAllConnections();
  await new Promise(done => server.close(done));
}

// SPDX-License-Identifier: Apache-2.0
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { parseArgs } from 'node:util';
import assert from 'node:assert/strict';
import { PNG } from 'pngjs';
import { convertProject } from '../../../tools/egret-migrate/convert.mjs';
import { inspectEngineBundle } from '../../../tools/egret-migrate/doctor.mjs';
import { checkNodeVersion, isAllowedPlaywright, PLAYWRIGHT_RULE } from '../../../tools/lib/tool-versions.mjs';

const { values } = parseArgs({
  options: Object.fromEntries(
    ['legacy-libs', 'engine', 'esbuild', 'playwright', 'browser', 'out'].map(name => [name, { type: 'string' }])
  )
});
for (const key of ['legacy-libs', 'engine', 'esbuild', 'playwright', 'browser', 'out']) {
  if (!values[key]) throw new Error('Missing --' + key + ' for the inventory comparison.');
}
checkNodeVersion();
const engine = inspectEngineBundle(values.engine);
if (!engine?.version?.startsWith('7.')) {
  throw new TypeError('Expected --engine to name an egret2d.mjs bundle with an Egret 7 version banner.');
}
const fixture = import.meta.dirname;
const template = path.resolve(fixture, '../egret-migrate-eui/project');
const originalLibs = fs.realpathSync(values['legacy-libs']);
const esbuild = (await import(pathToFileURL(fs.realpathSync(values.esbuild)).href)).default;
assert.equal(esbuild.version, '0.27.4');
const playwright = fs.realpathSync(values.playwright);
const driver = JSON.parse(fs.readFileSync(path.join(path.dirname(playwright), 'package.json'), 'utf8'));
if (!['playwright', 'playwright-core'].includes(driver.name) || !isAllowedPlaywright(driver.version)) {
  throw new TypeError('Supply the entry module of Playwright ' + PLAYWRIGHT_RULE + '.');
}
const module = await import(pathToFileURL(playwright).href);
const chromium = module.chromium ?? module.default?.chromium;
if (typeof chromium?.launch !== 'function') throw new TypeError('Expected the Chromium Playwright entry.');
const browserPath = fs.realpathSync(values.browser);
const dir = path.resolve(values.out),
  legacy = path.join(dir, 'legacy'),
  target = path.join(dir, 'target');
const inside = (root, dir) => {
  const relative = path.relative(root, dir);
  return !relative || (relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative));
};
if (inside(fixture, dir) || inside(originalLibs, dir))
  throw new Error('Choose a new evidence directory outside the fixture and original SDK.');
const admitted = new Map([
  ['egret/egret.js', '032c11f385165b66b4a4bbcd4e199f0ae07aeeca359c0b5bb344067a4257c690'],
  ['egret/egret.web.js', '2236d4eb9f41db9e735220460b52073655781210b16b10c3f0231a547da0a7eb'],
  ['eui/eui.js', '146f21be584e6fab092d8d1a031b29b4b5d03e4f07ad4e77ba9c2dfd5b9c0686'],
  ['assetsmanager/assetsmanager.js', '2cdeff8fda9589b0e73702cf1cdb3694025b1f67a52f84f50ee04a12dc85aa2a']
]);
const runtimeFiles = new Map();
for (const [name, checksum] of admitted) {
  const bytes = fs.readFileSync(path.join(originalLibs, name));
  assert.equal(createHash('sha256').update(bytes).digest('hex'), checksum, 'Unexpected Egret 5.2.7 runtime: ' + name);
  runtimeFiles.set('libs/modules/' + name, bytes);
}
fs.mkdirSync(dir, { recursive: false });
fs.mkdirSync(legacy);
const props = JSON.parse(fs.readFileSync(path.join(template, 'egretProperties.json')));
props.modules = props.modules.filter(m => m.name !== 'dragonBones');
fs.writeFileSync(path.join(legacy, 'egretProperties.json'), JSON.stringify(props));
const manifest = JSON.parse(fs.readFileSync(path.join(template, 'manifest.json')));
manifest.initial = manifest.initial.filter(k => runtimeFiles.has(k));
fs.writeFileSync(path.join(legacy, 'manifest.json'), JSON.stringify(manifest));
for (const [entry, bytes] of runtimeFiles) {
  fs.mkdirSync(path.dirname(path.join(legacy, entry)), { recursive: true });
  fs.writeFileSync(path.join(legacy, entry), bytes);
}
for (const dest of ['src', 'bin-debug', 'resource/skins']) fs.mkdirSync(path.join(legacy, dest), { recursive: true });
const source = fs.readFileSync(path.join(fixture, 'Main.ts'), 'utf8');
fs.writeFileSync(path.join(legacy, 'src/Main.ts'), source);
fs.writeFileSync(
  path.join(legacy, 'bin-debug/Main.js'),
  (
    await esbuild.transform(source, {
      loader: 'ts',
      target: 'es2017',
      tsconfigRaw: { compilerOptions: { useDefineForClassFields: false } }
    })
  ).code
);
let html = fs
  .readFileSync(path.join(template, 'index.html'), 'utf8')
  .split('\n')
  .filter(line => !line.includes('dragonBones'))
  .join('\n');
fs.writeFileSync(
  path.join(legacy, 'index.html'),
  html
    .replace('Lantern Guardian', 'Dynamic stock list')
    .replace('window.Main=Main', 'window.StockBadge=StockBadge;window.StockRow=StockRow;window.Main=Main')
);
const names = ['StockRow', 'StockPanel'];
fs.writeFileSync(
  path.join(legacy, 'resource/default.thm.json'),
  JSON.stringify({ skins: {}, exmls: names.map(n => 'resource/skins/' + n + '.exml'), autoGenerateExmlsList: false })
);
fs.writeFileSync(path.join(legacy, 'resource/default.res.json'), JSON.stringify({ groups: [], resources: [] }));
for (const name of names)
  fs.copyFileSync(path.join(fixture, name + '.exml'), path.join(legacy, 'resource/skins', name + '.exml'));
fs.writeFileSync(
  path.join(legacy, 'NOTICE'),
  'Original Egret Migrate dynamic inventory fixture. Apache-2.0. Official Egret libraries remain under their original license.\n'
);
await convertProject({
  source: legacy,
  out: target,
  engine: engine.path,
  engineVersion: engine.version,
  expectedEngineSha256: engine.sha256,
  esbuild
});
const conversion = JSON.parse(fs.readFileSync(path.join(target, 'conversion.json'), 'utf8'));
assert.deepEqual(conversion.target, { version: engine.version, sha256: engine.sha256 });
const delivered = fs.readFileSync(path.join(target, 'web/egret2d.mjs'));
assert.equal(createHash('sha256').update(delivered).digest('hex'), engine.sha256);
const mime = {
  '.mjs': 'application/javascript',
  '.js': 'application/javascript',
  '.html': 'text/html',
  '.json': 'application/json',
  '.exml': 'text/xml'
};
const server = createServer((req, res) => {
  try {
    const name = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    if (name === '/favicon.ico') {
      res.writeHead(204).end();
      return;
    }
    const full = path.resolve(dir, '.' + name);
    if (!full.startsWith(dir + path.sep)) throw Error();
    res.setHeader('content-type', mime[path.extname(full)] ?? 'application/octet-stream');
    res.end(fs.readFileSync(full));
  } catch {
    res.statusCode = 404;
    res.end();
  }
});
await new Promise(ok => server.listen(0, '127.0.0.1', ok));
const report = {
  mode: 'Headless Chromium, automated pointer input',
  engineVersion: engine.version,
  engineSha256: engine.sha256,
  node: process.version,
  playwright: driver.version,
  esbuild: esbuild.version,
  runs: {}
};
let browser;
try {
  browser = await chromium.launch({ executablePath: browserPath });
  report.browser = browser.version();
  for (const [host, url] of [
    ['legacy', 'legacy/index.html'],
    ['converted', 'target/web/index.html']
  ]) {
    const context = await browser.newContext({ viewport: { width: 480, height: 720 }, deviceScaleFactor: 1 });
    const page = await context.newPage();
    const run = (report.runs[host] = { snapshots: [], errors: [], warnings: [] });
    page.on('pageerror', e => {
      run.errors.push(e.message);
      console.log(host, 'PAGE', e.message);
    });
    page.on('console', e => {
      if (e.type() === 'warning' || e.type() === 'error') {
        run.warnings.push(e.text());
        console.log(host, 'CONSOLE', e.text());
      }
    });
    await page.goto('http://127.0.0.1:' + server.address().port + '/' + url);
    await page.waitForFunction(() => globalThis.stockProbe?.snapshot().firstLabel === 'Rice', null, { timeout: 10000 });
    const take = async name => {
      await page.evaluate(() => new Promise(ok => requestAnimationFrame(() => requestAnimationFrame(ok))));
      const state = await page.evaluate(() => stockProbe.snapshot());
      run.snapshots.push({ name, ...state });
      const picture = await page.screenshot({ path: path.join(dir, host + '-' + name + '.png') });
      if (name === 'open') {
        // The lower corner is outside the stock panel and reveals the page through the old canvas.
        run.background = [...PNG.sync.read(picture).data.subarray(-4)];
      }
      console.log(host, name, state);
    };
    await take('open');
    await page.mouse.click(40, 94);
    await take('pick-tea');
    await page.evaluate(() => stockProbe.change());
    await take('change');
    await page.evaluate(() => stockProbe.scroll());
    await take('scroll');
    await page.mouse.click(40, 59);
    await take('pick-rice');
    await page.evaluate(() => stockProbe.reenter());
    await take('reenter');

    run.navigation = [];
    const navigate = async name => {
      await page.evaluate(() => new Promise(ok => requestAnimationFrame(() => requestAnimationFrame(ok))));
      const state = await page.evaluate(() => stockProbe.navigation());
      run.navigation.push({ name, ...state });
      await page.screenshot({ path: path.join(dir, host + '-' + name + '.png') });
      console.log(host, name, state);
    };
    await navigate('two-tabs');
    await page.mouse.click(160, 164);
    await navigate('tap-orders');
    await page.evaluate(() => stockProbe.expand(true));
    await navigate('add-stall');
    await page.evaluate(() => stockProbe.expand(false));
    await navigate('remove-stall');
    await page.evaluate(() => stockProbe.select(0));
    await navigate('select-cargo');

    // Keep the original six checkpoints and measure a separate, fixed-height virtual collection.
    await page.evaluate(() => stockProbe.openRange());
    run.range = [];
    for (const index of [0, 500, 999, 0]) {
      await page.evaluate(i => stockProbe.jumpTo(i), index);
      await page.waitForFunction(i => {
        const { center, label } = stockProbe.rangeState(i);
        return label === 'Lot ' + i && center && center[1] >= 44 && center[1] < 140;
      }, index);
      const before = await page.evaluate(i => stockProbe.rangeState(i), index);
      assert.equal(before.length, 1000);
      assert.ok(before.children <= 16 && before.created <= 32, 'Renderer allocation must stay bounded across jumps.');
      await page.mouse.click(...before.center);
      await page.waitForFunction(i => {
        const state = stockProbe.rangeState(i);
        return state.selected === i && state.lastTap === 'Lot ' + i;
      }, index);
      run.range.push({ index, ...await page.evaluate(i => stockProbe.rangeState(i), index) });
    }
    await context.close();
  }
  assert.deepEqual(report.runs.legacy.background, [16, 25, 38, 255]);
  assert.deepEqual(report.runs.converted.background, report.runs.legacy.background);
  assert.deepEqual(report.runs.legacy.snapshots, report.runs.converted.snapshots);
  // Removing a preceding page in 5.2.7 shifts the tab twice and leaves two rows highlighted.
  // Retain those observations. The migrated highlight must follow the one visible page.
  for (const host of ['legacy', 'converted']) {
    const legacy = host === 'legacy';
    assert.deepEqual(
      report.runs[host].navigation.map(({ labels, tab, index, page, visible, highlights }) => [
        labels, tab, index, page, visible, highlights
      ]),
      [
        [['Cargo', 'Orders'], 0, 0, 'Cargo', ['Cargo'], ['Cargo']],
        [['Cargo', 'Orders'], 1, 1, 'Orders', ['Orders'], ['Orders']],
        [['Stall', 'Cargo', 'Orders'], 2, 2, 'Orders', ['Orders'], ['Orders']],
        [['Cargo', 'Orders'], legacy ? 0 : 1, 1, 'Orders', ['Orders'], legacy ? ['Cargo', 'Orders'] : ['Orders']],
        [['Cargo', 'Orders'], 0, 0, 'Cargo', ['Cargo'], legacy ? ['Cargo', 'Orders'] : ['Cargo']]
      ]
    );
  }
  const picked = run => run.range.map(({index, center, label, selected, lastTap}) => ({index, center, label, selected, lastTap}));
  assert.deepEqual(picked(report.runs.legacy), picked(report.runs.converted));
  assert.deepEqual(
    report.runs.legacy.snapshots.map(p => [p.status, p.selected, p.firstLabel, p.badgeVisible]),
    [
      ['Harbor', null, 'Rice', false],
      ['Harbor', 'Tea', 'Rice', false],
      ['Dock Gate', 'Tea', 'Pear', true],
      ['Dock Gate', 'Tea', 'Pear', true],
      ['Dock Gate', 'Rice', 'Pear', true],
      ['Gate', 'Rice', 'Rice', false]
    ]
  );
  for (const r of Object.values(report.runs)) assert.deepEqual(r.errors, []);
  report.pass = true;
} catch (error) {
  report.error = error.message;
  report.pass = false;
  throw error;
} finally {
  try {
    await browser?.close();
  } finally {
    await new Promise(ok => server.close(ok));
  }
  fs.writeFileSync(path.join(dir, 'comparison.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(dir);
}

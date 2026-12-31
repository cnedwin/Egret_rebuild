// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { PNG } from 'pngjs';
import { runCli } from '../../tools/egret-migrate/cli.mjs';
import { convertProject } from '../../tools/egret-migrate/convert.mjs';
import { rebuildProject } from '../../tools/egret-migrate/rebuild.mjs';
import { inspectEngineBundle, missingForPort } from '../../tools/egret-migrate/doctor.mjs';
import { checkHost } from '../../tools/egret-migrate/host-preflight.mjs';
import { takeAssets } from '../../tools/egret-migrate/rewrite/assets.mjs';
import { readResources } from '../../tools/egret-migrate/rewrite/resources.mjs';

const original = 'class Main extends egret.Sprite {}';
const custom = 'class Main extends egret.Sprite { wave = new egret.CustomFilter("", "wave"); }';
const compiler = 'function egretShader2DCompiler(){return {readLegacySource(){}}}';
const web = `/*! Egret engine 7.5.0 */
  throw new Error("never evaluate an engine in the CLI");
  ${compiler}
  class Display { set filters(value){} }
  class Filter { set padding(value){} make(){return egretShader2DCompiler().readLegacySource()} }
  export { Display as Sprite, Filter as CustomFilter };`;
const older = '/*! Egret engine 7.4.0 */\nexport class Sprite {}';
const png = (width, height) => PNG.sync.write({ width, height, data: Buffer.alloc(width * height * 4) });

function fixture(t) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'migrate-host-'))),
    source = path.join(root, 'game');
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const put = (file, value) => {
    const full = path.join(source, file);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, typeof value === 'string' || Buffer.isBuffer(value) ? value : JSON.stringify(value));
    return full;
  };
  put(
    'index.html',
    '<div class="egret-player" data-entry-class="Main" data-content-width="320" data-content-height="200"></div>'
  );
  put('egretProperties.json', { engineVersion: '5.2.29', compilerVersion: '5.2.29', modules: [{ name: 'egret' }] });
  put('manifest.json', { game: ['bin-debug/Main.js'] });
  put('src/Main.ts', original);
  const list = resources => put('resource/default.res.json', { resources, groups: [] });
  list([{ name: 'image', type: 'image', url: 'image.png' }]);
  put('resource/image.png', png(1, 1));
  const engine = put('engine.mjs', web);
  const args = {
    source,
    engine,
    engineVersion: '7.5.0',
    out: path.join(root, 'new'),
    esbuild: { transform: async code => ({ code }) }
  };
  const inspect = async (...extra) => {
    const log = t.mock.method(console, 'log', () => {});
    try {
      await runCli(['inspect', '--source', source, ...extra]);
      return JSON.parse(log.mock.calls[0].arguments[0]).routes.targetHost;
    } finally {
      log.mock.restore();
    }
  };
  return { root, put, list, args, inspect };
}

test('CustomFilter preflight checks the actual exported adapter, setter and compiler without running bundle code', async t => {
  const { put, args, inspect } = fixture(t);
  put('src/Main.ts', custom);
  assert.equal(await inspect(), undefined);
  const omitted = await inspect('--target-host', 'web', '--engine', args.engine + '.missing');
  assert.equal(omitted.status, 'review-required');
  assert.equal(omitted.customFilter.available, null);
  assert.equal(omitted.pending[0].reason, 'select-versioned-web-bundle');
  const android = await inspect('--target-host', 'legacy-android');
  assert.deepEqual(android.blocked, [{ reason: 'custom-filter', host: 'legacy-android' }]);
  await assert.rejects(inspect('--target-host', 'rsdk'), { code: 'MIGRATE_ARGUMENTS' });
  await assert.rejects(inspect('--target-host', 'legacy-android', '--engine', args.engine), {
    code: 'MIGRATE_ARGUMENTS'
  });
  for (const [text, available] of [
    [older, false],
    [web.replace(compiler, ''), false],
    [web.replace('Filter as CustomFilter', 'Filter as Hidden') + '\n// export { Filter as CustomFilter }', false],
    [web.replace('Display as Sprite', 'Display as Other'), false],
    [web.replace('readLegacySource(){}', 'other(){}'), null],
    [web.replace('Filter as CustomFilter', 'Display as CustomFilter'), null],
    [web.replace('Display as Sprite', 'Filter as Sprite'), null],
    [web.replace('set filters(value){}', ''), null]
  ]) {
    put('engine.mjs', text);
    const info = inspectEngineBundle(args.engine);
    assert.equal(info.features.customFilter, available);
    const checked = await inspect('--engine', args.engine);
    assert.equal(checked.status, available === null ? 'review-required' : 'blocked');
    assert.equal(checked.engine.sha256, info.sha256);
    await assert.rejects(convertProject({ ...args, engineVersion: info.version }), error => {
      assert.equal(error.code, 'MIGRATE_ENGINE_FEATURES');
      assert.deepEqual(error.details.missing, ['customFilter']);
      return true;
    });
    assert.equal(fs.existsSync(args.out), false);
  }
  put('engine.mjs', web);
  const checked = await inspect('--engine', args.engine);
  assert.equal(checked.status, 'within-limits');
  const result = await convertProject({ ...args, strictApi: true });
  assert.deepEqual(result.engineReview.required, ['customFilter']);
  assert.equal(result.engineReview.hosts.web.engine.sha256, result.target.sha256);
  assert.deepEqual(result.engineReview.hosts['legacy-android'], android);
});

test('lexical review separates runtime aliases from erased references to CustomFilter', async t => {
  const { put, args, inspect } = fixture(t);
  put('engine.mjs', older);
  for (const code of [
    'const alias = egret; new alias.CustomFilter(null, x);',
    'const { CustomFilter } = egret; new CustomFilter(null, x);',
    'const { CustomFilter: Glow } = egret; new Glow(null, x);',
    'const { Sprite, CustomFilter } = egret; new CustomFilter(null, x);',
    'const { Sprite: Base, CustomFilter: Glow, Shape } = egret; new Glow(null, x);',
    'const options = { effect: egret.CustomFilter };',
    'function choose(): any { return egret.CustomFilter; }',
    'const choice = a < b ? other : egret.CustomFilter;',
    'const alias = egret; new alias["CustomFilter"](null, x);'
  ]) {
    put('src/Main.ts', original + '\n' + code);
    const checked = await inspect('--engine', args.engine);
    assert.equal(checked.customFilter.required, true, code);
    assert.equal(checked.status, 'blocked', code);
    await assert.rejects(convertProject({ ...args, engineVersion: '7.4.0' }), { code: 'MIGRATE_ENGINE_FEATURES' });
  }
  put('src/Main.ts', original + '\nlet alias = egret; alias = other; new alias.CustomFilter(null,x);');
  const uncertain = await inspect('--engine', args.engine);
  assert.equal(uncertain.status, 'review-required');
  assert.equal(uncertain.customFilter.required, null);
  put('src/Main.ts', original + '\nconst alias = egret; alias[key]();');
  const dynamic = await inspect('--engine', args.engine);
  assert.equal(dynamic.status, 'review-required');
  assert.equal(dynamic.customFilter.required, null);
});

test('a type annotation alone does not upgrade a locked project or change its save namespace', async t => {
  const { root, put, args } = fixture(t);
  put('engine.mjs', older);
  put(
    'src/Main.ts',
    [
      'class Main extends egret.Sprite { unused: egret.CustomFilter; }',
      'const a = new Map<string, egret.CustomFilter>();',
      'const filters = <egret.CustomFilter[]>[];',
      'type E = { effect: egret.CustomFilter };',
      'interface Options extends egret.CustomFilter { nested: { value: egret.CustomFilter } }',
      'const other = pool.get<egret.CustomFilter>();',
      'class FilterList<T extends egret.CustomFilter> {}',
      'new ns.Bag<egret.CustomFilter>();',
      'function foo(){const e = egret;} function bar(){const e = Other; new e.CustomFilter();}'
    ].join('\n')
  );
  const converted = await convertProject({ ...args, engineVersion: '7.4.0', strictApi: true });
  assert.deepEqual(converted.engineReview.required, []);
  const rebuilt = await rebuildProject({ source: args.out, out: path.join(root, 'again'), esbuild: args.esbuild });
  assert.deepEqual(rebuilt.target, converted.target);
  assert.equal(rebuilt.projectId, converted.projectId);
  assert.equal(rebuilt.engineReview.hosts.web.customFilter.required, false);
});

test('RES aliases share one page and each target checks its own edge, pixel and page count limits', async t => {
  const { put, list, inspect, args } = fixture(t);
  put('resource/image.png', png(2049, 2048));
  list([
    { name: 'image', type: 'image', url: 'image.png' },
    { name: 'sheet', type: 'sheet', url: 'sheet.json', subkeys: 'tile' }
  ]);
  put('resource/sheet.json', { file: 'image.png', frames: { tile: { x: 0, y: 0, w: 1, h: 1 } } });
  const wide = await inspect('--engine', args.engine);
  assert.equal(wide.status, 'within-limits');
  assert.equal(wide.pages, 1);
  assert.equal(wide.largest.width, 2049);
  const adapter = await inspect('--target-host', 'legacy-android');
  assert.equal(adapter.blocked[0].reason, 'page-size');
  put('engine.mjs', older);
  const old = await inspect('--engine', args.engine);
  assert.equal(old.blocked[0].reason, 'page-size');
  await assert.rejects(convertProject({ ...args, engineVersion: '7.4.0' }), { code: 'MIGRATE_RES_UNSUPPORTED' });
  assert.equal(fs.existsSync(args.out), false);
  const pages = Array.from({ length: 224 }, (_, i) => ({ path: `page${i}.png`, width: 1024, height: 1024, png: true }));
  const review = { supportedApisUsed: [], issues: [] };
  assert.equal(checkHost('legacy-android', pages.slice(0, 223), review).status, 'within-limits');
  assert.deepEqual(checkHost('legacy-android', pages, review).blocked, [{ reason: 'page-count', count: 224 }]);
  const browser = checkHost('web', pages, review, inspectEngineBundle(args.engine));
  assert.equal(browser.status, 'review-required');
  assert.equal(browser.pending[0].reason, 'check-simultaneous-pages');
  assert.equal(checkHost('legacy-android', [{ ...pages[0], height: 1025 }], review).status, 'blocked');
  assert.equal(
    checkHost('legacy-android', [{ ...pages[0], width: 4096, height: 256 }], review).status,
    'within-limits'
  );
  assert.equal(checkHost('legacy-android', [{ ...pages[0], width: 4097, height: 1 }], review).status, 'blocked');
  assert.equal(checkHost('legacy-android', [{ ...pages[0], png: false }], review).status, 'blocked');
});

test('rewrite checks the retained output size, including restored borders, before allocating a cut frame', async t => {
  const { args, put, list } = fixture(t);
  list([
    { name: 'wide', type: 'image', url: 'image.png' },
    { name: 'sheet', type: 'sheet', url: 'sheet.json' }
  ]);
  put('resource/image.png', png(4097, 1));
  put('resource/sheet.json', {
    file: 'image.png',
    frames: {
      small: { x: 1, y: 0, w: 1, h: 1 },
      invalid: { x: 0, y: 0, w: 1, h: 1, sourceW: 4097, sourceH: 1 }
    }
  });
  const result = await takeAssets({
    owner: args.source,
    resources: readResources(args.source),
    out: args.out,
    projectId: 'rewrite',
    say: en => en
  });
  assert.equal(result.pictures.get('small').width, 1);
  assert.equal(result.pictures.has('invalid'), false);
  assert.equal(fs.existsSync(path.join(args.out, 'assets', 'invalid.png')), false);
  assert.ok(result.problems.some(line => line.includes('sheet.json#invalid') && line.includes('4097x1')));
  assert.ok(result.problems.some(line => line.includes('image.png') && line.includes('4097x1')));
});

test('display preflight checks the exported functions and keeps stripped builds usable', async t => {
  const { put, args, inspect } = fixture(t);
  const candidate =
    web.replace('7.5.0', '7.6.0') +
    '\n// export { enablePixelHit, cacheAsBitmap }\nconst message="export {createRenderTexture2D}";';
  put('engine.mjs', candidate);
  put(
    'src/Main.ts',
    original +
      '\nicon.pixelHitTest = true; menu.cacheAsBitmap = true; menu.sortChildren(); tex.drawToTexture(menu); tex.drawToTextureAsync(menu);'
  );
  const small = await inspect('--engine', args.engine);
  assert.deepEqual(small.display, {
    order: 'child-index',
    cache: 'isolate',
    pixelHit: 'geometry',
    drawToTexture: 'synchronous-raster',
    drawToTextureAsync: 'unavailable'
  });
  assert.deepEqual(
    small.pending.map(row => row.reason),
    ['pixel-hit-needs-display', 'snapshot-needs-display']
  );
  const android = await inspect('--target-host', 'legacy-android');
  assert.equal(android.status, 'review-required');
  assert.equal(android.display.drawToTextureAsync, 'unavailable');
  assert.equal(android.display.pixelHit, 'geometry');
  assert.ok(android.pending.some(x => x.reason === 'snapshot-needs-web-host'));
  put(
    'src/Main.ts',
    original +
      "\nicon['pixelHitTest'] = true; menu['cacheAsBitmap'] = true; menu['sortChildren'](); tex.drawToTexture(menu); tex.drawToTextureAsync(menu);"
  );
  assert.deepEqual((await inspect('--engine', args.engine)).display, small.display);
  const full =
    candidate +
    '\nexport function observeDisplay(){}\nexport { a as enablePixelHit, b as copyImageData2DPixels, c as createPixelHitMask, d as createRenderTexture2D, e as cacheAsBitmap, f as setZIndex, g as getZIndex, h as getDrawOrder, i as setSortableChildren };';
  put('engine.mjs', full);
  const complete = await inspect('--engine', args.engine);
  assert.equal(complete.status, 'within-limits');
  assert.deepEqual(complete.display, {
    order: 'display',
    cache: 'eligible-panels',
    pixelHit: 'readable-pixels',
    drawToTexture: 'synchronous-raster',
    drawToTextureAsync: 'gpu-readback'
  });
  const converted = await convertProject({ ...args, engineVersion: '7.6.0' });
  assert.deepEqual(converted.engineReview.hosts.web, complete);
  assert.equal(converted.engineReview.features.display.lifecycle, true);
  const compressed = checkHost('web', [{ width: 8, height: 8, ktx2: true, path: 'a.ktx2' }], converted.apiReview, {
    version: '7.6.0',
    features: { ...converted.engineReview.features, ktx2: true }
  });
  assert.ok(compressed.pending.some(x => x.reason === 'check-readable-hit-texture'));
  put(
    'src/Main.ts',
    original +
      '\n// a.pixelHitTest = true;\nconst msg="b.sortChildren()"; a.pixelHitTest = false; const isSet = a.cacheAsBitmap === true;'
  );
  assert.equal((await inspect('--engine', args.engine)).display, undefined);
});

test('EXML alone requests optional display support and strict conversion keeps the 7.5 path', async t => {
  const { put, args, inspect } = fixture(t);
  put('egretProperties.json', {
    engineVersion: '5.2.29',
    compilerVersion: '5.2.29',
    modules: [{ name: 'egret' }, { name: 'eui' }]
  });
  put('resource/default.thm.json', { skins: { Main: 'PanelSkin' }, exmls: ['resource/PanelSkin.exml'] });
  put(
    'resource/PanelSkin.exml',
    '<e:Skin xmlns:e="http://ns.egret.com/eui" class="PanelSkin"><e:Group sortableChildren="true" cacheAsBitmap="true"><e:Image source="image" zIndex="-1" pixelHitTest="true"/></e:Group></e:Skin>'
  );
  const plan = await inspect('--engine', args.engine);
  assert.deepEqual(plan.display, { order: 'child-index', cache: 'isolate', pixelHit: 'geometry' });
  assert.ok(plan.pending.some(entry => entry.reason === 'pixel-hit-needs-display'));
  const result = await convertProject({ ...args, strictApi: true });
  assert.deepEqual(result.engineReview.hosts.web.display, plan.display);
  assert.equal(result.target.version, '7.5.0');
});

test('optional browser APIs must be exported, even when strict conversion finds their names', async t => {
  const { put, args } = fixture(t);
  const minimal =
    web +
    `
    const note = "export { createBrowserTextInput, createUiSemantics, createBrowserSemantics }";
    // export { parseBitmapFont, createBitmapText, createParticleEmitter };
    function createGestures() {}
    export const ignored = Object.assign({}, createGestures), group = [null, createGestures], obj = { ignored, createGestures };
    export { createGestures as other };
  `;
  for (const sample of [
    'export const sample=1\n!sample, createGestures = () => {}',
    'export const sample=1\nvoid 0, createGestures()',
    'export const note=`ran: ${void 0, createGestures()}`',
    'export const sample=1\nvoid 0, createGestures = () => {}',
    'export const note=`ran: ${void 0, createGestures = () => {}}`'
  ]) {
    put('engine.mjs', 'function createGestures(){}\n' + sample);
    assert.equal(inspectEngineBundle(args.engine).features.gestures, false, sample);
  }
  for (const sample of [
    'export const first = () => {\n  return 1;\n}, createGestures = () => {};',
    'export const first =\n  42, createGestures = () => {};',
    'export const first = () =>\n  42, createGestures = () => {};',
    'export const first = 1 +\n  2, createGestures = () => {};',
    'export const first = 1\n  + 2, createGestures = () => {};',
    'export const first = 1\n  ? true\n  : false, createGestures = () => {};'
  ]) {
    put('engine.mjs', sample);
    assert.equal(inspectEngineBundle(args.engine).features.gestures, true, sample);
  }
  put('engine.mjs', minimal);
  const features = inspectEngineBundle(args.engine).features;
  for (const key of ['bitmapfont', 'textInput', 'particles', 'gestures', 'semantics'])
    assert.equal(features[key], false, key);

  put('egretProperties.json', {
    engineVersion: '5.2.29',
    compilerVersion: '5.2.29',
    modules: [{ name: 'egret' }, { name: 'eui' }]
  });
  put('resource/default.thm.json', { skins: {}, exmls: [] });
  put('src/Main.ts', 'class Main extends egret.Sprite { field = new eui.TextInput(); }');
  await assert.rejects(convertProject({ ...args, strictApi: true }), { code: 'MIGRATE_ENGINE_FEATURES' });
  assert.ok(!fs.existsSync(args.out));

  put(
    'engine.mjs',
    minimal +
      `
    export function createBrowserTextInput() {}
    export const parseBitmapFont = () => {}, createBitmapText = () => {};
    const make = () => {};
    export { make as createParticleEmitter, createGestures };
    export { make as createUiSemantics, make as createBrowserSemantics };
  `
  );
  const report = await convertProject({ ...args, strictApi: true });
  assert.deepEqual(report.engineReview.required, ['textInput']);
  for (const key of ['bitmapfont', 'textInput', 'particles', 'gestures', 'semantics'])
    assert.equal(report.engineReview.features[key], true, key);
});

test('port accepts direct declarations and exported aliases but ignores example text and private names', () => {
  const stub = `
    // export { Mesh2D, createBrowserGame };
    const note = 'export { createSharedGeometry2D, createSharedMaterial2D, copyImageData2DPixels }';
    function createBrowserGame() {}
    export { createBrowserGame as privateGame };
  `;
  assert.deepEqual(missingForPort(stub), [
    'createBrowserGame',
    'Mesh2D',
    'createSharedGeometry2D',
    'createSharedMaterial2D',
    'copyImageData2DPixels'
  ]);
  const full = `
    export class Mesh2D {}
    export async function createBrowserGame() {}
    export function createSharedGeometry2D() {}
    export const make = Object.assign(() => {}, {}), createSharedMaterial2D = make;
    export { make /* renamed */ as copyImageData2DPixels };
  `;
  assert.deepEqual(missingForPort(full), []);
  assert.deepEqual(
    missingForPort(full.replace(' as copyImageData2DPixels', ' as other') + '\n// export { copyImageData2DPixels }'),
    ['copyImageData2DPixels']
  );
});

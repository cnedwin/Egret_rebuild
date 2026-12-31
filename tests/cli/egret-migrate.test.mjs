// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { createHash } from 'node:crypto';
import { crc32 } from 'node:zlib';
import { PNG } from 'pngjs';
import { runCli } from '../../tools/egret-migrate/cli.mjs';
import { buildGameModuleSource, convertProject } from '../../tools/egret-migrate/convert.mjs';
import { inspectLegacyProject } from '../../tools/egret-migrate/inspect.mjs';
import { runGapReport } from '../../tools/egret-migrate/gap-report.mjs';
import { normalizeLegacyPng } from '../../tools/egret-migrate/legacy-assets.mjs';

test('generated game binds only admitted skins.Name aliases outside the authored script scope', () => {
  const src = [{ key: 'src/Main.ts', bytes: Buffer.from('class Main { skinName = skins.MenuPage }') }];
  const theme = {
    exmls: [{ className: 'skins.MenuPage' }, { className: 'skins.__proto__' }, { className: 'other.Badge' }, {}]
  };
  const { code, prefixLines } = buildGameModuleSource(src, 'Main', theme);
  const binding = code.split('\n').find(line => line.startsWith('const skins = '));
  assert.ok(binding);
  assert.ok(code.indexOf(binding) < code.indexOf('createMain('));
  assert.ok(binding.includes('"MenuPage":"skins.MenuPage"'));
  assert.doesNotMatch(binding, /__proto__|Badge/);
  assert.equal(code.split('\n')[prefixLines], '// src/Main.ts');
  assert.ok(!buildGameModuleSource(src, 'Main').code.includes('const skins = '));
});

test('explicit lobby arguments cannot silently select another project or an unreviewed input list', async () => {
  const refuseArguments = args => assert.rejects(runCli(args), { code: 'MIGRATE_ARGUMENTS' });
  await refuseArguments(['inspect', '--source', 'missing', '--profile', 'unknown']);
  await refuseArguments([
    'inspect',
    '--source',
    'missing',
    '--profile',
    'eraser-lobby',
    '--source-order',
    'unread.json'
  ]);
  await refuseArguments([
    'convert',
    '--source',
    'missing',
    '--out',
    'unused',
    '--engine',
    'unused',
    '--engine-version',
    '7.0.2',
    '--esbuild',
    'unused',
    '--socket-url',
    'http://127.0.0.1:43676'
  ]);
});

test('a command that is misspelled or lacks an option is told which, with the options of that command alone', async () => {
  const told = async args => {
    try {
      await runCli(args);
    } catch (error) {
      assert.equal(error.code, 'MIGRATE_ARGUMENTS');
      assert.doesNotMatch(error.message, /\n/);
      return error.message;
    }
    assert.fail(`${args.join(' ')} was taken`);
  };
  assert.match(
    await told(['studdy']),
    /^There is no command "studdy"\. The commands are .*\bstudy, rewrite, review\b.*`egret-migrate <command> --help`/
  );
  assert.match(await told(['constructor']), /^There is no command "constructor"\./);
  const rewrite = await told(['rewrite', '--source', 'old-game']);
  assert.match(rewrite, /^`rewrite` also needs --study and --out\. Usage: egret-migrate rewrite --source </);
  assert.doesNotMatch(rewrite, /egret-migrate study/);
  assert.match(
    await told(['review', '--study', 'study', '--out', 'review']),
    /^`review` also needs --game\. Usage: egret-migrate review /
  );
  assert.match(await told(['--version', 'study']), /^--version stands alone/);
});

test('legacy grayscale PNG normalizes to equivalent RGBA8 while admitted PNG bytes remain untouched', () => {
  const rgba = PNG.sync.write({ width: 2, height: 1, data: Buffer.from([32, 32, 32, 255, 192, 192, 192, 255]) });
  const grayscale = PNG.sync.write(PNG.sync.read(rgba), { colorType: 0, inputColorType: 6 });
  assert.equal(grayscale[25], 0);
  const result = normalizeLegacyPng(grayscale, 'resource/atlas.png');
  assert.equal(result[25], 6);
  assert.deepEqual(PNG.sync.read(result).data, PNG.sync.read(grayscale).data);
  assert.equal(normalizeLegacyPng(rgba, 'resource/atlas.png'), rgba);
  const text = Buffer.from('Comment\0original art');
  const chunk = Buffer.alloc(text.length + 12);
  chunk.writeUInt32BE(text.length);
  chunk.write('tEXt', 4);
  text.copy(chunk, 8);
  chunk.writeUInt32BE(crc32(chunk.subarray(4, 8 + text.length)), 8 + text.length);
  const metadata = Buffer.concat([rgba.subarray(0, 33), chunk, rgba.subarray(33)]);
  const normalized = normalizeLegacyPng(metadata, 'resource/atlas.png');
  assert.deepEqual(PNG.sync.read(normalized).data, PNG.sync.read(metadata).data);
  assert.equal(normalized.includes(Buffer.from('original art')), false);
});

test('normalizing a tagged source atlas preserves its sRGB intent and produces a directly admissible PNG', () => {
  const grayscale = PNG.sync.write(
    { width: 1, height: 1, gamma: 0.45455, data: Buffer.from([32, 32, 32, 255]) },
    { colorType: 0, inputColorType: 6 }
  );
  const intent = Buffer.alloc(13);
  intent.writeUInt32BE(1);
  intent.write('sRGB', 4);
  intent[8] = 2;
  intent.writeUInt32BE(crc32(intent.subarray(4, 9)), 9);
  const source = Buffer.concat([grayscale.subarray(0, 33), intent, grayscale.subarray(33)]);
  const result = normalizeLegacyPng(source, 'effect.png');
  assert.equal(normalizeLegacyPng(result, 'effect.png'), result);
  assert.ok(result.includes(intent));
  assert.deepEqual(PNG.sync.read(result).data, PNG.sync.read(source).data);
});

test('gap-report checks the actual source order and does not admit a project with no entry', t => {
  const { folder, write } = oldProject(t);
  assert.equal(runGapReport({ source: folder }).admission?.status, 'eligible');
  write('manifest.json', { game: ['bin-debug/Absent.js'] });
  const missing = runGapReport({ source: folder });
  assert.equal(missing.readyToConvert, false);
  assert.ok(missing.admission.reasons.includes('MIGRATE_INPUT_FILE'));
  const order = ['src/State.ts', 'src/Main.ts'];
  assert.equal(runGapReport({ source: folder, sources: order }).readyToConvert, true);
  write('index.html', '<title>missing bootstrap</title>');
  const noEntry = runGapReport({ source: folder, sources: order });
  assert.equal(noEntry.readyToConvert, false);
  assert.ok(noEntry.admission.reasons.includes('MIGRATE_ENTRY'));
});

test('API review follows selected scripts and can stop conversion before compilation', async t => {
  const { folder, write } = oldProject(t);
  write('engine.mjs', '/*! Egret engine 7.2.4 */\nexport {};');
  write('src/Main.ts', 'class Main extends egret.Sprite { start() { new egret["Video"](); wx.login(); } }');
  write('src/Unused.ts', 'new egret.DeviceOrientation();');
  const target = fs.mkdtempSync(path.join(os.tmpdir(), 'egret-strict-'));
  t.after(() => fs.rmSync(target, { recursive: true, force: true }));
  const out = path.join(target, 'new');
  let compiled = false;
  const args = {
    source: folder,
    out,
    engine: path.join(folder, 'engine.mjs'),
    engineVersion: '7.2.4',
    esbuild: {
      async transform(code) {
        compiled = true;
        return { code };
      }
    }
  };
  await assert.rejects(convertProject({ ...args, strictApi: true }), { code: 'MIGRATE_API_REVIEW' });
  assert.equal(compiled, false);
  assert.equal(fs.existsSync(out), false);
  const { inspectRoutes } = await import('../../tools/egret-migrate/inspect-routes.mjs');
  const review = inspectRoutes(folder).routes.web.apiReview;
  assert.deepEqual(
    review.issues.map(issue => issue.symbol),
    ['egret.Video', 'wx.login']
  );
  assert.equal(review.status, 'review-required');
  assert.equal(review.unsupported, 1);
  assert.equal(review.adapterNeeded, 1);
  const receipt = await convertProject(args);
  assert.deepEqual(receipt.apiReview, review);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(out, 'conversion.json'))).apiReview, review);
});

test('verify rejects a mislabeled historical build even when its stored digest and both declared versions agree', async t => {
  const { folder, write } = oldProject(t);
  const engine = '/*! Egret engine 7.2.2 */\nexport {};';
  write('web/egret2d.mjs', engine);
  write('web/project.json', { projectId: 'p_sample', versions: { engineVersion: '7.2.4' } });
  const { hash } = await import('../../tools/egret-migrate/inspect.mjs');
  write('conversion.json', {
    status: 'converted',
    projectId: 'p_sample',
    browserFiles: ['egret2d.mjs'],
    target: { version: '7.2.4', sha256: hash(engine) }
  });
  write('scenario.mjs', 'throw new Error("do not run")');
  await assert.rejects(
    runCli([
      'verify',
      '--converted',
      folder,
      '--scenario',
      path.join(folder, 'scenario.mjs'),
      '--out',
      path.join(folder, 'unused'),
      '--playwright',
      path.join(folder, 'missing.mjs')
    ]),
    { code: 'MIGRATE_VERIFY_TARGET' }
  );
  assert.equal(fs.existsSync(path.join(folder, 'unused')), false);
});

test('engine checks distinguish two bundles of the same version before a missing text port reaches gameplay', async t => {
  const { folder, write } = oldProject(t);
  write('egretProperties.json', {
    engineVersion: '5.2.29',
    compilerVersion: '5.2.29',
    modules: [{ name: 'egret' }, { name: 'game' }, { name: 'assetsmanager' }, { name: 'eui' }]
  });
  write('resource/default.thm.json', { skins: {}, exmls: [] });
  write('src/Main.ts', 'class Main extends egret.Sprite { field = new eui.TextInput(); }');
  const minimal = '/*! Egret engine 7.2.4 */\nexport function createBrowserGame() {}';
  write('engine.mjs', minimal);
  const target = fs.mkdtempSync(path.join(os.tmpdir(), 'egret-modules-'));
  t.after(() => fs.rmSync(target, { recursive: true, force: true }));
  const args = {
    source: folder,
    out: path.join(target, 'review'),
    engine: path.join(folder, 'engine.mjs'),
    engineVersion: '7.2.4',
    esbuild: { transform: async code => ({ code }) }
  };
  const report = await convertProject(args);
  assert.deepEqual(report.engineReview.missing, ['textInput']);
  assert.deepEqual(report.engineReview.required, ['textInput']);
  const out = path.join(target, 'strict');
  await assert.rejects(convertProject({ ...args, out, strictApi: true }), { code: 'MIGRATE_ENGINE_FEATURES' });
  assert.equal(fs.existsSync(out), false);
  write('engine.mjs', minimal + '\nexport function createBrowserTextInput() {}');
  const full = await convertProject({ ...args, out, strictApi: true });
  assert.deepEqual(full.engineReview.missing, []);
  assert.notEqual(full.target.sha256, report.target.sha256);
});

test('migration compares only matching checkpoint pictures and only enforces an explicit threshold', async t => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'migration-checkpoints-')));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const names = ['first-action', 'round-finished', 'restart', 'first-action-after-restart', 'save-restored'];
  const records = ['old', 'new/browser'].map((folder, index) => {
    const root = path.join(dir, folder);
    fs.mkdirSync(root, { recursive: true });
    return names.map(name => {
      const picture = path.join(root, 'played-' + name + '.png');
      const png = new PNG({ width: 2, height: 1 });
      png.data.fill(255);
      if (index && name === 'restart') png.data[0] = 0;
      fs.writeFileSync(picture, PNG.sync.write(png));
      return picture;
    });
  });
  const { compareMigrationPictures } = await import('../../tools/egret-migrate/cli.mjs');
  const [original, current] = records;
  const report = compareMigrationPictures(dir, original, current);
  assert.equal(report.mode, 'report');
  assert.equal(report.passed, null);
  assert.deepEqual(
    report.checkpoints.map(item => item.changed),
    [0, 0, 0.5, 0, 0]
  );
  assert.equal(compareMigrationPictures(dir, original, current, 0).passed, false);
  assert.equal(compareMigrationPictures(dir, original, current, 0.5).passed, true);
  assert.equal(compareMigrationPictures(dir, original, [...current, current[1]], 1).passed, false);
  assert.equal(compareMigrationPictures(dir, original, [original[0], ...current.slice(1)], 1).passed, false);
  fs.writeFileSync(current[1], PNG.sync.write(new PNG({ width: 3, height: 1 })));
  assert.equal(compareMigrationPictures(dir, original, current, 1).passed, false);
  for (const value of ['-1', '1.5', '0.2no', '']) {
    await assert.rejects(
      runCli([
        'verify',
        '--old',
        'old',
        '--converted',
        'missing',
        '--scenario',
        's',
        '--out',
        'unused',
        '--max-changed=' + value
      ]),
      { code: 'MIGRATE_ARGUMENTS' }
    );
  }
  await assert.rejects(
    runCli(['verify', '--converted', 'missing', '--scenario', 's', '--out', 'unused', '--max-changed', '0.01']),
    { code: 'MIGRATE_ARGUMENTS' }
  );
});

test('compatibility query separates version eligibility, conditional bindings and unknowns', async () => {
  const { compatibilityReport } = await import('../../tools/egret-migrate/compatibility.mjs');
  for (const [sourceVersion, family] of [
    ['5.0.14', 'eraser-only'],
    ['5.0.15', 'wing-5.0.15'],
    ['5.1.8', 'unrecognized'],
    ['5.1.7', '5.1'],
    ['5.1.9', '5.1'],
    ['5.2.7', '5.2'],
    ['5.3.10', '5.3'],
    ['5.4.0', 'unrecognized']
  ]) {
    const report = compatibilityReport({ sourceVersion, symbol: 'egret.Sprite' });
    assert.equal(report.source.family, family);
    assert.equal(report.target, '7.7.0');
    assert.equal(report.entries.length, 1);
    assert.equal(report.entries[0].status, 'binding');
  }
  function row(symbol) {
    return compatibilityReport({ symbol }).entries[0];
  }
  assert.equal(row('egret.Event.ADDED').observedIn, '5.2.7');
  assert.ok(compatibilityReport({ sourceVersion: '5.3.10' }).source.requirements.includes('compilerVersion'));
  assert.deepEqual(row('eui.TextInput').requires, ['theme', 'textInput']);
  assert.deepEqual(row('egret.BitmapText').requires, ['bitmapfont']);
  assert.equal(row('egret.ExternalInterface').status, 'adapter-needed');
  assert.equal(row('egret.Stage').typeOnly, true);
  assert.equal(row('egret.Video').status, 'unsupported');
  assert.equal(row('wx.login').status, 'adapter-needed');
  assert.equal(row('egret.Sprite.unverified').status, 'unknown');
  assert.equal(row('egret.__proto__').status, 'unknown');
  assert.throws(() => compatibilityReport({ symbol: 'egret.Sprite.' }), { code: 'MIGRATE_ARGUMENTS' });
  assert.throws(() => compatibilityReport({ sourceVersion: '5.2' }), { code: 'MIGRATE_ARGUMENTS' });
});

test('verified event names pass while missing module switches block strict admission with actionable locations', async t => {
  const { folder, write } = oldProject(t);
  const { inspectRoutes } = await import('../../tools/egret-migrate/inspect-routes.mjs');
  write(
    'src/Main.ts',
    'class Main extends egret.Sprite { start(){\n egret.Event.ADDED; egret["Event"]?.REMOVED; egret.Event.ADDED_TO_STAGE;\n eui.Button; particle.ParticleSystem; dragonBones.EgretFactory.factory; } }'
  );
  const report = runGapReport({ source: folder });
  assert.deepEqual(
    report.issues.api.filter(x => x.severity === 'unsupported'),
    []
  );
  assert.deepEqual(
    report.supportedApisUsed.filter(name => name.startsWith('egret.Event.')),
    ['egret.Event.ADDED', 'egret.Event.REMOVED']
  );
  const review = inspectRoutes(folder).routes.web.apiReview;
  assert.equal(review.analysis.mode, 'lexical');
  assert.deepEqual(
    review.issues.filter(x => x.category === 'binding-disabled').map(x => [x.symbol, x.line]),
    [
      ['eui.Button', 3],
      ['particle.ParticleSystem', 3],
      ['dragonBones.EgretFactory', 3]
    ]
  );
  assert.equal(review.issues[0].column, 2);
  assert.ok(review.issues.every(x => x.suggestedAction));
  assert.deepEqual(report.issues.api, review.issues);
  assert.equal(report.strictSourceReady, false);
  write('src/Main.ts', 'class Main extends egret.Sprite { run(name:string){egret.Event[name]; } }');
  const dynamic = runGapReport({ source: folder });
  assert.equal(dynamic.readyToConvert, true);
  assert.equal(dynamic.strictSourceReady, false);
  assert.equal(dynamic.issues.api[0].symbol, 'egret.Event[*]');
  write('src/Main.ts', 'class Main extends egret.Sprite { run(key:string){egret.TextFieldType[key];} }');
  for (const typescript of new Set([undefined, process.env.EGRET_MIGRATE_TYPESCRIPT])) {
    const input = runGapReport({ source: folder, typescript });
    assert.deepEqual(
      input.issues.api.map(x => x.symbol),
      ['egret.TextFieldType[*]']
    );
    assert.equal(input.strictSourceReady, false);
  }
  write('src/Main.ts', 'class Main extends egret.Sprite {}');
  assert.equal(runGapReport({ source: folder }).strictSourceReady, true);
});

test('refuses a modified optional TypeScript compiler before loading it', t => {
  const { folder, write } = oldProject(t);
  write('typescript.js', 'throw new Error("must never execute")');
  assert.throws(() => runGapReport({ source: folder, typescript: path.join(folder, 'typescript.js') }), {
    code: 'MIGRATE_TYPESCRIPT'
  });
});

test('semantic strict review follows the selected program through rebuilds and upgrades', {
  skip: !process.env.EGRET_MIGRATE_TYPESCRIPT
}, async t => {
  const { folder, write } = oldProject(t);
  const typescript = process.env.EGRET_MIGRATE_TYPESCRIPT;
  const { inspectRoutes } = await import('../../tools/egret-migrate/inspect-routes.mjs');
  const { rebuildProject } = await import('../../tools/egret-migrate/rebuild.mjs');
  const { upgradeConvertedProject } = await import('../../tools/egret-migrate/upgrade.mjs');
  const target = fs.mkdtempSync(path.join(os.tmpdir(), 'egret-semantic-'));
  t.after(() => fs.rmSync(target, { recursive: true, force: true }));
  write('engine.mjs', '/*! Egret engine 7.2.4 */\nexport {};');
  write('src/State.ts', 'const api = egret;');
  write(
    'src/Main.ts',
    'class Main extends api.Sprite { run(egret:any){ egret.Fake; new api.Video(); api.Event.REMOVED; } }'
  );
  write('src/Unused.ts', 'new egret.DeviceOrientation();');
  const review = inspectRoutes(folder, { typescript }).routes.web.apiReview;
  assert.deepEqual(
    review.issues.map(x => x.symbol),
    ['egret.Video']
  );
  assert.ok(review.supportedApisUsed.includes('egret.Event.REMOVED'));
  assert.equal(review.analysis.mode, 'semantic');
  assert.equal(review.analysis.version, '5.9.3');
  assert.match(review.analysis.sha256, /^[a-f0-9]{64}$/);
  assert.equal(JSON.stringify(review).includes(typescript), false);
  const gap = runGapReport({ source: folder, typescript });
  assert.deepEqual(
    gap.issues.api.map(x => x.symbol),
    ['egret.Video', 'egret.DeviceOrientation']
  );
  const out = path.join(target, 'new');
  let calls = 0;
  const esbuild = {
    transform: async code => {
      calls++;
      return { code };
    }
  };
  const args = {
    source: folder,
    out,
    engine: path.join(folder, 'engine.mjs'),
    engineVersion: '7.2.4',
    esbuild,
    typescript,
    strictApi: true
  };
  await assert.rejects(convertProject(args), { code: 'MIGRATE_API_REVIEW' });
  write('src/Main.ts', 'class Main extends api.Sprite { prop = ; }');
  assert.equal(inspectRoutes(folder, { typescript }).routes.web.apiReview.diagnostics[0].code, 'TS1109');
  await assert.rejects(convertProject(args), { code: 'MIGRATE_API_REVIEW' });
  assert.equal(calls, 0);
  assert.equal(fs.existsSync(out), false);
  write('src/Main.ts', 'class Main extends api.Sprite { run(egret:any){ egret.Fake; } }');
  const ok = await convertProject(args);
  assert.deepEqual(ok.apiReview.supportedApisUsed, ['egret.Sprite']);
  assert.equal(ok.rebuildInputs.strictApi, true);
  const next = { source: out, out: path.join(target, 'next'), esbuild };
  await assert.rejects(rebuildProject(next), { code: 'MIGRATE_TYPESCRIPT' });
  const rebuilt = await rebuildProject({ ...next, typescript });
  assert.deepEqual(rebuilt.apiReview, ok.apiReview);
  fs.writeFileSync(path.join(out, 'src/Main.ts'), 'class Main extends api.Sprite { v=new api.Video(); }');
  await assert.rejects(upgradeConvertedProject({ ...next, out: path.join(target, 'last'), typescript }), {
    code: 'MIGRATE_API_REVIEW'
  });
  assert.equal(calls, 2);
});

test('wrapped member access keeps the receiver and text input checks depend on the selected constant', async t => {
  const { folder, write } = oldProject(t);
  write('src/Main.ts', '(egret.Event).REMOVED; egret.Event!.ADDED; get(egret.Event).ENDED; ((egret).Event).RENDER;');
  assert.deepEqual(
    runGapReport({ source: folder }).supportedApisUsed.filter(name => name.startsWith('egret.Event.')),
    ['egret.Event.ADDED', 'egret.Event.REMOVED', 'egret.Event.RENDER']
  );
  const target = fs.mkdtempSync(path.join(os.tmpdir(), 'egret-text-'));
  t.after(() => fs.rmSync(target, { recursive: true, force: true }));
  write('engine.mjs', '/*! Egret engine 7.2.4 */\nexport function createBrowserGame() {}');
  const args = {
    source: folder,
    out: path.join(target, 'strict'),
    engine: path.join(folder, 'engine.mjs'),
    engineVersion: '7.2.4',
    strictApi: true,
    esbuild: { transform: async code => ({ code }) }
  };
  write(
    'src/Main.ts',
    'class Main extends egret.Sprite { start(){ new egret.TextField().type=egret.TextFieldType["INPUT"]; } }'
  );
  await assert.rejects(convertProject(args), { code: 'MIGRATE_ENGINE_FEATURES' });
  assert.equal(fs.existsSync(args.out), false);
  write(
    'src/Main.ts',
    'class Main extends egret.Sprite { start(){ new egret.TextField().type=egret.TextFieldType.DYNAMIC; } }'
  );
  assert.deepEqual((await convertProject(args)).engineReview.required, []);
});

test('classic solid page colors become numeric stage clears without copying CSS, scripts or external assets', t => {
  const { folder, write } = oldProject(t);
  const bootstrap = fs.readFileSync(path.join(folder, 'index.html'), 'utf8');
  function color(head, attrs = '') {
    write('index.html', head + bootstrap.replace('<div ', '<div ' + attrs + ' '));
    return inspectLegacyProject(folder).stage.clearColor;
  }
  assert.equal(color('<style>html,body{margin:0;background:#101926}.egret-player{width:100%}</style>'), 0x101926);
  assert.equal(color('<style>body {background-color: #abc;}</style>'), 0xaabbcc);
  assert.equal(color('<style>body{background:#fff}.egret-player{background:#123456}</style>'), 0x123456);
  assert.equal(color('<style>body{background:#fff}</style>', 'style="background-color:#DEF"'), 0xddeeff);
  assert.equal(color('<script>const html="<style>body{background:#123}</style>"</script>'), undefined);
  assert.equal(color('<!-- <style>body{background:#123}</style> -->'), undefined);
  for (const css of [
    'body{background:url(test.png) #fff}',
    'body{background:#abc8}',
    'body{background:var(--color)}',
    '@media print{body{background:#fff}}',
    '.dialog body{background:#fff}',
    'body{background:#fff;background-image:url(x)}',
    'body{background:#fff}.egret-player{background:url(x)}'
  ]) {
    assert.equal(color('<style>' + css + '</style>'), undefined, css);
  }
});

test('auto-bones leaves an unused template module dormant and rejects unresolved skeletons and script references', async t => {
  const { folder, write } = oldProject(t);
  write('egretProperties.json', {
    engineVersion: '5.2.4',
    compilerVersion: '5.2.4',
    modules: [{ name: 'egret' }, { name: 'game' }, { name: 'assetsmanager' }, { name: 'dragonBones' }]
  });
  assert.throws(() => inspectLegacyProject(folder), { code: 'MIGRATE_BONES_MANIFEST' });
  const options = { autoBones: true };
  assert.deepEqual(inspectLegacyProject(folder, options).dormantModules, ['dragonBones']);
  assert.equal(inspectLegacyProject(folder, options).bones, undefined);
  write('engine.mjs', '/*! Egret engine 7.2.4 */\nexport {};');
  const target = fs.mkdtempSync(path.join(os.tmpdir(), 'egret-dormant-'));
  t.after(() => fs.rmSync(target, { recursive: true, force: true }));
  const esbuild = { transform: async code => ({ code }) };
  const out = path.join(target, 'converted');
  await convertProject({
    ...options,
    source: folder,
    out,
    engine: path.join(folder, 'engine.mjs'),
    engineVersion: '7.2.4',
    esbuild,
    strictApi: true
  });
  const { rebuildProject } = await import('../../tools/egret-migrate/rebuild.mjs');
  const again = await rebuildProject({ source: out, out: path.join(target, 'rebuilt'), esbuild });
  assert.deepEqual(again.original.dormantModules, ['dragonBones']);
  write('src/State.ts', 'const factory=dragonBones.EgretFactory.factory;');
  assert.throws(() => inspectLegacyProject(folder, options), { code: 'MIGRATE_BONES_MANIFEST' });
  write('src/State.ts', 'class State {}');
  write('resource/settings.json', { version: '5.5', armature: [] });
  assert.throws(() => inspectLegacyProject(folder, options), { code: 'MIGRATE_BONES_MANIFEST' });
});

test('missing script manifests require opt-in and an independently pinned compiler', t => {
  const { folder } = oldProject(t);
  fs.unlinkSync(path.join(folder, 'manifest.json'));
  assert.throws(() => inspectLegacyProject(folder), { code: 'MIGRATE_INPUT_FILE' });
  assert.throws(() => inspectLegacyProject(folder, { autoSourceOrder: true }), { code: 'MIGRATE_TYPESCRIPT' });
  assert.throws(() => inspectLegacyProject(folder, { autoSourceOrder: true, sources: ['src/Main.ts'] }), {
    code: 'MIGRATE_ARGUMENTS'
  });
});
test('source inference respects the original manifest, explicit references and eager dependencies, including namespaces', {
  skip: !process.env.EGRET_MIGRATE_TYPESCRIPT
}, async t => {
  const { folder, write } = oldProject(t);
  const options = { autoSourceOrder: true, typescript: process.env.EGRET_MIGRATE_TYPESCRIPT };
  const paths = project => project.sources.map(record => record.path);
  write('src/A.ts', 'class A extends scene.Actor { static limit = Rule.count; read(){return Main.now;} }');
  write('src/X.ts', 'namespace scene { export class Actor extends State {} }');
  write('src/Rule.ts', 'class Rule { static count = 3; lazy(){return new A()} }');
  write('src/Boot.ts', '/// <reference path="./Rule.ts" />\nclass Boot {}');
  write('src/Main.ts', 'class Main extends A {static now=0}');
  write('src/Types.d.ts', 'declare interface Info {}');
  assert.deepEqual(paths(inspectLegacyProject(folder, options)), ['src/State.ts', 'src/Main.ts']);
  write('manifest.json', { game: ['bin-debug/Missing.js'] });
  assert.throws(() => inspectLegacyProject(folder, options), { code: 'MIGRATE_INPUT_FILE' });
  fs.unlinkSync(path.join(folder, 'manifest.json'));
  const project = inspectLegacyProject(folder, options);
  const ordered = paths(project);
  assert.deepEqual(ordered.toSorted(), [
    'src/A.ts',
    'src/Boot.ts',
    'src/Main.ts',
    'src/Rule.ts',
    'src/State.ts',
    'src/X.ts'
  ]);
  for (const [early, late] of [
    ['Rule', 'A'],
    ['Rule', 'Boot'],
    ['State', 'X'],
    ['X', 'A'],
    ['A', 'Main']
  ])
    assert.ok(ordered.indexOf('src/' + early + '.ts') < ordered.indexOf('src/' + late + '.ts'));
  assert.equal(project.sourceOrderPlan.mode, 'inferred');
  assert.deepEqual(paths(inspectLegacyProject(folder, options)), ordered);
  const gap = runGapReport({ source: folder, ...options });
  assert.equal(gap.admission.status, 'eligible');
  assert.deepEqual(gap.sourceOrderPlan, project.sourceOrderPlan);
  write(
    'src/Catalog.ts',
    'namespace game { class Model { value=Defaults.value; mode:number; constructor(){this.mode=definitions.Mode.Ready;} lazy(){return new Main();} } export const model=new Model(); }'
  );
  write('src/Defaults.ts', 'class Defaults { static value=3; }');
  write('src/Mode.ts', 'namespace definitions {export enum Mode {Ready}}');
  const added = paths(inspectLegacyProject(folder, options));
  for (const dep of ['Mode', 'Defaults'])
    assert.ok(added.indexOf('src/' + dep + '.ts') < added.indexOf('src/Catalog.ts'));
  write(
    'src/Eager.ts',
    'const first = (()=>new X1())(); function init(arg=new X2()){return new X3()} const second=init(); class BootMaker { static make(){return new X4()} } const third=BootMaker.make(); const factory=()=>new X5(); const fourth=factory();'
  );
  for (let i = 1; i <= 5; i++) write('src/X' + i + '.ts', 'class X' + i + '{}');
  const factoryPaths = paths(inspectLegacyProject(folder, options));
  for (let i = 1; i <= 5; i++)
    assert.ok(factoryPaths.indexOf('src/X' + i + '.ts') < factoryPaths.indexOf('src/Eager.ts'));
  write('src/State.ts', 'class State extends Main {}');
  assert.throws(() => inspectLegacyProject(folder, options), { code: 'MIGRATE_SOURCE_ORDER_CYCLE' });
  write('src/State.ts', 'class State {}');
  write('src/Boot.ts', '/// <reference path="../../foreign.ts" />\nclass Boot {}');
  assert.throws(() => inspectLegacyProject(folder, options), { code: 'MIGRATE_SOURCE_ORDER' });
  assert.throws(() => inspectLegacyProject(folder, { ...options, maxSources: 1 }), { code: 'MIGRATE_SOURCE_LIMIT' });
});
test('classic startup follows bracketed bases, getters and function aliases without invoking lazy methods', {
  skip: !process.env.EGRET_MIGRATE_TYPESCRIPT
}, t => {
  const { folder, write } = oldProject(t);
  fs.unlinkSync(path.join(folder, 'manifest.json'));
  write('src/A.ts', 'class A extends app["Z0"] {}');
  write(
    'src/Bag.ts',
    'class Bag { static get one(){return new Z1()} get two(){return new Z2()} static make(){return new Z3()} static get four(){return new Z4()} lazy(){return new Z5()} }'
  );
  write(
    'src/Init.ts',
    'const one=Bag.one; const two=new Bag()["two"]; const f=Bag.make; const alias=f; const three=alias(); const {four}=Bag;'
  );
  write('src/Z0.ts', 'namespace app { export class Z0 {} }');
  for (let i = 1; i <= 5; i++) write('src/Z' + i + '.ts', 'class Z' + i + '{}');
  const { ordered } = inspectLegacyProject(folder, {
    autoSourceOrder: true,
    typescript: process.env.EGRET_MIGRATE_TYPESCRIPT
  }).sourceOrderPlan;
  const before = (a, b) => ordered.indexOf('src/' + a + '.ts') < ordered.indexOf('src/' + b + '.ts');
  assert.ok(before('Z0', 'A'), ordered.join(','));
  for (let i = 1; i <= 4; i++) assert.ok(before('Z' + i, 'Init'), 'missing Z' + i + ' before Init');
  assert.ok(before('Bag', 'Z5'));
});
test('inferred orders are regenerated on a semantic rebuild and record new input identities', {
  skip: !process.env.EGRET_MIGRATE_TYPESCRIPT
}, async t => {
  const { folder, write } = oldProject(t);
  fs.unlinkSync(path.join(folder, 'manifest.json'));
  write('engine.mjs', 'export function createBrowserGame(){}\n');
  const target = fs.mkdtempSync(path.join(os.tmpdir(), 'egret-inferred-order-'));
  t.after(() => fs.rmSync(target, { recursive: true, force: true }));
  const out = path.join(target, 'game');
  const esbuild = { transform: async code => ({ code }) };
  const typescript = process.env.EGRET_MIGRATE_TYPESCRIPT;
  const first = await convertProject({
    source: folder,
    out,
    engine: path.join(folder, 'engine.mjs'),
    engineVersion: '7.2.4',
    typescript,
    autoSourceOrder: true,
    esbuild
  });
  assert.equal(first.rebuildInputs.autoSourceOrder, true);
  fs.writeFileSync(path.join(out, 'src/Init.ts'), 'class Init extends Main {}');
  const { rebuildProject } = await import('../../tools/egret-migrate/rebuild.mjs');
  const next = await rebuildProject({ source: out, out: path.join(target, 'new'), typescript, esbuild });
  assert.equal(next.projectId, first.projectId);
  assert.deepEqual(next.inputChanges.added, ['src/Init.ts']);
  assert.equal(next.original.sourceOrderPlan.mode, 'inferred');
});

test('gap reports group repeated platform calls and custom modules into actionable adapter work', t => {
  const { folder, write } = oldProject(t);
  write('egretProperties.json', {
    engineVersion: '5.2.20',
    compilerVersion: '5.2.20',
    modules: [
      { name: 'egret' },
      { name: 'pay', path: '../secret/sdk' },
      { name: 'socket', path: 'local/custom-replacement' }
    ]
  });
  write('src/Main.ts', 'wx.showToast({});\nwx.showToast({});\nclass Main extends egret.Sprite {}');
  const report = runGapReport({ source: folder });
  const task = report.adapters.find(i => i.symbol === 'wx.showToast');
  assert.equal(task.uses, 2);
  assert.deepEqual(task.first, { file: 'src/Main.ts', line: 1, column: 1 });
  assert.deepEqual(
    report.adapters.filter(i => i.kind === 'module').map(i => i.module),
    ['pay', 'socket']
  );
  assert.ok(!JSON.stringify(report).includes('secret/sdk'));
  assert.equal(report.strictSourceReady, false);
});
test('gap-report checks embedded PNG profiles without treating missing files as broken profiles', t => {
  const { folder, write } = oldProject(t);
  write('resource/default.res.json', {
    groups: [],
    resources: [
      { name: 'icon', type: 'image', url: 'a.png' },
      { name: 'other', type: 'image', url: 'b.png' }
    ]
  });
  const bytes = PNG.sync.write(new PNG({ width: 1, height: 1 }));
  const profile = Buffer.from('000000066943435078000061626300000000', 'hex');
  profile.writeUInt32BE(crc32(profile.subarray(4, -4)), profile.length - 4);
  fs.writeFileSync(
    path.join(folder, 'resource/a.png'),
    Buffer.concat([bytes.subarray(0, 33), profile, bytes.subarray(33)])
  );
  const gap = runGapReport({ source: folder, allowLegacySrgb: true });
  assert.ok(gap.issues.assets.some(i => i.assetPath === 'resource/a.png' && i.code === 'MIGRATE_RES_UNSUPPORTED'));
  assert.ok(gap.issues.assets.some(i => i.assetPath === 'resource/b.png' && i.code === 'MIGRATE_RESOURCE_MISSING'));
  assert.equal(gap.readyToConvert, false);
});

test('gap report checks selected extra PNGs and custom manifests without double reporting files', t => {
  const { folder, write } = oldProject(t);
  const raw = PNG.sync.write(new PNG({ width: 1, height: 1 }));
  const gamma = Buffer.from('0000000467414d410000b18f00000000', 'hex');
  gamma.writeUInt32BE(crc32(gamma.subarray(4, -4)), 12);
  const bad = Buffer.concat([raw.subarray(0, 33), gamma, raw.subarray(33)]);
  write('resource/custom.json', { groups: [], resources: [{ name: 'icon', type: 'image', url: 'a.png' }] });
  write('resource/default.res.json', { groups: [], resources: [{ name: 'other', type: 'image', url: 'b.png' }] });
  fs.mkdirSync(path.join(folder, 'resource/extra'));
  for (const name of ['a', 'b', 'extra/c']) fs.writeFileSync(path.join(folder, 'resource/' + name + '.png'), bad);
  const options = { source: folder, extraAssets: ['resource/extra'] };
  const gap = runGapReport({ ...options, resources: 'resource/custom.json' });
  assert.deepEqual(gap.issues.assets.map(i => i.assetPath).sort(), [
    'resource/a.png',
    'resource/b.png',
    'resource/extra/c.png'
  ]);
  assert.equal(gap.readyToConvert, false);
  assert.equal(runGapReport(options).issues.assets.length, 2);
});

test('a missing manifest suggests a reviewed or inferred script order', t => {
  const { folder } = oldProject(t);
  fs.unlinkSync(path.join(folder, 'manifest.json'));
  const gap = runGapReport({ source: folder });
  assert.match(gap.admission.diagnostics[0].suggestedAction, /--source-order.*--auto-source-order.*--typescript/);
});

function oldProject(t) {
  const folder = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'egret-migrate-')));
  t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
  const write = (relative, body) => {
    const destination = path.join(folder, relative);
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    fs.writeFileSync(destination, typeof body === 'string' ? body : JSON.stringify(body));
  };
  write('egretProperties.json', {
    engineVersion: '5.2.29',
    compilerVersion: '5.2.29',
    modules: [{ name: 'egret' }, { name: 'game' }, { name: 'assetsmanager' }]
  });
  write(
    'index.html',
    '<div data-content-width="360" class="egret-player" data-entry-class="Main" data-content-height="600" data-scale-mode="showAll"></div>'
  );
  write('manifest.json', {
    initial: ['libs/modules/egret/egret.js'],
    game: ['bin-debug/State.js', 'bin-debug/Main.js']
  });
  write('src/State.ts', 'class State {}\n');
  write('src/Main.ts', 'class Main extends egret.Sprite {}\n');
  write('resource/default.res.json', {
    resources: [{ name: 'settings', type: 'json', url: 'settings.json' }],
    groups: [{ name: 'preload', keys: 'settings,settings' }]
  });
  write('resource/settings.json', { lives: 3 });
  return { folder, write };
}

test('standalone KTX2 RES pages preserve UASTC bytes and bind the checked Web transcoder', async t => {
  const { folder, write } = oldProject(t);
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'egret-ktx2-')));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const { encodeKtx2Page } = await import('../../tools/content/ktx2.mjs');
  const { bytes } = await encodeKtx2Page({ width: 5, height: 3, pixels: new Uint8Array(5 * 3 * 4).fill(128) });
  const asset = 'resource/card.ktx2';
  const image = { name: 'card', type: 'image', url: 'card.ktx2?v=3' };
  const manifest = (...resources) => write('resource/default.res.json', { groups: [], resources });
  const issues = () => runGapReport({ source: folder }).issues.assets;
  const engine = path.join(folder, 'engine.mjs');
  const out = path.join(dir, 'converted');
  const esbuild = { transform: async code => ({ code }) };
  const convert = (engineVersion = '7.7.0') => convertProject({ source: folder, out, engine, engineVersion, esbuild });
  const read = key => fs.readFileSync(path.join(out, 'web', key));
  const markers = '/* createBrowserGame KTX2_TRANSCODER_REQUIRED transcoderUrl wasmUrl */';
  write('engine.mjs', markers);
  manifest(image);
  fs.writeFileSync(path.join(folder, asset), bytes.subarray(0, 100));
  assert.match(issues()[0].suggestedAction, /PNG/);
  await assert.rejects(convert(), { code: 'MIGRATE_RES_UNSUPPORTED' });
  fs.writeFileSync(path.join(folder, asset), bytes);
  const jsonAlias = { name: 'config', type: 'json', url: 'card.ktx2' };
  for (const rows of [[jsonAlias], [image, jsonAlias]]) {
    manifest(...rows);
    assert.match(issues()[0].message, /dedicated RES image/);
    await assert.rejects(convert(), { code: 'MIGRATE_RES_UNSUPPORTED' });
  }
  manifest(image);
  assert.deepEqual(issues(), []);
  for (const version of [
    '7.3.1',
    '7.3.2-beta.1',
    '7.4.0-beta.1',
    '7.4.1',
    '7.5.0-beta.1',
    '7.6.0-beta.1',
    '7.7.0-beta.1',
    '7.7.1'
  ])
    await assert.rejects(convert(version), { code: 'MIGRATE_RES_UNSUPPORTED' });
  write('engine.mjs', 'export {};');
  await assert.rejects(convert(), { code: 'MIGRATE_ENGINE_FEATURES' });
  assert.ok(!fs.existsSync(out));
  write('engine.mjs', markers);
  for (const engineVersion of ['7.5.0', '7.6.0']) {
    const directory = out + '-' + engineVersion;
    const stable = await convertProject({ source: folder, out: directory, engine, engineVersion, esbuild });
    assert.equal(stable.target.version, engineVersion);
    assert.deepEqual(fs.readFileSync(path.join(directory, 'web', asset)), Buffer.from(bytes));
  }
  const report = await convert();
  assert.equal(report.target.version, '7.7.0');
  assert.deepEqual(report.engineReview.required, ['ktx2']);
  assert.equal(report.engineReview.features.ktx2, true);
  assert.deepEqual(read(asset), Buffer.from(bytes));
  const sha = data => createHash('sha256').update(data).digest('hex');
  assert.deepEqual(report.ktx2.images, [{ path: asset, width: 5, height: 3, hasAlpha: true, sha256: sha(bytes) }]);
  assert.ok(JSON.parse(read('project.json')).files.some(f => f.path === asset && f.mediaType === 'image/ktx2'));
  assert.equal(report.ktx2.files.length, 4);
  for (const file of report.ktx2.files) {
    assert.ok(report.browserFiles.includes(file.path));
    assert.equal(sha(read(file.path)), file.sha256);
  }
  assert.match(read('game.mjs').toString(), /basis_transcoder\.wasm/);
  const { rebuildProject } = await import('../../tools/egret-migrate/rebuild.mjs');
  const rebuilt = await rebuildProject({ source: out, out: path.join(dir, 'rebuilt'), esbuild });
  // Pinned 7.3.2 games retain their original loader, even when a newer target is available.
  const previousDir = path.join(dir, 'previous');
  const previous = await convertProject({ source: folder, out: previousDir, engine, engineVersion: '7.3.2', esbuild });
  const pinned = await rebuildProject({ source: previousDir, out: path.join(dir, 'pinned'), esbuild });
  assert.equal(previous.target.version, '7.3.2');
  assert.deepEqual(pinned.target, previous.target);
  assert.deepEqual(pinned.ktx2, report.ktx2);
  assert.deepEqual(rebuilt.ktx2, report.ktx2);
  assert.deepEqual(rebuilt.target, report.target);
  const verify = () => runCli(['verify', '--converted', out, '--scenario', engine, '--out', path.join(dir, 'verify')]);
  for (const key of [asset, 'basis/basis_transcoder.js', 'basis/basis_transcoder.wasm']) {
    const original = read(key);
    const file = path.join(out, 'web', key);
    fs.appendFileSync(file, 'changed');
    await assert.rejects(verify(), { code: 'MIGRATE_VERIFY_KTX2' });
    fs.writeFileSync(file, original);
  }

  manifest(image, { name: 'sheet', type: 'sheet', url: 'card.json' });
  write('resource/card.json', { file: 'card.ktx2', frames: { face: { x: 0, y: 0, w: 1, h: 1 } } });
  assert.match(issues()[0].message, /sheet/i);
  await assert.rejects(
    convertProject({ source: folder, out: path.join(dir, 'sheet'), engine, engineVersion: '7.3.2', esbuild }),
    { code: 'MIGRATE_RES_UNSUPPORTED' }
  );
  const alias = { name: 'data', type: 'bin', url: 'card.dat' };
  fs.writeFileSync(path.join(folder, 'resource/card.dat'), bytes);
  manifest(alias, { ...image, url: 'card.dat' });
  assert.match(issues()[0].suggestedAction, /\.ktx2/);
  manifest(alias);
  assert.deepEqual(issues(), []);
  const binary = path.join(dir, 'binary');
  const kept = await convertProject({ source: folder, out: binary, engine, engineVersion: '7.3.1', esbuild });
  assert.equal(kept.ktx2, undefined);
  assert.ok(!fs.existsSync(path.join(binary, 'web/basis')));
  assert.deepEqual(fs.readFileSync(path.join(binary, 'web/resource/card.dat')), Buffer.from(bytes));
});

function taggedCard(count) {
  const src = PNG.sync.write({ width: 1, height: 1, data: Buffer.from([23, 45, 67, 255]) });
  const credential = Buffer.alloc(13);
  credential.writeUInt32BE(1);
  credential.write('caBX', 4);
  credential[8] = 31;
  credential.writeUInt32BE(crc32(credential.subarray(4, 9)), 9);
  return Buffer.concat([src.subarray(0, 33), ...Array(count).fill(credential), src.subarray(33)]);
}

test('Egret 5 RES preserves caBX bytes on a pinned 7.2.6 rebuild and an explicit 7.7.0 upgrade', async t => {
  const { folder, write } = oldProject(t);
  const key = 'resource/card.png';
  const bytes = taggedCard(1);
  fs.writeFileSync(path.join(folder, key), bytes);
  write('resource/default.res.json', { groups: [], resources: [{ name: 'card', type: 'image', url: 'card.png' }] });
  assert.deepEqual(runGapReport({ source: folder }).issues.assets, []);

  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'egret-migrate-png-')));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const out = path.join(dir, 'converted');
  const engine = path.join(folder, 'engine.mjs');
  const esbuild = { transform: async code => ({ code }) };
  const convert = engineVersion => {
    write('engine.mjs', '/*! Egret engine ' + engineVersion + ' */\nexport {};');
    return convertProject({ source: folder, out, engine, engineVersion, esbuild });
  };
  await assert.rejects(convert('7.2.5'), { code: 'MIGRATE_RES_UNSUPPORTED' });
  assert.equal(fs.existsSync(out), false);
  const report = await convert('7.2.6');
  assert.equal(report.resourceTransforms, undefined);
  const { rebuildProject } = await import('../../tools/egret-migrate/rebuild.mjs');
  const copy = path.join(dir, 'rebuilt');
  const rebuilt = await rebuildProject({ source: out, out: copy, esbuild });
  assert.deepEqual(rebuilt.target, report.target);
  const { upgradeConvertedProject } = await import('../../tools/egret-migrate/upgrade.mjs');
  write('engine.mjs', '/*! Egret engine 7.7.0 */\nexport {};');
  const next = path.join(dir, 'upgraded');
  const upgraded = await upgradeConvertedProject({ source: copy, out: next, engine, esbuild });
  assert.deepEqual(upgraded.previousTarget, report.target);
  assert.equal(upgraded.target.version, '7.7.0');
  assert.equal(upgraded.receipt.source.toolVersion, '1.7.1');
  assert.equal(upgraded.projectId, report.projectId);
  assert.equal(upgraded.resourceTransforms, undefined);
  for (const root of [folder, ...[out, copy, next].flatMap(dir => [dir, path.join(dir, 'web')])])
    assert.deepEqual(fs.readFileSync(path.join(root, key)), bytes);
});

test('RES image declarations check PNG content across filenames and leave binary-only files alone', async t => {
  const { folder, write } = oldProject(t);
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'egret-res-image-')));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  write('engine.mjs', 'export {};');
  let id = 0;
  const convert = (engineVersion = '7.7.0') =>
    convertProject({
      source: folder,
      out: path.join(dir, String(++id)),
      engine: path.join(folder, 'engine.mjs'),
      engineVersion,
      esbuild: { transform: async code => ({ code }) }
    });
  const manifest = (...resources) => write('resource/default.res.json', { groups: [], resources });
  const put = (url, bytes) => fs.writeFileSync(path.join(folder, 'resource', url), bytes);
  const image = url => ({ name: 'card', type: 'image', url });
  const issues = () => runGapReport({ source: folder }).issues.assets;
  const rejected = async (url, engineVersion) =>
    assert.rejects(convert(engineVersion), error => {
      assert.equal(error.code, 'MIGRATE_RES_UNSUPPORTED');
      assert.equal(error.details.path, 'resource/' + url);
      assert.equal(error.details.type, 'caBX');
      return true;
    });
  const names = ['card.jpg', 'card', 'card.dat', 'card.webp'];
  for (const url of names) {
    manifest(image(url));
    put(url, taggedCard(1));
    await rejected(url, '7.2.5');
    put(url, taggedCard(2));
    assert.deepEqual(
      issues().map(item => item.assetPath),
      ['resource/' + url]
    );
    await rejected(url, '7.3.2');
    await rejected(url, '7.4.0');
    await rejected(url, '7.7.0');
  }
  const bin = { name: 'data', type: 'bin', url: 'card.dat' };
  manifest(bin, image('card.dat'));
  assert.equal(issues().length, 1);
  await rejected('card.dat', '7.3.2');
  manifest(bin);
  assert.deepEqual(issues(), []);
  await convert('7.2.5');
  assert.deepEqual(fs.readFileSync(path.join(dir, String(id), 'web/resource/card.dat')), taggedCard(2));

  write('resource/other.res.json', { groups: [], resources: [image('card.dat')] });
  assert.deepEqual(
    issues().map(item => item.assetPath),
    ['resource/card.dat']
  );
  fs.unlinkSync(path.join(folder, 'resource/other.res.json'));
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);
  put('broken.png', jpeg);
  manifest(image('broken.png'));
  assert.deepEqual(
    issues().map(item => item.assetPath),
    ['resource/broken.png']
  );
  await assert.rejects(convert(), { code: 'MIGRATE_RES_UNSUPPORTED', message: /PNG signature/ });

  put('photo.jpg', jpeg);
  for (const url of names) put(url, taggedCard(1));
  manifest(...[...names, 'photo.jpg'].map((url, i) => ({ ...image(url), name: 'image' + i })));
  assert.deepEqual(issues(), []);
  await convert();
  const web = path.join(dir, String(id), 'web');
  const files = JSON.parse(fs.readFileSync(path.join(web, 'project.json'))).files;
  for (const url of names) {
    assert.deepEqual(fs.readFileSync(path.join(web, 'resource', url)), taggedCard(1));
    assert.equal(files.find(file => file.path === 'resource/' + url).mediaType, 'image/png');
  }
  assert.deepEqual(fs.readFileSync(path.join(web, 'resource/photo.jpg')), jpeg);
});

test('RES refuses PNG re-encoding through a shared bin alias in either order and across manifests', async t => {
  const { folder, write } = oldProject(t);
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'egret-bin-alias-')));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  write('engine.mjs', 'export {};');
  const plain = taggedCard(0);
  const text = Buffer.from('Name\0Original');
  const chunk = Buffer.alloc(text.length + 12);
  chunk.writeUInt32BE(text.length);
  chunk.write('tEXt', 4);
  text.copy(chunk, 8);
  chunk.writeUInt32BE(crc32(chunk.subarray(4, -4)), chunk.length - 4);
  const original = Buffer.concat([plain.subarray(0, 33), chunk, plain.subarray(33)]);
  const put = (key, bytes) => fs.writeFileSync(path.join(folder, 'resource', key), bytes);
  const bin = { name: 'data', type: 'bin', url: 'card.dat' };
  const image = { name: 'sprite', type: 'image', url: 'card.dat?v=2' };
  const manifest = (...resources) => write('resource/default.res.json', { groups: [], resources });
  const issues = mergeManifests => runGapReport({ source: folder, mergeManifests }).issues.assets;
  const convert = (out, mergeManifests = false) =>
    convertProject({
      source: folder,
      out,
      mergeManifests,
      engine: path.join(folder, 'engine.mjs'),
      engineVersion: '7.3.2',
      esbuild: { transform: async code => ({ code }) }
    });
  put('card.dat', original);
  const hint = /separate image and binary copies/i;
  for (const split of [false, true]) {
    for (const [first, second] of [
      [bin, image],
      [image, bin]
    ]) {
      if (split) {
        manifest(first);
        write('resource/other.res.json', { groups: [], resources: [second] });
      } else manifest(first, second);
      const out = path.join(dir, 'refused');
      await assert.rejects(convert(out, split), error => {
        assert.equal(error.code, 'MIGRATE_RES_UNSUPPORTED');
        assert.equal(error.details.path, 'resource/card.dat');
        assert.match(error.message, hint);
        return true;
      });
      assert.equal(fs.existsSync(out), false);
      for (const merge of split ? [true, false] : [false]) {
        const problems = issues(merge);
        assert.equal(problems.length, 1);
        assert.equal(problems[0].assetPath, 'resource/card.dat');
        assert.match(problems[0].suggestedAction, hint);
      }
    }
  }
  fs.unlinkSync(path.join(folder, 'resource/other.res.json'));
  // An independent copy with identical bytes is a different file.
  put('sprite.dat', original);
  manifest(bin, { ...image, url: 'sprite.dat' });
  assert.deepEqual(issues(false), []);
  const separate = path.join(dir, 'separate');
  const result = await convert(separate);
  assert.deepEqual(
    result.resourceTransforms.map(row => row.path),
    ['resource/sprite.dat']
  );
  assert.deepEqual(fs.readFileSync(path.join(separate, 'web/resource/card.dat')), original);
  const converted = fs.readFileSync(path.join(separate, 'web/resource/sprite.dat'));
  assert.notDeepEqual(converted, original);
  assert.deepEqual(PNG.sync.read(converted).data, PNG.sync.read(original).data);

  manifest(image, bin);
  for (const [name, bytes] of [
    ['plain', plain],
    ['credentials', taggedCard(1)]
  ]) {
    put('card.dat', bytes);
    assert.deepEqual(issues(false), []);
    const out = path.join(dir, name);
    assert.equal((await convert(out)).resourceTransforms, undefined);
    assert.deepEqual(fs.readFileSync(path.join(out, 'web/resource/card.dat')), bytes);
  }
});

test('converts declared text, binary and audio files without changing their bytes or RES types', async t => {
  const { folder, write } = oldProject(t);
  const entries = [
    { name: 'dialog', type: 'text', url: 'dialog.txt' },
    { name: 'terrain', type: 'bin', url: 'terrain.bin' },
    { name: 'music', type: 'sound', url: 'music.wav' }
  ];
  write('resource/default.res.json', { resources: entries, groups: [{ name: 'world', keys: 'dialog,terrain' }] });
  fs.writeFileSync(path.join(folder, 'resource/music.wav'), Buffer.from('RIFF\\u0000\\u0001\\u0002WAVE', 'latin1'));
  write('resource/dialog.txt', '渡口\r\nNorth bank\n');
  fs.writeFileSync(path.join(folder, 'resource/terrain.bin'), Uint8Array.of(0, 255, 13, 10));
  write('engine.mjs', 'export function createBrowserGame(){}\n');
  const target = fs.mkdtempSync(path.join(os.tmpdir(), 'egret-data-conversion-'));
  t.after(() => fs.rmSync(target, { recursive: true, force: true }));
  const out = path.join(target, 'content');
  const esbuild = { transform: async source => ({ code: source }) };
  await convertProject({
    source: folder,
    out,
    engine: path.join(folder, 'engine.mjs'),
    engineVersion: '7.0.2',
    esbuild
  });
  for (const item of entries) {
    assert.deepEqual(
      fs.readFileSync(path.join(out, 'web/resource', item.url)),
      fs.readFileSync(path.join(folder, 'resource', item.url))
    );
  }
  assert.deepEqual(
    inspectLegacyProject(folder).resources.resources.map(item => item.type),
    ['text', 'bin', 'sound']
  );
  write('resource/default.res.json', { resources: [{ name: 'bad', type: 'text', url: 'startup.js' }], groups: [] });
  assert.throws(() => inspectLegacyProject(folder), { code: 'MIGRATE_RES_UNSUPPORTED' });
});

test('inspect reuses the RES plan and preserves source and group order from a 5.2 web project', t => {
  const { folder } = oldProject(t);
  const project = inspectLegacyProject(folder);
  assert.equal(project.engineVersion, '5.2.29');
  assert.deepEqual(project.stage, { entry: 'Main', width: 360, height: 600, fit: 'contain' });
  assert.deepEqual(
    project.sources.map(file => file.path),
    ['src/State.ts', 'src/Main.ts']
  );
  assert.deepEqual(project.resources.groups, [{ name: 'preload', resourceIndices: [0, 0] }]);
  assert.equal(project.resources.files[0].sourcePath, 'resource/settings.json');
});

// Break caught: a project made for phones with fixedWidth, fixedHeight, fixedNarrow or fixedWide refused, or moved
// with another fit, so that its stage no longer follows the screen as it did in Egret 5.
test('inspect keeps the fixed scale modes of Egret 5 and refuses one it cannot keep', t => {
  const { folder, write } = oldProject(t);
  for (const mode of ['fixedWidth', 'fixedHeight', 'fixedNarrow', 'fixedWide']) {
    write(
      'index.html',
      '<div class="egret-player" data-entry-class="Main" data-content-width="750" data-content-height="1334" data-scale-mode="' +
        mode +
        '"></div>'
    );
    assert.deepEqual(inspectLegacyProject(folder).stage, { entry: 'Main', width: 750, height: 1334, fit: mode });
  }
  write(
    'index.html',
    '<div class="egret-player" data-entry-class="Main" data-content-width="750" data-content-height="1334" data-scale-mode="noScale"></div>'
  );
  assert.throws(() => inspectLegacyProject(folder), { code: 'MIGRATE_ENTRY' });
});

test('5.0.15 Wing admission records exactly the declared SDK and bounds the bundled Promise alias', t => {
  const { folder, write } = oldProject(t);
  const properties = {
    egret_version: '5.0.15',
    modules: [{ name: 'egret' }, { name: 'tween' }, { name: 'promise', path: './promise' }]
  };
  write('egretProperties.json', properties);
  const inspected = inspectLegacyProject(folder);
  assert.equal(inspected.engineVersion, '5.0.15');
  assert.equal(Object.hasOwn(inspected, 'compilerVersion'), false);
  properties.modules[2].path = '../unrelated';
  write('egretProperties.json', properties);
  assert.throws(() => inspectLegacyProject(folder), { code: 'MIGRATE_MODULE_UNSUPPORTED' });
});

for (const version of ['5.1.7', '5.1.9'])
  test(`${version} retains both declared versions and refuses a mismatched compiler`, t => {
    const { folder, write } = oldProject(t);
    const properties = {
      engineVersion: version,
      compilerVersion: version,
      modules: [{ name: 'egret' }, { name: 'tween' }]
    };
    write('egretProperties.json', properties);
    assert.equal(inspectLegacyProject(folder).profile, `egret-${version}-classic-web-2d`);
    write('egretProperties.json', { ...properties, compilerVersion: '5.2.29' });
    assert.throws(() => inspectLegacyProject(folder), { code: 'MIGRATE_VERSION_UNSUPPORTED' });
  });

test('inspect refuses unsupported modules, ambiguous script paths, and nonlocal RES', t => {
  const { folder, write } = oldProject(t);
  write('manifest.json', { initial: [], game: ['../../Main.js'] });
  assert.throws(() => inspectLegacyProject(folder), { code: 'MIGRATE_SOURCE_ORDER' });
  write('manifest.json', { initial: [], game: ['bin-debug/Main.js'] });
  write('resource/default.res.json', {
    resources: [{ name: 'remote', type: 'image', url: 'https://example.com/remote.png' }],
    groups: []
  });
  assert.throws(() => inspectLegacyProject(folder), { code: 'MIGRATE_RES_UNSUPPORTED' });
  write('egretProperties.json', {
    engineVersion: '5.2.29',
    compilerVersion: '5.2.29',
    modules: [{ name: 'egret' }, { name: 'custom-ui' }]
  });
  assert.throws(() => inspectLegacyProject(folder), { code: 'MIGRATE_MODULE_UNSUPPORTED' });
});

test('inspect admits the standard tween module in Egret 5.2 and 5.3 projects', t => {
  const { folder, write } = oldProject(t);
  write('egretProperties.json', {
    engineVersion: '5.2.29',
    compilerVersion: '5.2.29',
    modules: [{ name: 'egret' }, { name: 'tween' }]
  });
  assert.equal(inspectLegacyProject(folder).engineVersion, '5.2.29');
  write('egretProperties.json', {
    engineVersion: '5.3.10',
    compilerVersion: '5.3.10',
    modules: [{ name: 'egret' }, { name: 'tween' }]
  });
  assert.equal(inspectLegacyProject(folder).conversion.status, 'eligible');
});

test('inspect admits a declared EUI theme, intact EXML and local atlas subkeys through RES planning', t => {
  const { folder, write } = oldProject(t);
  write('egretProperties.json', {
    engineVersion: '5.2.29',
    compilerVersion: '5.2.29',
    modules: [{ name: 'egret' }, { name: 'eui' }]
  });
  write('resource/default.thm.json', { skins: { Main: 'PanelSkin' }, exmls: ['resource/PanelSkin.exml'] });
  write(
    'resource/PanelSkin.exml',
    '<e:Skin xmlns:e="http://ns.egret.com/eui" class="PanelSkin" width="360" height="600"><e:Group width="100%"><e:Image id="icon" source="star" width="20" height="30"/></e:Group></e:Skin>'
  );
  write('resource/default.res.json', {
    resources: [{ name: 'icons', type: 'sheet', url: 'icons.json', subkeys: 'star' }],
    groups: [{ name: 'preload', keys: 'star,icons' }]
  });
  write('resource/icons.json', {
    file: 'icons.png',
    frames: { star: { x: 1, y: 2, w: 10, h: 12, offX: 2, offY: 3, sourceW: 20, sourceH: 30 } }
  });
  write('resource/icons.png', 'Fixture page');
  const result = inspectLegacyProject(folder);
  assert.equal(result.theme.exmls[0].className, 'PanelSkin');
  assert.equal(result.theme.exmls[0].root.children[0].children[0].properties.source, 'star');
  assert.equal(result.sheets[0].frames[0].sourceWidth, 20);
  assert.equal(
    result.resources.files.some(file => file.sourcePath === 'resource/icons.png'),
    true
  );
  assert.deepEqual(result.resources.groups[0].resourceIndices, [0, 0]);
  assert.equal(
    result.inputs.some(file => file.path === 'resource/PanelSkin.exml'),
    true
  );
  write('resource/icons.json', { file: '../outside.png', frames: { star: { x: 1, y: 2, w: 10, h: 12 } } });
  assert.throws(() => inspectLegacyProject(folder), { code: 'MIGRATE_RES_UNSUPPORTED' });
});

test('deep theme records use a tracked browser file and preserve the default project limits', async t => {
  const { folder, write } = oldProject(t);
  write('egretProperties.json', {
    engineVersion: '5.2.29',
    compilerVersion: '5.2.29',
    modules: [{ name: 'egret' }, { name: 'eui' }]
  });
  write('resource/default.thm.json', { skins: {}, exmls: ['resource/PanelSkin.exml'] });
  write(
    'resource/PanelSkin.exml',
    '<e:Skin xmlns:e="http://ns.egret.com/eui" class="PanelSkin">' +
      '<e:Group>'.repeat(16) +
      '<e:Label text="leaf"/>' +
      '</e:Group>'.repeat(16) +
      '</e:Skin>'
  );
  write('engine.mjs', 'export function createBrowserGame(){}\n');
  const target = fs.mkdtempSync(path.join(os.tmpdir(), 'egret-deep-theme-'));
  t.after(() => fs.rmSync(target, { recursive: true, force: true }));
  const options = {
    source: folder,
    out: path.join(target, 'out'),
    engine: path.join(folder, 'engine.mjs'),
    engineVersion: '7.2.4',
    esbuild: { transform: async code => ({ code }) }
  };
  const receipt = await convertProject(options);
  const read = key => fs.readFileSync(path.join(options.out, 'web', key));
  const project = JSON.parse(read('project.json'));
  const client = project.entities.find(x => x.id === 'e_client').data;
  assert.equal(client.theme, undefined);
  assert.equal(client.layoutFile, 'legacy-layout.json');
  assert.ok(receipt.browserFiles.includes(client.layoutFile));
  const file = project.files.find(x => x.path === client.layoutFile);
  const bytes = read(client.layoutFile);
  assert.equal(file.sha256, createHash('sha256').update(bytes).digest('hex'));
  assert.equal(file.byteLength, bytes.length);
  assert.deepEqual(JSON.parse(bytes), { theme: receipt.original.theme });
  assert.match(read('game.mjs').toString(), /fetch\(['"]\.\/legacy-layout\.json['"]\)/);
  assert.ok(fs.readFileSync(path.join(options.out, 'history.json'), 'utf8').includes(file.sha256));
});

test('a repeat image fill in a skin converts with its authored value and is no finding of inspect, gap-report or the conversion report', async t => {
  const { folder, write } = oldProject(t);
  write('egretProperties.json', {
    engineVersion: '5.2.29',
    compilerVersion: '5.2.29',
    modules: [{ name: 'egret' }, { name: 'eui' }]
  });
  write('resource/default.thm.json', { skins: {}, exmls: ['resource/skins/FieldSkin.exml'] });
  const skinText =
    '<e:Skin xmlns:e="http://ns.egret.com/eui" class="FieldSkin" width="360" height="600">\n' +
    '  <e:Image id="grass" source="grass" width="360" height="64" fillMode="repeat"/>\n' +
    '</e:Skin>';
  write('resource/skins/FieldSkin.exml', skinText);
  const inspected = inspectLegacyProject(folder);
  assert.equal(inspected.conversion?.status ?? 'eligible', 'eligible');
  assert.equal(Object.hasOwn(inspected, 'findings'), false);
  assert.equal(Object.hasOwn(inspected.theme, 'findings'), false);
  const gap = await runGapReport({ source: folder });
  assert.equal(Object.hasOwn(gap, 'findings'), false);
  assert.equal(gap.summary.exmlIssueCount, 0);
  write('engine.mjs', 'export function createBrowserGame(){}\n');
  const target = fs.mkdtempSync(path.join(os.tmpdir(), 'egret-repeat-conversion-'));
  t.after(() => fs.rmSync(target, { recursive: true, force: true }));
  const out = path.join(target, 'content');
  const esbuild = { transform: async source => ({ code: source }) };
  const report = await convertProject({
    source: folder,
    out,
    engine: path.join(folder, 'engine.mjs'),
    engineVersion: '7.0.2',
    esbuild
  });
  assert.equal(Object.hasOwn(report, 'findings'), false);
  assert.equal(
    Object.hasOwn(JSON.parse(fs.readFileSync(path.join(out, 'conversion.json'), 'utf8')), 'findings'),
    false
  );
  // The skin converts with its authored value, which the bridge tiles.
  const client = JSON.parse(fs.readFileSync(path.join(out, 'web/project.json'), 'utf8')).entities.find(
    item => item.id === 'e_client'
  ).data;
  assert.deepEqual(client.theme, inspected.theme);
  assert.equal(client.theme.exmls[0].root.children[0].properties.fillMode, 'repeat');
});

test('a fill mode named through egret.BitmapFillMode is a supported API of gap-report, not a blocker', async t => {
  const { folder, write } = oldProject(t);
  write(
    'src/Main.ts',
    'class Main extends egret.Sprite {\n' +
      '  floor = new egret.Bitmap();\n' +
      '  constructor() { super(); this.floor.fillMode = egret.BitmapFillMode.REPEAT; }\n' +
      '}\n'
  );
  const gap = await runGapReport({ source: folder });
  assert.deepEqual(
    gap.issues.api.filter(issue => issue.symbol === 'egret.BitmapFillMode'),
    []
  );
  assert.equal(gap.supportedApisUsed.includes('egret.BitmapFillMode'), true);
});

test('conversion admits an exact DragonBones image pair and writes only neutral data into the browser resource paths', async t => {
  const { folder, write } = oldProject(t);
  const outputs = fs.mkdtempSync(path.join(os.tmpdir(), 'egret-bones-output-'));
  t.after(() => fs.rmSync(outputs, { recursive: true, force: true }));
  write('egretProperties.json', {
    engineVersion: '5.2.29',
    compilerVersion: '5.2.29',
    modules: [{ name: 'egret' }, { name: 'dragonBones' }]
  });
  write('resource/default.res.json', {
    resources: [
      { name: 'rig', type: 'json', url: 'rig.json' },
      { name: 'atlas', type: 'json', url: 'atlas.json' },
      { name: 'page', type: 'image', url: 'page.png' }
    ],
    groups: [{ name: 'preload', keys: 'rig,atlas,page' }]
  });
  const skeleton = {
    name: 'rig',
    version: '5.5',
    frameRate: 24,
    armature: [
      {
        name: 'actor',
        bone: [{ name: 'body' }],
        slot: [{ name: 'part', parent: 'body' }],
        skin: [{ slot: [{ name: 'part', display: [{ name: 'body' }] }] }],
        animation: [{ name: 'idle', duration: 24 }]
      }
    ]
  };
  const atlas = {
    name: 'rig',
    imagePath: 'page.png',
    width: 2,
    height: 2,
    SubTexture: [{ name: 'body', x: 0, y: 0, width: 2, height: 2 }]
  };
  write('resource/rig.json', skeleton);
  write('resource/atlas.json', atlas);
  fs.writeFileSync(
    path.join(folder, 'resource/page.png'),
    PNG.sync.write({ width: 2, height: 2, data: Buffer.alloc(16, 255) })
  );
  const bones = [{ skeleton: 'rig', atlas: 'atlas', texture: 'page' }];
  assert.throws(() => inspectLegacyProject(folder), { code: 'MIGRATE_BONES_MANIFEST' });
  assert.equal(inspectLegacyProject(folder, { bones }).bones[0].descriptor.schema, 'egret.migrate-bones/1');
  write('engine.mjs', 'export {};\n');
  const options = {
    source: folder,
    out: path.join(outputs, 'converted'),
    engine: path.join(folder, 'engine.mjs'),
    engineVersion: '7.0.2',
    bones,
    esbuild: {
      async transform(code) {
        return { code };
      }
    }
  };
  const result = await convertProject(options);
  const generated = key => JSON.parse(fs.readFileSync(path.join(options.out, key), 'utf8'));
  assert.deepEqual(generated('resource/rig.json'), skeleton);
  assert.deepEqual(generated('resource/atlas.json'), atlas);
  assert.deepEqual(generated('web/resource/rig.json'), generated('web/resource/atlas.json'));
  assert.equal(generated('web/resource/rig.json').schema, 'egret.migrate-bones/1');
  assert.equal(result.browserFiles.includes('legacy-bones.mjs'), true);
  assert.deepEqual(generated('bones-map.json'), bones);
  // A valid first pair must not hide a broken second one.
  write('resource/second_ske.json', { ...skeleton, name: 'second' });
  write('resource/second_tex.json', { ...atlas, name: 'second', imagePath: 'missing.png' });
  const manifest = JSON.parse(fs.readFileSync(path.join(folder, 'resource/default.res.json')));
  manifest.resources.push(
    { name: 'second_ske', type: 'json', url: 'second_ske.json' },
    { name: 'second_tex', type: 'json', url: 'second_tex.json' }
  );
  write('resource/default.res.json', manifest);
  assert.throws(
    () => inspectLegacyProject(folder, { autoBones: true }),
    error => error.code === 'MIGRATE_BONES_MANIFEST' && /second_ske/.test(error.message)
  );
  write('resource/second_tex.json', { ...atlas, name: 'second' });
  const paired = inspectLegacyProject(folder, { autoBones: true });
  assert.equal(paired.bones.length, 2);
  assert.ok(paired.bones.every(b => b.texture === 'page'));
  write('resource/atlas.json', { ...atlas, imagePath: 'wrong.png' });
  assert.throws(() => inspectLegacyProject(folder, { bones }), { code: 'MIGRATE_BONES_MANIFEST' });
});

test('convert creates a real scoped import receipt in an independent and reproducible output', async t => {
  const { folder, write } = oldProject(t);
  const outputs = fs.mkdtempSync(path.join(os.tmpdir(), 'egret-migrate-output-'));
  t.after(() => fs.rmSync(outputs, { recursive: true, force: true }));
  write('engine.mjs', 'export {};\n');
  write('LICENSE.txt', 'Fixture notice\r\n');
  const options = {
    source: folder,
    out: path.join(outputs, 'one'),
    engine: path.join(folder, 'engine.mjs'),
    engineVersion: '7.0.2',
    esbuild: {
      async transform(code) {
        return { code };
      }
    }
  };
  const receipt = await convertProject(options);
  const second = await convertProject({ ...options, out: path.join(outputs, 'two') });
  assert.deepEqual(second, receipt);
  assert.equal(receipt.revision, 1);
  assert.equal(new Set(receipt.browserFiles).size, receipt.browserFiles.length);
  for (const module of ['compat/protocol.mjs', 'compat/game-services.mjs', 'compat/movieclip.mjs', 'legacy-eui.mjs']) {
    assert(
      receipt.browserFiles.indexOf(module) >= 0 &&
        receipt.browserFiles.indexOf(module) < receipt.browserFiles.indexOf('legacy-web.mjs')
    );
    assert(fs.statSync(path.join(options.out, 'web', module)).isFile());
  }
  assert(receipt.browserFiles.includes('compat/scene.mjs'));
  assert(receipt.browserFiles.includes('compat/theme-factories.mjs'));
  assert.deepEqual(receipt.receipt.diff.addedFileIds, ['f_resource_0']);
  const actual = key => fs.readFileSync(path.join(options.out, key), 'utf8');
  const project = JSON.parse(actual('web/project.json'));
  assert.equal(project.versions.engineVersion, '7.0.2');
  assert.deepEqual(project.roots, ['e_client']);
  assert.equal(actual('src/Main.ts'), 'class Main extends egret.Sprite {}\n');
  assert.equal(actual('web/resource/settings.json'), '{"lives":3}');
  assert.equal(actual('LICENSE.txt'), 'Fixture notice\r\n');
  assert.equal(fs.existsSync(path.join(folder, 'history.json')), false);
  const previousReport = actual('conversion.json');
  await assert.rejects(convertProject(options), { code: 'EEXIST' });
  assert.equal(actual('conversion.json'), previousReport);

  await assert.rejects(convertProject({ ...options, out: path.join(folder, 'invalid') }), {
    code: 'MIGRATE_OUTPUT_OWNER'
  });
  const entity = project.entities[0];
  entity.data.stage.width = 480;
  const repair = JSON.stringify({
    command: 'edit',
    projectId: project.projectId,
    transactionId: 't_wider',
    baseRevision: 1,
    toolProtocolVersion: '1.0',
    source: {
      actorId: 'a_migrate',
      actorKind: 'agent',
      intent: 'Adjust width',
      toolId: 'egret-migrate',
      toolVersion: '0.1.0'
    },
    scope: { entityIds: [entity.id], fileIds: [], metadata: false, roots: false },
    operations: [{ op: 'putEntity', entity }]
  });
  const repaired = await convertProject({ ...options, out: path.join(outputs, 'repair'), transaction: repair });
  assert.equal(repaired.revision, 2);
  assert.deepEqual(repaired.repair.diff.changedEntityIds, ['e_client']);
});

test('conversion carries a legacy JSON bitmap font and its local page once, preserving an ordinary image alias', async t => {
  const { folder, write } = oldProject(t);
  const example = new URL('../../runtime-sdk/examples/legacy-bitmap-score/', import.meta.url);
  write('resource/default.res.json', {
    resources: [
      { name: 'score', type: 'font', url: 'type/score.fnt' },
      { name: 'icon', type: 'image', url: 'type/digits.png' }
    ],
    groups: [{ name: 'preload', keys: 'score' }]
  });
  fs.mkdirSync(path.join(folder, 'resource/type'), { recursive: true });
  for (const key of ['score.fnt', 'digits.png'])
    fs.copyFileSync(new URL(key, example), path.join(folder, 'resource/type', key));
  write('engine.mjs', 'export function createBrowserGame(){}\n');
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), 'egret-score-migration-'));
  t.after(() => fs.rmSync(parent, { recursive: true, force: true }));
  const out = path.join(parent, 'game');
  await convertProject({
    source: folder,
    out,
    engine: path.join(folder, 'engine.mjs'),
    engineVersion: '7.0.2',
    esbuild: { transform: async code => ({ code }) }
  });
  for (const key of ['score.fnt', 'digits.png'])
    assert.deepEqual(fs.readFileSync(path.join(out, 'web/resource/type', key)), fs.readFileSync(new URL(key, example)));
  assert.deepEqual(
    inspectLegacyProject(folder).resources.resources.map(r => [r.name, r.type]),
    [
      ['score', 'font'],
      ['icon', 'image']
    ]
  );
  write('resource/default.res.json', {
    resources: [{ name: 'score', type: 'font', url: 'type/score.fnt' }],
    groups: [{ name: 'preload', keys: 'score' }]
  });
  assert.equal(
    inspectLegacyProject(folder).resources.files.filter(r => r.sourcePath.endsWith('/digits.png')).length,
    1
  );
  write('resource/type/score.fnt', { file: '../outside.png', frames: { A: { w: 1, h: 1, x: 0, y: 0 } } });
  assert.throws(() => inspectLegacyProject(folder));
});

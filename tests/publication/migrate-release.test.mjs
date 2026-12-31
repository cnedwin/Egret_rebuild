// SPDX-License-Identifier: Apache-2.0
// Verify source-bound Egret Migrate archives, portable Agent skill ZIP, CLI skill export and subpath imports.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import test from 'node:test';
import { MIGRATE_VERSION } from '../../tools/egret-migrate/pack.mjs';
import { packMigrateRelease } from '../../tools/pack-migrate-release.mjs';
import { fileOf, made, node, sceneText } from '../fixtures/migrate-cocos/editor.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
const sha = bytes => createHash('sha256').update(bytes).digest('hex');

function resolveEsbuildModule() {
  if (process.env.EGRET_MIGRATE_ESBUILD) return path.resolve(process.env.EGRET_MIGRATE_ESBUILD);
  const candidates = [path.join(root, 'integrations/node_modules/esbuild'), path.join(root, 'node_modules/esbuild')];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}

// Run the extracted CLI against a small, independently authored Egret 5 game.
// Use a marker bundle so an accidental import during discovery fails the test.
async function checkConversion(dir, bin, esbuild) {
  const source = path.join(dir, 'original');
  const out = path.join(dir, 'converted');
  const write = (name, data) => {
    const file = path.join(source, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, typeof data === 'string' ? data : JSON.stringify(data));
  };
  write('egretProperties.json', { engineVersion: '5.3.10', compilerVersion: '5.3.10', modules: [{ name: 'egret' }] });
  write(
    'index.html',
    '<div class="egret-player" data-entry-class="Main" data-content-width="320" data-content-height="480"></div>'
  );
  write('manifest.json', { initial: ['libs/modules/egret/egret.js'], game: ['bin-debug/Main.js'] });
  write('src/Main.ts', 'class Main extends egret.Sprite { constructor() { super(); this.cacheAsBitmap = true; } }');
  write('resource/default.res.json', { groups: [], resources: [] });
  const old = '/*! Egret engine 7.2.5 */\nexport {};';
  const current =
    '/*! Egret engine 7.7.0 */\n/* KTX2_TRANSCODER_REQUIRED transcoderUrl wasmUrl */\nthrow new Error("must not run");';
  write('egret2d.mjs', old);
  write('node_modules/@egret/2d/package.json', {
    name: '@egret/2d',
    version: '7.7.0',
    exports: { '.': { import: './egret2d.mjs' }, './package.json': './package.json' }
  });
  write('node_modules/@egret/2d/egret2d.mjs', current);
  const env = { ...process.env };
  delete env.EGRET_MIGRATE_ENGINE;
  const convert = destination => {
    const result = spawnSync(
      process.execPath,
      [bin, 'convert', '--strict-api', '--source', source, '--esbuild', esbuild, '--out', destination],
      { cwd: dir, env, encoding: 'utf8' }
    );
    assert.equal(result.status, 0, result.stderr);
    return JSON.parse(result.stdout);
  };
  const inspected = spawnSync(
    process.execPath,
    [bin, 'inspect', '--source', source, '--target-host', 'web', '--engine', path.join(source, 'egret2d.mjs')],
    { cwd: dir, env, encoding: 'utf8' }
  );
  assert.equal(inspected.status, 0, inspected.stderr);
  const targetHost = JSON.parse(inspected.stdout).routes.targetHost;
  assert.equal(targetHost.engine.sha256, sha(old));
  assert.equal(targetHost.customFilter.available, false);
  assert.equal(targetHost.display.cache, 'isolate');
  const report = convert(out);
  assert.equal(report.engineReview.hosts.web.engine.sha256, sha(current));
  assert.equal(report.engineReview.hosts.web.display.cache, 'isolate');
  assert.equal(report.engineReview.hosts['legacy-android'].limits.lastPage, 223);
  const read = name => JSON.parse(fs.readFileSync(path.join(out, name), 'utf8'));
  assert.deepEqual(read('conversion.json'), report);
  assert.deepEqual(report.target, { version: '7.7.0', sha256: sha(current) });
  assert.equal(report.receipt.source.toolVersion, MIGRATE_VERSION);
  const history = read('history.json');
  assert.equal(history.baseline.versions.engineVersion, '7.7.0');
  assert.equal(history.transactions[0].source.toolVersion, MIGRATE_VERSION);
  assert.equal(read('web/project.json').versions.engineVersion, '7.7.0');
  const web = path.join(out, 'web');
  assert.equal(fs.readFileSync(path.join(web, 'egret2d.mjs'), 'utf8'), current);
  for (const file of ['compat/versions.mjs', 'compat/legacy-order.mjs', 'compat/legacy-pixel.mjs'])
    assert.ok(report.browserFiles.includes(file), file);
  for (const file of report.browserFiles) assert.ok(fs.statSync(path.join(web, file)).isFile(), file);
  const adapter = await import(pathToFileURL(path.join(web, 'legacy-web.mjs')).href);
  assert.equal(typeof adapter.launchLegacyWeb, 'function');
  const host = await import(pathToFileURL(path.join(web, 'compat/host-environment.mjs')).href);
  assert.equal(host.browserEnvironment({}, 'webgl2', 'contain').engineVersion, '7.7.0');
  env.EGRET_MIGRATE_ENGINE = path.join(source, 'egret2d.mjs');
  const pinned = convert(path.join(dir, 'explicit'));
  assert.deepEqual(pinned.target, { version: '7.2.5', sha256: sha(old) });
  assert.ok(!report.bones7 && !report.browserFiles.some(f => f.startsWith('bones7/')));
  // Exercise the bundled importer outside the checkout, with no Wing installation.
  delete env.EGRET_MIGRATE_ENGINE;
  // Verify the installed inspector, worker and notices without a source checkout next to the consumer.
  assert.ok(!report.ktx2 && !fs.existsSync(path.join(web, 'basis')));
  const { encodeKtx2Page } = await import('../../tools/content/ktx2.mjs');
  const page = await encodeKtx2Page({ width: 4, height: 4, pixels: new Uint8Array(64).fill(255) });
  write('resource/default.res.json', { groups: [], resources: [{ name: 'tile', type: 'image', url: 'tile.ktx2' }] });
  fs.writeFileSync(path.join(source, 'resource/tile.ktx2'), page.bytes);
  const compressed = path.join(dir, 'compressed');
  const ktx2 = convert(compressed).ktx2;
  assert.equal(ktx2.images[0].sha256, sha(page.bytes));
  assert.deepEqual(
    ktx2.files.map(f => f.path),
    ['basis/basis_transcoder.js', 'basis/basis_transcoder.wasm', 'basis/LICENSE.txt', 'basis/NOTICE.txt']
  );
  for (const file of ktx2.files) {
    const original = path.basename(file.path, '.txt');
    assert.equal(sha(fs.readFileSync(path.join(root, 'third-party/basis-universal-2.50', original))), file.sha256);
    assert.equal(sha(fs.readFileSync(path.join(compressed, 'web', file.path))), file.sha256);
  }
  assert.ok(!fs.existsSync(path.join(path.dirname(bin), 'basis/basis_encoder.wasm')));

  const guardian = path.join(dir, 'guardian');
  const args = [
    '--source',
    path.join(root, 'tests/fixtures/egret-migrate-eui/project'),
    '--esbuild',
    esbuild,
    '--engine',
    path.join(source, 'node_modules/@egret/2d/egret2d.mjs')
  ];
  const invoke = (...args) =>
    spawnSync(process.execPath, [bin, ...args], { cwd: dir, env, encoding: 'utf8', maxBuffer: 4 * 1024 * 1024 });
  const result = invoke('convert', ...args, '--auto-bones', '--out', guardian);
  assert.equal(result.status, 0, result.stderr);
  const data = JSON.parse(result.stdout);
  assert.equal(data.bones7.version, '7.1.2');
  const binding = data.original.bones[0].playback;
  assert.equal(binding.mode, 'bones7');
  assert.equal(binding.version, data.bones7.version);
  assert.match(binding.atlas, /\.atlas\.bin$/);
  assert.ok(binding.samples > 0);
  assert.equal(data.bones7.files.length, 8);
  const webFile = key => path.join(guardian, 'web', key);
  const { createBonesRig } = await import(pathToFileURL(webFile('bones7/egret-bones.mjs')).href);
  const rig = createBonesRig(
    JSON.parse(fs.readFileSync(webFile(binding.document))),
    fs.readFileSync(webFile(binding.atlas), 'utf8')
  );
  assert.equal(rig.pose({ animation: 'idle', time: 0 }).bones.length, 3);
  for (const f of data.bones7.files) {
    assert.ok(data.browserFiles.includes(f.path));
    assert.equal(sha(fs.readFileSync(path.join(guardian, 'web', f.path))), f.sha256);
  }
  const rebuilt = invoke('rebuild', '--source', guardian, '--esbuild', esbuild, '--out', path.join(dir, 'rebuilt'));
  assert.equal(rebuilt.status, 0, rebuilt.stderr);
  assert.deepEqual(JSON.parse(rebuilt.stdout).bones7, data.bones7);
  const override = path.join(dir, 'override.json');
  const mapping = JSON.parse(fs.readFileSync(path.join(guardian, 'bones-map.json'), 'utf8'));
  mapping[0].compatibilityOnly = true;
  fs.writeFileSync(override, JSON.stringify(mapping));
  const compat = invoke('convert', ...args, '--bones', override, '--out', path.join(dir, 'compat'));
  assert.equal(compat.status, 0, compat.stderr);
  const kept = JSON.parse(compat.stdout);
  assert.equal(kept.original.bones[0].playback.mode, 'compat');
  assert.ok(!kept.bones7);
  const refused = () => {
    const check = invoke(
      'verify',
      '--converted',
      guardian,
      '--scenario',
      path.join(root, 'tests/fixtures/egret-migrate-eui/scenario.mjs'),
      '--out',
      path.join(dir, 'verify')
    );
    assert.notEqual(check.status, 0);
    assert.match(check.stderr + check.stdout, /MIGRATE_VERIFY_BONES/);
  };
  const original = fs.readFileSync(webFile('project.json'));
  const project = JSON.parse(original);
  project.entities.find(e => e.id === 'e_client').data.bones[0].skeleton = 'unused';
  fs.writeFileSync(webFile('project.json'), JSON.stringify(project));
  refused();
  fs.writeFileSync(webFile('project.json'), original);
  for (const key of [data.original.bones[0].skeletonPath, binding.atlas]) {
    const bytes = fs.readFileSync(webFile(key));
    fs.appendFileSync(webFile(key), 'changed');
    refused();
    fs.writeFileSync(webFile(key), bytes);
  }
}

// Port a small Egret 5 game with the installed package alone: it needs neither esbuild nor a source checkout.
function checkPort(dir, bin, typescript) {
  const source = path.join(dir, 'classic-game');
  const write = (name, data) => {
    const file = path.join(source, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, typeof data === 'string' ? data : JSON.stringify(data));
  };
  const scripts = { initial: ['egret.js', 'egret.web.js'].map(key => 'libs/modules/egret/' + key) };
  write('egretProperties.json', { engineVersion: '5.3.10', compilerVersion: '5.3.10', modules: [{ name: 'egret' }] });
  write('tsconfig.json', { compilerOptions: { target: 'es5', outDir: 'bin-debug' }, include: ['src'] });
  write(
    'index.html',
    '<!DOCTYPE html>\n<html><body><div class="egret-player" data-entry-class="Main" data-content-width="320" ' +
      'data-content-height="480"></div><script>var xhr = new XMLHttpRequest(); xhr.open("GET", "./manifest.json", true); ' +
      'xhr.onload = function () { egret.runEgret({ renderMode: "webgl" }); }; xhr.send(null);</script></body></html>\n'
  );
  write('manifest.json', { ...scripts, game: ['bin-debug/Main.js'] });
  write('src/Main.ts', 'class Main { public static readonly title: string = "port"; }');
  write('bin-debug/Main.js', '// compiled before');
  for (const name of ['egret', 'egret.web'])
    for (const kind of ['.js', '.min.js']) write('libs/modules/egret/' + name + kind, '// ' + name + kind);
  const engine = path.join(dir, 'port-engine.mjs');
  fs.writeFileSync(
    engine,
    '/*! Egret engine 7.7.0 */\nexport { createBrowserGame, Mesh2D, createSharedGeometry2D, createSharedMaterial2D, ' +
      'copyImageData2DPixels };\n'
  );
  const env = { ...process.env };
  for (const name of Object.keys(env)) if (name.startsWith('EGRET_MIGRATE_')) delete env[name];
  for (const release of [false, true]) {
    const out = path.join(dir, release ? 'ported-release' : 'ported');
    const compiler = ['--typescript', typescript ?? path.join(dir, 'no-compiler')];
    const args = ['port', '--source', source, '--out', out, '--engine', engine, ...compiler];
    const run = spawnSync(process.execPath, [bin, ...args, ...(release ? ['--release'] : [])], {
      cwd: dir,
      env,
      encoding: 'utf8'
    });
    assert.equal(run.status, 0, run.stderr);
    const report = JSON.parse(run.stdout);
    assert.equal(report.status, 'ported');
    assert.equal(report.migrate, MIGRATE_VERSION);
    // Without a compiler the scripts of the last classic build are used, and the report says so.
    assert.equal(
      report.notes.some(({ code }) => code === 'PORT_COMPILED_SCRIPTS'),
      !typescript
    );
    const carried = path.join(path.dirname(bin), 'classic', release ? 'egret7-classic.min.js' : 'egret7-classic.js');
    const renderer = fs.readFileSync(path.join(out, 'web', report.renderer.file));
    assert.equal(sha(renderer), sha(fs.readFileSync(carried)));
    assert.match(renderer.toString('utf8'), /^\/\/ SPDX-License-Identifier: Apache-2\.0\n/);
  }
}

/**
 * Begins the rewrite of a small game with the installed package alone, and gives the folder of the new project. Without the
 * modules of its engine, or a build of it, the game is read and not played, so this needs no browser.
 */
function rewriteWith(bin, typescript, dir, name, files) {
  const [source, study, out] = ['game', 'study', 'rewritten'].map(one => path.join(dir, `${name}-${one}`));
  for (const [file, data] of Object.entries(files)) {
    const place = path.join(source, file);
    fs.mkdirSync(path.dirname(place), { recursive: true });
    fs.writeFileSync(place, typeof data === 'string' || data instanceof Uint8Array ? data : JSON.stringify(data));
  }
  const env = { ...process.env };
  for (const name of Object.keys(env)) if (name.startsWith('EGRET_MIGRATE_')) delete env[name];
  const run = (command, ...args) => {
    const { status, stdout, stderr } = spawnSync(
      process.execPath,
      [bin, command, '--source', source, '--typescript', typescript, ...args],
      { cwd: dir, env, encoding: 'utf8' }
    );
    return { status, stderr, report: status === null || !stdout ? null : JSON.parse(stdout) };
  };
  const read = run('study', '--out', study);
  assert.deepEqual([read.status, read.report?.status], [1, 'incomplete'], read.stderr);
  const begun = run('rewrite', '--study', study, '--out', out);
  assert.equal(begun.status, 0, begun.stderr);
  return { out, report: begun.report };
}

/** What every new project begins with, and the guide for whoever goes on with it, lie in the package beside the commands. */
function checkRewrite(dir, bin, typescript) {
  const guide = name => fs.readFileSync(path.join(path.dirname(bin), 'skill', name), 'utf8'),
    egret = rewriteWith(bin, typescript, dir, 'egret', {
      'egretProperties.json': { engineVersion: '5.3.10', compilerVersion: '5.3.10', modules: [{ name: 'egret' }] },
      'tsconfig.json': { compilerOptions: { target: 'es5', outDir: 'bin-debug' }, include: ['src'] },
      'index.html':
        '<!DOCTYPE html>\n<html><body><div class="egret-player" data-entry-class="Main" data-content-width="320" ' +
        'data-content-height="480" data-scale-mode="fixedWidth"></div></body></html>\n',
      'src/Main.ts': 'class Main { public static readonly title: string = "rewrite"; }\n',
      'resource/HomeSkin.exml':
        '<e:Skin class="HomeSkin" xmlns:e="http://ns.egret.com/eui"><e:Label id="title"/></e:Skin>'
    });
  assert.deepEqual([egret.report.stage, egret.report.skins], [[320, 480, 'fixedWidth'], 1]);
  for (const file of ['game.mjs', 'src/main.ts', 'src/app/ui.ts', 'src/kit/motion.ts', 'src/skins/resource/Home.ts'])
    assert.ok(fs.existsSync(path.join(egret.out, file)), file);
  assert.equal(fs.readFileSync(path.join(egret.out, 'design/how.md'), 'utf8'), guide('rewrite.md'));

  const cocos = rewriteWith(bin, typescript, dir, 'cocos', {
    ...made('3.8.8', 'quest'),
    'settings/v2/packages/project.json': { general: { designResolution: { width: 720, height: 1280 } } },
    ...fileOf('assets/home.scene', 'scene', sceneText([node('Canvas', { children: [node('hint')] })])),
    ...fileOf(
      'assets/Main.ts',
      'typescript',
      "import { _decorator, Component } from 'cc';\n@_decorator.ccclass('Main')\nexport class Main extends Component {}\n"
    )
  });
  assert.deepEqual([cocos.report.stage, cocos.report.skins], [[720, 1280, 'fixedWidth'], 1]);
  for (const file of ['game.mjs', 'src/main.ts', 'src/app/frame.ts', 'src/kit/tween.ts', 'src/skins/home.ts'])
    assert.ok(fs.existsSync(path.join(cocos.out, file)), file);
  assert.equal(fs.readFileSync(path.join(cocos.out, 'design/how.md'), 'utf8'), guide('rewrite-cocos.md'));
}

/** The command that runs all others brings its page, its guides and the process for steps that nobody has read. */
function checkAuto(dir, bin) {
  const home = path.dirname(bin),
    source = path.join(dir, 'no-game');
  fs.mkdirSync(source);
  for (const file of ['index.html', 'style.css', 'app.mjs', 'play.html', 'play.mjs'])
    assert.ok(fs.statSync(path.join(home, 'auto/page', file)).size, file);
  // The page takes its words from the same file as the command.
  for (const file of [
    'auto/words.mjs',
    'rewrite/steps-child.mjs',
    'AUTO.md',
    'AUTO.zh-CN.md',
    'COCOS.md',
    'COCOS.zh-CN.md'
  ])
    assert.ok(fs.statSync(path.join(home, file)).size, file);
  const call = (...args) => spawnSync(process.execPath, [bin, ...args], { cwd: dir, encoding: 'utf8' }),
    help = call('auto', '--help').stdout;
  assert.match(help, process.platform === 'win32' ? /egret-migrate\.cmd auto\n/ : /egret-migrate auto\n/);
  assert.ok(fs.existsSync(/(?:The guide: |全部说明：)(.*)/.exec(help)[1]), 'the guide that the help names is there');
  const run = call('auto', '--source', source, '--out', path.join(dir, 'x'), '--no-open');
  assert.equal(run.status, 1);
  assert.equal(JSON.parse(run.stderr.trim().split('\n').at(-1)).diagnostic.code, 'AUTO_ARGUMENTS', run.stderr);
}

test('source-bound Egret Migrate packages carry unified CLI, Agent skill and subpath bridges', async t => {
  const esbuild = resolveEsbuildModule();
  if (!esbuild) {
    t.skip('esbuild module not preinstalled in local checkout; CI supplies EGRET_MIGRATE_ESBUILD');
    return;
  }
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'egret-migrate-release-test-'));
  const commit = 'c'.repeat(40);
  try {
    const out = path.join(temp, 'out');
    const manifest = await packMigrateRelease({
      esbuild,
      version: MIGRATE_VERSION,
      sourceCommit: commit,
      out
    });
    assert.equal(manifest.version, '1.7.1');
    assert.equal(manifest.sourceCommit, commit);
    assert.equal(manifest.skillArchive.file, 'egret-migrate-skill-1.7.1.zip');
    assert.equal(sha(fs.readFileSync(path.join(out, manifest.skillArchive.file))), manifest.skillArchive.sha256);
    assert.deepEqual(
      manifest.packages.map(p => p.name),
      ['@egret/migrate', '@cnedwin/egret-migrate']
    );

    const tar = process.platform === 'win32' ? 'tar.exe' : 'tar';
    const zipBytes = fs.readFileSync(path.join(out, manifest.skillArchive.file));
    assert.equal(zipBytes.readUInt32LE(0), 0x04034b50);
    const eocdOffset = zipBytes.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
    assert.ok(eocdOffset > 0);
    const cdCount = zipBytes.readUInt16LE(eocdOffset + 10);
    let cdOffset = zipBytes.readUInt32LE(eocdOffset + 16);
    const zipEntries = [];
    for (let i = 0; i < cdCount; i++) {
      assert.equal(zipBytes.readUInt32LE(cdOffset), 0x02014b50);
      const nameLen = zipBytes.readUInt16LE(cdOffset + 28);
      const extraLen = zipBytes.readUInt16LE(cdOffset + 30);
      const commentLen = zipBytes.readUInt16LE(cdOffset + 32);
      zipEntries.push(zipBytes.subarray(cdOffset + 46, cdOffset + 46 + nameLen).toString('utf8'));
      cdOffset += 46 + nameLen + extraLen + commentLen;
    }
    assert.deepEqual(zipEntries, [
      'egret-migrate/LICENSE',
      'egret-migrate/NOTICE',
      'egret-migrate/README.md',
      'egret-migrate/README.zh-CN.md',
      'egret-migrate/rewrite-cocos.md',
      'egret-migrate/rewrite-cocos.zh-CN.md',
      'egret-migrate/rewrite.md',
      'egret-migrate/rewrite.zh-CN.md',
      'egret-migrate/SKILL.md',
      'egret-migrate/SKILL.zh-CN.md'
    ]);

    for (const pkg of manifest.packages) {
      assert.equal(sha(fs.readFileSync(path.join(out, pkg.file))), pkg.sha256);
      const extracted = path.join(temp, 'unpacked-' + pkg.registry, 'node_modules', ...pkg.name.split('/'));
      fs.mkdirSync(extracted, { recursive: true });
      const unpack = spawnSync(tar, ['-xf', path.join(out, pkg.file), '--strip-components', '1', '-C', extracted]);
      assert.equal(unpack.status, 0);

      const packageJson = JSON.parse(fs.readFileSync(path.join(extracted, 'package.json'), 'utf8'));
      assert.equal(packageJson.name, pkg.name);
      assert.equal(packageJson.version, manifest.version);
      assert.equal(packageJson.dependencies, undefined);
      if (pkg.registry === 'github') {
        assert.equal(packageJson.publishConfig?.registry, 'https://npm.pkg.github.com');
      } else {
        assert.equal(packageJson.publishConfig, undefined);
      }
      // Every exported subpath names a file the archive carries.
      for (const [subpath, target] of Object.entries(packageJson.exports))
        for (const file of typeof target === 'string' ? [target] : Object.values(target))
          assert.ok(fs.existsSync(path.join(extracted, file)), subpath + ' exports missing ' + file);
      const web = await import(pathToFileURL(path.join(extracted, 'legacy-web.mjs')).href);
      assert.equal(typeof web.renderDiagnosticsOf, 'function');
      assert.ok(fs.existsSync(path.join(extracted, 'rewrite/template/src/app/first-pictures.ts')));
      const coverage = await import(pathToFileURL(path.join(extracted, 'compat/coverage.mjs')).href);
      assert.equal(typeof coverage.checkLegacyBindings, 'function');

      // Verify CLI --version and one-command Agent skill export in the isolated package.
      const bin = path.join(extracted, 'bin.mjs');
      const ver = spawnSync(process.execPath, [bin, '--version'], { encoding: 'utf8' });
      assert.equal(ver.status, 0, ver.stderr);
      assert.equal(ver.stdout.trim(), manifest.version);

      const lookup = spawnSync(
        process.execPath,
        [bin, 'compatibility', '--source-version', '5.2.7', '--symbol', 'eui.TextInput'],
        { encoding: 'utf8' }
      );
      assert.equal(lookup.status, 0, lookup.stderr);
      const { target, entries } = JSON.parse(lookup.stdout);
      assert.equal(target, '7.7.0');
      assert.deepEqual(entries[0].requires, ['theme', 'textInput']);
      for (const edition of ['README.md', 'README.zh-CN.md']) {
        const guide = fs.readFileSync(path.join(extracted, edition), 'utf8');
        assert.match(guide, /egret-migrate compatibility/);
        assert.match(guide, /--typescript/);
        assert.ok(guide.includes('Migrate ' + manifest.version));
        assert.ok(guide.includes('compatibilityOnly'));
        assert.ok(guide.includes('KTX2') && guide.includes('Basis Universal 2.50'));
        assert.ok(guide.includes('--engine-version 7.7.0'));
        assert.ok(guide.includes('engine.features.display') && guide.includes('drawToTextureAsync'));
      }

      checkPort(
        fs.realpathSync(path.join(temp, 'unpacked-' + pkg.registry)),
        bin,
        process.env.EGRET_MIGRATE_TYPESCRIPT
      );
      checkAuto(fs.realpathSync(path.join(temp, 'unpacked-' + pkg.registry)), bin);
      if (process.env.EGRET_MIGRATE_TYPESCRIPT)
        checkRewrite(
          fs.realpathSync(path.join(temp, 'unpacked-' + pkg.registry)),
          bin,
          process.env.EGRET_MIGRATE_TYPESCRIPT
        );
      await checkConversion(fs.realpathSync(path.join(temp, 'unpacked-' + pkg.registry)), bin, esbuild);
      const skillsOut = path.join(temp, 'skills-' + pkg.registry);
      const exportSkill = spawnSync(process.execPath, [bin, 'skill', '--out', skillsOut], { encoding: 'utf8' });
      assert.equal(exportSkill.status, 0, exportSkill.stderr);
      assert.equal(JSON.parse(exportSkill.stdout).version, manifest.version);
      for (const edition of ['SKILL.md', 'SKILL.zh-CN.md']) {
        const instructions = fs.readFileSync(path.join(skillsOut, 'egret-migrate', edition), 'utf8');
        assert.ok(instructions.includes('Migrate ' + manifest.version));
        assert.ok(instructions.includes('@egret/2d@7.7.0'));
        assert.doesNotMatch(instructions, /Migrate [\d.]+ (?:candidate|候选版)|after publication|正式发行后/i);
        assert.ok(instructions.includes('original.bones[].playback'));
        assert.ok(instructions.includes('--engine-version 7.7.0'));
        for (const hint of ['--target-host', 'renderer.diagnostics', 'offscreen', 'FIRST_PICTURES'])
          assert.ok(instructions.includes(hint), edition + ' is missing ' + hint);
        assert.ok(instructions.includes('caBX'));
        assert.ok(instructions.includes('KTX2') && instructions.includes('Basis Universal 2.50'));
      }

      for (const edition of ['rewrite', 'rewrite-cocos'].flatMap(one => [`${one}.md`, `${one}.zh-CN.md`]))
        assert.equal(
          fs.readFileSync(path.join(skillsOut, 'egret-migrate', edition), 'utf8'),
          fs.readFileSync(path.join(extracted, 'skill', edition), 'utf8')
        );

      // Refuses overwriting an existing skill directory.
      const duplicate = spawnSync(process.execPath, [bin, 'skill', '--out', skillsOut], { encoding: 'utf8' });
      assert.notEqual(duplicate.status, 0);

      // Verify runtime compatibility subpath modules resolve cleanly.
      const protocolMod = await import(pathToFileURL(path.join(extracted, 'compat/protocol.mjs')).href);
      const themeMod = await import(pathToFileURL(path.join(extracted, 'compat/theme-factories.mjs')).href);
      assert.equal(typeof protocolMod, 'object');
      assert.equal(typeof themeMod.registerLegacyThemeFactories, 'function');
    }

    await assert.rejects(
      () => packMigrateRelease({ esbuild, version: MIGRATE_VERSION, sourceCommit: commit, out }),
      /exists/
    );
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
});

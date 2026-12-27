// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { parse } from 'acorn';
import { unzipSync } from 'fflate';
import { exportPlayableHtml, exportProjectSourceZip, exportWechatMiniGameZip } from '../server/exporter.mjs';
import { projectUsesSpine } from '../server/spine-runtime.mjs';
import { packRgbaSpritesToAtlas } from '../server/atlas-baker.mjs';
import {
  ensureTsToolingFiles,
  projectIs3d,
  transpileModuleForLiveStage,
  upgradeProjectToModularTs
} from '../server/ts-modular.mjs';

const wing = fileURLToPath(new URL('../', import.meta.url));

function makeProject(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-export-module-scope-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const projectDir = path.join(root, 'game');
  fs.mkdirSync(path.join(projectDir, 'src'), { recursive: true });
  const files = {
    'wing.project.json': JSON.stringify({ id: 'scope-check', title: 'Scope check', mode: '2d' }),
    'src/left.ts': 'const scale: number = 3;\nexport function read() { return scale; }\n',
    'src/right.ts': 'const scale: number = 7;\nexport function read() { return scale; }\n',
    'src/main.ts': [
      "import { read as left } from './left';",
      "import { read as right } from './right.ts';",
      "import { wingPlay as play } from '@egret/wing/runtime';",
      "import { createCamera2D as camera } from '@egret/2d';",
      'globalThis.wingExportResult = await Promise.resolve([left(), right(), typeof play, typeof camera]);',
      ''
    ].join('\n')
  };
  for (const [rel, contents] of Object.entries(files)) fs.writeFileSync(path.join(projectDir, rel), contents);
  return {
    root,
    options: {
      projectDir,
      vendorDir: path.join(wing, 'vendor'),
      sdkPath: path.join(wing, 'public', 'runtime', 'wing-sdk.mjs')
    }
  };
}

function assertGameLaunch(root, expected, classic, bootstrap = '', entry = 'game.mjs') {
  fs.writeFileSync(path.join(root, 'boot.js'), classic);
  const launch = spawnSync(
    process.execPath,
    [
      '--input-type=module',
      '--eval',
      [
        "import fs from 'node:fs';",
        "import vm from 'node:vm';",
        'globalThis.window = globalThis;',
        "vm.runInThisContext(fs.readFileSync('boot.js', 'utf8'));",
        bootstrap,
        `await import(${JSON.stringify('./' + entry)});`,
        'console.log(JSON.stringify(globalThis.wingExportResult));'
      ].join('\n')
    ],
    { cwd: root, encoding: 'utf8', timeout: 15000 }
  );
  assert.ifError(launch.error);
  assert.equal(launch.status, 0, launch.stderr);
  assert.deepEqual(JSON.parse(launch.stdout), expected);
}

function assertHtmlLaunch(root, html, expected) {
  const classic = /<script>([\s\S]*?)<\/script>/.exec(html)?.[1];
  const script = /<script type="module">([\s\S]*?)<\/script>/.exec(html)?.[1];
  assert.ok(classic, 'the HTML embeds the classic engine');
  assert.ok(script, 'the HTML embeds the game module');
  const module = parse(script, { ecmaVersion: 'latest', sourceType: 'module' });
  assert.ok(
    module.body.every(node => node.type !== 'ImportDeclaration'),
    'the module loads without an external script'
  );

  fs.writeFileSync(path.join(root, 'game.mjs'), script);
  assertGameLaunch(root, expected, classic);
}

function assertZipLaunch(root, zip, mode, expected, bootstrap) {
  const entries = unzipSync(zip);
  const html = Buffer.from(entries['index.html']).toString('utf8');
  // Run the exact module shipped to the browser, not Wing's editable TypeScript bridge.
  const entry = /<script type="module" src="\.\/(wing-web\.mjs|game\.mjs)"><\/script>/.exec(html)?.[1];
  assert.equal(entry, entries['src/main.ts'] ? 'wing-web.mjs' : 'game.mjs');
  if (entries['src/main.ts'])
    assert.match(Buffer.from(entries['game.mjs']).toString(), /import ['"]\.\/src\/main\.ts['"]/);
  const classic = /<script>([\s\S]*?)<\/script>/.exec(html)?.[1];
  assert.ok(classic, 'the page embeds the boot configuration');
  for (const name of [entry, 'runtime/wing-sdk.mjs', `vendor/egret/egret${mode}.mjs`]) {
    assert.ok(entries[name], name);
    const file = path.join(root, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, entries[name]);
  }

  assertGameLaunch(root, expected, classic, bootstrap, entry);
}

test('standalone HTML preserves module-local bindings and runs without external script imports', async t => {
  const { root, options } = makeProject(t);
  assertHtmlLaunch(root, await exportPlayableHtml(options), [3, 7, 'function', 'function']);
});

test('source ZIP preserves module-local bindings and launches from its packaged runtime', async t => {
  const { root, options } = makeProject(t);
  assertZipLaunch(root, await exportProjectSourceZip(options), '2d', [3, 7, 'function', 'function']);
});

test('browser exports run custom startup code and retain its reachable sources in the ZIP', async t => {
  const { root, options } = makeProject(t);
  const sources = {
    'game.mjs':
      "import './setup.mjs';\nimport './src/main.ts';\nglobalThis.wingExportResult.push(globalThis.setup + 1);\n",
    'setup.mjs': "import { value } from './seed.mjs';\nglobalThis.setup = value;\n",
    'seed.mjs': 'export const value = 18;\n'
  };
  for (const [file, code] of Object.entries(sources)) fs.writeFileSync(path.join(options.projectDir, file), code);
  fs.writeFileSync(path.join(options.projectDir, 'unused.mjs'), 'throw Error();');
  const zip = await exportProjectSourceZip(options);
  const entries = unzipSync(zip);
  for (const [file, code] of Object.entries(sources)) assert.equal(Buffer.from(entries[file]).toString(), code, file);
  assert.equal(entries['unused.mjs'], undefined);
  const expected = [3, 7, 'function', 'function', 19];
  assertZipLaunch(root, zip, '2d', expected);
  assertHtmlLaunch(root, await exportPlayableHtml(options), expected);
});

test('source ZIP never replaces a custom startup dependency with a generated file', async t => {
  const { options } = makeProject(t);
  fs.mkdirSync(path.join(options.projectDir, 'runtime'));
  for (const file of ['runtime/wing-sdk.mjs', 'wing-web.mjs', 'Wing-Web.mjs']) {
    const source = 'export const myBoot = 19;\n';
    const local = path.join(options.projectDir, file);
    fs.writeFileSync(local, source);
    fs.writeFileSync(
      path.join(options.projectDir, 'game.mjs'),
      `import { myBoot } from './${file}';\nimport './src/main.ts';\nglobalThis.wingExportResult.push(myBoot);\n`
    );
    await assert.rejects(exportProjectSourceZip(options), error => error.message.includes(file));
    assert.equal(fs.readFileSync(local, 'utf8'), source);
    fs.unlinkSync(local);
  }
});

// Such a game played in Wing and exported to the web; WeChat and Douyin alone answered 500, `Unexpected "export"`.
test('a game whose entry exports something is packed for a mini-game, which has no modules', t => {
  const { options } = makeProject(t);
  const main = path.join(options.projectDir, 'src', 'main.ts');
  fs.appendFileSync(main, 'export const level = left();\nexport default level;\n');
  for (const platform of ['wechat', 'douyin']) {
    const files = unzipSync(exportWechatMiniGameZip({ ...options, platform }));
    const code = Object.entries(files)
      .filter(([name]) => name.endsWith('.js'))
      .map(([, bytes]) => Buffer.from(bytes).toString('utf8'))
      .find(text => text.includes('wingExportResult'));
    assert.ok(code, platform);
    parse(code, { ecmaVersion: 'latest', sourceType: 'script' });
  }
});

for (const [start, mode] of [
  ['wingPlay', '2d'],
  ['wingPlay3d', '3d']
]) {
  test('upgrading an older ' + mode + ' game without a mode keeps its engine', t => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-upgrade-mode-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    fs.writeFileSync(path.join(dir, 'wing.project.json'), JSON.stringify({ id: 'old-game', title: 'Old game' }));
    fs.writeFileSync(
      path.join(dir, 'game.mjs'),
      'import { ' +
        start +
        " } from '@egret/wing/runtime';\n" +
        "import { Sprite } from '@egret/2d';\n" +
        'await ' +
        start +
        '({ width: 960, height: 540, setup() { return new Sprite(); } });\n'
    );
    assert.equal(projectIs3d(dir), mode === '3d');
    upgradeProjectToModularTs(dir);
    const scene = path.join(dir, 'src/scenes/stage.scene.ts');
    assert.match(fs.readFileSync(scene, 'utf8'), /const wingPlay3d = rawWingPlay3d/);
    assert.equal(projectIs3d(dir), mode === '3d');
    const live = transpileModuleForLiveStage(scene, dir);
    assert.ok(live.includes('/vendor/egret/egret' + mode + '.mjs'));
    ensureTsToolingFiles(dir);
    const config = JSON.parse(fs.readFileSync(path.join(dir, 'tsconfig.json'), 'utf8'));
    assert.deepEqual(config.compilerOptions.paths['@egret/2d'], ['./types/egret/egret' + mode + '.d.ts']);
  });
}

test('browser exports infer 3D from a runtime import in the module graph', async t => {
  const { root, options } = makeProject(t);
  fs.writeFileSync(
    path.join(options.projectDir, 'wing.project.json'),
    JSON.stringify({ id: 'scope-3d', title: '3D scope' })
  );
  fs.writeFileSync(
    path.join(options.projectDir, 'src', 'main.ts'),
    "import { result } from './bootstrap';\nglobalThis.wingExportResult = result;\n"
  );
  fs.writeFileSync(
    path.join(options.projectDir, 'src', 'bootstrap.ts'),
    [
      "import { wingPlay3d as play } from '@egret/wing/runtime';",
      "import { createPerspectiveCamera3D as camera } from '@egret/3d';",
      "import { Sprite } from '@egret/3d';",
      "import { Hud } from './hud';",
      'const view = camera({ near: 2 });',
      'export const result = [typeof play, view.projectionKind, view.near, Hud === Sprite];',
      ''
    ].join('\n')
  );
  const hud = path.join(options.projectDir, 'src', 'hud.ts');
  fs.writeFileSync(hud, "export { Sprite as Hud } from '@egret/2d';\n");
  const expected = ['function', 'perspective', 2, true];
  await t.test('a HUD in a project without a declared mode uses the same engine as the 3D entry', () => {
    assert.match(transpileModuleForLiveStage(hud, options.projectDir), /\/vendor\/egret\/egret3d\.mjs/);
    ensureTsToolingFiles(options.projectDir);
    const config = JSON.parse(fs.readFileSync(path.join(options.projectDir, 'tsconfig.json'), 'utf8'));
    assert.deepEqual(config.compilerOptions.paths['@egret/2d'], ['./types/egret/egret3d.d.ts']);
  });

  await t.test('standalone HTML', async () => {
    assertHtmlLaunch(root, await exportPlayableHtml(options), expected);
  });
  await t.test('source ZIP', async () => {
    assertZipLaunch(root, await exportProjectSourceZip(options), '3d', expected);
  });
});

test('browser exports reject a module outside the project', async t => {
  const { root, options } = makeProject(t);
  fs.writeFileSync(path.join(root, 'outside.mjs'), 'export function value() { return 12; }\n');
  fs.writeFileSync(
    path.join(options.projectDir, 'src', 'main.ts'),
    "import { value } from '../../outside.mjs';\nglobalThis.wingExportResult = value();\n"
  );

  await assert.rejects(async () => exportPlayableHtml(options), /outside\.mjs/);
  await assert.rejects(async () => exportProjectSourceZip(options), /outside\.mjs/);
});

function readExportBoot(html) {
  const json = /window\.__WING_INLINE_BOOT__ = (.*);\n/.exec(html)?.[1];
  assert.ok(json, 'the export contains the game boot configuration');
  return JSON.parse(json);
}

test('browser exports give a file-only audio slot a playable URL', async t => {
  const { options } = makeProject(t);
  const audioFile = 'assets/sounds/turn.wav';
  const audio = Buffer.from('UklGRiYAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQIAAACAgQ==', 'base64');
  const diskFile = path.join(options.projectDir, audioFile);
  fs.mkdirSync(path.dirname(diskFile), { recursive: true });
  fs.writeFileSync(diskFile, audio);
  fs.writeFileSync(
    path.join(options.projectDir, 'slots.json'),
    JSON.stringify({ slots: [{ id: 'sfx-turn', kind: 'audio_sfx', sounds: ['turn'], file: audioFile }] })
  );

  await t.test('standalone HTML embeds the audio bytes', async () => {
    const boot = readExportBoot(await exportPlayableHtml(options));
    assert.deepEqual(boot.sounds['sfx-turn'], ['turn']);
    assert.equal(boot.slots['sfx-turn'], `data:audio/wav;base64,${audio.toString('base64')}`);
  });
  await t.test('source ZIP points to the packaged audio bytes', async () => {
    const entries = unzipSync(await exportProjectSourceZip(options));
    assert.deepEqual(Buffer.from(entries[audioFile]), audio);
    const boot = readExportBoot(Buffer.from(entries['index.html']).toString('utf8'));
    assert.deepEqual(boot.sounds['sfx-turn'], ['turn']);
    assert.equal(boot.slots['sfx-turn'], './' + audioFile);
  });
});

test('source ZIP startup image requests stay inside the exported site', async t => {
  const { root, options } = makeProject(t);
  const files = ['assets/art/title.png', 'assets/art/splash.png'];
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGM4M9P4PwAGZQKY48F/tgAAAABJRU5ErkJggg==',
    'base64'
  );
  fs.mkdirSync(path.join(options.projectDir, 'assets/art'), { recursive: true });
  for (const file of files) fs.writeFileSync(path.join(options.projectDir, file), png);
  fs.writeFileSync(
    path.join(options.projectDir, 'slots.json'),
    JSON.stringify({ slots: [{ id: 'title', kind: 'sprite2d', url: '/games-live/scope-check/' + files[0] }] })
  );
  fs.writeFileSync(
    path.join(options.projectDir, 'src', 'main.ts'),
    [
      "import { wingPlay } from '@egret/wing/runtime';",
      'await wingPlay({',
      '  async setup(game, wing) {',
      "    await game.image(wing.asset('title'));",
      `    await game.image('${files[1]}');`,
      '  }',
      '});',
      ''
    ].join('\n')
  );

  const capture = `
    globalThis.location = { search: '' };
    globalThis.parent = globalThis;
    globalThis.wingExportResult = [];
    globalThis.Egret = {
      async play(options) {
        const game = {
          keys: {},
          pointer: {},
          sfx: { play() {} },
          async image(url) {
            globalThis.wingExportResult.push(url);
            return {};
          }
        };
        await options.setup(game);
        return game;
      }
    };
  `;
  assertZipLaunch(
    root,
    await exportProjectSourceZip(options),
    '2d',
    files.map(file => './' + file),
    capture
  );
});

test('nested Spine discovery, playable HTML Spine JSON inlining, WeApp offClose/clear/toBlob, and tall atlas baking', async t => {
  const tallSprites = Array.from({ length: 6 }, (_, i) => ({
    key: `sp_${i}`,
    width: 1200,
    height: 420,
    rgba: new Uint8Array(1200 * 420 * 4).fill(255)
  }));
  const baked = packRgbaSpritesToAtlas(tallSprites, 2);
  for (const frame of Object.values(baked.atlasJson.frames)) {
    assert.ok(frame.frame.y + frame.frame.h <= baked.height);
  }

  const proj = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-spine-export-'));
  t.after(() => fs.rmSync(proj, { recursive: true, force: true }));
  fs.mkdirSync(path.join(proj, 'src'), { recursive: true });
  fs.mkdirSync(path.join(proj, 'assets', 'heroes', 'knight'), { recursive: true });
  fs.writeFileSync(
    path.join(proj, 'wing.project.json'),
    JSON.stringify({ id: 'spine-check', title: 'Spine Check', mode: '2d', aspect: '16:9' })
  );
  fs.writeFileSync(
    path.join(proj, 'release.json'),
    JSON.stringify({
      name: { zh: '测试' },
      summary: { zh: '测试' },
      wechat: { appId: 'wx123456', rewardedAdUnit: 'adunit-test-1' }
    })
  );
  fs.writeFileSync(
    path.join(proj, 'src', 'main.ts'),
    "import { wingPlay } from '@egret/wing/runtime';\nconsole.log(typeof wingPlay);\n"
  );
  fs.writeFileSync(path.join(proj, 'assets', 'heroes', 'knight', 'knight.png'), packRgbaSpritesToAtlas([]).pngBuffer);
  fs.writeFileSync(
    path.join(proj, 'assets', 'heroes', 'knight', 'knight.spine.json'),
    JSON.stringify({
      skeleton: { spine: '4.3.13', width: 100, height: 140 },
      bones: [{ name: 'root' }],
      slots: [],
      animations: { idle: {} },
      _wingSpineMeta: { textureUrl: '/games-live/spine-check/assets/heroes/knight/knight.png' }
    })
  );
  fs.writeFileSync(
    path.join(proj, 'slots.json'),
    JSON.stringify({
      slots: [
        {
          id: 'hero',
          label: '主角',
          kind: 'sprite2d',
          file: 'assets/heroes/knight/knight.spine.json',
          url: '/games-live/spine-check/assets/heroes/knight/knight.spine.json'
        }
      ]
    })
  );
  assert.equal(projectUsesSpine(proj), true);

  const exportOpts = {
    projectDir: proj,
    vendorDir: path.join(wing, 'vendor'),
    sdkPath: path.join(wing, 'public', 'runtime', 'wing-sdk.mjs')
  };
  const html = await exportPlayableHtml(exportOpts);
  assert.ok(html.includes('data:application/json;base64,'));
  assert.ok(!html.includes('"/games-live/spine-check/'));

  const srcZip = unzipSync(await exportProjectSourceZip(exportOpts));
  assert.ok(
    Buffer.from(srcZip['assets/heroes/knight/knight.spine.json'])
      .toString('utf8')
      .includes('./assets/heroes/knight/knight.png')
  );
  assert.ok(srcZip['vendor/spine/LICENSE']);

  const weappZip = unzipSync(exportWechatMiniGameZip(exportOpts));
  assert.match(
    Buffer.from(weappZip['weapp-commercial-bridge.js']).toString('utf8'),
    /load\(\)\.then\(\(\)\s*=>\s*videoAd\.show\(\)\)\.catch\(\(\)\s*=>\s*\{\s*videoAd\.offClose\(handleClose\)/
  );
  const adapterJs = Buffer.from(weappZip['egret7-weapp-adapter.js']).toString('utf8');
  assert.ok(adapterJs.includes('HTMLCanvasElement.prototype.toBlob'));
  assert.ok(!adapterJs.includes('host.__WING_NATIVE_CANVASES__ && composite.fillRect'));
});

test('a game that names no size has a stage of 960 by 540, as its types say', () => {
  const sdk = new URL('../public/runtime/wing-sdk.mjs', import.meta.url).href,
    launch = spawnSync(
      process.execPath,
      [
        '--input-type=module',
        '--eval',
        `const sizes = [];
globalThis.__WING_STANDALONE_EGRET__ = true;
globalThis.Egret = { play: async ({ width, height }) => { sizes.push([width, height]); throw new Error('enough'); } };
const { wingPlay } = await import(${JSON.stringify(sdk)});
for (const options of [{}, { width: 320, height: 400 }]) await wingPlay(options).catch(() => {});
console.log(JSON.stringify(sizes));
process.exit(0);`
      ],
      { encoding: 'utf8', timeout: 15000 }
    );
  assert.equal(launch.status, 0, launch.stderr);
  assert.deepEqual(JSON.parse(launch.stdout), [
    [960, 540],
    [320, 400]
  ]);
});

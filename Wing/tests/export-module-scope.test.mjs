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
import { exportPlayableHtml, exportProjectSourceZip } from '../server/exporter.mjs';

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

function assertGameLaunch(root, expected, classic, bootstrap = '') {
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
        "await import('./game.mjs');",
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
  assert.match(html, /<script type="module" src="\.\/game\.mjs"><\/script>/);
  const classic = /<script>([\s\S]*?)<\/script>/.exec(html)?.[1];
  assert.ok(classic, 'the page embeds the boot configuration');
  for (const name of ['game.mjs', 'runtime/wing-sdk.mjs', `vendor/egret/egret${mode}.mjs`]) {
    assert.ok(entries[name], name);
    const file = path.join(root, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, entries[name]);
  }

  assertGameLaunch(root, expected, classic, bootstrap);
}

test('standalone HTML preserves module-local bindings and runs without external script imports', async t => {
  const { root, options } = makeProject(t);
  assertHtmlLaunch(root, await exportPlayableHtml(options), [3, 7, 'function', 'function']);
});

test('source ZIP preserves module-local bindings and launches from its packaged runtime', async t => {
  const { root, options } = makeProject(t);
  assertZipLaunch(root, await exportProjectSourceZip(options), '2d', [3, 7, 'function', 'function']);
});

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
      'const view = camera({ near: 2 });',
      'export const result = [typeof play, view.projectionKind, view.near];',
      ''
    ].join('\n')
  );
  const expected = ['function', 'perspective', 2];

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

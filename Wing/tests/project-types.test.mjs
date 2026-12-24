// SPDX-License-Identifier: Apache-2.0
// A modular project is typed by the engine's own declarations: what Wing writes into it, what TypeScript 7 accepts
// and refuses there, how an earlier Wing's files are replaced, and how the runtime and errors keep the engine's terms.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { unzipSync } from 'fflate';
import { exportProjectSourceZip } from '../server/exporter.mjs';
import { synthesizeDeepPlayableFromSpark } from '../server/gameplay-dna-library.mjs';
import { createWingServer } from '../server/index.mjs';
import {
  bundleModularTsProject,
  DEFAULT_TSCONFIG,
  EGRET7_WING_DTS,
  ensureTsToolingFiles,
  listProjectSourceFiles,
  transpileModuleForLiveStage,
  upgradeProjectToModularTs
} from '../server/ts-modular.mjs';

const wingDir = path.resolve(import.meta.dirname, '..');
const tsc = path.join(wingDir, 'node_modules', 'typescript', 'bin', 'tsc');

function tempDir(t, name) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `wing-${name}-`));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/** A modular project made from game code, as Wing makes one from a template or a spark. */
function scaffold(dir, code, meta) {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'game.mjs'), code);
  fs.writeFileSync(path.join(dir, 'wing.project.json'), JSON.stringify(meta));
  upgradeProjectToModularTs(dir, meta);
  return dir;
}

/** The TypeScript 7 diagnostics of a project, as `file(line,col): error TSnnnn` lines. */
function typeCheck(dir) {
  const run = spawnSync(process.execPath, [tsc, '-p', dir], { encoding: 'utf8' });
  return (run.stdout + run.stderr).split('\n').filter(line => line.includes('error TS'));
}

// The official templates are modular projects already; tests/templates.test.mjs checks them against the engine. The
// early single-file Wing games kept as fixtures stand for a project an earlier Wing made.
test('every early single-file game and every generated genre scaffolds into a project TypeScript 7 accepts', t => {
  const root = tempDir(t, 'project-types');
  const games = path.join(wingDir, 'tests', 'fixtures', 'games');
  for (const id of fs.readdirSync(games).sort()) {
    const meta = JSON.parse(fs.readFileSync(path.join(games, id, 'wing.project.json'), 'utf8'));
    const dir = scaffold(path.join(root, id), fs.readFileSync(path.join(games, id, 'game.mjs'), 'utf8'), meta);
    assert.deepEqual(typeCheck(dir), [], id);
  }
  for (const brief of ['3D 山谷 巨像首领', '弹反 剑客', '弹球 打砖块', '潜行 探照灯', '节奏 接住', '幸存者 割草']) {
    const spec = synthesizeDeepPlayableFromSpark(brief);
    const dir = scaffold(path.join(root, 'spark-' + brief.length + '-' + brief.charCodeAt(0)), spec.gameMjs, {
      id: 'spark',
      title: spec.title ?? brief,
      mode: spec.mode ?? '2d'
    });
    assert.deepEqual(typeCheck(dir), [], brief);
  }
});

test("the engine's types refuse what the hand-written ones let through", t => {
  const dir = scaffold(tempDir(t, 'project-types-refuse'), "import { wingPlay } from '/runtime/wing-sdk.mjs';\n", {
    id: 'probe',
    title: 'Probe'
  });
  fs.writeFileSync(
    path.join(dir, 'src', 'probe.ts'),
    [
      "import { wingPlay } from '@egret/wing/runtime';",
      'await wingPlay({',
      '  setup(game, wing) {',
      '    game.sprite(g => g.beginLinearGradientFill(0, 0, 0, 10, [[0, 0x112233]]));',
      '    game.particles.burst(1, 2);',
      "    wing.juice.banner('title', 'subtitle', 0x112233, '2');",
      '  }',
      '});',
      ''
    ].join('\n')
  );
  const errors = typeCheck(dir).map(line => line.replace(/^.*probe\.ts/, 'probe.ts'));
  assert.deepEqual(
    errors.map(line => line.slice(0, line.indexOf(':', line.indexOf('error')))),
    ['probe.ts(4,62): error TS2322', 'probe.ts(5,10): error TS2339', 'probe.ts(6,54): error TS2345']
  );
});

test("a 2D game takes the engine's camera, tile maps, emitters and bodies from '@egret/2d'", async t => {
  const dir = scaffold(tempDir(t, 'project-types-entries'), "import { wingPlay } from '/runtime/wing-sdk.mjs';\n", {
    id: 'probe',
    title: 'Probe'
  });
  fs.writeFileSync(
    path.join(dir, 'src', 'probe.ts'),
    [
      "import { wingPlay } from '@egret/wing/runtime';",
      "import { createCamera2D, createParticleEmitter, createPhysicsWorld, createTileMap, importTiledMap } from '@egret/2d';",
      'let step = (seconds: number) => void seconds;',
      'await wingPlay({',
      '  setup(game) {',
      '    const level = game.sprite();',
      '    const camera = game.scope.use(createCamera2D({ world: level, width: game.width, height: game.height }));',
      '    const bodies = game.scope.use(createPhysicsWorld({ gravity: { x: 0, y: 600 } }));',
      "    const ball = bodies.addBody({ shape: { kind: 'circle', radius: 8 }, x: 40, y: 0 });",
      '    camera.follow(() => ({ x: ball.x, y: ball.y }));',
      '    step = seconds => { bodies.step(seconds); camera.update(seconds); };',
      '    void [createParticleEmitter, createTileMap, importTiledMap];',
      '  },',
      '  update(seconds) { step(seconds); }',
      '});',
      ''
    ].join('\n')
  );
  assert.deepEqual(typeCheck(dir), []);
  // The file Wing serves gives them, and a body falls in it.
  const engine = await import(pathToFileURL(path.join(wingDir, 'vendor', 'egret2d', 'egret2d.mjs')).href);
  const made = ['createCamera2D', 'createTileMap', 'importTiledMap', 'createParticleEmitter', 'createPhysicsWorld'];
  for (const name of made) assert.equal(typeof engine[name], 'function', name);
  const bodies = engine.createPhysicsWorld({ gravity: { x: 0, y: 600 } });
  const ball = bodies.addBody({ shape: { kind: 'circle', radius: 8 }, x: 0, y: 0 });
  for (let frame = 0; frame < 30; frame++) bodies.step(1 / 60);
  assert.ok(ball.y > 50, String(ball.y));
  bodies.dispose();
});

test('a 3D stand-in takes the clips of a rig the engine makes, and nothing that is not a clip', t => {
  const dir = scaffold(tempDir(t, 'project-types-clips'), "import { wingPlay3d } from '/runtime/wing-sdk.mjs';\n", {
    id: 'probe',
    title: 'Probe',
    mode: '3d'
  });
  fs.writeFileSync(
    path.join(dir, 'src', 'probe.ts'),
    [
      "import { wingPlay3d } from '@egret/wing/runtime';",
      "import { createAnimationClip3D, createSdfRig3D, sdfSphere } from '@egret/3d';",
      'await wingPlay3d({',
      '  setup(game, wing) {',
      "    const rig = createSdfRig3D(sdfSphere(1), [{ name: 'body', at: [0, 0, 0], parts: sdfSphere(1) }]);",
      "    const idle = rig.clip('idle', 1, { body: [[0, [0, 0, 0]], [1, [0, 1, 0]]] });",
      "    const attack = createAnimationClip3D({ name: 'attack', tracks: idle.tracks });",
      '    const fallback = () => game.add(rig.root);',
      "    const hero = wing.slot3d('hero', { fallback, clips: [idle, attack] });",
      "    wing.act(hero, 'attack');",
      "    wing.slot3d('foe', { fallback, clips: standIn => (standIn.halfY > 1 ? [idle] : null) });",
      "    wing.slot3d('gate', { fallback });",
      "    wing.slot3d('names', { fallback, clips: ['idle'] });",
      "    wing.slot3d('map', { fallback, clips: { idle } });",
      // Written out by hand, in plain arrays, it would not play.
      "    const written = { targetName: 'body', path: 'position' as const, times: [0], values: [0, 0, 0] };",
      "    wing.slot3d('written', { fallback, clips: [{ name: 'idle', duration: 1, tracks: [written] }] });",
      '  }',
      '});',
      ''
    ].join('\n')
  );
  assert.deepEqual(
    typeCheck(dir).map(line => line.replace(/^.*(probe\.ts\(\d+).*(error TS\d+).*$/, '$1) $2')),
    ['probe.ts(13) error TS2322', 'probe.ts(14) error TS2353', 'probe.ts(16) error TS2739']
  );
});

test('a stage that asks for the whole window of a mini-game is taken by a 2D game and by a 3D one', t => {
  const dir = scaffold(tempDir(t, 'project-types-window'), "import { wingPlay } from '/runtime/wing-sdk.mjs';\n", {
    id: 'probe',
    title: 'Probe'
  });
  fs.writeFileSync(
    path.join(dir, 'src', 'probe.ts'),
    [
      "import { wingPlay, wingPlay3d } from '@egret/wing/runtime';",
      "const STAGE = { width: 720, height: 1280, fit: 'fixedWidth', wholeWindow: true } as const;",
      'await wingPlay({ ...STAGE, setup() {} });',
      'await wingPlay3d({ ...STAGE, setup() {} });',
      "await wingPlay({ width: 720, height: 1280, wholeWindow: 'yes' });",
      ''
    ].join('\n')
  );
  assert.deepEqual(
    typeCheck(dir).map(line => line.replace(/^.*(probe\.ts\(\d+).*(error TS\d+).*$/, '$1) $2')),
    ['probe.ts(5) error TS2322']
  );
});

test("an earlier Wing's type file and tsconfig are replaced, a developer's are kept", t => {
  const root = tempDir(t, 'project-types-migrate');
  const legacyTypes = fs.readFileSync(path.join(import.meta.dirname, 'fixtures', 'legacy-egret7-wing.d.ts'), 'utf8');
  const legacyConfig = JSON.stringify(
    {
      compilerOptions: {
        target: 'ES2022',
        module: 'ESNext',
        moduleResolution: 'bundler',
        allowImportingTsExtensions: true,
        noEmit: true,
        strict: false,
        skipLibCheck: true,
        types: []
      },
      include: ['src/**/*', 'types/**/*']
    },
    null,
    2
  );
  const project = (name, types, config) => {
    const dir = path.join(root, name);
    fs.mkdirSync(path.join(dir, 'types'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'types', 'egret7-wing.d.ts'), types);
    fs.writeFileSync(path.join(dir, 'tsconfig.json'), config);
    ensureTsToolingFiles(dir);
    return {
      types: fs.readFileSync(path.join(dir, 'types', 'egret7-wing.d.ts'), 'utf8'),
      config: fs.readFileSync(path.join(dir, 'tsconfig.json'), 'utf8'),
      engine: fs.readdirSync(path.join(dir, 'types', 'egret')).sort()
    };
  };
  const written = project('written', legacyTypes, legacyConfig);
  assert.equal(written.types, EGRET7_WING_DTS);
  assert.deepEqual(JSON.parse(written.config), DEFAULT_TSCONFIG);
  assert.deepEqual(written.engine, ['egret2d.ambient.d.ts', 'egret2d.d.ts', 'egret3d.ambient.d.ts', 'egret3d.d.ts']);
  // The file Wing 1.5.0 to 1.6.0 wrote, which has no `clips` for a stand-in.
  const lastTypes = fs.readFileSync(path.join(import.meta.dirname, 'fixtures', 'wing-1.6.0-egret7-wing.d.ts'), 'utf8');
  assert.equal(project('last', lastTypes, legacyConfig).types, EGRET7_WING_DTS);
  const edited = project(
    'edited',
    legacyTypes + '// mine\n',
    legacyConfig.replace('"strict": false', '"strict": true')
  );
  assert.equal(edited.types, legacyTypes + '// mine\n');
  assert.equal(JSON.parse(edited.config).compilerOptions.strict, true);
  // The engine's declarations follow the engine Wing serves, whoever changed them.
  fs.writeFileSync(path.join(root, 'edited', 'types', 'egret', 'egret2d.d.ts'), 'stale');
  ensureTsToolingFiles(path.join(root, 'edited'));
  assert.deepEqual(
    fs.readFileSync(path.join(root, 'edited', 'types', 'egret', 'egret2d.d.ts')),
    fs.readFileSync(path.join(wingDir, 'vendor', 'egret2d', 'egret2d.d.ts'))
  );
});

test("the engine's declarations travel with a project's source but are not among its files", async t => {
  const dir = scaffold(tempDir(t, 'project-types-export'), "import { wingPlay } from '/runtime/wing-sdk.mjs';\n", {
    id: 'probe',
    title: 'Probe'
  });
  assert.deepEqual(
    listProjectSourceFiles(dir)
      .filter(file => file.path.startsWith('types/'))
      .map(file => file.path),
    ['types/egret7-wing.d.ts']
  );
  const zip = unzipSync(
    await exportProjectSourceZip({
      projectDir: dir,
      vendorDir: path.join(wingDir, 'vendor'),
      sdkPath: path.join(wingDir, 'public', 'runtime', 'wing-sdk.mjs')
    })
  );
  for (const name of ['egret2d.d.ts', 'egret2d.ambient.d.ts', 'egret3d.d.ts', 'egret3d.ambient.d.ts']) {
    const original = fs.readFileSync(path.join(wingDir, 'vendor', name.slice(0, 7), name));
    assert.ok(original.equals(zip['types/egret/' + name]), name);
  }
});

test('the stage loads the bare names from Wing, and the bundler takes the runtime by either name', t => {
  const dir = tempDir(t, 'project-types-served');
  fs.mkdirSync(path.join(dir, 'src'));
  fs.writeFileSync(
    path.join(dir, 'src', 'main.ts'),
    [
      "import { wingPlay } from '@egret/wing/runtime';",
      "import type { PlayGame } from '@egret/2d';",
      "import { createRandom } from '@egret/3d';",
      'const roll = createRandom(1);',
      'await wingPlay({ setup(game: PlayGame) { console.log(game.width, roll); } });',
      ''
    ].join('\n')
  );
  const live = transpileModuleForLiveStage(path.join(dir, 'src', 'main.ts'), dir);
  assert.match(live, /^import \{ wingPlay \} from '\/runtime\/wing-sdk\.mjs';$/m);
  assert.match(live, /^import \{ createRandom \} from '\/vendor\/egret\/egret3d\.mjs';$/m);
  assert.doesNotMatch(live, /@egret\/|PlayGame/);
  assert.match(bundleModularTsProject(dir), /^import \{ wingPlay \} from '\/runtime\/wing-sdk\.mjs';$/m);
});

test('every error the workbench API returns has a stable code beside its message', async t => {
  const home = tempDir(t, 'project-types-errors');
  const previousHome = process.env.EGRET_WING_HOME;
  process.env.EGRET_WING_HOME = home;
  t.after(() => {
    if (previousHome === undefined) delete process.env.EGRET_WING_HOME;
    else process.env.EGRET_WING_HOME = previousHome;
  });
  const app = await createWingServer({ homeDir: home, gamesRoot: path.join(wingDir, 'games'), port: 0 });
  try {
    const call = async (route, body) => {
      const res = await fetch(app.url + route, {
        method: body === undefined ? 'GET' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body)
      });
      return { status: res.status, ...(await res.json()) };
    };
    const missing = await call('/api/projects/no-such-project');
    assert.equal(missing.status, 404);
    assert.equal(missing.code, 'PROJECT_NOT_FOUND');
    assert.equal(typeof missing.error, 'string');
    const broken = await call('/api/projects/five-lanterns/files', {
      filePath: 'src/main.ts',
      content: 'const a: = 1;\n'
    });
    assert.equal(broken.status, 400);
    assert.equal(broken.code, 'MODULE_SYNTAX');
    assert.match(broken.error, /Unexpected token \(1:10\)/);
  } finally {
    await app.close();
  }
});

test('a subscription ends once, by its own function or by its signal, and each one is its own', async t => {
  const listeners = [];
  const previous = {
    window: globalThis.window,
    standalone: globalThis.__WING_STANDALONE_EGRET__,
    egret: globalThis.Egret
  };
  const page = { location: { search: '' }, addEventListener: () => {}, postMessage: () => {} };
  page.parent = page;
  page.__WING_INLINE_BOOT__ = { tuning: { speed: 1 }, slots: {}, tables: {}, layout: {} };
  globalThis.window = page;
  globalThis.__WING_STANDALONE_EGRET__ = true;
  const game = {
    keys: { down: () => false, pressed: () => false, released: () => false, axis: () => ({ x: 0, y: 0 }) },
    pointer: { x: 0, y: 0, down: false },
    sfx: { play: () => {} },
    time: 0
  };
  globalThis.Egret = {
    async play(options) {
      await options.setup(game);
      return game;
    }
  };
  t.after(() => {
    globalThis.window = previous.window;
    globalThis.__WING_STANDALONE_EGRET__ = previous.standalone;
    globalThis.Egret = previous.egret;
  });
  const { wingPlay } = await import('../public/runtime/wing-sdk.mjs');
  let wing;
  await wingPlay({
    setup(_game, context) {
      wing = context;
    }
  });
  const seen = [];
  const listener = value => seen.push(value);
  const stop = wing.onTune('speed', listener);
  const controller = new AbortController();
  wing.onTune('speed', listener, { signal: controller.signal });
  const aborted = new AbortController();
  aborted.abort();
  wing.onTune('speed', listener, { signal: aborted.signal });
  page.__wingController.patchTuning({ speed: 2 });
  assert.deepEqual(seen, [2, 2]);
  stop();
  stop();
  page.__wingController.patchTuning({ speed: 3 });
  assert.deepEqual(seen, [2, 2, 3]);
  controller.abort();
  page.__wingController.patchTuning({ speed: 4 });
  assert.deepEqual(seen, [2, 2, 3]);
  listeners.length = 0;
});

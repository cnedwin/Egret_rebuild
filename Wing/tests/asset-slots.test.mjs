// SPDX-License-Identifier: Apache-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { exportPlayableHtml } from '../server/exporter.mjs';
import { synthesizeDeepPlayableFromSpark } from '../server/gameplay-dna-library.mjs';
import { createWingServer } from '../server/index.mjs';
import { normalizeSlot, projectBoot, projectSlots, reconcileSlots, slotCalls } from '../server/play-preview.mjs';

const wing = fileURLToPath(new URL('../', import.meta.url));
const games = path.join(wing, 'games');
const briefs = ['3D 山谷 巨像首领', '弹反 剑客', '弹球 打砖块', '潜行 探照灯', '节奏 接住', '幸存者 割草'];

function literal(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Why a slot would change nothing in its game, one line for each slot that would not. */
function idleSlots(slots, code) {
  const idle = [];
  for (const slot of slots) {
    const id = literal(slot.id);
    if (slot.kind === 'sprite2d' || slot.kind === 'spine2d') {
      if (!new RegExp(`\\.slot2d\\(\\s*['"]${id}['"]`).test(code))
        idle.push(slot.id + ': the game makes no slot2d of it');
    } else if (slot.kind === 'model3d') {
      if (!new RegExp(`\\.slot3d\\(\\s*['"]${id}['"]`).test(code))
        idle.push(slot.id + ': the game makes no slot3d of it');
    } else if (slot.kind === 'audio_bgm' || slot.id.endsWith('-bgm')) {
      // Background music plays on its own.
    } else if (slot.kind === 'audio_sfx') {
      const sounds = slot.sounds?.length ? slot.sounds : slot.id.startsWith('sfx-') ? [slot.id.slice(4)] : [];
      if (!sounds.length) idle.push(slot.id + ': it names no sound to replace');
      for (const sound of sounds) {
        if (!new RegExp(`sfx\\.play\\(\\s*['"]${literal(sound)}['"]`).test(code)) {
          idle.push(slot.id + ': the game never plays ' + sound);
        }
      }
    } else {
      idle.push(slot.id + ': unknown kind ' + slot.kind);
    }
  }
  return idle;
}

function gameCode(dir) {
  return fs
    .readdirSync(dir, { recursive: true })
    .map(String)
    .filter(file => /\.(?:mjs|js|ts)$/.test(file) && !/\.d\.ts$/.test(file) && !file.split(/[\\/]/).includes('assets'))
    .map(file => fs.readFileSync(path.join(dir, file), 'utf8'))
    .join('\n');
}

test('every slot of every template and every offline genre changes something in its game', () => {
  for (const id of fs.readdirSync(games)) {
    const { slots = [] } = JSON.parse(fs.readFileSync(path.join(games, id, 'slots.json'), 'utf8'));
    assert.ok(slots.length, id + ' declares slots');
    assert.deepEqual(idleSlots(slots, gameCode(path.join(games, id))), [], id);
  }
  for (const brief of briefs) {
    const spec = synthesizeDeepPlayableFromSpark(brief);
    assert.ok(spec.slots.length, brief + ' declares slots');
    assert.deepEqual(idleSlots(spec.slots, spec.gameMjs), [], brief);
  }
  // The check itself tells a slot the game uses from one it does not.
  assert.deepEqual(
    idleSlots(
      [
        { id: 'hero', kind: 'model3d' },
        { id: 'sfx-coin', kind: 'audio_sfx' },
        { id: 'sfx-hit', kind: 'audio_sfx', sounds: ['bell'] }
      ],
      "wing.slot2d('hero'); game.sfx.play('coin'); game.sfx.play('hit');"
    ),
    ['hero: the game makes no slot3d of it', 'sfx-hit: the game never plays bell']
  );
});

function project(t, slots) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-slots-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.cpSync(path.join(games, 'snow-shrine-3d'), dir, { recursive: true });
  fs.mkdirSync(path.join(dir, 'assets'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'assets', 'lantern.glb'), 'glTF-model');
  fs.writeFileSync(path.join(dir, 'assets', 'lantern-preview.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>');
  fs.writeFileSync(path.join(dir, 'assets', 'chime.wav'), 'RIFF-sound');
  fs.writeFileSync(path.join(dir, 'slots.json'), JSON.stringify({ slots }, null, 2) + '\n');
  return dir;
}

const assets = '/games-live/snow-shrine-3d/assets/';
const declared = [
  {
    id: 'lantern-bearer-3d',
    kind: 'model3d',
    url: assets + 'lantern-preview.svg',
    glbUrl: assets + 'lantern.glb'
  },
  { id: 'shrine-torii-3d', kind: 'model3d', url: null },
  { id: 'sfx-powerup', kind: 'audio_sfx', sounds: ['powerup', 'jump'], url: assets + 'chime.wav' },
  { id: 'sfx-coin', kind: 'audio_sfx', url: assets + 'chime.wav' }
];

// A 3D fishing game an AI wrote called its slots' kind `type`, and the workbench showed its boat and sounds as 2D
// sprites with frame and skeleton buttons.
test('a slot is read by its kind whatever an AI called it, and agrees with the code that uses it', t => {
  assert.deepEqual(normalizeSlot({ id: 'boat', type: 'model3d', label: '渔船', description: '暖木色渔船' }), {
    id: 'boat',
    label: '渔船',
    kind: 'model3d',
    prompt: '暖木色渔船'
  });
  assert.equal(normalizeSlot({ id: 'sfx-coin', label: '捕获' }).kind, 'audio_sfx');
  assert.equal(normalizeSlot({ id: 'net', sounds: ['pop'] }).kind, 'audio_sfx');
  assert.equal(normalizeSlot({ id: 'sea-bgm' }).kind, 'audio_bgm');
  assert.equal(normalizeSlot({ id: 'hero' }, '3d').kind, 'model3d');
  assert.equal(normalizeSlot({ id: 'hero' }, '2d').kind, 'sprite2d');
  assert.equal(normalizeSlot({ id: 'hero', kind: 'spine2d', type: 'player' }).type, 'player');

  // The code decides: a kind it does not use is changed, a slot it does not use goes, one it uses is added.
  const code = [
    "const boat = wing.slot3d('boat', { label: '渔船' });",
    "const lamp = wing.slot3d('lamp', { id: 'lamp', label: '船灯', fallback: () => game.group([]) });",
    "game.sfx.play(rare ? 'powerup' : 'coin');"
  ].join('\n');
  assert.deepEqual(
    reconcileSlots(
      [
        { id: 'boat', kind: 'sprite2d', label: '渔船' },
        { id: 'sail', type: 'model3d', label: '帆' },
        { id: 'sfx-coin', type: 'audio_sfx', label: '捕获', sounds: ['coin'] },
        { id: 'sfx-splash', label: '水花' },
        { id: 'sea-bgm', label: '海浪' }
      ],
      code,
      '3d'
    ).map(slot => [slot.id, slot.kind, slot.label]),
    [
      ['boat', 'model3d', '渔船'],
      ['sfx-coin', 'audio_sfx', '捕获'],
      ['sea-bgm', 'audio_bgm', '海浪'],
      ['lamp', 'model3d', '船灯']
    ]
  );

  // A project an AI already wrote is read the same way, its 3D mode deciding a slot of no kind.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-slot-kinds-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dir, 'wing.project.json'), JSON.stringify({ id: 'bay', title: 'Bay', mode: '3d' }));
  fs.writeFileSync(
    path.join(dir, 'slots.json'),
    JSON.stringify({
      slots: [{ id: 'boat', type: 'model3d' }, { id: 'sfx-pop', type: 'audio_sfx', sounds: ['pop'] }, { id: 'buoy' }]
    })
  );
  assert.deepEqual(
    projectSlots(dir, 'bay').slots.map(slot => slot.kind),
    ['model3d', 'audio_sfx', 'model3d']
  );
});

// A strategy game Codex wrote placed each city with `wing.slot3d('city-' + c.id, …)` and declared a slot for each
// city with a full prompt. Wing read the call as a slot `city-` described as "city-", and dropped the cities' slots.
test('a slot of a kind serves the things the code names by joining their own name to it', () => {
  const code = [
    "for (const c of cities) w.slot3d('city-' + c.id, { width: 2, fallback: () => city(g) });",
    "for (const x of hills) w.slot3d(`hill-${x}`, { label: '山' });",
    "const id = 'army-' + unit.id; w.slot3d(id, { width: 1 });",
    "w.slot3d('gate', { label: '关城' });",
    "game.image(wing.asset('portrait-' + officer.id), { x: 10 });"
  ].join('\n');
  assert.deepEqual(
    slotCalls(code).map(call => (call.unread ? `${call.call} ?` : `${call.call} ${call.id}${call.shared ? ' *' : ''}`)),
    ['slot3d city *', 'slot3d hill *', 'slot3d ?', 'slot3d gate', 'asset portrait *']
  );
  const kept = reconcileSlots(
    [
      { id: 'city-wan', kind: 'model3d', label: '宛城', prompt: '灰石城墙、双阙城楼' },
      { id: 'city-xu', kind: 'model3d', label: '许昌', prompt: '灰石城墙、双阙城楼' },
      { id: 'army-p0', kind: 'model3d', label: '我军骑兵', prompt: '三骑并列' },
      { id: 'portrait-caocao', kind: 'sprite2d', label: '曹操', file: 'assets/caocao.png' },
      { id: 'banner', kind: 'model3d', label: '旗' }
    ],
    code,
    '3d'
  );
  // The cities keep their own slots and prompts, the army's slot is kept for the name the code builds, the hills and
  // the gate are added, and a slot nothing names goes.
  assert.deepEqual(
    kept.map(slot => [slot.id, slot.kind, slot.prompt]),
    [
      ['city-wan', 'model3d', '灰石城墙、双阙城楼'],
      ['city-xu', 'model3d', '灰石城墙、双阙城楼'],
      ['army-p0', 'model3d', '三骑并列'],
      ['portrait-caocao', 'sprite2d', '曹操'],
      ['hill', 'model3d', '山'],
      ['gate', 'model3d', '关城']
    ]
  );
});

test("things of one kind take the model of their kind's slot, unless their own slot holds one", async t => {
  const previous = { window: globalThis.window };
  t.after(() => {
    globalThis.window = previous.window;
  });
  const loaded = [];
  const told = [];
  const thing = () => ({ x: 0, y: 0, z: 0, halfX: 1, halfY: 1, halfZ: 1, scale: 1, rotationY: 0, visible: true });
  const game = {
    keys: { down: () => false, pressed: () => false, released: () => false, axis: () => ({ x: 0, y: 0 }) },
    pointer: { x: 0, y: 0, down: false },
    sfx: { play: () => {} },
    time: 0,
    box: () => thing(),
    add: () => thing(),
    remove: body => {
      body.removed = true;
    }
  };
  const page = {
    location: { search: '' },
    addEventListener: () => {},
    parent: { postMessage: message => told.push(message) },
    __WING_STANDALONE_EGRET__: true,
    __WING_INLINE_BOOT__: {
      tuning: {},
      slots: { city: '/m/city.glb', 'city-capital': '/m/capital.glb', portrait: '/p/face.png' },
      tables: {},
      layout: {}
    },
    Egret: {
      async play3d(options) {
        await options.setup(game);
        return game;
      },
      projectToViewport3D: () => null,
      async loadGltfFromUrl3D(url) {
        loaded.push(url);
        return { scene: {}, dispose() {} };
      }
    }
  };
  globalThis.window = page;
  const { wingPlay3d } = await import('../public/runtime/wing-sdk.mjs');
  let wing;
  await wingPlay3d({
    setup(_game, context) {
      wing = context;
      wing.slot3d('city-luoyang', {});
      wing.slot3d('city-capital', {});
      wing.slot3d('gate', {});
    }
  });
  const settle = () => new Promise(resolve => setTimeout(resolve, 10));
  await settle();
  assert.deepEqual(loaded.sort(), ['/m/capital.glb', '/m/city.glb']);
  assert.equal(wing.asset('portrait-caocao'), '/p/face.png');
  assert.equal(wing.asset('portraits'), null);
  const applied = () => told.filter(message => message.type === 'slot-applied').map(m => [m.slotId, m.url]);
  assert.deepEqual(applied().sort(), [
    ['city', '/m/city.glb'],
    ['city-capital', '/m/capital.glb']
  ]);

  // A new model for the kind reaches every city of it but the one with a model of its own.
  loaded.length = 0;
  told.length = 0;
  await page.__wingController.setSlot('city', '/m/city-2.glb');
  assert.deepEqual(loaded, ['/m/city-2.glb']);
  assert.deepEqual(applied(), [['city', '/m/city-2.glb']]);
  // Emptied, the capital's own slot gives way to its kind's.
  loaded.length = 0;
  await page.__wingController.setSlot('city-capital', null);
  assert.deepEqual(loaded, ['/m/city-2.glb']);
});

test("a stage boots with each slot's model or file and the sounds its audio slots replace", t => {
  const boot = projectBoot(project(t, declared), 'snow-shrine-3d');
  assert.deepEqual(boot.slots, {
    'lantern-bearer-3d': assets + 'lantern.glb',
    'sfx-powerup': assets + 'chime.wav',
    'sfx-coin': assets + 'chime.wav'
  });
  assert.deepEqual(boot.sounds, { 'sfx-powerup': ['powerup', 'jump'] });
});

test('an exported page carries a slot model and sound under their own types', t => {
  const html = exportPlayableHtml({
    projectDir: project(t, declared),
    vendorDir: path.join(wing, 'vendor'),
    sdkPath: path.join(wing, 'public/runtime/wing-sdk.mjs')
  });
  const boot = JSON.parse(/window\.__WING_INLINE_BOOT__ = (.*);\n/.exec(html)[1]);
  const file = url => Buffer.from(url.slice(url.indexOf(',') + 1), 'base64').toString('utf8');
  assert.match(boot.slots['lantern-bearer-3d'], /^data:model\/gltf-binary;base64,/);
  assert.equal(file(boot.slots['lantern-bearer-3d']), 'glTF-model');
  assert.match(boot.slots['sfx-powerup'], /^data:audio\/wav;base64,/);
  assert.equal(file(boot.slots['sfx-powerup']), 'RIFF-sound');
  assert.deepEqual(boot.sounds, { 'sfx-powerup': ['powerup', 'jump'] });
});

test('a template slot change lands in one copy, and its model and sound reach the running game', {
  skip: !process.env.WING_TEST_BROWSER_EXE && 'Set WING_TEST_BROWSER_EXE to run the built workbench in Chromium'
}, async t => {
  const { chromium } = await import('playwright-core');
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-slots-browser-'));
  const previousHome = process.env.EGRET_WING_HOME;
  process.env.EGRET_WING_HOME = path.join(tmpRoot, 'home');
  let app;
  let browser;
  t.after(async () => {
    await browser?.close();
    await app?.close();
    if (previousHome === undefined) delete process.env.EGRET_WING_HOME;
    else process.env.EGRET_WING_HOME = previousHome;
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });
  const gamesRoot = path.join(tmpRoot, 'games');
  for (const id of ['snow-shrine-3d', 'catch-the-moon']) {
    fs.cpSync(path.join(games, id), path.join(gamesRoot, id), { recursive: true });
  }
  const templateSlots = fs.readFileSync(path.join(gamesRoot, 'snow-shrine-3d', 'slots.json'), 'utf8');
  app = await createWingServer({ gamesRoot, port: 0, protectTemplates: true });
  browser = await chromium.launch({ executablePath: process.env.WING_TEST_BROWSER_EXE, headless: true });
  const page = await browser.newPage();
  await page.goto(app.url);
  await page.evaluate(() => {
    window.__slotApplied = [];
    window.addEventListener('message', event => {
      if (event.data?.source === 'egret-wing-stage' && event.data.type === 'slot-applied') {
        window.__slotApplied.push(event.data);
      }
    });
  });
  const select = page.getByTestId('project-select');
  const stage = page.frameLocator('[data-testid="main-stage-iframe"]');
  const stageRuns = async projectId => {
    for (let i = 0; i < 600; i++) {
      const running = await stage
        .locator('body')
        .evaluate(
          (_, id) =>
            new URLSearchParams(location.search).get('project') === id &&
            Boolean(window.__wingController?.runtime.rawGame),
          projectId
        )
        .catch(() => false);
      if (running) return;
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    throw new Error('the stage never ran ' + projectId);
  };
  const modelOnStage = async projectId => {
    const applied = await page.waitForFunction(
      prefix =>
        window.__slotApplied.find(
          m => m.slotId === 'lantern-bearer-3d' && String(m.url).startsWith(prefix) && String(m.url).endsWith('.glb')
        )?.url,
      '/games-live/' + projectId + '/assets/',
      { timeout: 60_000 }
    );
    return applied.jsonValue();
  };

  await select.selectOption('snow-shrine-3d');
  await stageRuns('snow-shrine-3d');
  await page.getByRole('button', { name: /换美术音效/ }).click();
  await page.getByTestId('btn-gen-lantern-bearer-3d').click();

  // The protected template is left as it was; the workbench moves to the one copy that holds the change.
  await page.waitForFunction(() => document.querySelector('[data-testid="project-select"]').value !== 'snow-shrine-3d');
  const copy = await select.inputValue();
  await stageRuns(copy);
  const firstModel = await modelOnStage(copy);
  assert.equal(fs.readFileSync(path.join(gamesRoot, 'snow-shrine-3d', 'slots.json'), 'utf8'), templateSlots);
  const copies = () => fs.readdirSync(path.join(tmpRoot, 'home', 'projects'));
  assert.deepEqual(copies(), [copy]);
  const warnings = () => stage.locator('body').evaluate(() => window.__wingController.runtime.warnings);
  assert.deepEqual(
    (await warnings()).filter(w => w.includes('资产槽')),
    []
  );

  // A second change goes to the same copy, and the stage swaps in the new model.
  await page.evaluate(() => (window.__slotApplied.length = 0));
  await page.getByTestId('btn-gen-lantern-bearer-3d').click();
  const secondModel = await modelOnStage(copy);
  assert.notEqual(secondModel, firstModel);
  assert.equal(await select.inputValue(), copy);
  assert.deepEqual(copies(), [copy]);
  const saved = JSON.parse(fs.readFileSync(path.join(tmpRoot, 'home', 'projects', copy, 'slots.json'), 'utf8'));
  assert.equal(saved.slots.find(s => s.id === 'lantern-bearer-3d').glbUrl, secondModel);

  // An audio slot plays its file in place of the sounds it names, and leaves the game's other sounds alone.
  await select.selectOption('catch-the-moon');
  await stageRuns('catch-the-moon');
  const played = await stage.locator('body').evaluate(() => {
    const made = [];
    const Original = window.Audio;
    window.Audio = function (url) {
      made.push(String(url));
      return { volume: 1, play: () => Promise.resolve(), pause() {} };
    };
    try {
      const sfx = window.__wingController.runtime.rawGame.sfx;
      sfx.play('moon-catch');
      sfx.play('whiff');
    } finally {
      window.Audio = Original;
    }
    return made;
  });
  assert.equal(played.length, 1);
  assert.match(played[0], /\/games-live\/catch-the-moon\/assets\/sfx-coin-studio-\d+\.wav$/);
});

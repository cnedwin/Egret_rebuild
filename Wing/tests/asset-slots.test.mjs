// SPDX-License-Identifier: Apache-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { exportPlayableHtml } from '../server/exporter.mjs';
import { synthesizeDeepPlayableFromSpark } from '../server/gameplay-dna-library.mjs';
import { uploadExtension } from '../server/index.mjs';
import { startWorkbenchServer } from './workbench-server.mjs';
import { filterWorkbenchSlot, watchWorkbench } from './workbench-interaction.mjs';
import {
  normalizeSlot,
  playsMusic,
  projectBoot,
  projectSlots,
  reconcileSlots,
  slotCalls,
  slotKinds
} from '../server/play-preview.mjs';

const wing = fileURLToPath(new URL('../', import.meta.url));
const readJsonFile = file => JSON.parse(fs.readFileSync(file, 'utf8'));
// Early single-file Wing games, kept as fixtures: a 2D game and a 3D one.
const fixtureGames = path.join(wing, 'tests', 'fixtures', 'games');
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

test('every slot of every offline genre changes something in its game', () => {
  // The offline genres name their slots in `wing.slot2d` and their sounds in `game.sfx.play`. An official template
  // built in the studio reaches its art through helpers of its own, and is read as Wing reads any game
  // (templates.test.mjs).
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
  fs.cpSync(path.join(fixtureGames, 'snow-shrine-3d'), dir, { recursive: true });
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
  // A sound a row of the game's tables names is played by that row, though the code names no sound of it.
  const preparers = {
    generators: {
      rows: [
        { id: 'steamer', sound: 'prep' },
        { id: 'kettle', sound: 'prep-tea' }
      ]
    }
  };
  const sounds = [
    { id: 'sfx-prep', kind: 'audio_sfx', sounds: ['prep', 'prep-tea'] },
    { id: 'sfx-gong', kind: 'audio_sfx', sounds: ['gong'] }
  ];
  const playing = 'for (const row of generators) game.sfx.play(row.sound);';
  assert.deepEqual(
    reconcileSlots(sounds, playing, '2d', preparers).map(slot => slot.id),
    ['sfx-prep']
  );
  assert.deepEqual(reconcileSlots(sounds, playing, '2d'), []);
  // So is a picture a row names, drawn through a call given its name in a variable: a platformer read each act's tile
  // atlas from its table. One no row names is still dropped, and without the tables so are they all.
  const acts = {
    acts: {
      rows: [
        { id: 'alley', tiles: 'tiles-alley' },
        { id: 'sky', tiles: 'tiles-sky' }
      ]
    }
  };
  const atlases = [
    { id: 'tiles-alley', kind: 'sprite2d' },
    { id: 'tiles-sky', kind: 'sprite2d' },
    { id: 'tiles-unused', kind: 'sprite2d' }
  ];
  const drawing = 'const url = wing.asset(act.tiles);';
  assert.deepEqual(
    reconcileSlots(atlases, drawing, '2d', acts).map(slot => slot.id),
    ['tiles-alley', 'tiles-sky']
  );
  assert.deepEqual(reconcileSlots(atlases, drawing, '2d'), []);
  // The store icon is kept though no code names it: the export and the store page show it.
  assert.deepEqual(
    reconcileSlots(
      [
        { id: 'icon', kind: 'sprite2d' },
        { id: 'unused', kind: 'sprite2d' }
      ],
      'game.start();',
      '2d'
    ).map(slot => slot.id),
    ['icon']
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

// A name in quotes is a slot of its own, even beside a slot whose name begins it: a bullet beside `player` showed the
// player's model, and a kind none of whose things the code builds stood as a slot nothing could show.
test('a name in quotes is a slot of its own, and only names joined with a dash are things of a kind', () => {
  const code = [
    // A quote or a slash in a regular expression or a string is no comment.
    "const clean = s => s.replace(/'/g, '').replace(/\\/*$/, '');",
    "const api = 'https://example.com/';",
    "w.slot3d('player', { label: '主角' });",
    "w.slot3d('player-bullet', { label: '子弹' });",
    "w.slot3d('city-capital', {});",
    "for (let i = 0; i < 9; i++) w.slot3d('tree' + i, {});",
    "const id = 'army-' + unit.id; w.slot3d(id, {});",
    // A battle game Codex wrote placed its units so; Wing dropped the six unit slots it declared with their prompts.
    "w.slot3d((u.side ? 'enemy-' : 'ally-') + u.kind, { width: 1 });",
    'w.asset(`face${p.id}`);',
    '/** Each thing is `wing.slot3d(id, opts)`. */',
    "// w.slot3d('ghost', {});"
  ].join('\n');
  assert.deepEqual(
    slotCalls(code).map(call =>
      call.unread ? `${call.call} ? ${call.joined || ''}`.trim() : `${call.call} ${call.id}${call.shared ? ' *' : ''}`
    ),
    [
      'slot3d player',
      'slot3d player-bullet',
      'slot3d city-capital',
      'slot3d ? tree',
      'slot3d ?',
      'slot3d enemy *',
      'slot3d ally *',
      'asset ? face'
    ]
  );
  // Only the kinds whose names the code builds give their files to things without their own.
  assert.deepEqual(slotKinds(code).sort(), ['ally', 'army', 'enemy']);
  const kept = reconcileSlots(
    [
      { id: 'player', kind: 'model3d', label: '主角', prompt: '披甲的骑士' },
      { id: 'city', kind: 'model3d', label: '城池', prompt: '灰石城墙' },
      { id: 'city-capital', kind: 'model3d', label: '都城', prompt: '金顶宫城' },
      { id: 'ally-spear', kind: 'model3d', label: '我军枪兵', prompt: '持长枪的步兵方阵' },
      { id: 'enemy-horse', kind: 'model3d', label: '敌军骑兵', prompt: '黑甲骑兵' }
    ],
    code,
    '3d'
  );
  assert.deepEqual(
    kept.map(slot => slot.id),
    ['player', 'city-capital', 'ally-spear', 'enemy-horse', 'player-bullet']
  );
});

// The mahjong game of the demo library speaks: its three players greet, call 碰 and 槓, and win in Taiwan Mandarin.
test('a line a character says is a voice slot the code calls by name, kept with its words and played by wing.say', async t => {
  const code = [
    "wing.say('voice-mei-pong');",
    "w.say('voice-' + who + '-win');",
    'wing.say(line.id);',
    "npc.say('hello');",
    "wing.slot2d('mei', {});"
  ].join('\n');
  assert.deepEqual(
    slotCalls(code).map(call => (call.unread ? `${call.call} ?` : `${call.call} ${call.id}${call.shared ? ' *' : ''}`)),
    ['say voice-mei-pong', 'say voice *', 'say ?', 'slot2d mei']
  );
  const declared = [
    { id: 'voice-mei-pong', kind: 'audio_voice', label: '小美·碰', line: '碰！', prompt: '活泼的年轻女孩' },
    { id: 'voice-chen-win', label: '老陈·胡', line: '胡了，清一色！', prompt: '沙哑的老先生' },
    { id: 'voice-never', kind: 'audio_voice', label: '没人说的话', line: '……' },
    { id: 'mei', kind: 'sprite2d', label: '小美', prompt: '头像' }
  ];
  const kept = code => reconcileSlots(declared, code, '2d').map(slot => `${slot.id}:${slot.kind}`);
  // A line the code says by its name, or names in a table, stays a voice; one it never says goes, and saying a line
  // makes no picture slot of it.
  assert.deepEqual(
    kept("wing.say('voice-mei-pong'); const lines = { win: 'voice-chen-win' }; wing.slot2d('mei', {});"),
    ['voice-mei-pong:audio_voice', 'voice-chen-win:audio_voice', 'mei:sprite2d']
  );
  // Code that builds the names of its lines may say any line of the kind.
  assert.deepEqual(kept(code), [
    'voice-mei-pong:audio_voice',
    'voice-chen-win:audio_voice',
    'voice-never:audio_voice',
    'mei:sprite2d'
  ]);

  // On the stage, a voiced line plays its file, cutting off the line said before it; one not voiced is silent.
  const previous = { window: globalThis.window, Audio: globalThis.Audio };
  t.after(() => Object.assign(globalThis, previous));
  const played = [];
  globalThis.Audio = class {
    constructor(url) {
      Object.assign(this, { url, paused: false });
      played.push(this);
    }
    play() {
      return Promise.resolve();
    }
    pause() {
      this.paused = true;
    }
  };
  let wing;
  globalThis.window = {
    location: { search: '' },
    addEventListener: () => {},
    parent: { postMessage: () => {} },
    __WING_STANDALONE_EGRET__: true,
    __WING_INLINE_BOOT__: {
      tuning: {},
      slots: { 'voice-mei-pong': '/a/pong.mp3', 'voice-chen-win': '/a/win.mp3' },
      tables: {},
      layout: {}
    },
    Egret: {
      async play3d(options) {
        const game = {
          keys: { down: () => false, pressed: () => false, released: () => false, axis: () => ({ x: 0, y: 0 }) },
          pointer: { x: 0, y: 0, down: false },
          sfx: { play: () => {} },
          time: 0
        };
        await options.setup(game);
        return game;
      },
      projectToViewport3D: () => null
    }
  };
  const { wingPlay3d } = await import('../public/runtime/wing-sdk.mjs');
  await wingPlay3d({
    setup(_, context) {
      wing = context;
    }
  });
  assert.equal(wing.say('voice-mei-pong'), true);
  assert.equal(wing.say('voice-chen-win', { volume: 0.5 }), true);
  assert.deepEqual(
    played.map(clip => [clip.url, clip.paused, clip.volume]),
    [
      ['/a/pong.mp3', true, 0.9],
      ['/a/win.mp3', false, 0.45]
    ]
  );
  assert.equal(wing.say('voice-nobody'), false);
  assert.equal(wing.say('voice-mei-pong', { volume: 0 }), false);
});

test("things of a kind the code builds take the model of their kind's slot, and share one load of it", async t => {
  const previous = { window: globalThis.window };
  t.after(() => {
    globalThis.window = previous.window;
  });
  const loaded = [];
  const disposed = [];
  let delay;
  const told = [];
  const thing = () => ({ x: 0, y: 0, z: 0, halfX: 1, halfY: 1, halfZ: 1, scale: 1, rotationY: 0, visible: true });
  const models = [];
  const game = {
    keys: { down: () => false, pressed: () => false, released: () => false, axis: () => ({ x: 0, y: 0 }) },
    pointer: { x: 0, y: 0, down: false },
    sfx: { play: () => {} },
    time: 0,
    box: () => thing(),
    add: () => {
      const model = thing();
      models.push(model);
      return model;
    },
    remove: body => {
      body.removed = true;
    },
    onTap: (thing, callback) => taps.push([thing, callback])
  };
  const taps = [];
  const page = {
    location: { search: '' },
    addEventListener: () => {},
    parent: { postMessage: message => told.push(message) },
    __WING_STANDALONE_EGRET__: true,
    __WING_INLINE_BOOT__: {
      tuning: {},
      slots: {
        city: '/m/city.glb',
        'city-capital': '/m/capital.glb',
        player: '/m/player.glb',
        soldier: '/m/soldier.glb',
        portrait: '/p/face.png'
      },
      // The kinds whose names the game's code builds, as `'city-' + c.id`.
      kinds: ['city', 'portrait', 'horse'],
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
        const waiting = delay;
        if (waiting) await waiting;
        return { scene: {}, dispose: () => disposed.push(url) };
      }
    }
  };
  globalThis.window = page;
  const { wingPlay3d } = await import('../public/runtime/wing-sdk.mjs');
  let wing;
  let stage;
  const soldiers = [];
  await wingPlay3d({
    setup(wrapped, context) {
      wing = context;
      stage = wrapped;
      wing.slot3d('city-luoyang', {});
      wing.slot3d('city-capital', {});
      wing.slot3d('player-bullet', {});
      wing.slot3d('gate', {});
      soldiers.push(wing.slot3d('soldier', {}), wing.slot3d('soldier', {}));
    }
  });
  const settle = () => new Promise(resolve => setTimeout(resolve, 10));
  await settle();
  // Luoyang shows the city, the capital its own model, and the bullet, of no kind the code builds, its box. The two
  // soldiers share one load of their model.
  assert.deepEqual(loaded.sort(), ['/m/capital.glb', '/m/city.glb', '/m/soldier.glb']);
  assert.equal(wing.asset('portrait-caocao'), '/p/face.png');
  assert.equal(wing.asset('portraits'), null);
  // A picture is never a model's file, nor a model a picture's.
  assert.equal(wing.asset('city-hall'), null);
  const applied = () => told.filter(message => message.type === 'slot-applied').map(m => [m.slotId, m.url]);
  assert.deepEqual(applied().sort(), [
    ['city', '/m/city.glb'],
    ['city-capital', '/m/capital.glb'],
    ['soldier', '/m/soldier.glb']
  ]);

  // A new model for the kind reaches every city of it but the one with a model of its own.
  loaded.length = 0;
  told.length = 0;
  await page.__wingController.setSlot('city', '/m/city-2.glb');
  assert.deepEqual(loaded, ['/m/city-2.glb']);
  assert.deepEqual(applied(), [['city', '/m/city-2.glb']]);
  assert.deepEqual(page.__wingController.getModelStatus(), { ready: ['city', 'city-capital', 'soldier'], pending: [] });
  // Emptied, the capital shows its kind's model, already loaded for Luoyang.
  loaded.length = 0;
  await page.__wingController.setSlot('city-capital', null);
  assert.deepEqual(loaded, []);
  assert.deepEqual(applied().at(-1), ['city-capital', null]);
  assert.deepEqual(page.__wingController.getModelStatus(), { ready: ['city', 'soldier'], pending: [] });
  // Luoyang takes a model of its own, and the kind's again when its slot is emptied.
  await page.__wingController.setSlot('city-luoyang', '/m/luoyang.glb');
  await page.__wingController.setSlot('city-luoyang', null);
  assert.deepEqual(loaded, ['/m/luoyang.glb']);

  // Every soldier has its model; one the game removes takes its model with it, and a new model reaches the rest.
  const soldierModels = models.filter(model => !model.removed).length;
  stage.remove(soldiers[0]);
  assert.equal(models.filter(model => !model.removed).length, soldierModels - 1);
  loaded.length = 0;
  await page.__wingController.setSlot('soldier', '/m/soldier-2.glb');
  assert.deepEqual(loaded, ['/m/soldier-2.glb']);

  // A model that arrives before its stand-in waits for it, without loading the stage again.
  told.length = 0;
  loaded.length = 0;
  await page.__wingController.setSlot('horse', '/m/horse.glb');
  assert.deepEqual(loaded, []);
  assert.ok(!told.some(message => message.type === 'slot-reload'));
  const horse = wing.slot3d('horse-red', {});
  // A tap the game asks of a stand-in reaches its model, as the engine passes over the hidden stand-in.
  const pick = () => {};
  stage.onTap(horse, pick);
  await settle();
  assert.deepEqual(loaded, ['/m/horse.glb']);
  assert.equal(horse.visible, false);
  assert.ok(taps.some(([thing, callback]) => thing === models.at(-1) && callback === pick));
  // So does one asked after the model is there.
  const later = () => {};
  stage.onTap(soldiers[1], later);
  assert.equal(taps.filter(([, callback]) => callback === later).length, 2);

  // A kind's two visible cities share each replacement. A different slot using the very same URL keeps its model.
  const city = '/m/city-2.glb';
  await page.__wingController.setSlot('gate', city);
  const gate = models.at(-1);
  loaded.length = 0;
  disposed.length = 0;
  const first = await page.__wingController.setSlot('city', city, 'first');
  assert.deepEqual(loaded, [city]);
  assert.deepEqual(first, { state: 'applied', placed: 2, total: 2 });
  assert.ok(!gate.removed);
  assert.deepEqual(disposed, []);
  await page.__wingController.setSlot('gate', null);
  assert.equal(gate.removed, true);
  assert.deepEqual(disposed, [city]);

  // A slow load is replaced before it resolves. Its late completion must release the asset exactly once.
  let release;
  delay = new Promise(resolve => {
    release = resolve;
  });
  const slow = page.__wingController.setSlot('city', city, 'slow');
  delay = undefined;
  assert.equal((await page.__wingController.setSlot('city', city, 'latest')).placed, 2);
  const current = models.slice(-2);
  release();
  await slow;
  assert.deepEqual(loaded, [city, city, city]);
  assert.deepEqual(disposed, [city, city, city]);
  assert.ok(current.every(model => !model.removed));
  await page.__wingController.setSlot('city', null);
  assert.deepEqual(disposed, [city, city, city, city]);
});

// A 3D strategy game Codex wrote animated the parts of its code-built soldiers; a model made for a slot followed only
// where its stand-in stood and which way it faced, and hiding the stand-in for it stopped the engine's hit tests on it.
test("a slot's model keeps the game's rules on its stand-in, and walks, acts and falls as the game asks", async t => {
  const previous = { window: globalThis.window };
  t.after(() => {
    globalThis.window = previous.window;
  });
  /** A thing of the engine: drawn by its node, whose `visible` it reads and sets. */
  class Thing {
    constructor(node, half) {
      Object.assign(this, { node, x: 0, y: 0, z: 0, rotationX: 0, rotationY: 0, rotationZ: 0, removed: false });
      Object.assign(this, { scaleX: 1, scaleY: 1, scaleZ: 1, middleX: 0, middleY: 0, middleZ: 0 });
      [this.halfX, this.halfY, this.halfZ] = half;
    }
    get visible() {
      return this.node.visible;
    }
    set visible(value) {
      this.node.visible = value === true;
    }
    get scale() {
      return this.scaleX;
    }
    set scale(value) {
      this.scaleX = this.scaleY = this.scaleZ = value;
    }
  }
  const node = (name, children = []) => ({ name, visible: true, children });
  // A copy shares what it is made of, and its skinned body still names the bones of the original, as the engine's do.
  const copyOf = original => ({ ...original, children: original.children.map(copyOf) });
  const hips = node('hips', [node('arm')]);
  const figure = node('figure', [
    hips,
    {
      ...node('body'),
      skeleton: { bones: [hips, hips.children[0]], inverseBindMatrices: new Float32Array(32) },
      bindMatrix: new Float32Array(16),
      bind(skeleton, matrix) {
        this.bound = { skeleton, matrix };
        return this;
      }
    }
  ]);
  figure.clone = function () {
    return copyOf(this);
  };
  const crate = node('crate');
  crate.clone = function () {
    return copyOf(this);
  };
  // A service's attack is long, as Tripo's slash of 6.6 seconds: it plays faster, to end within its move.
  const clips = [{ name: 'Armature|Idle' }, { name: 'Armature|Walk' }, { name: 'Armature|Attack', duration: 6 }];
  const mixers = [];
  class AnimationMixer3D {
    constructor(root) {
      Object.assign(this, { root, actions: new Map(), time: 0 });
      mixers.push(this);
    }
    clipAction(clip) {
      if (!this.actions.has(clip)) {
        this.actions.set(clip, {
          clip,
          loop: 'repeat',
          playing: false,
          reset() {
            return this;
          },
          play() {
            this.playing = true;
            return this;
          },
          crossFadeTo(next) {
            this.playing = false;
            next.playing = true;
            return this;
          }
        });
      }
      return this.actions.get(clip);
    }
    update(seconds) {
      this.time += seconds;
    }
    stopAll() {
      for (const action of this.actions.values()) action.playing = false;
    }
    playing() {
      return [...this.actions.values()].filter(action => action.playing).map(action => action.clip.name);
    }
  }
  class Skeleton3D {
    constructor(bones, inverseBindMatrices) {
      Object.assign(this, { bones, inverseBindMatrices });
    }
  }
  let update;
  const placed = [];
  const game = {
    keys: { down: () => false, pressed: () => false, released: () => false, axis: () => ({ x: 0, y: 0 }) },
    pointer: { x: 0, y: 0, down: false },
    sfx: { play: () => {} },
    time: 0,
    box: () => new Thing(node('box'), [0.5, 1, 0.5]),
    add: scene => {
      const model = new Thing(scene, [0.25, 0.5, 0.25]);
      placed.push(model);
      return model;
    },
    remove: thing => {
      thing.removed = true;
    },
    onTap: () => {},
    // As the engine's: a hidden thing meets nothing.
    near: (a, b) => !a.removed && !b.removed && a.visible && b.visible && Math.hypot(a.x - b.x, a.z - b.z) < 2
  };
  globalThis.window = {
    location: { search: '' },
    addEventListener: () => {},
    parent: { postMessage: () => {} },
    __WING_STANDALONE_EGRET__: true,
    __WING_INLINE_BOOT__: {
      tuning: {},
      slots: { knight: '/m/knight.glb', crate: '/m/crate.glb', ranger: '/m/ranger-knight.glb' },
      kinds: [],
      tables: {},
      layout: {}
    },
    Egret: {
      async play3d(options) {
        update = options.update;
        await options.setup(game);
        return game;
      },
      projectToViewport3D: () => null,
      async loadGltfFromUrl3D(url) {
        return url.includes('knight')
          ? { scene: figure, animations: clips, dispose() {} }
          : { scene: crate, animations: [], dispose() {} };
      },
      AnimationMixer3D,
      Skeleton3D
    }
  };
  const { wingPlay3d } = await import('../public/runtime/wing-sdk.mjs');
  let wing;
  let stage;
  let knight;
  let box;
  let advance = () => {};
  await wingPlay3d({
    update() {
      advance();
    },
    setup(wrapped, context) {
      [stage, wing] = [wrapped, context];
      knight = wing.slot3d('knight', { fallback: () => new Thing(node('stand-in', [node('sword')]), [0.5, 1, 0.5]) });
      box = wing.slot3d('crate', {});
    }
  });
  await new Promise(resolve => setTimeout(resolve, 10));
  const frames = (count, move = () => {}) => {
    for (let frame = 0; frame < count; frame++) {
      move();
      update(1 / 60);
    }
  };
  const knightModel = placed.find(model => model.node.name === 'figure');
  const crateModel = placed.find(model => model.node.name === 'crate');

  // The model shows in the stand-in's place; the stand-in is not drawn but is still there to the game and its rules.
  const enemy = stage.box();
  const knightCopy = mixers[0].root;
  assert.equal(knightModel.node, knightCopy);
  assert.equal(mixers.length, 1, 'a model without clips has no mixer');
  assert.equal(knight.visible, true);
  assert.equal(knight.node.visible, false);
  assert.equal(stage.near(knight, enemy), true);
  // Its copy's skinned body is bound to the copy's own bones.
  const [copiedHips, copiedBody] = knightCopy.children;
  assert.notEqual(copiedHips, hips);
  const [boundHips, boundArm] = copiedBody.bound.skeleton.bones;
  assert.ok(boundHips === copiedHips && boundArm === copiedHips.children[0]);
  assert.equal(copiedBody.bound.matrix, figure.children[1].bindMatrix);
  assert.equal(figure.children[1].bound, undefined);

  // The game hides and shows the stand-in, and the model with it.
  knight.visible = false;
  assert.equal(stage.near(knight, enemy), false);
  assert.equal(knightCopy.visible, false);
  knight.visible = true;
  assert.equal(knightCopy.visible, true);
  assert.equal(knight.node.visible, false);

  // Standing it plays its idle; going, its walk; and the move the game asks, once, before it goes back.
  frames(3);
  assert.deepEqual(mixers[0].playing(), ['Armature|Idle']);
  // Movement happens inside the game update, including the first tick of a dash.
  advance = () => {
    knight.x += 0.2;
    knight.rotationY += 9;
  };
  frames(1);
  assert.equal(knightModel.x, knight.x, 'a moving character must not trail its collision body by a frame');
  assert.equal(knightModel.rotationY, knight.rotationY);
  frames(9);
  advance = () => {};
  assert.deepEqual(mixers[0].playing(), ['Armature|Walk']);
  // A 60 Hz simulation can leave three render frames between position changes.
  // Switching to idle in those gaps would rewind every footfall on a 240 Hz display.
  for (let frame = 0; frame < 24; frame++) {
    if (frame % 4 === 0) knight.x += 0.12;
    update(1 / 240);
    assert.deepEqual(mixers[0].playing(), ['Armature|Walk']);
  }
  frames(10);
  assert.deepEqual(mixers[0].playing(), ['Armature|Idle']);
  wing.act(knight, 'attack');
  const attack = mixers[0].clipAction(clips[2]);
  assert.deepEqual(mixers[0].playing(), ['Armature|Attack']);
  assert.equal(attack.loop, 'once');
  assert.equal(attack.timeScale, 5, 'six seconds of attack end within 1.2');
  attack.onFinished(attack);
  assert.deepEqual(mixers[0].playing(), ['Armature|Idle']);
  assert.ok(mixers[0].time > 0);

  // It turns, tilts and stretches as its stand-in does, standing on the same ground: twice the size of the stand-in's
  // box fits it, and the stand-in is twice as tall now.
  Object.assign(knight, { rotationY: 90, rotationZ: 10, scaleY: 2 });
  frames(1);
  assert.deepEqual(
    [knightModel.rotationY, knightModel.rotationZ, knightModel.scaleX, knightModel.scaleY, knightModel.y],
    [90, 10, 2, 4, 0]
  );

  // A figure is as tall as its stand-in, though the stand-in's box is wider than the figure for the pole it holds and
  // thinner than the figure's own depth: fitted into that box, it had stood at half its height.
  const holding = wing.slot3d('ranger', { fallback: () => new Thing(node('wide stand-in'), [1.5, 1, 0.125]) });
  await new Promise(resolve => setTimeout(resolve, 10));
  frames(1);
  const rangerModel = placed.at(-1);
  assert.equal(rangerModel.node.name, 'figure');
  assert.equal(rangerModel.scaleY, 2, 'as tall as its stand-in');
  assert.equal(holding.node.visible, false);

  // A model with no clips makes the move by itself: it flinches and comes back, falls and stays down until 'idle'.
  wing.act(box, 'hit');
  frames(4);
  assert.notEqual(crateModel.rotationZ, 0);
  frames(20);
  assert.equal(crateModel.rotationZ, 0);
  wing.act(box, 'die');
  frames(60);
  assert.ok(crateModel.rotationZ > 80, String(crateModel.rotationZ));
  frames(30);
  assert.ok(crateModel.rotationZ > 80);
  wing.act(box, 'idle');
  frames(1);
  assert.equal(crateModel.rotationZ, 0);
  // Going, it bobs; standing again, it stands on its ground.
  const lifts = [];
  frames(20, () => {
    box.z += 0.2;
    lifts.push(crateModel.y);
  });
  assert.ok(Math.max(...lifts) > 0);
  frames(60);
  assert.ok(Math.abs(crateModel.y) < 1e-3, String(crateModel.y));

  // A stand-in the game removes takes its model with it.
  stage.remove(knight);
  assert.equal(knightModel.removed, true);
});

test("in 2D, things of a kind the code builds show their kind's picture, and a new one reaches them all", async t => {
  const previous = {
    window: globalThis.window,
    standalone: globalThis.__WING_STANDALONE_EGRET__,
    egret: globalThis.Egret
  };
  t.after(() => {
    globalThis.window = previous.window;
    globalThis.__WING_STANDALONE_EGRET__ = previous.standalone;
    globalThis.Egret = previous.egret;
  });
  const drawn = [];
  const told = [];
  const node = () => ({ x: 0, y: 0, visible: true });
  const game = {
    keys: { down: () => false, pressed: () => false, released: () => false, axis: () => ({ x: 0, y: 0 }) },
    pointer: { x: 0, y: 0, down: false },
    sfx: { play: () => {} },
    time: 0,
    sprite: () => node(),
    async image(url) {
      drawn.push(url);
      return node();
    },
    remove: () => {}
  };
  globalThis.window = {
    location: { search: '' },
    addEventListener: () => {},
    parent: { postMessage: message => told.push(message) },
    __WING_INLINE_BOOT__: {
      tuning: {},
      slots: { enemy: '/p/enemy.png', hero: '/p/hero.png', boss: '/m/boss.glb' },
      kinds: ['enemy', 'boss'],
      tables: {},
      layout: {}
    }
  };
  globalThis.__WING_STANDALONE_EGRET__ = true;
  globalThis.Egret = {
    async play(options) {
      await options.setup(game);
      return game;
    }
  };
  const { wingPlay } = await import('../public/runtime/wing-sdk.mjs');
  await wingPlay({
    setup(_game, wing) {
      wing.slot2d('enemy', {});
      wing.slot2d('enemy-bat', {});
      wing.slot2d('hero-shadow', {});
      wing.slot2d('boss-1', {});
    }
  });
  const settle = () => new Promise(resolve => setTimeout(resolve, 10));
  await settle();
  const said = type => told.filter(message => message.type === type).map(m => [m.slotId, m.url]);
  // The enemy and the bat show the enemy; the hero's shadow, of no kind the code builds, keeps its own drawing; a model
  // is no picture for the boss.
  assert.deepEqual(drawn, ['/p/enemy.png', '/p/enemy.png']);
  assert.deepEqual(said('slot-applied'), [
    ['enemy', '/p/enemy.png'],
    ['enemy', '/p/enemy.png']
  ]);

  // A new picture for the kind loads the stage again, though the enemy has an actor of its own: the bat took the old
  // picture when it was made.
  told.length = 0;
  drawn.length = 0;
  const controller = globalThis.window.__wingController;
  await controller.setSlot('enemy', '/p/enemy-2.png');
  assert.deepEqual(said('slot-reload'), [['enemy', undefined]]);
  assert.deepEqual(drawn, []);
  // The shadow's own picture shows at once.
  told.length = 0;
  await controller.setSlot('hero-shadow', '/p/shadow.png');
  assert.deepEqual(drawn, ['/p/shadow.png']);
  assert.deepEqual(said('slot-applied'), [['hero-shadow', '/p/shadow.png']]);
});

// A music slot's file and the music the game wrote played at once, and the file went on while the stage was paused.
test("a music slot's file plays in place of the game's own music, and pauses with the game", async t => {
  const previous = {
    window: globalThis.window,
    standalone: globalThis.__WING_STANDALONE_EGRET__,
    egret: globalThis.Egret,
    audio: globalThis.Audio
  };
  t.after(() => {
    globalThis.window = previous.window;
    globalThis.__WING_STANDALONE_EGRET__ = previous.standalone;
    globalThis.Egret = previous.egret;
    globalThis.Audio = previous.audio;
  });
  const files = [];
  globalThis.Audio = class {
    constructor(url) {
      this.url = url;
      this.paused = true;
      this.listeners = {};
      files.push(this);
    }
    addEventListener(type, listener) {
      this.listeners[type] = listener;
    }
    play() {
      this.paused = false;
      return Promise.resolve();
    }
    pause() {
      this.paused = true;
    }
  };
  const written = [];
  const game = {
    keys: { down: () => false, pressed: () => false, released: () => false, axis: () => ({ x: 0, y: 0 }) },
    pointer: { x: 0, y: 0, down: false },
    sfx: { play: () => {} },
    music: {
      play: async mood => written.push(['play', mood]),
      stop: () => written.push(['stop'])
    },
    time: 0,
    sprite: () => ({ x: 0, y: 0, visible: true }),
    remove: () => {}
  };
  globalThis.window = {
    location: { search: '' },
    addEventListener: () => {},
    parent: { postMessage: () => {} },
    __WING_INLINE_BOOT__: { tuning: {}, slots: { 'theme-bgm': '/a/theme.mp3' }, tables: {}, layout: {} }
  };
  globalThis.__WING_STANDALONE_EGRET__ = true;
  globalThis.Egret = {
    async play(options) {
      await options.setup(game);
      return game;
    }
  };
  const { wingPlay } = await import('../public/runtime/wing-sdk.mjs');
  await wingPlay({
    async setup(wrapped) {
      await wrapped.music.play('calm');
    }
  });
  // The file plays, and the piece the game asked for is not written over it.
  assert.equal(files.at(-1).url, '/a/theme.mp3');
  assert.equal(files.at(-1).paused, false);
  assert.ok(!written.some(([what]) => what === 'play'), JSON.stringify(written));
  const controller = globalThis.window.__wingController;
  controller.setPaused(true);
  assert.equal(files.at(-1).paused, true);
  controller.setPaused(false);
  assert.equal(files.at(-1).paused, false);
  // Another music slot emptied leaves the one that plays alone.
  const theme = files.at(-1);
  await controller.setSlot('battle-bgm', null);
  assert.equal(theme.paused, false);
  // Emptied, the slot gives the game its own music back.
  await controller.setSlot('theme-bgm', null);
  assert.equal(theme.paused, true);
  assert.deepEqual(written.at(-1), ['play', 'calm']);

  // A file that cannot be played gives the game its music back too, and music the game stopped stays stopped.
  await controller.setSlot('theme-bgm', '/a/broken.mp3');
  written.length = 0;
  files.at(-1).listeners.error();
  assert.deepEqual(written, [['play', 'calm']]);
  await game.music.stop();
  await controller.setSlot('theme-bgm', '/a/theme.mp3');
  written.length = 0;
  await controller.setSlot('theme-bgm', null);
  assert.deepEqual(written, []);
});

/**
 * A 2D game on Wing's stage with the sound of a page and an engine stood in for: every file a slot plays (`files`),
 * every loop the engine makes (`loops`) and every call of its music (`written`). `screen(game, wing)` sets up each
 * screen; `restart()` ends the engine's loops and music, as the engine does, and sets the game up again.
 */
async function soundStage(t, boot, screen) {
  const previous = {
    window: globalThis.window,
    standalone: globalThis.__WING_STANDALONE_EGRET__,
    egret: globalThis.Egret,
    audio: globalThis.Audio
  };
  t.after(() => {
    globalThis.window = previous.window;
    globalThis.__WING_STANDALONE_EGRET__ = previous.standalone;
    globalThis.Egret = previous.egret;
    globalThis.Audio = previous.audio;
  });
  const files = [];
  globalThis.Audio = class {
    constructor(url) {
      Object.assign(this, { url, paused: true, volume: 1, playbackRate: 1, listeners: {} });
      files.push(this);
    }
    addEventListener(type, listener) {
      this.listeners[type] = listener;
    }
    play() {
      this.paused = false;
      return Promise.resolve();
    }
    pause() {
      this.paused = true;
    }
  };
  const loops = [];
  const written = [];
  let paused = false;
  let setup = null;
  const game = {
    keys: { down: () => false, pressed: () => false, released: () => false, axis: () => ({ x: 0, y: 0 }) },
    pointer: { x: 0, y: 0, down: false },
    sfx: {
      volume: 1,
      muted: false,
      play: () => {},
      loop(name, options) {
        if (name === 'nothing') throw new Error('"nothing" is not one of the effects');
        const loop = {
          name,
          options,
          stopped: false,
          stop(seconds) {
            loop.stopped = true;
            loop.fade = seconds;
          }
        };
        loops.push(loop);
        return loop;
      }
    },
    music: {
      play: async mood => written.push(['play', mood]),
      stop: seconds => written.push(['stop', seconds])
    },
    time: 0,
    sprite: () => ({ x: 0, y: 0, visible: true }),
    remove: () => {},
    // The scope of the whole game, which ends what it was given when the game is torn down.
    scope: {
      given: [],
      use(owned) {
        game.scope.given.push(owned);
        return owned;
      },
      dispose() {
        for (const owned of game.scope.given.splice(0)) owned.dispose();
      }
    },
    get paused() {
      return paused;
    },
    pause() {
      paused = true;
    },
    resume() {
      paused = false;
    },
    async restart() {
      for (const loop of loops) loop.stopped = true;
      written.push(['ended']);
      await setup(game);
    }
  };
  globalThis.window = {
    location: { search: '' },
    addEventListener: () => {},
    parent: { postMessage: () => {} },
    __WING_INLINE_BOOT__: { tuning: {}, tables: {}, layout: {}, ...boot }
  };
  globalThis.__WING_STANDALONE_EGRET__ = true;
  globalThis.Egret = {
    async play(options) {
      setup = options.setup;
      await setup(game);
      return game;
    }
  };
  let wing;
  const { wingPlay } = await import('../public/runtime/wing-sdk.mjs');
  await wingPlay({
    async setup(wrapped, context) {
      wing = context;
      await screen(wrapped, context);
    }
  });
  return { files, loops, written, game, wing, controller: globalThis.window.__wingController };
}

// Kitewake had to drop the slots of its motor, drift and airflow, three sounds it loops with `game.sfx.loop`: Wing
// replaced only the sounds a game plays with `game.sfx.play`, and a file in their slots was never heard.
test("a sound the game loops plays from its slot's file at the loop's volume and pitch, and stops with it", async t => {
  const handles = {};
  const { files, loops, game, wing, controller } = await soundStage(
    t,
    {
      slots: { 'sfx-motor': '/a/motor.ogg' },
      sounds: { 'sfx-motor': ['silk-motor'], 'sfx-glide': ['silk-airflow'] }
    },
    wrapped => {
      handles.motor = wrapped.sfx.loop('silk-motor', { volume: 0.5, pitch: 0.6, fadeIn: 0.25 });
      handles.wind = wrapped.sfx.loop('silk-airflow', { volume: 0.2, fadeIn: 0.18 });
    }
  );
  const { motor, wind } = handles;
  // The file loops in place of the engine's motor, at the game's volume and the effects' volume, at the game's pitch.
  const motorFile = files.find(file => file.url === '/a/motor.ogg');
  assert.ok(motorFile, 'the slot file plays');
  assert.equal(motorFile.loop, true);
  assert.equal(motorFile.paused, false);
  assert.equal(motorFile.volume, 0.65 * 0.5 * 0.9);
  assert.equal(motorFile.playbackRate, 0.6);
  assert.equal(motorFile.preservesPitch, false);
  // A sound no slot holds a file for loops in the engine as the game asked, and an unknown one still throws.
  assert.deepEqual(
    loops.map(loop => [loop.name, loop.options]),
    [['silk-airflow', { volume: 0.2, fadeIn: 0.18 }]]
  );
  assert.throws(() => game.sfx.loop('nothing'), /not one of the effects/);
  // The game changes it as it plays: an engine's pitch follows its speed.
  motor.pitch = 1.5;
  motor.volume = 1;
  assert.equal(motorFile.playbackRate, 1.5);
  assert.equal(motorFile.volume, 0.65 * 0.9);
  assert.deepEqual([motor.volume, motor.pitch, motor.stopped], [1, 1.5, false]);
  // The settings' effects volume reaches it.
  wing.settings.set({ sfx: 0.5 });
  assert.equal(motorFile.volume, 0.65 * 0.5);
  // It is held while the game or the stage is paused, and goes on with it.
  game.pause();
  assert.equal(motorFile.paused, true);
  game.resume();
  assert.equal(motorFile.paused, false);
  controller.setPaused(true);
  assert.equal(motorFile.paused, true);
  controller.setPaused(false);
  assert.equal(motorFile.paused, false);
  // A file put in a slot while its sound loops in the engine takes over at once, and emptied gives it back.
  await controller.setSlot('sfx-glide', '/a/wind.m4a');
  const windFile = files.find(file => file.url === '/a/wind.m4a');
  assert.equal(loops[0].stopped, true, "the engine's airflow stops");
  assert.equal(windFile.paused, false);
  assert.equal(windFile.volume, 0.65 * 0.2 * 0.5);
  await controller.setSlot('sfx-motor', null);
  assert.equal(motorFile.paused, true);
  assert.deepEqual(
    loops.slice(1).map(loop => [loop.name, loop.options]),
    [['silk-motor', { volume: 1, pitch: 1.5, pan: 0 }]]
  );
  // Stopped by the game, a loop is silent for good: a slot given a file later does not wake it.
  wind.stop(0.12);
  assert.equal(windFile.paused, true);
  assert.equal(wind.stopped, true);
  await controller.setSlot('sfx-glide', '/a/wind-2.m4a');
  assert.ok(!files.some(file => file.url === '/a/wind-2.m4a'));
  // A restart ends the loops, from files too, and the screen loops again as it is set up.
  await controller.setSlot('sfx-motor', '/a/motor.ogg');
  const second = files.filter(file => file.url === '/a/motor.ogg').at(-1);
  assert.equal(second.paused, false);
  await game.restart();
  assert.equal(second.paused, true);
  assert.equal(motor.stopped, true);
  assert.equal(files.filter(file => file.url === '/a/motor.ogg' && !file.paused).length, 1);
});

// Kitewake's theme, put in its `theme-bgm` slot, looped on every screen and over each course's own recorded tracks:
// Wing played a music slot from the start of the game to its end, whatever the game did with its music.
test('a music slot plays where the game plays its music, and stops where the game stops it', async t => {
  let screen = 'title';
  const { files, written, game, controller } = await soundStage(
    t,
    { slots: { 'theme-bgm': '/a/theme.mp3' }, gameMusic: true },
    wrapped => {
      if (screen === 'title') void wrapped.music.play('calm');
      // A race plays recorded tracks of its own after stopping the music.
      if (screen === 'race') wrapped.music.stop(0.18);
    }
  );
  const playing = () => files.filter(file => !file.paused).map(file => file.url);
  assert.deepEqual(playing(), ['/a/theme.mp3']);
  assert.ok(!written.some(([what]) => what === 'play'), 'the music the game writes stays silent');
  // A screen that plays the music again keeps the file going where it is.
  const theme = files.at(-1);
  await game.restart();
  assert.equal(files.at(-1), theme);
  assert.deepEqual(playing(), ['/a/theme.mp3']);
  // The game stops its music for a race: the file stops with it.
  screen = 'race';
  await game.restart();
  assert.deepEqual(playing(), []);
  // A screen set up without music has none, as the restart ended the music the game writes.
  screen = 'title';
  await game.restart();
  assert.deepEqual(playing(), ['/a/theme.mp3']);
  screen = 'garage';
  await game.restart();
  assert.deepEqual(playing(), []);
  // Emptied there, the slot gives back no music the game did not ask for; filled there, it waits for the game's music.
  written.length = 0;
  await controller.setSlot('theme-bgm', null);
  await controller.setSlot('theme-bgm', '/a/other.mp3');
  assert.deepEqual(playing(), []);
  assert.deepEqual(written, []);
  screen = 'title';
  await game.restart();
  assert.deepEqual(playing(), ['/a/other.mp3']);
  // Held while the game is paused, as the engine holds its own music.
  game.pause();
  assert.deepEqual(playing(), []);
  game.resume();
  assert.deepEqual(playing(), ['/a/other.mp3']);
  // A page without `Audio`, as a mini-game is, plays no file: the game keeps its own music.
  await game.music.stop();
  globalThis.Audio = undefined;
  written.length = 0;
  await game.restart();
  assert.deepEqual(written, [['ended'], ['play', 'calm']]);
});

// A line a character said went on under the next screen, and after the game had ended: Wing set the game up again and
// left alone the line it was playing.
test('a line a character says ends with its screen and with the game, and the next screen says its own', async t => {
  let line = null;
  const { files, game, wing } = await soundStage(
    t,
    { slots: { 'voice-mei-pong': '/a/pong.mp3', 'voice-chen-win': '/a/win.mp3' } },
    (wrapped, context) => {
      if (line) context.say(line);
    }
  );
  const said = url => files.filter(file => file.url === url);
  assert.equal(wing.say('voice-mei-pong'), true);
  const [pong] = said('/a/pong.mp3');
  assert.equal(pong.paused, false);
  // The screen changes: the line said on it ends, and the line the next screen says as it is set up plays.
  line = 'voice-chen-win';
  await game.restart();
  assert.equal(pong.paused, true);
  const [win] = said('/a/win.mp3');
  assert.equal(win.paused, false);
  // A screen that says nothing ends the line of the one before too.
  line = null;
  await game.restart();
  assert.equal(win.paused, true);
  // Said again, a line plays; the game torn down ends it.
  assert.equal(wing.say('voice-mei-pong'), true);
  const again = said('/a/pong.mp3').at(-1);
  assert.notEqual(again, pong);
  assert.equal(again.paused, false);
  game.scope.dispose();
  assert.equal(again.paused, true);
});

// A game that writes no music of its own, such as one whose music a guided creation chose, hears its slot throughout.
test('a music slot of a game that writes no music plays from the start through every screen', async t => {
  const { files, game } = await soundStage(t, { slots: { 'theme-bgm': '/a/theme.wav' }, gameMusic: false }, () => {});
  assert.deepEqual(
    files.map(file => [file.url, file.paused]),
    [['/a/theme.wav', false]]
  );
  await game.restart();
  assert.deepEqual(
    files.map(file => [file.url, file.paused]),
    [['/a/theme.wav', false]]
  );
});

test('the declared kind wins over a legacy sound ID on startup, replacement and clear', async t => {
  const dir = project(t, [
    { id: 'sfx-coin-bgm', kind: 'audio_sfx', url: assets + 'chime.wav' },
    { id: 'sfx-old', kind: 'audio_bgm', url: assets + 'chime.wav' }
  ]);
  const boot = projectBoot(dir, 'snow-shrine-3d');
  const html = await exportPlayableHtml({
    projectDir: dir,
    vendorDir: path.join(wing, 'vendor'),
    sdkPath: path.join(wing, 'public/runtime/wing-sdk.mjs')
  });
  const inline = JSON.parse(/window\.__WING_INLINE_BOOT__ = (.*);\n/.exec(html)[1]);
  assert.deepEqual(boot.audioKinds, { 'sfx-coin-bgm': 'audio_sfx', 'sfx-old': 'audio_bgm' });
  assert.deepEqual(inline.audioKinds, boot.audioKinds);
  const { files, controller, game } = await soundStage(t, { ...boot, gameMusic: false }, () => {});
  assert.equal(files.length, 1);
  assert.equal(files[0].loop, true);
  game.sfx.play('old');
  assert.equal(files.length, 1, 'music must not replace an effect of the same legacy name');
  await controller.setSlot('sfx-old', '/a/new.wav');
  assert.equal(files[0].paused, true);
  assert.equal(files[1].url, '/a/new.wav');
  assert.equal(files[1].loop, true);
  await controller.setSlot('sfx-old', null);
  assert.equal(files[1].paused, true);
  assert.equal(files.length, 2, 'the effect ending in -bgm stays silent');
});

test('the stage leaves template recordings and game-controlled overrides to the scene player', async t => {
  const { FEATURED_TEMPLATE_IDS } = await import('../server/workspace-manager.mjs');
  const owned = {
    'echoes-beneath-ice': ['theme-bgm', 'duel-bgm', 'fall-bgm', 'return-bgm', 'flood-bgm'],
    'fogharbor-lamplighter': ['theme-bgm'],
    'lantern-bay-market': ['theme-bgm']
  };
  for (const id of FEATURED_TEMPLATE_IDS) {
    await t.test(id, async t => {
      const boot = projectBoot(path.join(wing, 'games', id), id);
      // Exercise every recorded stem, even in a copy predating playback metadata.
      const slots = {};
      for (const [name, kind] of Object.entries(boot.audioKinds)) {
        if (kind === 'audio_bgm' && (!name.endsWith('-bgm') || owned[id]?.includes(name))) {
          slots[name] = '/a/' + name + '.wav';
        }
      }
      const stage = await soundStage(t, { ...boot, slots }, game => {
        if (boot.gameMusic) return game.music.play('calm');
      });
      assert.deepEqual(stage.files, [], 'neither startup nor the game score may loop a scene track');
      for (const [name, url] of Object.entries(slots)) {
        assert.equal(stage.wing.asset(name), url);
        await stage.controller.setSlot(name, '/a/edited.wav');
        assert.equal(stage.wing.asset(name), '/a/edited.wav');
        await stage.controller.setSlot(name, null);
      }
      assert.deepEqual(stage.files, [], 'editing a scene recording must not start a second player');
      await stage.controller.setSlot('music-new-bgm', '/a/global.wav');
      if (owned[id]) {
        assert.equal(stage.wing.asset('theme-bgm'), '/a/global.wav');
        assert.equal(stage.files.length, 0, 'the game plays the override itself');
      } else {
        assert.deepEqual(
          stage.files.map(file => file.url),
          ['/a/global.wav']
        );
        if (boot.audioKinds['theme-bgm']) assert.equal(stage.wing.asset('theme-bgm'), '/a/global.wav');
      }
      await stage.controller.setSlot('music-new-bgm', null);
      assert.ok(stage.files.every(file => file.paused));
    });
  }
});

test('numbered sheets loop at their own rate and only four-state characters respond to actions', async t => {
  let actor;
  const { controller, game, wing } = await soundStage(t, { slots: {} }, (_, context) => {
    actor = context.slot2d('hero', {});
  });
  const sprites = [];
  game.image = async () => {
    const sprite = {};
    sprites.push(sprite);
    return sprite;
  };
  const show = async (count, fps, type) => {
    sprites.length = 0;
    const frames = Array.from({ length: count }, (_, i) => '/a/frame' + i + '.png');
    const data = Buffer.from(JSON.stringify({ type, fps, frames })).toString('base64');
    await controller.setSlot('hero', 'data:application/json;base64,' + data + '#sprite.sheet.json');
    assert.equal(sprites.length, count);
  };
  const visible = index => {
    assert.deepEqual(
      sprites.map(sprite => sprite.visible),
      sprites.map((_, i) => i === index)
    );
  };
  for (const [count, fps] of [
    [2, 4],
    [3, 5],
    [4, 8],
    [5, 10],
    [16, 20]
  ]) {
    await show(count, fps);
    wing.act(actor, 'attack');
    for (let frame = 0; frame < count; frame++) {
      controller.runtime.stepOne(0.5 / fps);
      visible(frame);
      controller.runtime.stepOne(0.5 / fps);
      visible((frame + 1) % count);
    }
  }
  await show(4, 9, 'wing-anim-4state');
  wing.act(actor, 'attack');
  controller.runtime.stepOne(1 / 60);
  visible(3);
});

// A stage tells a game that writes its music, whose music slot follows that music, from one that writes none.
test('a stage and an exported page know whether the game writes music of its own', async t => {
  assert.equal(playsMusic("void game.music.play('calm');"), true);
  assert.equal(playsMusic("g.music?.play({ mood: 'tense' });"), true);
  assert.equal(playsMusic("// game.music.play('calm')\nmusic(game, 'front');"), false);
  assert.equal(playsMusic("game.sfx.play('coin'); game.music.stop();"), false);
  const dir = project(t, declared);
  assert.equal(projectBoot(dir, 'snow-shrine-3d').gameMusic, true);
  const exported = html => JSON.parse(/window\.__WING_INLINE_BOOT__ = (.*);\n/.exec(html)[1]);
  const page = () =>
    exportPlayableHtml({
      projectDir: dir,
      vendorDir: path.join(wing, 'vendor'),
      sdkPath: path.join(wing, 'public/runtime/wing-sdk.mjs')
    });
  assert.equal(exported(await page()).gameMusic, true);
  const code = path.join(dir, 'game.mjs');
  fs.writeFileSync(code, fs.readFileSync(code, 'utf8').replaceAll('game.music.play(', 'void ('));
  assert.equal(projectBoot(dir, 'snow-shrine-3d').gameMusic, false);
  assert.equal(exported(await page()).gameMusic, false);
});

/** The code of an official template's modules, one text. */
function templateCode(id, change = (_file, text) => text) {
  const src = path.join(wing, 'games', id, 'src');
  return fs
    .readdirSync(src, { recursive: true })
    .filter(file => file.endsWith('.ts'))
    .map(file => change(file.replaceAll('\\', '/'), fs.readFileSync(path.join(src, file), 'utf8')))
    .join('\n');
}

// Lamplit Verse played its sounds as `'sfx-' + name`, and Wing dropped the slots of 19 of its 20 sounds; the template
// spelled each sound's name out to keep them.
test('a sound slot is kept for a name the code builds, and dropped when nothing names it', () => {
  const slots = [
    { id: 'sfx-open', kind: 'audio_sfx', sounds: ['sfx-open'] },
    { id: 'sfx-step', kind: 'audio_sfx', sounds: ['sfx-step'] },
    { id: 'sfx-ink', kind: 'audio_sfx', sounds: ['silk-ink'] },
    { id: 'sfx-stone', kind: 'audio_sfx', sounds: ['hit-stone'] },
    { id: 'sfx-gone', kind: 'audio_sfx', sounds: ['sfx-gone'] },
    { id: 'sfx-quiet', kind: 'audio_sfx', sounds: ['quiet-ink'] }
  ];
  const code = [
    'const effects = { open: tone(980), step: tone(295) };',
    "for (const [name, recipe] of Object.entries(effects)) game.sfx.define('sfx-' + name, recipe);",
    "game.sfx.play('silk-' + item.art);",
    'skid = game.sfx.loop(`hit-${surface}`);',
    "const surfaces = ['stone', 'wood'];",
    "// game.sfx.play('sfx-gone') is no sound the game plays"
  ].join('\n');
  const tables = { items: { rows: [{ id: 'pot', art: 'ink' }] } };
  assert.deepEqual(
    reconcileSlots(slots, code, '2d', tables).map(slot => slot.id),
    ['sfx-open', 'sfx-step', 'sfx-ink', 'sfx-stone']
  );
  // Without the tables, the name a row held is no longer named.
  assert.deepEqual(
    reconcileSlots(slots, code, '2d').map(slot => slot.id),
    ['sfx-open', 'sfx-step', 'sfx-stone']
  );

  // Lamplit Verse as it was written, its recipes keyed by bare names and defined as `'sfx-' + name`, keeps every slot.
  const dir = path.join(wing, 'games', 'lamplit-verse');
  const lamplit = readJsonFile(path.join(dir, 'slots.json')).slots;
  const written = templateCode('lamplit-verse', (file, text) =>
    file === 'sound.ts'
      ? text
          .replace(/'sfx-(\w+)':/g, '$1:')
          .replace('game.sfx.define(name, recipe)', "game.sfx.define('sfx-' + name, recipe)")
      : text
  );
  assert.match(written, /game\.sfx\.define\('sfx-' \+ name, recipe\)/);
  assert.doesNotMatch(written, /'sfx-open'/);
  const tablesOf = readJsonFile(path.join(dir, 'tables.json'));
  const kept = new Set(reconcileSlots(lamplit, written, '2d', tablesOf).map(slot => slot.id));
  assert.deepEqual(
    lamplit.filter(slot => !kept.has(slot.id)).map(slot => slot.id),
    []
  );
});

// An M4A sound put in a slot from the art panel was saved as a PNG picture, and never played.
test('a sound put in a slot keeps its kind: MP3, WAV, OGG and M4A', () => {
  assert.equal(uploadExtension('audio/mpeg', 'theme.mp3'), 'mp3');
  assert.equal(uploadExtension('audio/wav', 'hit.wav'), 'wav');
  assert.equal(uploadExtension('audio/ogg', 'wind.ogg'), 'ogg');
  assert.equal(uploadExtension('audio/mp4', 'theme.m4a'), 'm4a');
  assert.equal(uploadExtension('audio/x-m4a', 'theme.m4a'), 'm4a');
  // A file the system gives no type is read by its name.
  assert.equal(uploadExtension('application/octet-stream', 'wind.ogg'), 'ogg');
  assert.equal(uploadExtension('', 'theme.M4A'), 'm4a');
  assert.equal(uploadExtension('', 'boat.glb'), 'glb');
  assert.equal(uploadExtension('image/jpeg', 'cover.jpg'), 'jpg');
  assert.equal(uploadExtension('image/png', 'hero.png'), 'png');
});

test("a stage boots with each slot's model or file and the sounds its audio slots replace", t => {
  const boot = projectBoot(project(t, declared), 'snow-shrine-3d');
  assert.deepEqual(boot.slots, {
    'lantern-bearer-3d': assets + 'lantern.glb',
    'sfx-powerup': assets + 'chime.wav',
    'sfx-coin': assets + 'chime.wav'
  });
  assert.deepEqual(boot.sounds, { 'sfx-powerup': ['powerup', 'jump'] });
  // Its code builds no names of a kind, so no slot gives its file to another.
  assert.deepEqual(boot.kinds, []);
});

test('an exported page carries a slot model and sound under their own types', async t => {
  const html = await exportPlayableHtml({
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
  // Its code builds no names of a kind, so no slot gives its file to another.
  assert.deepEqual(boot.kinds, []);
});

test('a template slot change lands in one copy, and a model and a sound reach the running game', {
  skip: !process.env.WING_TEST_BROWSER_EXE && 'Set WING_TEST_BROWSER_EXE to run the built workbench in Chromium'
}, async t => {
  const { chromium } = await import('playwright-core');
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-slots-browser-'));
  const home = path.join(tmpRoot, 'home');
  let app;
  let browser;
  t.after(async () => {
    try {
      await browser?.close();
    } finally {
      try {
        await app?.close();
      } finally {
        fs.rmSync(tmpRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
      }
    }
  });
  // An official template, and two games of the creator's own beside it.
  const gamesRoot = path.join(tmpRoot, 'games');
  fs.cpSync(path.join(wing, 'games', 'five-lanterns'), path.join(gamesRoot, 'five-lanterns'), { recursive: true });
  for (const id of ['snow-shrine-3d', 'catch-the-moon']) {
    fs.cpSync(path.join(fixtureGames, id), path.join(gamesRoot, id), { recursive: true });
  }
  const templateSlots = fs.readFileSync(path.join(gamesRoot, 'five-lanterns', 'slots.json'), 'utf8');
  app = await startWorkbenchServer({ gamesRoot, home, slotFixtures: true });
  assert.notEqual(app.pid, process.pid);
  browser = await chromium.launch({ executablePath: process.env.WING_TEST_BROWSER_EXE, headless: true });
  const page = await browser.newPage();
  const input = await watchWorkbench(t, page, app);
  // Start on the protected template. Otherwise Wing boots the most recently
  // updated 3D fixture just as the test switches to the 2D game.
  const opened = await page.request.post(app.url + '/api/workspace/opened', { data: { projectId: 'five-lanterns' } });
  assert.equal(opened.status(), 200);
  await page.goto(app.url);
  await page.evaluate(() => {
    window.__slotApplied = [];
    window.addEventListener('message', event => {
      if (
        event.source === document.querySelector('[data-testid="main-stage-iframe"]')?.contentWindow &&
        event.data?.source === 'egret-wing-stage' &&
        event.data.type === 'slot-applied'
      ) {
        window.__slotApplied.push({ ...event.data, appliedAt: performance.timeOrigin + performance.now() });
      }
    });
  });
  const select = page.getByTestId('project-select');
  const stage = page.frameLocator('[data-testid="main-stage-iframe"]');
  // instrumentGame publishes rawGame before the template has awaited its art.
  // Let the real stage finish setup and run its first update before clicking.
  const stageRuns = async projectId => {
    for (let i = 0; i < 600; i++) {
      const running = await stage
        .locator('body')
        .evaluate(
          (_, id) =>
            new URLSearchParams(location.search).get('project') === id &&
            Boolean(window.__wingController?.runtime.rawGame) &&
            window.__wingController.runtime.frameCount > 0,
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
  /** The file a project's slot holds, once it is another than `before`. */
  const slotChanged = async (dir, slotId, before) => {
    for (let i = 0; i < 600; i++) {
      let url;
      try {
        url = JSON.parse(fs.readFileSync(path.join(dir, 'slots.json'), 'utf8')).slots.find(s => s.id === slotId)?.url;
      } catch {}
      if (url && url !== before) return url;
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    throw new Error(`the slot ${slotId} of ${dir} never changed`);
  };
  const copies = () => fs.readdirSync(path.join(tmpRoot, 'home', 'projects'));

  async function generateSelectSound(projectId) {
    // Use the visible filter like a creator. A template switch resets it, and
    // distant cards need not have mounted their controls before they are wanted.
    const started = performance.now();
    await filterWorkbenchSlot(page, 'sfx-select', 90_000);
    const filtered = performance.now() - started;
    t.diagnostic('Select sound filter took ' + Math.round(filtered) + ' ms.');
    assert.ok(filtered < 90_000, 'filter used the entire sound generation budget');
    const testId = 'btn-gen-sfx-select';
    const { response, elapsed } = await input.click(page.getByTestId(testId), {
      label: projectId === 'five-lanterns' ? 'Select sound (template)' : 'Select sound (copy)',
      testId,
      endpoint: '/api/projects/' + encodeURIComponent(projectId) + '/slots/sfx-select/generate',
      timeout: 90_000 - filtered
    });
    const data = await response.json();
    assert.match(data.url, /\.wav$/);
    return { data, elapsed };
  }

  const stageSound = () => stage.locator('body').evaluate(() => window.__wingController.wing.slots['sfx-select']);

  await stageRuns('five-lanterns');
  assert.equal(await select.inputValue(), 'five-lanterns');
  await page.getByTestId('dock-tab-assets').click();
  const { data: generated, elapsed: firstElapsed } = await generateSelectSound('five-lanterns');
  assert.equal(generated.autoForked, true);

  // The protected template is left as it was; the workbench moves to the one copy that holds the change.
  await page.waitForFunction(() => document.querySelector('[data-testid="project-select"]').value !== 'five-lanterns');
  const copy = await select.inputValue();
  assert.equal(copy, generated.projectId);
  t.diagnostic('Template switched to copy after ' + firstElapsed() + ' ms.');
  const copyDir = path.join(tmpRoot, 'home', 'projects', copy);
  await stageRuns(copy);
  assert.equal(await stageSound(), generated.stageUrl ?? generated.url);
  t.diagnostic('Copy running with the generated sound after ' + firstElapsed() + ' ms.');
  const firstSound = await slotChanged(copyDir, 'sfx-select');
  assert.equal(firstSound, generated.url);
  assert.match(firstSound, new RegExp(`^/games-live/${copy}/assets/sfx-select-studio-\\d+\\.wav$`));
  assert.equal(fs.readFileSync(path.join(gamesRoot, 'five-lanterns', 'slots.json'), 'utf8'), templateSlots);
  assert.deepEqual(copies(), [copy]);

  // A second change goes to the same copy.
  const { data: changed, elapsed: copyElapsed } = await generateSelectSound(copy);
  assert.equal(changed.projectId, copy);
  assert.equal(changed.autoForked, false);
  const secondSound = await slotChanged(copyDir, 'sfx-select', firstSound);
  assert.equal(secondSound, changed.url);
  const applied = await page.waitForFunction(
    url => window.__slotApplied.find(message => message.slotId === 'sfx-select' && message.url === url)?.appliedAt,
    changed.stageUrl ?? secondSound,
    { timeout: 60_000 }
  );
  assert.equal(await stageSound(), changed.stageUrl ?? secondSound);
  assert.equal(
    await page.evaluate(
      url => window.__slotApplied.filter(message => message.slotId === 'sfx-select' && message.url === url).length,
      changed.stageUrl ?? secondSound
    ),
    1
  );
  t.diagnostic('Copy applied the new sound after ' + copyElapsed(await applied.jsonValue()) + ' ms.');
  assert.equal(await select.inputValue(), copy);
  assert.deepEqual(copies(), [copy]);

  // A game of the creator's own takes the change itself, and the stage swaps in each new model.
  await select.selectOption('snow-shrine-3d');
  await stageRuns('snow-shrine-3d');
  await page.getByTestId('dock-tab-assets').click();
  await app.enableModelFixture();
  async function replaceModel() {
    await page.getByTestId('btn-gen-lantern-bearer-3d').click();
    const dialog = page.getByRole('dialog', { name: /Agent 建模/ });
    await dialog.getByRole('button', { name: '生成预览' }).click();
    await dialog.getByRole('button', { name: '应用此模型' }).click();
    await dialog.waitFor({ state: 'detached' });
  }
  await replaceModel();
  const firstModel = await modelOnStage('snow-shrine-3d');
  const warnings = () => stage.locator('body').evaluate(() => window.__wingController.runtime.warnings);
  assert.deepEqual(
    (await warnings()).filter(w => w.includes('资产槽')),
    []
  );
  await page.evaluate(() => (window.__slotApplied.length = 0));
  await replaceModel();
  const secondModel = await modelOnStage('snow-shrine-3d');
  assert.notEqual(secondModel, firstModel);
  assert.equal(app.modelCalls, 2);
  assert.equal(await select.inputValue(), 'snow-shrine-3d');
  assert.deepEqual(copies(), [copy]);
  const saved = JSON.parse(fs.readFileSync(path.join(gamesRoot, 'snow-shrine-3d', 'slots.json'), 'utf8'));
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

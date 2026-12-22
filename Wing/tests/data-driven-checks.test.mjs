// SPDX-License-Identifier: Apache-2.0
// Wing's checks read a game written as its template standard asks: its content and names in its tables, read with
// `wing.table`, rather than in its code. A name given in a variable counts when a row of the tables holds it or when
// Wing sees the game use it while it plays; the balance tests tell the whole game from slices of it; and a self-play is
// watched after its end, while the game shows its results.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { readiness, readinessLine, readinessPrompt, readinessWanted } from '../server/commercial-readiness.mjs';
import { slotProblems, stageReport } from '../server/game-studio.mjs';
import { balanceAdvice, balanceLine } from '../server/game-tests.mjs';
import { createWingServer } from '../server/index.mjs';
import { reconcileSlots } from '../server/play-preview.mjs';
import {
  AFTER_END_MS,
  checkSystems,
  describePlaytest,
  mergeNames,
  nestedState,
  playtestGame,
  resultsPhase
} from '../server/playtest.mjs';

const skip = !process.env.WING_TEST_BROWSER_EXE && 'Set WING_TEST_BROWSER_EXE to play the stage in Chromium';

function tempDir(t, name) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `wing-${name}-`));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function game(t, files) {
  const dir = tempDir(t, 'data-driven');
  for (const [file, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), typeof text === 'string' ? text : JSON.stringify(text));
  }
  return dir;
}

const item = (result, id) => result.items.find(entry => entry.id === id);

/** A firecracker game's moments, each sent by the name its row of the tables holds. */
const MOMENTS = {
  moments: {
    rows: [
      { id: 'start', event: 'level_start' },
      { id: 'win', event: 'level_win' },
      { id: 'lose', event: 'level_lose' },
      { id: 'buy', event: 'purchase' }
    ]
  }
};
const TRACKING = [
  "import { wingPlay } from '@egret/wing/runtime';",
  "const moments = wing.table('moments', []);",
  'export function note(id: string, fields: object) {',
  '  const event = moments.find(row => row.id === id)!.event;',
  '  wing.commercial.track(event, fields);',
  '}',
  ''
].join('\n');

test('moments a game sends by names from its tables count once a playtest sees them sent', t => {
  const dir = game(t, { 'src/analytics.ts': TRACKING, 'tables.json': MOMENTS });
  // Before Wing has played it, the call given its name in a variable waits: the agent is not asked to rewrite it.
  const before = readiness(dir, {});
  const waiting = item(before, 'data');
  assert.equal(waiting.ok, false);
  assert.equal(waiting.pending, true);
  assert.match(waiting.saw, /1 call of `wing\.commercial\.track` gives the name in a variable/);
  assert.match(waiting.saw, /counted once Wing has played the game/);
  assert.ok(!readinessWanted(before).some(entry => entry.id === 'data'));
  assert.match(readinessLine(before), /上线数据（记下关键时刻）（待试玩）/);

  // Seen sent while Wing played it and while it played itself, by the stage's report as a playtest keeps it.
  const names = {
    moments: { level_start: 2, level_win: 1, level_lose: 1 },
    sounds: [],
    voices: [],
    scenes: [],
    fronts: []
  };
  const played = readiness(dir, { shell: stageReport({ shell: { missingText: [] }, names }) });
  const seen = item(played, 'data');
  assert.equal(seen.ok, true);
  assert.equal(seen.pending, undefined);
  assert.match(seen.saw, /3 moments sent while Wing played the game \(level_start, level_win, level_lose\)/);

  // Played, and none of them sent: the agent hears exactly that.
  const silent = item(readiness(dir, { names: { moments: {} } }), 'data');
  assert.equal(silent.ok, false);
  assert.equal(silent.pending, undefined);
  assert.match(silent.saw, /no moment sent while Wing played the game/);
  assert.match(
    readinessPrompt([silent]),
    /1 call of `wing\.commercial\.track` gives the moment's name in a variable, and while Wing played the game and the game played itself, it saw none of them sent/
  );
  // One of them sent is named as all it saw.
  assert.match(
    item(readiness(dir, { names: { moments: { level_start: 1 } } }), 'data').fix,
    /it saw only level_start sent/
  );

  // Names in quotes a condition chooses between are names in quotes; a template built from a variable is not.
  const chosen = game(t, {
    'src/main.ts': [
      "wing.commercial.track('level_start', {});",
      "wing.commercial.track(won ? 'level_win' : 'level_lose', {});",
      'wing.commercial.track(`stage_${n}`, {});'
    ].join('\n')
  });
  const quoted = item(readiness(chosen, {}), 'data');
  assert.equal(quoted.ok, true);
  assert.match(
    quoted.saw,
    /^3 moments named in quotes in wing\.commercial\.track \(level_start, level_win, level_lose\); 1 call/
  );
});

test('sounds, a front and a tutorial named from a variable count by the tables or by what the stage held', t => {
  const dir = game(t, {
    'src/main.ts': [
      "game.sfx.define('splash', { wave: 'sine', from: 440, seconds: 0.1 });",
      "for (const fish of wing.table('fish', [])) game.sfx.play(fish.sound);",
      'game.sfx.play(row.cue);',
      'const front = { resume: () => {} };',
      "wing.scenes.register('title', { pause: false, front });",
      'wing.scenes.register(SCREENS.tutorial, { setup() {} });'
    ].join('\n'),
    'tables.json': {
      fish: {
        rows: [
          { id: 'carp', sound: 'reel', bubbles: 'splash' },
          { id: 'eel', sound: 'zap', note: 'rescue' },
          { id: 'koi', hitSound: 'chime', rescue: 'ignored' }
        ]
      },
      cues: { rows: [{ id: 'catch', cue: 'gong' }] }
    }
  });
  const unplayed = readiness(dir, {});
  // A sound column names a sound, as does a sound the game defines anywhere; a column that only ends in `cue` does not.
  assert.match(item(unplayed, 'sounds').saw, /^5 distinct sounds played, 0 sound slots/);
  assert.equal(item(unplayed, 'sounds').ok, true);
  // A front given in a variable, and a tutorial registered by a name from one, wait for the stage to show them.
  assert.equal(item(unplayed, 'front').ok, false);
  assert.equal(item(unplayed, 'onboarding').ok, false);
  const names = {
    moments: {},
    sounds: ['reel', 'coin'],
    voices: [],
    scenes: ['title', 'tutorial-1'],
    fronts: ['title']
  };
  const played = readiness(dir, { names });
  assert.equal(item(played, 'front').ok, true);
  assert.match(item(played, 'front').saw, /a screen is registered as the front \(title\)/);
  assert.equal(item(played, 'onboarding').ok, true);
  assert.equal(item(played, 'onboarding').saw, 'registers a tutorial screen');
  assert.match(item(played, 'sounds').saw, /^6 distinct sounds played \(2 heard while Wing played it\)/);
});

test('the balance report tells the whole game from slices of it, and advises two policies', t => {
  const whole = [
    { policy: 'strong', runs: 12, wins: 0.92 },
    { policy: 'casual', runs: 12, wins: 0.42 }
  ];
  const slices = [{ stages: 2, runs: 12, wins: 12, seats: 6 }];
  // Two policies of the whole game, first, then the slice, in the creator's words: nothing to advise.
  assert.equal(
    balanceLine({ balance: whole, slices }),
    '- **数值平衡**：整局认真打了 12 局，赢 92%；整局随便打了 12 局，赢 42%；其中一段打了 12 局，赢 12 局'
  );
  assert.equal(balanceAdvice({ balance: whole, slices }), '');
  // Only slices: the agent is advised, and the creator, who writes no tests, is not. They are enough while the game is
  // built in part, and not for a whole one.
  assert.equal(balanceLine({ slices }), '- **数值平衡**：其中一段打了 12 局，赢 12 局');
  const dir = game(t, { 'src/main.ts': 'export {};' });
  const tests = { files: ['x'], passed: 1, failed: [], slices };
  const sliced = item(readiness(dir, { tests, complete: false }), 'balance');
  assert.equal(sliced.ok, true);
  assert.match(sliced.saw, /^0 balance measurements of the whole game, 1 of slices; advice: only slices of the game/);
  assert.equal(item(readiness(dir, { tests }), 'balance').ok, false);
  // That a lazy way to play was tried says nothing of the balance: every step asks for it.
  const lazy = { policy: 'lazy', step: '涨潮会赶人', runs: 12, wins: 0 };
  const tried = item(readiness(dir, { tests: { ...tests, slices: [lazy] }, complete: false }), 'balance');
  assert.equal(tried.ok, false);
  assert.match(tried.saw, /^0 balance measurements of the whole game, 0 of slices, 1 of a lazy way to play/);
  assert.equal(balanceLine({ slices: [lazy] }), '- **数值平衡**：「涨潮会赶人」的偷懒玩法打了 12 局，一局没赢');
  // One policy of the whole game.
  const one = item(readiness(dir, { tests: { files: ['x'], passed: 1, failed: [], balance: [whole[0]] } }), 'balance');
  assert.match(
    one.saw,
    /\(policies: strong\), 0 of slices; advice: the whole game was played with one policy only \(strong\)/
  );
  const two = item(readiness(dir, { tests: { files: ['x'], passed: 1, failed: [], balance: whole } }), 'balance');
  assert.doesNotMatch(two.saw, /advice/);
  // None at all: the agent is asked for a whole-game test with a strong and a casual policy.
  const none = item(readiness(dir, { tests: { files: ['x'], passed: 1, failed: [] } }), 'balance');
  assert.equal(none.ok, false);
  assert.match(none.fix, /two policies of the game's own AI, a strong one and a casual one/);
  assert.match(none.fix, /prints `slice` in place of `balance`/);
  // A toy has nothing to win, and luck decides most of a game of cards.
  assert.match(none.fix, /over a thousand runs or more where luck decides much of it/);
  assert.match(none.fix, /In a game without a loss it scores more or meets new things sooner.*add no loss/);
});

test('a voice or a picture whose name a row of the tables holds keeps its slot and is not asked to be written out', t => {
  const lines = { lines: { rows: [{ id: 'greet', voice: 'voice-mei-greet', zh: '你好', en: 'Hello' }] } };
  const voices = [
    { id: 'voice-mei-greet', kind: 'audio_voice', line: '你好' },
    { id: 'voice-mei-bye', kind: 'audio_voice', line: '再见' }
  ];
  const saying = "for (const line of wing.table('lines', [])) wing.say(line.voice);";
  assert.deepEqual(
    reconcileSlots(voices, saying, '2d', lines).map(slot => slot.id),
    ['voice-mei-greet']
  );
  assert.deepEqual(reconcileSlots(voices, saying, '2d'), []);

  // The agent was told to write the name in the call; with the name in a row it is told nothing.
  const files = tables => ({
    'src/talk.ts': [saying, 'wing.slot2d(foe.art, { x: 1 });'].join('\n'),
    'wing.game.json': {
      slots: [
        { id: 'voice-mei-greet', kind: 'audio_voice', label: '问候', line: '你好', prompt: '少女' },
        { id: 'foe-crab', kind: 'sprite2d', label: '螃蟹', prompt: '红色螃蟹' }
      ]
    },
    'tables.json': tables
  });
  assert.deepEqual(slotProblems(game(t, files({ ...lines, foes: { rows: [{ id: 'crab', art: 'foe-crab' }] } }))), []);
  const unnamed = slotProblems(game(t, files({}))).join('\n');
  assert.match(unnamed, /says a line whose slot's name is in a variable/);
  assert.match(unnamed, /takes its slot's name from a variable/);
});

test("a system's check finds a value the game reports inside a part of its state", () => {
  assert.deepEqual(nestedState({ day: 3, resources: { gold: 5, wood: { stock: 2 } }, list: [1] }), {
    'resources.gold': 5,
    'resources.wood.stock': 2
  });
  const autoplay = {
    series: { day: { first: 1, last: 3, min: 1, max: 3, changes: 2 } },
    nested: {
      'resources.gold': { first: 5, last: 9, min: 5, max: 9, changes: 3 },
      'allies.mei.trust': { first: 1, last: 1, min: 1, max: 1, changes: 0 },
      'foes.crab.trust': { first: 2, last: 0, min: 0, max: 2, changes: 1 }
    }
  };
  const systems = [
    { name: '经营', check: { key: 'gold', expect: 'increases' } },
    { name: '仓库', check: { key: 'resources.gold', expect: 'increases' } },
    { name: '好感', check: { key: 'trust', expect: 'changes' } },
    { name: '日程', check: { key: 'day', expect: 'increases' } }
  ];
  assert.deepEqual(
    checkSystems(systems, autoplay).map(system => [system.name, system.ok, system.saw]),
    [
      ['经营', true, 'resources.gold 5 → 9'],
      ['仓库', true, 'resources.gold 5 → 9'],
      // Two paths end in it: which is meant cannot be told.
      ['好感', false, 'trust was not reported'],
      ['日程', true, 'day 1 → 3']
    ]
  );
});

test('the names two pages of a game used are read together, and a results screen is told by its phase', () => {
  assert.equal(mergeNames(null, undefined), null);
  assert.deepEqual(
    mergeNames(
      { moments: { level_start: 1 }, sounds: ['coin'], voices: [], scenes: ['title'], fronts: ['title'] },
      {
        moments: { level_start: 2, level_win: 1 },
        sounds: ['coin', 'pop'],
        voices: ['voice-a'],
        scenes: ['title', 'run']
      }
    ),
    {
      moments: { level_start: 3, level_win: 1 },
      sounds: ['coin', 'pop'],
      voices: ['voice-a'],
      scenes: ['title', 'run'],
      fronts: ['title']
    }
  );
  assert.equal(resultsPhase({ outcome: 'won', phase: 'results' }), true);
  assert.equal(resultsPhase({ outcome: 'won', phase: 'Results' }), true);
  assert.equal(resultsPhase({ outcome: 'won', scene: 'results' }), false);
  assert.equal(resultsPhase(undefined), false);
});

/**
 * A run that wins at once and opens its results, where the self-play buys a lasting upgrade a while after the outcome,
 * by the page's clock: later than Wing watches an end, so it is seen as the game reports its results. Its moments,
 * sounds and line are named by its tables.
 */
const ROGUELITE = `import { wingPlay } from '/runtime/wing-sdk.mjs';
let clock = 0;
let endedAt = null;
let ranks = 0;
let phase = 'run';
await wingPlay({
  width: 960,
  height: 540,
  async setup(game, wing) {
    const moments = wing.table('moments', []);
    wing.commercial.track(moments.find(row => row.id === 'start').event, { level: 1 });
    for (const row of wing.table('sounds', [])) game.sfx.play(row.sound);
    wing.say(wing.table('lines', [])[0].voice);
    game.text('潮汐', { x: 480, y: 270 });
  },
  update(seconds, game, wing) {
    clock += seconds;
    const moments = wing.table('moments', []);
    const event = id => moments.find(row => row.id === id).event;
    if (wing.autoplay && endedAt === null && clock > 1) {
      endedAt = performance.now();
      phase = 'results';
      wing.commercial.track(event('win'), { level: 1 });
    }
    if (phase === 'results' && performance.now() - endedAt > ${AFTER_END_MS + 2000}) {
      ranks += 1;
      phase = 'done';
      wing.commercial.track(event('buy'), { rank: ranks });
    }
    wing.state({ outcome: endedAt === null ? 'playing' : 'won', phase, permanentRanks: ranks });
  }
});
`;

test('a self-play is watched after its end while its results show, and the names it used are counted', {
  skip
}, async t => {
  const home = tempDir(t, 'results-home');
  const previousHome = process.env.EGRET_WING_HOME;
  process.env.EGRET_WING_HOME = home;
  const gamesRoot = path.join(home, 'games');
  const dir = path.join(gamesRoot, 'tide-run');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'wing.project.json'), JSON.stringify({ id: 'tide-run', title: '潮汐', mode: '2d' }));
  fs.writeFileSync(path.join(dir, 'slots.json'), JSON.stringify({ slots: [] }));
  fs.writeFileSync(
    path.join(dir, 'tables.json'),
    JSON.stringify({
      ...MOMENTS,
      sounds: {
        rows: [
          { id: 'catch', sound: 'coin' },
          { id: 'tap', sound: 'click' }
        ]
      },
      lines: { rows: [{ id: 'greet', voice: 'voice-mei-greet' }] }
    })
  );
  fs.writeFileSync(path.join(dir, 'game.mjs'), ROGUELITE);
  const app = await createWingServer({ gamesRoot, port: 0 });
  t.after(async () => {
    await app.close();
    if (previousHome === undefined) delete process.env.EGRET_WING_HOME;
    else process.env.EGRET_WING_HOME = previousHome;
  });
  const { previewOrigin } = await (await fetch(`${app.url}/api/bootstrap`)).json();
  const seen = await playtestGame({
    url: `${previewOrigin}/stage.html?project=tide-run`,
    outDir: tempDir(t, 'results-shots'),
    autoplaySeconds: 8
  });
  assert.equal(seen.bootError, '');
  const { autoplay } = seen;
  assert.equal(autoplay.ended, true, JSON.stringify(autoplay.final));
  // The upgrade bought on the results screen, after the outcome, is seen; the outcome stays the end's.
  assert.deepEqual(
    checkSystems([{ name: '永久升级', check: { key: 'permanentRanks', expect: 'increases' } }], autoplay).map(
      system => [system.ok, system.saw]
    ),
    [[true, 'permanentRanks 0 → 1']]
  );
  assert.equal(autoplay.final.outcome, 'won');
  assert.equal(autoplay.final.phase, 'done');
  // Watched a bounded while: the end came after about a second, and its results for six more.
  assert.ok(autoplay.seconds <= 20, `watched ${autoplay.seconds} seconds`);
  assert.match(describePlaytest(seen), /It reached an end: \{"outcome":"won","phase":"done","permanentRanks":1\}/);
  // The moments it sent by names from its tables, on both pages, with the sounds it played and the line it said.
  assert.equal(seen.names.moments.level_start, 2);
  assert.equal(seen.names.moments.level_win, 1);
  assert.equal(seen.names.moments.purchase, 1);
  assert.deepEqual(seen.names.sounds.sort(), ['click', 'coin']);
  assert.deepEqual(seen.names.voices, ['voice-mei-greet']);
  // Readiness counts the moments the stage saw sent, as the build's last playtest reports them.
  const data = item(readiness(dir, { shell: stageReport(seen) }), 'data');
  assert.equal(data.ok, true, data.saw);
  assert.match(data.saw, /3 moments sent while Wing played the game \(level_start, level_win, purchase\)/);
});

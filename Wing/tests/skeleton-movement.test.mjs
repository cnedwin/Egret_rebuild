// SPDX-License-Identifier: Apache-2.0
// Two skeletons are games of movement: `levels`, rooms to walk through past walls, hazards and patrols, and
// `survivors`, a field on which foes close in. An agent that builds its game on one of them has to show, in a rule test
// that runs without a stage, how far the laziest way to play gets. So how things move, hit and are hurt is in rules
// that ask nothing of the engine. Here they are played many times over from fixed seeds: a fair player, the `steer` of
// the self-play, has to reach the end, and a lazy one has to stay short of half of it. The numbers of the games' feel
// and frames of any length are held too, and each skeleton plays itself once on the engine, without a browser.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { exportWechatMiniGameZip } from '../server/exporter.mjs';
import { copySkeleton } from '../server/game-studio.mjs';
import { runGameTests } from '../server/game-tests.mjs';
import { verifyWeappBundleInJsvmSandbox } from '../server/weapp-adapter.mjs';
import { isolateWingHome } from './wing-home.mjs';

isolateWingHome();

const wingDir = path.resolve(import.meta.dirname, '..');

// The modules that play each skeleton, as one object. The paths are written whole, so that a change to one of them
// picks this test (`scripts/select-tests.mjs`).
const levels = {
  ...(await import('../server/skeletons/levels/src/autoplay.ts')),
  ...(await import('../server/skeletons/levels/src/data.ts')),
  ...(await import('../server/skeletons/levels/src/rules.ts')),
  ...(await import('../server/skeletons/levels/src/state.ts'))
};
const survivors = {
  ...(await import('../server/skeletons/survivors/src/autoplay.ts')),
  ...(await import('../server/skeletons/survivors/src/data.ts')),
  ...(await import('../server/skeletons/survivors/src/rules.ts')),
  ...(await import('../server/skeletons/survivors/src/state.ts')),
  ...(await import('../server/skeletons/survivors/src/wave.ts'))
};

/** What a skeleton asks of Wing as it loads: its tables and its numbers, here as they are written in it. */
const wing = { table: (_id, rows) => rows, tune: (_key, value) => value };

/** Random numbers, the same again from the same seed. */
function seeded(seed) {
  let at = seed;
  return () => {
    at = (at + 0x6d2b79f5) | 0;
    let n = Math.imul(at ^ (at >>> 15), 1 | at);
    n = (n + Math.imul(n ^ (n >>> 7), 61 | n)) ^ n;
    return ((n ^ (n >>> 14)) >>> 0) / 2 ** 32;
  };
}

/** A game of `levels` to its end, or for two minutes, the player heading in each frame where `head` says. */
function playLevels(game, { head, seed, frame }) {
  const { loadData, report, startLevel, state, step } = game;
  const random = seeded(seed);
  loadData(wing);
  startLevel();
  let seconds = 0;
  for (; state.outcome === 'playing' && seconds < 120; seconds += frame) {
    if (step(frame, head(state.board, random)).goal && state.outcome === 'playing') startLevel();
  }
  return { ...report(), seconds };
}

/** A run of `survivors` to its end, the hero heading where `head` says and buying the offers that `choose` names. */
function playRun(game, { head, choose, seed, frame }) {
  const { buy, loadData, nextWave, report, restock, startRun, startWave, state, stepWave } = game;
  const random = seeded(seed);
  loadData(wing);
  startRun();
  startWave();
  while (state.outcome === 'playing') {
    if (!stepWave(frame, head(state.field), random).over || state.outcome !== 'playing') continue;
    restock(random);
    while (buy(choose()));
    nextWave();
    startWave();
  }
  return { ...report(), seconds: state.wave * state.waveLength + state.waveTime };
}

const STILL = { x: 0, y: 0 };
const RIGHT = { x: 1, y: 0 };
/** The eight ways in which a key held down, or two, can lead. */
const HELD = [-1, 0, 1]
  .flatMap(x => [-1, 0, 1].map(y => ({ x, y })))
  .filter(({ x, y }) => x || y)
  .map(({ x, y }) => ({ x: x / Math.hypot(x, y), y: y / Math.hypot(x, y) }));

/** Plays `count` games in the frames of a smooth stage, and as many in those of a slow one, each from its own seed. */
const times = (count, play) =>
  [1 / 60, 0.1].flatMap(frame => Array.from({ length: count }, (_, at) => play({ seed: at + 1, frame })));
const average = numbers => numbers.reduce((sum, number) => sum + number, 0) / numbers.length;
const won = games => average(games.map(game => (game.outcome === 'won' ? 1 : 0)));

test('a fair player clears every level, and one who holds a direction does not get through the first', t => {
  const fair = times(20, from => playLevels(levels, { head: levels.steer, ...from }));
  // With a finger, the laziest way is to hold it on the goal.
  const toGoal = ({ player, goal }) => {
    const away = Math.hypot(goal.x - player.x, goal.y - player.y);
    return { x: (goal.x - player.x) / away, y: (goal.y - player.y) / away };
  };
  const lazy = [toGoal, ...HELD.map(way => () => way)].flatMap(head =>
    times(1, from => playLevels(levels, { head, ...from }))
  );
  const picked = { fair: average(fair.map(game => game.picked)), lazy: Math.max(...lazy.map(game => game.picked)) };
  t.diagnostic(`the share of games won, and the pickups of the two: ${JSON.stringify({ won: won(fair), picked })}`);
  assert.ok(won(fair) >= 0.8);
  assert.deepEqual([...new Set(lazy.map(game => game.level))], [1]);
  assert.ok(picked.lazy * 2 < picked.fair);
  // It goes round a hazard in its way, which it reaches after its first second, in which nothing hurts.
  const { state, steer, step } = levels;
  const random = seeded(1);
  lay('############', '#P......x.o#', '#..........#', '############');
  for (let frame = 0; frame < 300; frame++) assert.ok(!step(1 / 60, steer(state.board, random)).hurt);
  assert.deepEqual(state.board.pickups, []);
});

test('a fair player survives every wave, and one who stands still does not last half as long', t => {
  const { choosePurchase, steer } = survivors;
  const fair = times(12, from => playRun(survivors, { head: steer, choose: choosePurchase, ...from }));
  // The lazy one buys the first of the offers, whatever it is.
  const lazy = times(12, from => playRun(survivors, { head: () => STILL, choose: () => 0, ...from }));
  const seconds = { fair: average(fair.map(run => run.seconds)), lazy: Math.max(...lazy.map(run => run.seconds)) };
  t.diagnostic(`the share of runs won, and the seconds the two last: ${JSON.stringify({ won: won(fair), seconds })}`);
  assert.ok(won(fair) >= 0.8);
  assert.ok(seconds.lazy * 2 < seconds.fair);
});

/** A copy of a skeleton for a stage, in a folder of the test's own, as a game starts from it. */
function gameFrom(t, name, { width, height }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-movement-skeleton-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const said = copySkeleton(dir, name, { width, height });
  // The task tells the agent of every file.
  const files = fs.readdirSync(path.join(dir, 'src'), { recursive: true }).filter(file => file.endsWith('.ts'));
  assert.deepEqual(Object.keys(said.files).sort(), files.map(file => 'src/' + file.split(path.sep).join('/')).sort());
  return dir;
}

test('a rule test holds the lazy way of a game grown from either, as Wing runs it on an upright stage', async t => {
  for (const [name, play, lazy, measure] of [
    ['levels', playLevels, RIGHT, 'picked'],
    ['survivors', playRun, STILL, 'seconds']
  ]) {
    const dir = gameFrom(t, name, { width: 450, height: 800 });
    const modules = fs.readdirSync(path.join(dir, 'src')).filter(file => file.endsWith('.ts') && file !== 'main.ts');
    fs.mkdirSync(path.join(dir, 'tests'));
    fs.writeFileSync(
      path.join(dir, 'tests', 'lazy.test.ts'),
      `import assert from 'node:assert/strict';
import test from 'node:test';
${modules.map((file, at) => `import * as module${at} from '../src/${file}';`).join('\n')}
const game: any = { ${modules.map((_, at) => `...module${at}`).join(', ')} };
const wing = { table: (_id: string, rows: unknown[]) => rows, tune: (_key: string, value: number) => value };
${seeded}
${play}
test('the lazy way does not get half as far', t => {
  const from = { seed: 1, frame: 0.1 };
  const fair = ${play.name}(game, { head: game.steer, choose: game.choosePurchase, ...from });
  const lazy = ${play.name}(game, { head: () => (${JSON.stringify(lazy)}), choose: () => 0, ...from });
  t.diagnostic('slice ' + JSON.stringify({ policy: 'lazy', ${measure}: lazy.${measure}, fair: fair.${measure} }));
  assert.ok(lazy.${measure} * 2 < fair.${measure});
});
`
    );
    const { passed, failed, error, slices } = await runGameTests(dir);
    assert.deepEqual({ passed, failed, error }, { passed: 1, failed: [], error: undefined });
    t.diagnostic(`${name}: ${JSON.stringify(slices)}`);
  }
});

/** A level that the test draws, set out to be played. */
function lay(...map) {
  levels.loadData({ ...wing, table: () => [{ id: '1', name: '', map }] });
  levels.startLevel();
  return levels.state.board;
}

/** A wave with no foe but one that the test puts beside the hero, who carries one weapon. */
function meet({ boss = false, hp, away, weapon = 'spear' }) {
  const { loadData, startRun, startWave, state } = survivors;
  const calm = [{ name: '', count: 0, hp: 0, speed: 0, boss: false }];
  loadData({ ...wing, table: (id, rows) => (id === 'waves' ? calm : rows) });
  startRun();
  state.owned = [{ id: weapon, level: 1 }];
  startWave();
  const { hero, foes } = state.field;
  foes.push({ x: hero.x + away, y: hero.y, hp, boss, speed: 0, struck: {} });
  return state;
}

/** Plays three seconds in frames of a 64th, which add up without rounding, and gives the seconds at which one hurt. */
function hurts(play) {
  const at = [];
  for (let frame = 1; frame <= 3 * 64; frame++) if (play(1 / 64).hurt) at.push(frame / 64);
  return at;
}

test('a level keeps its feel: how fast things go, how long the player is safe, what is gained and what is lost', () => {
  const { report, step } = levels;
  // Four tiles in a second, and an enemy half as fast.
  const { player: walker, enemies } = lay('##########', '#P.......#', '#e.......#', '##########');
  step(1, RIGHT);
  assert.deepEqual([walker.x, enemies[0].x], [5.5, 3.5]);
  // Ten points for a pickup and fifty for the goal, which on the last level ends the game.
  lay('######', '#PooG#', '######');
  step(1, RIGHT);
  const { picked, score, lives, outcome } = report();
  assert.deepEqual({ picked, score, lives, outcome }, { picked: 2, score: 70, lives: 3, outcome: 'won' });
  // A hazard costs a life and sends the player back to the start, where nothing hurts it for a second.
  const { player, start } = lay('####', '#Px#', '####');
  assert.deepEqual(
    hurts(frame => step(frame, RIGHT)),
    [1, 2, 3]
  );
  assert.deepEqual({ x: player.x, y: player.y }, start);
  assert.deepEqual([report().lives, report().outcome], [0, 'lost']);
  // So does an enemy, here one that comes to a player who stands still.
  lay('####', '#Pe#', '####');
  assert.ok(hurts(frame => step(frame, STILL)).length > 0);
});

test('a wave keeps its feel: how fast the hero goes, how long it is safe, what is gained and what is lost', () => {
  const { loadData, startRun, startWave, state, stepWave } = survivors;
  const random = seeded(1);
  const stand = frame => stepWave(frame, STILL, random);
  const { hero } = meet({ hp: 1e6, away: 300 }).field;
  const { x } = hero;
  stepWave(0.5, RIGHT, random);
  assert.equal(Math.round(hero.x - x), 90);
  // It starts in the middle of the stage, and stops short of the edge.
  stepWave(5, RIGHT, random);
  assert.ok(hero.x < 2 * x);
  for (const [boss, damage, pearls] of [
    [false, 5, 1],
    [true, 12, 5]
  ]) {
    // What touches the hero hurts it twice a second, once its first second is over.
    meet({ boss, hp: 1e6, away: 0 });
    assert.deepEqual(hurts(stand), [1, 1.5, 2, 2.5, 3]);
    assert.equal(state.hp, 100 - 5 * damage);
    // A foe defeated near the hero leaves its pearls, which come to it.
    meet({ boss, hp: 1, away: 60 });
    stand(1);
    assert.deepEqual([state.kills, state.pearls], [1, pearls]);
  }
  // Each weapon strikes a foe near the hero by itself, and no harder than it says.
  for (const { id, damage, cooldown } of state.weapons) {
    const [foe] = meet({ hp: 1e6, away: 70, weapon: id }).field.foes;
    stand(3);
    const strikes = (1e6 - foe.hp) / damage;
    assert.ok(strikes >= 1 && strikes <= 1 + 3 / cooldown, id);
  }
  // A boss comes before the rest of its wave, with the health of twelve, and the foes are never more than allowed.
  loadData(wing);
  startRun();
  Object.assign(state, { wave: state.waves.findIndex(wave => wave.boss), owned: [], maxFoes: 10 });
  startWave();
  stand(5);
  const [boss, ...others] = state.field.foes;
  assert.deepEqual([boss.boss, boss.hp], [true, 12 * others[0].hp]);
  assert.deepEqual([others.length, others.some(foe => foe.boss)], [9, false]);
});

test('no frame is so long that a thing goes through a wall, or past what it should meet', () => {
  const { report, step } = levels;
  for (const frame of [1 / 60, 0.25, 1, 5]) {
    const tenSeconds = way => {
      for (let seconds = 0; seconds < 10; seconds += frame) step(frame, way);
    };
    for (const way of HELD) {
      // A closed room of one tile, with pickups all round it, and an enemy in one of two.
      const { player, enemies } = lay('oooooooo', 'o###o###', 'o#P##e.#', 'o###o###', 'oooooooo');
      tenSeconds(way);
      assert.equal(report().picked, 0);
      assert.ok(Math.hypot(player.x - 2.5, player.y - 2.5) < 0.3);
      assert.ok(Math.abs(enemies[0].x - 6) < 0.71);
    }
    // A hazard across the only way.
    lay('##########', '#P....x.o#', '##########');
    tenSeconds(RIGHT);
    assert.deepEqual([report().picked, report().outcome], [0, 'lost']);
  }
  // In a quarter of a second a bolt flies nearly twice as far as this foe is.
  meet({ hp: 1, away: 60 });
  assert.equal(survivors.stepWave(0.25, STILL, seeded(1)).defeated.length, 1);
});

test('a level and a wave start clean, whatever is left of the one before', () => {
  levels.loadData(wing);
  survivors.loadData(wing);
  survivors.startRun();
  for (const [start, play, standing] of [
    [levels.startLevel, () => levels.step(5, RIGHT), () => levels.state.board],
    [survivors.startWave, () => survivors.stepWave(5, RIGHT, seeded(1)), () => survivors.state.field]
  ]) {
    start();
    const clean = structuredClone(standing());
    play();
    assert.notDeepEqual(standing(), clean);
    start();
    assert.deepEqual(standing(), clean);
  }
  assert.equal(survivors.state.waveTime, 0);
});

// The screens are reached from the entries, `../server/skeletons/levels/src/main.ts` and
// `../server/skeletons/survivors/src/main.ts`, so that a change to one of them picks this test as well.

/** Where the stage shows each thing that the state has. The first level is drawn there in tiles of 68, from 4, 56. */
const places = {
  levels: ({ board: { player, pickups, hazards, enemies, goal } }) =>
    [player, ...pickups, ...hazards, ...enemies, goal].map(({ x, y }) => ({ x: 4 + x * 68, y: 56 + y * 68 })),
  survivors: ({ field: { hero, foes, bolts, orbits, pearls } }) => [hero, ...foes, ...bolts, ...orbits, ...pearls]
};

/**
 * Has the copied game play itself, from within its own entry: this function is written into the copy, and uses nothing
 * of the test file. It steps the game itself, waiting for no frame, as the sandbox ends a few frames after the game
 * starts. What the game reported goes among its warnings, one for each, which the sandbox hands back.
 */
async function playItself({ runtime, wing }, { state, report, autoplay }, scene, placesOf) {
  // The game changes its screens without waiting for them; it goes on once a screen is set up.
  let changing = null;
  const { goto } = wing.scenes;
  wing.scenes.goto = id => (changing = goto(id));
  Object.defineProperty(wing, 'autoplay', { value: true });
  const now = () => ({ scene: wing.scenes.current, ...report() });
  const playUntil = async reached => {
    for (let turn = 0; turn < 2000 && !reached(now()); turn++) {
      autoplay(1, runtime.wrappedGame, wing);
      await changing;
      runtime.stepOne(0.1);
      await changing;
    }
    return now();
  };
  await goto('title');
  const ended = await playUntil(game => game.scene === 'end');
  // The workbench lists the screens, and the creator opens any of them at any time.
  await goto(scene);
  runtime.stepOne(0.1);
  const opened = now();
  const left = await playUntil(game => game.picked > 0);
  // In the middle of a game, the stage shows each thing where the state has it, and besides them the ground alone.
  const { world } = runtime.rawGame;
  const shown = Array.from({ length: world.numChildren }, (_, at) => world.getChildAt(at));
  const due = placesOf(state);
  const astray = due.filter(({ x, y }) => !shown.some(one => Math.hypot(one.x - x, one.y - y) < 0.01)).length;
  left.stage = { astray, besides: shown.length - due.length };
  // The pause menu leads from there back to the title, where the next game starts.
  await goto('title');
  const again = await playUntil(game => game.scene === scene);
  for (const said of Object.entries({ ended, opened, left, again })) runtime.warnings.push(JSON.stringify(said));
}

test('each plays itself to its end on the engine, and a new game starts clean, after one left midway too', async t => {
  const stage = { width: 960, height: 540, aspect: '16:9' };
  const anew = {
    levels: { scene: 'level', level: 1, levels: 2, lives: 3, score: 0, picked: 0, outcome: 'playing' },
    survivors: {
      scene: 'field',
      wave: 1,
      waveTime: 0.1,
      kills: 0,
      picked: 0,
      pearls: 0,
      bought: 0,
      power: 1,
      alive: 1,
      hp: 100,
      outcome: 'playing'
    }
  };
  for (const [name, begun] of Object.entries(anew)) {
    const dir = gameFrom(t, name, stage);
    fs.writeFileSync(
      path.join(dir, 'wing.project.json'),
      JSON.stringify({ id: name, title: name, mode: '2d', ...stage })
    );
    fs.writeFileSync(path.join(dir, 'slots.json'), JSON.stringify({ slots: [] }));
    fs.appendFileSync(
      path.join(dir, 'src', 'main.ts'),
      `
import { state } from './state.ts';
const controller = (window as any).__wingController;
${playItself}
playItself(controller, { state, report, autoplay }, '${begun.scene}', ${places[name]}).catch(error =>
  controller.runtime.errors.push(error.message)
);
`
    );
    const zip = exportWechatMiniGameZip({
      vendorDir: path.join(wingDir, 'vendor'),
      sdkPath: path.join(wingDir, 'public', 'runtime', 'wing-sdk.mjs'),
      projectDir: dir
    });
    const { errors, warnings } = await verifyWeappBundleInJsvmSandbox(zip);
    assert.deepEqual(errors, []);
    const reports = warnings.filter(said => said.startsWith('[')).map(said => JSON.parse(said));
    const { ended, opened, left, again } = Object.fromEntries(reports);
    t.diagnostic(`${name}: ${JSON.stringify(ended)}`);
    assert.equal(ended.scene, 'end');
    assert.ok(ended.picked > 0);
    assert.deepEqual(opened, begun);
    assert.ok(left.picked > 0);
    assert.deepEqual(left.stage, { astray: 0, besides: 1 });
    assert.deepEqual(again, begun);
  }
});

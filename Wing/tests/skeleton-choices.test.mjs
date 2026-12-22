// SPDX-License-Identifier: Apache-2.0
// Two skeletons ask their player to choose: `tabletop`, which piece to play, and `deduction`, which word goes in a
// blank. An agent builds its game on them and copies how they play themselves. So they have to choose as a fair player
// does, by weighing the pieces and by what the clues rule out, and the lazy ways, the first piece that goes and one
// word after another, have to do clearly worse. Both play here from the title to the end many times over, from fixed
// seeds and without the engine: the rules ask nothing of it, and `onStage` stands in for what playing themselves asks.
// Each plays itself once on the engine too, through its own screens, without a browser.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { exportWechatMiniGameZip } from '../server/exporter.mjs';
import { copySkeleton } from '../server/game-studio.mjs';
import { verifyWeappBundleInJsvmSandbox } from '../server/weapp-adapter.mjs';
import { isolateWingHome } from './wing-home.mjs';

isolateWingHome();

const wingDir = path.resolve(import.meta.dirname, '..');

// The modules that play each skeleton, as one object, for both give their exports the same names. The paths are written
// whole, so that a change to one of them picks this test (`scripts/select-tests.mjs`).
const tabletop = {
  ...(await import('../server/skeletons/tabletop/src/autoplay.ts')),
  ...(await import('../server/skeletons/tabletop/src/data.ts')),
  ...(await import('../server/skeletons/tabletop/src/rules.ts')),
  ...(await import('../server/skeletons/tabletop/src/state.ts'))
};
const deduction = {
  ...(await import('../server/skeletons/deduction/src/autoplay.ts')),
  ...(await import('../server/skeletons/deduction/src/data.ts')),
  ...(await import('../server/skeletons/deduction/src/rules.ts')),
  ...(await import('../server/skeletons/deduction/src/state.ts'))
};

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

/** What a skeleton that plays itself asks of Wing and of the engine, from its title on. */
function onStage(random, tables = (_id, rows) => rows) {
  const scenes = { current: 'title', goto: id => (scenes.current = id) };
  const wing = {
    autoplay: true,
    table: (id, rows) => tables(id, structuredClone(rows)),
    tune: (_key, value) => value,
    scenes
  };
  return { wing, game: { random: { next: random }, sfx: { play() {} } } };
}

/** A game at the table to its end. The player's seat plays itself or, if lazy, the first piece it can. */
function playTable(seed, lazy = false) {
  const { autoplay, choose, draw, loadData, play, state } = tabletop;
  const { wing, game } = onStage(seeded(seed));
  loadData(wing);
  for (let turns = 0; wing.scenes.current !== 'end'; turns++) {
    assert.ok(turns < 5000, `the game of seed ${seed} comes to its end`);
    const { turn, handOver } = state;
    if (wing.scenes.current !== 'table' || (turn === 0 && !handOver && !lazy)) autoplay(1, game, wing);
    else if (handOver) wing.scenes.goto('result');
    else {
      // The computer players choose by their styles, as on the table. The eager one plays the first piece it can.
      const index = choose(turn, turn === 0 ? 'eager' : undefined);
      if (index >= 0) play(turn, index);
      else draw(turn);
    }
  }
  return { first: state.outcome === 'won' ? 1 : 0, score: state.scores[0] };
}

/** The cases to the end of the last. The game works them out itself or, if lazy, tries one word after another. */
function playCases(seed, { lazy = false, cases = rows => rows } = {}) {
  const random = seeded(seed);
  // The clues are come upon in another order each time, and their words with them.
  const { wing, game } = onStage(random, (id, rows) =>
    id === 'cases' ? cases(rows, random).map(row => ({ ...row, clues: shuffled(row.clues, random) })) : rows
  );
  deduction.loadData(wing);
  if (lazy) tryInTurn();
  else {
    for (let turns = 0; wing.scenes.current !== 'end'; turns++) {
      assert.ok(turns < 5000, `the cases of seed ${seed} come to their end`);
      deduction.autoplay(1, game, wing);
    }
  }
  return { checks: deduction.state.checks, hints: deduction.state.hintsUsed };
}

function shuffled(list, random) {
  const keyed = list.map(entry => ({ key: random(), entry }));
  return keyed.sort((a, b) => a.key - b.key).map(({ entry }) => entry);
}

/** Closes each case with every clue examined and none of them thought about: page after page, until one is right. */
function tryInTurn() {
  const { check, current, examine, fill, nextCase, state, wordsFor } = deduction;
  for (; state.outcome === 'playing'; nextCase()) {
    for (const clue of current().clues) examine(clue.id);
    for (let page = 0; state.lastCheck !== 'sealed'; page++) {
      assert.ok(page < 1000, `a page of ${current().id} is right`);
      let turn = page;
      for (const { id } of current().blanks) {
        const words = wordsFor(id);
        fill(id, words[turn % words.length]);
        turn = Math.floor(turn / words.length);
      }
      check();
    }
  }
}

const times = (count, play) => Array.from({ length: count }, (_, at) => play(at + 1));
const average = numbers => numbers.reduce((sum, number) => sum + number, 0) / numbers.length;

test('at the table a fair player comes first clearly more often than one who plays the first piece that goes', t => {
  const [fair, lazy] = [false, true].map(way => {
    const games = times(4000, seed => playTable(seed, way));
    return { first: average(games.map(game => game.first)), score: average(games.map(game => game.score)) };
  });
  t.diagnostic(`the share of 4000 games it came first in, and its points in one: ${JSON.stringify({ fair, lazy })}`);
  // Luck decides most hands: over 300 games, one time in twenty, the lazy way comes first as often or more. Over 4000
  // it stays behind, by about 0.055 and 11 points.
  assert.ok(fair.first > lazy.first + 0.03);
  assert.ok(fair.score > lazy.score + 6);
});

test('the clues of a case leave each blank its right word alone, and the answers are not read to find it', () => {
  const { current, deduce, examine, leftFor, loadData, nextCase, state, wordsFor } = deduction;
  loadData(onStage().wing);
  for (; state.outcome === 'playing'; nextCase()) {
    const { id, clues, blanks } = current();
    for (const clue of clues) examine(clue.id);
    const right = Object.fromEntries(blanks.map(blank => [blank.id, blank.answer]));
    for (const blank of blanks) {
      assert.deepEqual(leftFor(blank.id), [blank.answer], `${id}, ${blank.id}`);
      // The right words had once all come first, and the first words tried were right at once.
      const [first, ...others] = wordsFor(blank.id);
      assert.ok(!others.length || first !== blank.answer, `${id}, ${blank.id}`);
      blank.answer = '';
    }
    assert.deepEqual(deduce(), right, id);
    // What a clue says is known once it is examined, not before.
    state.examined = [];
    for (const blank of blanks) assert.deepEqual(leftFor(blank.id), wordsFor(blank.id), `${id}, ${blank.id}`);
  }
});

test('a fair player closes each case at the first check, and trying the words in turn takes twice as many', t => {
  const [fair, lazy] = [false, true].map(way => times(500, seed => playCases(seed, { lazy: way }).checks));
  t.diagnostic(`checks for the two cases: ${JSON.stringify({ fair: average(fair), lazy: average(lazy) })}`);
  assert.deepEqual([...new Set(fair)], [2]);
  assert.ok(average(lazy) > 3);
});

test('where the clues say nothing, a fair player works out the next page from what was said of the last', t => {
  // One case of five blanks, with three words for each that nothing rules out: one page of 243 is right.
  const ids = ['who', 'where', 'when', 'how', 'why'];
  const cases = (_rows, random) => [
    {
      id: 'large',
      clues: ids.flatMap(id => times(3, at => ({ id: id + at, word: id + at, category: id }))),
      blanks: ids.map(id => ({ id, category: id, answer: id + (1 + Math.floor(random() * 3)), hints: ['', '', ''] }))
    }
  ];
  const [fair, lazy] = [false, true].map(way => times(60, seed => playCases(seed, { lazy: way, cases })));
  const checks = { fair: average(fair.map(run => run.checks)), lazy: average(lazy.map(run => run.checks)) };
  t.diagnostic(`checks for a case of 243 pages: ${JSON.stringify(checks)}`);
  assert.ok(checks.fair * 5 < checks.lazy);
  // It asks for a hint on each blank the clues leave open, once.
  assert.deepEqual([...new Set(fair.map(run => run.hints))], [5]);
});

// The screens are reached from the entries, `../server/skeletons/tabletop/src/main.ts` and
// `../server/skeletons/deduction/src/main.ts`, so that a change to one of them picks this test as well.

/**
 * Has the copied game play itself, from within its own entry: this function is written into the copy, and uses nothing
 * of the test file. It steps the game itself, waiting for no frame, as the sandbox ends a few frames after the game
 * starts. The screens it went through and what it reported last go among its warnings, which the sandbox hands back.
 */
async function playItself({ runtime, wing }, report) {
  const screens = [];
  // The game changes its screens without waiting for them; it goes on once a screen is set up.
  let changing = null;
  const { goto } = wing.scenes;
  wing.scenes.goto = id => {
    screens.push(id);
    return (changing = goto(id));
  };
  Object.defineProperty(wing, 'autoplay', { value: true });
  await wing.scenes.goto('title');
  for (let frame = 0; frame < 5000 && wing.scenes.current !== 'end'; frame++) {
    runtime.stepOne(0.1);
    await changing;
  }
  runtime.warnings.push(JSON.stringify({ screens, reported: report() }));
}

test('each plays itself from the title to the end on the engine, and what it reports moves', async t => {
  const played = {};
  for (const name of ['tabletop', 'deduction']) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-choices-skeleton-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    const stage = { width: 960, height: 540 };
    copySkeleton(dir, name, stage);
    const project = { id: name, title: name, mode: '2d', ...stage };
    fs.writeFileSync(path.join(dir, 'wing.project.json'), JSON.stringify(project));
    fs.writeFileSync(path.join(dir, 'slots.json'), JSON.stringify({ slots: [] }));
    fs.appendFileSync(
      path.join(dir, 'src', 'main.ts'),
      `
const controller = (window as any).__wingController;
${playItself}
playItself(controller, report).catch(error => controller.runtime.errors.push(error.message));
`
    );
    const zip = exportWechatMiniGameZip({
      vendorDir: path.join(wingDir, 'vendor'),
      sdkPath: path.join(wingDir, 'public', 'runtime', 'wing-sdk.mjs'),
      projectDir: dir
    });
    const { errors, warnings } = await verifyWeappBundleInJsvmSandbox(zip);
    assert.deepEqual(errors, []);
    played[name] = JSON.parse(warnings.at(-1));
    t.diagnostic(`${name}: ${JSON.stringify(played[name].reported)}`);
  }
  const { tabletop: table, deduction: cases } = played;
  assert.deepEqual(table.screens, ['title', ...times(4, () => ['table', 'result']).flat(), 'end']);
  assert.ok(table.reported.played > 0);
  assert.deepEqual(cases.screens, ['title', ...times(2, () => ['scene', 'dossier', 'closed']).flat(), 'end']);
  const { collected, checks, closed, outcome } = cases.reported;
  assert.deepEqual({ collected, checks, closed, outcome }, { collected: 5, checks: 2, closed: 2, outcome: 'won' });
});

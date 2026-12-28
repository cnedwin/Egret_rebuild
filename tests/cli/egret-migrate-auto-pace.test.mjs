// SPDX-License-Identifier: Apache-2.0
// How long `auto` says that it takes. Whoever hears an hour leaves for an hour, so it has to be about right from the
// beginning, and it must not grow while one waits.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createClock,
  createSteady,
  remember,
  timeToGo,
  usually,
  workToDo
} from '../../tools/egret-migrate/auto/pace.mjs';
import { roughly, toGo, wordsOf } from '../../tools/egret-migrate/auto/words.mjs';

const MINUTE = 60_000,
  piece = (id, lines, needs, more = {}) => ({
    ...{
      id,
      kind: needs.length ? 'feature' : 'common',
      names: [id],
      lines,
      needs,
      status: 'waiting',
      turns: 0,
      looks: 0
    },
    ...more
  }),
  walk = (n, needs, more = {}) => ({
    ...{ id: `way-${n}`, kind: 'walk', names: [`${n}`], needs, steps: [`${n}.mjs`], status: 'waiting', turns: 0 },
    ...more
  }),
  runOf = (jobs, ways = 12) => ({
    jobs,
    // So many frames were drawn while the original was studied.
    study: { frames: 1450 * ways },
    ways: Object.fromEntries(Array.from({ length: ways }, (_, n) => [`${n}`, {}]))
  }),
  /** A small game as it was really divided: 20 classes, with 12 ways through it and three more windows. */
  small = () => {
    const pieces = [piece('common', 197, []), piece('quest', 179, ['common']), piece('home', 177, ['common'])],
      needs = pieces.map(one => one.id),
      ways = Array.from({ length: 12 }, (_, n) => walk(n, needs)),
      all = ways.flatMap(one => one.steps);
    return runOf([...pieces, ...ways, ...['long', 'phone', 'last'].map(id => walk(id, needs, { steps: all }))]);
  },
  /** A large one: 127 files with 9,000 lines. Five parts of its common layer wait for each other, and all else for them. */
  large = () => {
    const chain = [885, 893, 353, 487, 451],
      common = chain.map((lines, n) => piece(`common-${n}`, lines, n ? [`common-${n - 1}`] : [])),
      rest = [880, 470, 240, 409, 207, 252, 234, 280, 439, 414, 300, 246, 252, 335, 708, 171, 52],
      pieces = [...common, ...rest.map((lines, n) => piece(`part-${n}`, lines, ['common-4']))],
      needs = pieces.map(one => one.id),
      ways = Array.from({ length: 68 }, (_, n) => walk(n, needs)),
      last = walk('last', needs, { steps: ways.flatMap(one => one.steps) });
    return { ...runOf([...pieces, ...ways, last], 68), study: { frames: 173_649 } };
  },
  minutes = (run, workers = 2) => timeToGo(run, workers) / MINUTE;

// Break caught: for ten minutes a page said that it took a minute or two, while an agent was at something hard.
test('what takes longer than usual is not said to be nearly over', t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const left = passed => {
    const job = walk('wish', [], { status: 'mending', expect: 4 * MINUTE, since: Date.now() - passed * MINUTE });
    return minutes({ ...runOf([job], 1), study: { frames: 0 } });
  };
  // The way is played after it, which takes some seconds.
  const play = left(4) - 1;
  assert.deepEqual(
    [0, 2, 4, 10, 60].map(passed => Math.round(10 * (left(passed) - play)) / 10),
    [4, 2, 1, 2.5, 4]
  );
});

test('a small game is said to take about as long as one really took', () => {
  // It was 59 minutes with Codex, and two agents at a time.
  assert.ok(minutes(small()) > 45 && minutes(small()) < 75, `${minutes(small())}`);
  const over = small();
  for (const job of over.jobs) job.status = 'done';
  assert.equal(minutes(over), 0);
  over.jobs.at(-1).status = 'aside';
  assert.equal(minutes(over), 0, 'nobody works on what was set aside');
});

test('a large game is said to take hours, as one did', () => {
  // The agents worked for almost twelve hours in all, four at a time. It was over after not quite eight.
  const [work, time] = [workToDo(large()), timeToGo(large(), 4)].map(one => one / 60 / MINUTE);
  assert.ok(work > 9 && work < 14, `${work}`);
  assert.ok(time > 5 && time < 9, `${time}`);
});

test('before anything is written it says how much of an allowance that takes', () => {
  // The agents of the same small game worked for 70 minutes in all, and most of that side by side.
  const run = small(),
    work = workToDo(run) / MINUTE;
  assert.ok(work > minutes(run) && work > 60 && work < 100, `${work}`);
  const [en, zh] = [false, true].map(chinese =>
    wordsOf({ code: 'planned', pieces: 3, walks: 15, seconds: 3500, work: work * 60 }, chinese)
  );
  assert.match(zh, /一共大约要一个小时。要用的额度，大约相当于让一个 AI 连续写一个半小时代码。$/);
  assert.match(en, /about an hour in all\. .*one agent that writes code for an hour and a half without a break\.$/);
  for (const job of run.jobs) job.status = 'done';
  assert.equal(workToDo(run), 0);
});

test('more agents help as far as pieces do not wait for each other, and the browser has one comparison at a time', () => {
  const chain = runOf([piece('a', 200, []), piece('b', 200, ['a']), piece('c', 200, ['b'])]);
  assert.equal(minutes(chain, 1), minutes(chain, 4));
  const wide = runOf([piece('a', 200, []), ...['b', 'c', 'd', 'e'].map(id => piece(id, 200, ['a']))]);
  assert.ok(minutes(wide, 4) < 0.6 * minutes(wide, 1));
  // Ways of some minutes each, as through the fights of a large game.
  const played = {
    ...runOf(
      Array.from({ length: 40 }, (_, n) => walk(n, [])),
      1
    ),
    study: { frames: 60_000 }
  };
  assert.ok(minutes(played, 8) > 0.6 * minutes(played, 2), 'the games are drawn one after another');
});

test('it goes by the agents of this migration as soon as they have done something', () => {
  const run = small(),
    [common] = run.jobs,
    before = usually(run, common, 'writing');
  assert.equal(before, 8 * MINUTE + 600 * 197);
  // Twice as fast as others, more than once.
  for (let n = 0; n < 3; n++) remember(run, common, 'turns', before / 2);
  const after = usually(run, common, 'writing') / before;
  assert.ok(after > 0.5 && after < 0.7, `${after}`);
  assert.ok(minutes(run) < minutes(small()));
  assert.ok(
    usually(run, { ...common, turns: 1 }, 'writing') < 0.5 * usually(run, common, 'writing'),
    'to mend is less'
  );
  assert.equal(usually(run, common, 'joining'), 20_000);
  for (let n = 0; n < 30; n++) remember(run, common, 'looks', 1000);
  assert.equal(run.took.looks.length, 20);
});

test('what takes longer than usual is not said to be over at once', () => {
  const run = small();
  Object.assign(run.jobs[0], { status: 'writing', since: Date.now() - 3 * 3600_000, expect: 10 * MINUTE });
  assert.ok(minutes(run) > 20, `${minutes(run)}`);
  const last = runOf([walk(1, [], { status: 'mending', since: Date.now() - 3600_000, expect: 4 * MINUTE })]);
  assert.ok(minutes(last) > 0.5);
});

test('the clock runs down, and says something else only when that is far from right', t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const run = small(),
    clock = createClock(run, 2),
    first = clock();
  assert.ok(Math.abs(first / 60 - minutes(run)) < 0.1);
  // Nothing has begun, so all of it is still ahead. A few minutes make no other clock of it.
  t.mock.timers.tick(5 * MINUTE);
  assert.equal(clock(), first - 300);
  t.mock.timers.tick(40 * MINUTE);
  assert.ok(Math.abs(clock() / 60 - minutes(run)) < 0.1);
  for (const job of run.jobs) if (job.kind !== 'walk') job.status = 'done';
  assert.ok(clock() < first / 2);
});

test('a time that was said only runs down, unless it is far from right', t => {
  t.mock.timers.enable({ apis: ['Date'], now: 1_000_000 });
  const steady = createSteady(90_000, 0.5);
  assert.equal(steady(600_000), 600_000);
  t.mock.timers.tick(60_000);
  assert.equal(steady(800_000), 540_000);
  t.mock.timers.tick(30_000);
  assert.equal(steady(420_000), 510_000);
  // Now it is wrong by more than half.
  assert.equal(steady(200_000), 200_000);
  t.mock.timers.tick(150_000);
  assert.equal(steady(120_000), 50_000, 'little is left, and a minute and a half more is no reason to jump');
});

// Break caught: four letters were changed in a finished game of 68 ways. It said that it takes an hour, then ten minutes,
// then an hour again: the last look at all ways was reckoned as if they were played one after the other, and only once
// it had begun.
test('the last look at all ways is reckoned in as soon as something changes, and as they are played, together', () => {
  const ways = Array.from({ length: 12 }, (_, n) => walk(n, [], { status: 'done' })),
    last = walk('last', [], { whole: true, status: 'done', steps: ways.flatMap(one => one.steps) }),
    wish = walk('wish', [], { status: 'waiting', asked: 'A blue boat' }),
    run = runOf([...ways, last, wish]),
    alone = minutes(runOf([...ways, wish])),
    all = minutes(run);
  assert.ok(all > alone + 1, `${all}`);
  // One by one they would take twice as long, which nobody has measured yet.
  const single = usually(run, ways[0], 'playing');
  assert.equal(usually(run, last, 'playing'), 6 * single);
  // What the many of them took says nothing of a single one, and the other way round.
  for (let n = 0; n < 5; n++) remember(run, last, 'plays', 3 * single);
  assert.equal(usually(run, ways[0], 'playing'), single);
  assert.ok(usually(run, last, 'playing') < 4 * single);
  // As soon as it goes on by itself it is reckoned once, and not twice.
  const again = minutes(run);
  Object.assign(wish, { status: 'done' });
  Object.assign(last, { status: 'waiting' });
  assert.ok(minutes(run) < again, `${minutes(run)} of ${again}`);
  // A word that changed nothing brings nobody to look again.
  Object.assign(last, { status: 'done' });
  Object.assign(wish, { status: 'waiting', vain: true });
  assert.ok(minutes(run) < all / 2);
});

test('how long it takes is said as people say it', () => {
  const spoken = [
    [20, '一两分钟', 'a minute or two'],
    [250, '4 分钟', '4 minutes'],
    [23 * 60, '25 分钟', '25 minutes'],
    [57 * 60, '55 分钟', '55 minutes'],
    [58 * 60, '一个小时', 'an hour'],
    // Between one hour and two, ten minutes are still worth a word.
    [68 * 60, '1 小时 10 分钟', 'an hour and 10 minutes'],
    [77 * 60, '1 小时 20 分钟', 'an hour and 20 minutes'],
    [89 * 60, '一个半小时', 'an hour and a half'],
    [137 * 60, '两个半小时', '2 and a half hours'],
    [4 * 3600, '四个小时', '4 hours'],
    [9.6 * 3600, '10 个小时', '10 hours']
  ];
  for (const [seconds, zh, en] of spoken) assert.deepEqual([roughly(seconds, true), roughly(seconds, false)], [zh, en]);
  assert.deepEqual(
    [toGo(20, true), toGo(250, true), toGo(4800, true)],
    ['还要一两分钟', '大约还要 4 分钟', '大约还要 1 小时 20 分钟']
  );
  assert.deepEqual(
    [toGo(20, false), toGo(4800, false)],
    ['a minute or two to go', 'about an hour and 20 minutes to go']
  );
});

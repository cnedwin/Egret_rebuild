// SPDX-License-Identifier: Apache-2.0
// `egret-migrate guard`, which holds a game that somebody works on against the version that was kept last: both are
// played at the same time of day, steps go on when a thing has other words by now, and what ends a way in both versions
// is not the fault of the change. Then what its owner reads of that, and what `--keep` writes down for the next time.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { PNG } from 'pngjs';
import { changePage, changesIn, headOf, toldOf } from '../../tools/egret-migrate/auto/change.mjs';
import { lastLines, runAuto } from '../../tools/egret-migrate/auto/command.mjs';
import { keep, keepOwn, treeOf } from '../../tools/egret-migrate/auto/git.mjs';
import { guardProject, keepProject } from '../../tools/egret-migrate/auto/guard.mjs';
import { handOver } from '../../tools/egret-migrate/auto/handover.mjs';
import { takeByHand } from '../../tools/egret-migrate/auto/jobs.mjs';
import { quoted, quotedPlace } from '../../tools/egret-migrate/auto/say.mjs';
import { whyStopped } from '../../tools/egret-migrate/auto/words.mjs';
import { runCli } from '../../tools/egret-migrate/cli.mjs';
import { createTrail } from '../../tools/egret-migrate/compare.mjs';
import { rm } from '../../tools/egret-migrate/files.mjs';
import { askedAnew, findOnStage, standIn } from '../../tools/egret-migrate/rewrite/find.mjs';
import { asChange } from '../../tools/egret-migrate/rewrite/review-report.mjs';
import { createMeetings, reviewChange, stopsOf, troublesOf } from '../../tools/egret-migrate/rewrite/review.mjs';
import { loadSteps } from '../../tools/egret-migrate/rewrite/study.mjs';

/** Writes files into a folder of their own, which goes away with the test. */
function folder(t, files = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'egret5-guard-'));
  t.after(() => rm(dir));
  put(dir, files);
  return dir;
}
function put(dir, files) {
  for (const [name, content] of Object.entries(files)) {
    const file = path.join(dir, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, typeof content === 'string' ? content : JSON.stringify(content));
  }
}
const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));

/* Where to look for a thing that has other words now */

const stageWith = (...children) => ({
    stage: [640, 960],
    view: [0, 0, 640, 960],
    tree: { class: 'Stage', at: [0, 0, 640, 960], children }
  }),
  label = (id, text, x, y, more) => ({ class: 'Label', id, text, at: [x, y, text.length * 20, 24], ...more }),
  picture = (id, name, x, y) => ({ class: 'Sprite', id, picture: name, at: [x, y, 60, 60] }),
  home = shop => [
    label('title', 'Lantern Quay', 200, 100),
    label('go', 'Set sail', 240, 700),
    label('shop', shop, 420, 820),
    picture('moon', 'moon_png', 500, 80),
    picture('close', 'close_png', 20, 20)
  ];

test('a thing with other words is found where the first one stood, on the same screen only', () => {
  const before = stageWith(...home('Shop')),
    node = findOnStage(before, 'Shop'),
    after = (...children) => standIn(stageWith(...children), { told: before, node });
  assert.equal(after(...home('Store')).text, 'Store');
  // Words that were there before are no stand-in, and neither is a picture for words.
  assert.equal(after(...home('Shop').filter(one => one.id !== 'shop')), null);
  assert.equal(after(...home('Shop').filter(one => one.id !== 'shop'), picture('shop', 'shop_png', 420, 800)), null);
  // Another screen altogether has nothing to say about this one.
  assert.equal(after(label('news', 'News', 20, 300), label('more', 'More', 420, 820)), null);
  // Without words a thing is known by its picture.
  const close = findOnStage(before, { picture: 'close_png' }),
    other = home('Shop').with(4, picture('close', 'cross_png', 22, 20));
  assert.equal(standIn(stageWith(...other), { told: before, node: close }).picture, 'cross_png');
});

// Break caught: the button below one that was taken out came up to its place, and was called its new name.
test('what has come there from elsewhere is no new name, and a thing with a new one may stand a little aside', () => {
  const after = (was, what, now) => {
      const before = stageWith(...was),
        one = standIn(stageWith(...now), { told: before, node: findOnStage(before, what) });
      return one && (one.text ?? one.picture);
    },
    list = (...words) => [
      ...home('Shop').filter(one => one.picture),
      ...words.map((text, n) => label(`row${n}`, text, 240, 300 + 60 * n))
    ];
  assert.equal(after(list('Quests', 'Shop', 'Mail'), 'Quests', list('Shop', 'Mail')), null);
  // Words that others still have where they were may be new ones here.
  assert.equal(after(list('Quests', 'Go'), 'Quests', list('Go', 'Go')), 'Go');
  // `Shop` is 80 units long. No further than that, in what held it before, it is the same thing.
  const aside = other => after(home('Shop'), 'Shop', home('Shop').with(2, other));
  assert.equal(aside(label('shop', 'Store', 480, 860)), 'Store');
  for (const other of [
    label('shop', 'Store', 420, 720),
    label('store', 'Store', 480, 860),
    picture('shop', 'store_png', 480, 860)
  ])
    assert.equal(aside(other), null);
  // Of two that are there now, the nearer one is it.
  const [near, far] = [label('shop', 'Store', 440, 840), label('shop', 'Depot', 480, 880)];
  for (const both of [
    [near, far],
    [far, near]
  ])
    assert.equal(after(home('Shop'), 'Shop', home('Shop').toSpliced(2, 1, ...both)), 'Store');
});

test('steps learn how to ask for it from now on', () => {
  const [before, now] = [stageWith(...home('Shop')), stageWith(...home('Store'))],
    anew = what =>
      askedAnew(what, { told: before, node: node(before, 'Shop') }, { told: now, node: node(now, 'Store') });
  const node = (told, text) => findOnStage(told, text);
  assert.deepEqual(anew('Shop'), { what: 'Store', names: [['Shop', 'Store']] });
  assert.deepEqual(anew({ text: 'Shop', near: 'Set sail' }).what, { text: 'Store', near: 'Set sail' });
  // Of words with a number in them only those change that are the same every time.
  const [coins, gold] = [stageWith(label('coins', 'Coins 60', 20, 20)), stageWith(label('coins', 'Gold 60', 20, 20))],
    [was, is] = [node(coins, 'Coins 60'), node(gold, 'Gold 60')];
  assert.deepEqual(askedAnew({ has: 'Coins' }, { told: coins, node: was }, { told: gold, node: is }).what, {
    has: 'Gold'
  });
  // What is asked for beside something else follows that.
  const row = (...words) => stageWith(...words.map((text, n) => label(`t${n}`, text, 20 + 200 * n, 40))),
    [old, next] = [row('Oil', 'Buy'), row('Lamp oil', 'Buy')];
  assert.deepEqual(
    askedAnew(
      { text: 'Buy', near: 'Oil' },
      { told: old, node: findOnStage(old, 'Buy') },
      { told: next, node: findOnStage(next, 'Buy') }
    ),
    { what: { text: 'Buy', near: 'Lamp oil' }, names: [['Oil', 'Lamp oil']] }
  );
});

test('the later version waits for what the earlier one saw at the same moment', async () => {
  const trail = createTrail(),
    asked = trail.seen('until "Shop" 1', 2);
  trail.tell('until "Shop" 1', 0, undefined);
  trail.tell('until "Shop" 1', 2, 'the button');
  assert.equal(await asked, 'the button');
  // The earlier one found it at once and went on. Then that is what counts.
  trail.end('until "Shop" 1', 2);
  assert.equal(await trail.seen('until "Shop" 1', 40), 'the button');
  // Nobody waits for a version that has ended.
  const late = trail.seen('until "Map" 1', 0);
  trail.over();
  assert.equal(await late, undefined);
});

test('what the earlier version showed there before is no new name, it has only not changed yet', () => {
  const trail = createTrail(),
    turn = (text, y = 400) => ({ class: 'Label', id: 'turn', text, at: [200, y, 200, 24] });
  trail.showed(stageWith(turn('Their turn')));
  assert.equal(trail.knew(turn('Their turn'), turn('Your turn')), true);
  // Also while it moves, wherever it was seen before.
  assert.equal(trail.knew(turn('Their turn', 500), turn('Your turn')), true);
  assert.equal(trail.knew(turn('It is up to you'), turn('Your turn')), false);
  // The same words elsewhere are another thing, and so are those that are asked for.
  trail.showed(stageWith(turn('Go', 800)));
  assert.equal(trail.knew(turn('Go'), turn('Your turn')), false);
  trail.showed(stageWith(turn('Your turn')));
  assert.equal(trail.knew(turn('Your turn'), turn('Your turn')), false);
});

/* The time of day */

test('two versions go by the time at which the game was played before, or by a round one', async () => {
  const noted = createMeetings([1_000_233.5]),
    met = { nth: 1, day: 1_007_000 };
  assert.equal(await noted.dayOf('old', met), 1_000_233.5);
  assert.equal(await noted.dayOf('new', { ...met, day: 1_009_000 }), 1_000_233.5);
  // Its second run begins a few frames later, so that chance shows.
  assert.ok((await noted.dayOf('again', met)) > 1_000_233.5);
  // A page that is loaded once more, or a way that nobody noted.
  const second = createMeetings([]);
  assert.equal(await second.dayOf('old', { nth: 1, day: 12_345 }), 20_000);
  assert.equal(await second.dayOf('new', { nth: 1, day: 17_000 }), 20_000);
  assert.deepEqual(second.told, [20_000]);
  // Beside the original, that one has its own time, and the new game takes it over.
  const original = createMeetings();
  assert.equal(await original.dayOf('old', { nth: 1, day: 12_345 }), undefined);
  assert.equal(await original.dayOf('new', { nth: 1, day: 17_000 }), 12_345);
  assert.deepEqual(original.told, [12_345]);
});

/* Two versions that are played */

/** A picture of a small screen in one shade. */
function tint(shade) {
  const png = new PNG({ width: 40, height: 40 });
  png.data.fill(shade);
  return PNG.sync.write(png).toString('base64');
}
/**
 * A browser as far as a look at two versions needs one: the page of a game holds what it answers to each question, and its
 * `picture`. `later` is what else it answers from some frame on, `asked` where its address has a parameter, and `lacks`
 * names the files that it does not find. The module tells with what it was started, and which addresses it went to.
 */
const standInBrowser = () => `
export const started = [], visited = [];
const open = () => {
  const tell = {};
  let says, frames;
  const page = {
    look: () => says?.picture ?? '${tint(200)}',
    mouse: { move() {}, down() {}, up() {} },
    on: (name, run) => void (tell[name] = run),
    addInitScript() {},
    async goto(url) {
      const { search, searchParams } = new URL(url),
        { asked = {}, ...rest } = await (await fetch(url)).json();
      visited.push(search);
      says = Object.assign(rest, ...[...searchParams.keys()].map(name => asked[name]));
      frames = 0;
      for (const file of says.lacks ?? []) tell.response({ status: () => 404, url: () => new URL(file, url).href });
    },
    evaluate: async (run, given) => {
      if (/compare\\.step/.test(run)) {
        frames += given;
        for (const [from, more] of says.later ?? []) if (frames >= from) Object.assign(says, more);
      }
      if (/compare\\.meet/.test(run)) return says.met ? undefined : ((says.met = true), { nth: 1, day: says.day ?? 12345 });
      const day = given?.day ?? given;
      if (/setDay/.test(run) && typeof day === 'number') says.describeGame.tree.children[0].text = 'at ' + day;
      return says[run.name] ?? null;
    }
  };
  return page;
};
const newContext = async () => {
  const page = open();
  return {
    newPage: async () => page,
    newCDPSession: async () => ({ send: async () => ({ data: page.look?.() }) }),
    close: async () => {}
  };
};
export const chromium = {
  launch: async ({ args }) => {
    started.push(args);
    return { version: () => '1.0', newContext, close: async () => {} };
  }
};
`;
const clock = label('clock', 'at', 10, 10),
  /** A page that shows some things. The first one tells the time that it was given. */
  pageOf = (...children) => ({
    ...{ gameState: { ready: true }, stageState: 'none', describeGame: stageWith(clock, ...children) }
  }),
  /** Plays steps in two versions of a game. */
  played = (dir, steps, more) =>
    reviewChange({
      ...{
        playwright: path.join(dir, 'playwright.mjs'),
        before: path.join(dir, 'earlier'),
        game: path.join(dir, 'now')
      },
      ...{ steps: steps.map(name => path.join(dir, `${name}.mjs`)), project: dir, view: '40x40', page: {} },
      ...{ change: { from: ['the last version', '上次记下的样子'] }, ...more }
    });

test('steps go on with other words, and with the ones that were noted', async t => {
  const dir = folder(t, {
    ...{ 'playwright.mjs': standInBrowser(), 'shop.mjs': '' },
    ...{ 'earlier/index.html': pageOf(...home('Shop')), 'now/index.html': pageOf(...home('Store')) },
    'shop.mjs': `export default async player => {
      if (!(await player.shows('Shop'))) throw new Error('nobody told');
      await player.until('Shop', { within: 4 });
      await player.shot('home');
    };\n`
  });
  const first = await played(dir, ['shop'], { out: path.join(dir, 'one') });
  assert.deepEqual([first.failures.old, first.failures.new, first.stops], [[], [], []]);
  assert.deepEqual(
    first.renamed.map(({ steps, what, now }) => [steps, what, now]),
    [['shop', 'Shop', 'Store']]
  );
  // Steps that need another name are a change, even when no picture shows it.
  assert.equal(first.status, 'different');
  put(dir, { 'design/play.json': { names: [['Shop', 'Store']], days: { shop: [777] } } });
  const second = await played(dir, ['shop'], { out: path.join(dir, 'two') });
  assert.equal(second.renamed, undefined);
  // Both were given the time that was noted.
  assert.deepEqual(second.starts[0].days, [777]);
  const clocks = out =>
    ['old', 'new'].map(side => read(path.join(dir, out, `${side}-home.json`)).tree.children[0].text);
  assert.deepEqual(clocks('two'), ['at 777', 'at 777']);
  // The migration also noted how late it was at each place of the steps, for both of them.
  const moment = { momentOf: { ages: [], now: 0, rest: 0, random: 1, day: 5 } };
  put(dir, {
    'design/courses.json': { shop: { steps: 'other steps', places: [['shot home 1', 3, 900, 5]] } },
    'earlier/index.html': { ...pageOf(...home('Shop')), ...moment },
    'now/index.html': { ...pageOf(...home('Store')), ...moment }
  });
  await played(dir, ['shop'], { out: path.join(dir, 'three') });
  assert.deepEqual(clocks('three'), ['at 900', 'at 900']);
  // It is for those that come later, and this look at two versions does not change it.
  assert.equal(fs.existsSync(path.join(dir, 'three/courses.json')), false);
});

test('a look takes as many frames as were noted, as long as the steps are the ones that took them', async t => {
  const game = {
      ...{ ...pageOf(...home('Shop')), later: [[30, pageOf(label('night', 'Good night', 200, 400))]] },
      momentOf: { ages: [], now: 0, rest: 0, random: 1, day: 5 }
    },
    dir = folder(t, {
      ...{ 'playwright.mjs': standInBrowser(), 'home.mjs': 'export default player => player.shot("home");\n' },
      ...{ 'earlier/index.html': game, 'now/index.html': game }
    }),
    [{ print }] = await loadSteps(path.join(dir, 'home.mjs'), 'REVIEW_INPUT'),
    /** Whether it is night in each version, where the earlier one was pictured after 40 frames then. */
    isNight = async steps => {
      put(dir, { 'design/courses.json': { home: { steps, places: [['shot home 1', 40, 900, 5]] } } });
      await played(dir, ['home'], { out: path.join(dir, steps) });
      return ['old', 'new'].map(side =>
        /Good night/.test(JSON.stringify(read(path.join(dir, steps, `${side}-home.json`))))
      );
    };
  assert.deepEqual(await isNight(print), [true, true]);
  // The same place may come at another time in other steps.
  assert.deepEqual(await isNight('others'), [false, false]);
});

// Break caught: only the earlier version went the course that was noted. Where hardly a word comes to the stage, nobody
// told the present one, and a game that nobody had changed was said to be different.
test('the present version goes the noted course beside the earlier one, however little comes to the stage', async t => {
  // The words have been there for long, and are no new ones.
  const words = ['Lantern Quay', 'Set sail', 'Shop'].map(text => [text, 500]),
    darkAt = frame => ({
      ...{ ...pageOf(...home('Shop')), picture: tint(200) },
      ...{ momentOf: { ages: words, now: 0, rest: 0, random: 1, day: 5 } },
      later: [[frame, { ...pageOf(...home('Night')), picture: tint(60) }]]
    }),
    dir = folder(t, {
      'playwright.mjs': standInBrowser(),
      'home.mjs': `export default async player => {
        await player.shot('start');
        await player.step(60);
        await player.shot('end');
      };\n`
    }),
    [{ print }] = await loadSteps(path.join(dir, 'home.mjs'), 'REVIEW_INPUT');
  // By the steps the end is pictured after 102 frames. When it was noted, the game took as many, or left out some of
  // them, or took more.
  for (const [frames, dark, isDark] of [
    [102, 98, true],
    [52, 98, false],
    [140, 120, true]
  ]) {
    const places = [
      ['shot start 1', 0, 900, 5],
      ['shot end 1', frames, 950, 5]
    ];
    put(dir, { 'design/courses.json': { home: { steps: print, places } } });
    put(dir, { 'earlier/index.html': darkAt(dark), 'now/index.html': darkAt(dark) });
    const out = path.join(dir, String(frames)),
      { status, failures } = await played(dir, ['home'], { out });
    assert.deepEqual([status, failures.old, failures.new], ['same', [], []], frames);
    for (const side of ['old', 'new'])
      assert.equal(
        JSON.stringify(read(path.join(out, `${side}-end.json`))).includes('Night'),
        isDark,
        `${side} ${frames}`
      );
  }
});

// Break caught: every screen left four pictures or more that nobody looks at, and a large game ten gigabytes of them.
test('what was pictured for the judge alone goes away, unless somebody may want to see why two screens differ', async t => {
  const game = shade => ({ ...pageOf(...home('Shop')), picture: tint(shade) }),
    dir = folder(t, {
      ...{ 'playwright.mjs': standInBrowser(), 'home.mjs': 'export default player => player.shot("home");\n' },
      'earlier/index.html': game(200)
    });
  for (const [shade, status, more] of [
    [200, 'same', 0],
    [60, 'different', 4]
  ]) {
    put(dir, { 'now/index.html': game(shade) });
    const out = path.join(dir, status),
      { screens } = await played(dir, ['home'], { out }),
      names = fs.readdirSync(out);
    assert.equal(screens.list[0].status, status);
    for (const name of ['old-home.png', 'new-home.png', 'old-home.json', 'new-home.json'])
      assert.ok(names.includes(name));
    assert.equal(names.filter(name => /^(?:old|new)-home_\d+\.png$/.test(name)).length, more, status);
  }
});

// Break caught: it had another name in the present version and stayed for longer there, but the steps went on as soon as
// the one in the earlier version was gone.
test('steps wait until a thing is gone, also when it has another name and stays for longer now', async t => {
  const game = (words, frame) => ({
    ...pageOf(...home('Shop'), label('turn', words, 240, 400)),
    later: [[frame, pageOf(...home('Shop'))]]
  });
  for (const [words, frame] of [
    ['Please wait', 40],
    ['Please wait', 50],
    ['Loading', 50]
  ]) {
    const dir = folder(t, {
        ...{ 'playwright.mjs': standInBrowser(), 'earlier/index.html': game('Loading', 40) },
        'now/index.html': game(words, frame),
        'load.mjs': `export default async player => {
          await player.until('Loading');
          await player.gone('Loading', { within: 60 });
          await player.shot('end');
        };\n`
      }),
      { failures } = await played(dir, ['load'], { out: path.join(dir, 'out') });
    assert.deepEqual([failures.old, failures.new], [[], []]);
    assert.doesNotMatch(
      JSON.stringify(read(path.join(dir, 'out/new-end.json'))),
      new RegExp(words),
      `${words} ${frame}`
    );
  }
});

// Break caught: a button had another name and turned into other words once it was pressed. The steps took those words for
// the button, waited in vain until it was gone, and noted a name for it that would have ended them ever after.
test('a thing with another name is gone as soon as it says something else', async t => {
  const at = words => pageOf(...home('Shop'), label('get', words, 240, 400)),
    game = (first, frame, then) => ({ ...at(first), later: [[frame, at(then)]] });
  for (const [first, frame, then] of [
    ['Claim', 40, 'Claimed'],
    ['Collect', 40, 'Claimed'],
    ['Collect', 38, 'Claimed'],
    ['Collect', 50, 'Claimed'],
    ['Collect', 40, 'Collected']
  ]) {
    const dir = folder(t, {
        ...{ 'playwright.mjs': standInBrowser(), 'earlier/index.html': game('Claim', 40, 'Claimed') },
        'now/index.html': game(first, frame, then),
        'claim.mjs': `export default async player => {
          await player.until('Claim', { within: 60 });
          await player.gone('Claim', { within: 60 });
          await player.shot('end');
        };\n`
      }),
      { failures, renamed = [] } = await played(dir, ['claim'], { out: path.join(dir, 'out') });
    assert.deepEqual([failures.old, failures.new], [[], []], `${first} ${frame}`);
    assert.deepEqual(
      [...new Set(renamed.map(one => `${one.what} ${one.now}`))],
      first === 'Claim' ? [] : ['Claim Collect'],
      `${first} ${frame}`
    );
  }
});

// Break caught: a countdown with another name was taken for gone as soon as its number changed, and the second of two
// buttons as soon as anybody looked, because the first one had another name than it.
test('a thing with another name is there for as long as that name is', async t => {
  const at = (...labels) => pageOf(...home('Shop'), ...labels.map(([words, y]) => label('get', words, 240, y))),
    game = (first, ...later) => ({ ...at(...first), later: later.map(([frame, ...labels]) => [frame, at(...labels)]) }),
    dir = folder(t, {
      'playwright.mjs': standInBrowser(),
      'count.mjs': `export default async player => {
        await player.until({ has: 'Left' });
        await player.gone({ has: 'Left' }, { within: 90 });
        await player.shot('end');
      };\n`,
      'two.mjs': `export default async player => {
        for (let n = 0; n < 2; n++) {
          await player.until('OK', { within: 90 });
          await player.gone('OK', { within: 90 });
        }
        await player.shot('end');
      };\n`
    });
  for (const [way, earlier, now] of [
    [
      'count',
      game([['Left 6 s', 400]], [20, ['Left 5 s', 400]], [40]),
      game([['Still 6 s', 400]], [20, ['Still 5 s', 400]], [52])
    ],
    [
      'two',
      game([['OK', 300]], [20], [30, ['OK', 500]], [50]),
      game([['Got it', 300]], [20], [30, ['Take it', 500]], [66])
    ]
  ]) {
    put(dir, { 'earlier/index.html': earlier, 'now/index.html': now });
    const { failures } = await played(dir, [way], { out: path.join(dir, `out-${way}`) });
    assert.deepEqual([failures.old, failures.new], [[], []], way);
    const seen = fs.readFileSync(path.join(dir, `out-${way}/new-end.json`), 'utf8');
    assert.match(seen, /Set sail/);
    assert.doesNotMatch(seen, /Still|Take it/, way);
  }
});

// Break caught: a version that was a frame late was told to call `Your turn` `Their turn` from now on.
test('words that change a little sooner or later than before are no new name', async t => {
  const turn = words => pageOf(...home('Shop'), ...(words ? [label('turn', words, 240, 400)] : [])),
    /** Its words change at a frame. */
    game = (first, frame, then) => ({ ...turn(first), later: [[frame, turn(then)]] }),
    way = body => `export default async player => { ${body} await player.shot('end'); };\n`,
    dir = folder(t, {
      ...{ 'playwright.mjs': standInBrowser(), 'earlier/index.html': game('Their turn', 40, 'Your turn') },
      ...{ 'until.mjs': way("await player.until('Your turn', { within: 60 });") },
      ...{ 'gone.mjs': way("await player.gone('Their turn', { within: 60 });") },
      // The earlier one has changed by the time the steps look for it.
      ...{ 'later.mjs': way("await player.step(45); await player.until('Your turn', { within: 60 });") }
    }),
    look = async (out, now, steps = ['until', 'gone', 'later']) => {
      put(dir, { 'now/index.html': now });
      const { status, renamed, failures } = await played(dir, steps, { out: path.join(dir, out) });
      return [status, renamed?.map(one => [one.steps, one.what, one.now]), failures.new.length];
    };
  for (const frame of [34, 52])
    assert.deepEqual(await look(`at-${frame}`, game('Their turn', frame, 'Your turn')), ['same', undefined, 0]);
  // A turn that never comes is no new name either, or nobody would hear that the game is stuck.
  assert.deepEqual(await look('never', turn('Their turn'), ['until', 'later']), ['different', undefined, 2]);
  // What was found under another name is waited for under that one, until it is gone.
  put(dir, {
    'earlier/index.html': game('Loading', 40),
    'load.mjs': way("await player.until('Loading'); await player.gone('Loading', { within: 60 });")
  });
  assert.deepEqual(await look('load', game('Please wait', 36), ['load']), [
    ...['different', [['load', 'Loading', 'Please wait']], 0]
  ]);
  assert.doesNotMatch(fs.readFileSync(path.join(dir, 'load/new-end.json'), 'utf8'), /Please wait/);
});

test('one name of the steps may have become several, and each is found where it stands', async t => {
  const box = (...words) =>
      pageOf(...home('Shop'), ...words.map((text, n) => label(`ok${n}`, text, 200, 300 + 100 * n))),
    names = [
      ['OK', 'Got it'],
      ['OK', 'Claim']
    ],
    dir = folder(t, {
      ...{ 'playwright.mjs': standInBrowser(), 'design/play.json': { names } },
      ...{ 'earlier/index.html': { ...box('Got it'), later: [[90, box('Claim')]] } },
      'news.mjs': `export default async player => {
        await player.until('OK', { within: 4 });
        await player.shot('news');
        await player.step(60);
        await player.until('OK', { within: 4 });
        await player.shot('prize');
      };\n`
    }),
    look = async (out, now, more) => {
      put(dir, { 'now/index.html': now });
      const { failures, renamed } = await played(dir, ['news'], { out: path.join(dir, out), ...more });
      return [failures.old, failures.new, renamed];
    };
  assert.deepEqual(await look('same', { ...box('Got it'), later: [[90, box('Claim')]] }), [[], [], undefined]);
  // The one of them that changed again is replaced, and the other one stays.
  const [, , renamed] = await look('again', { ...box('Got it'), later: [[90, box('Take it')]] });
  assert.deepEqual(renamed, [
    { steps: 'news', what: 'OK', now: 'Take it', names: [['Claim', 'Take it']], was: 'Claim' }
  ]);
  // Where both stand on the screen, the steps mean the one that lies on top.
  put(dir, { 'earlier/index.html': box('Got it', 'Claim') });
  const [, , [last]] = await look('both', box('Fine', 'Take it'));
  assert.deepEqual([last.now, last.was], ['Take it', 'Claim']);
  // An earlier version that is not the last one has the names that it had.
  put(dir, { 'design/play.json': { names: [['OK', 'Take it']] }, 'then/design/play.json': { names } });
  assert.deepEqual(await look('older', box('Got it', 'Take it'), { earlier: path.join(dir, 'then') }), [
    [],
    [],
    undefined
  ]);
});

test('steps that end at the same place in both versions are not the fault of the change', async t => {
  const look = what => `export default async player => {
      await player.shot('home');
      await player.until(${JSON.stringify(what)}, { within: 2 });
      await player.shot('end');
    };\n`,
    dir = folder(t, {
      ...{
        'playwright.mjs': standInBrowser(),
        'gold.mjs': look({ picture: 'gold_png' }),
        'fine.mjs': look('Set sail')
      },
      ...{ 'earlier/index.html': pageOf(...home('Shop')), 'now/index.html': pageOf(...home('Shop')) }
    }),
    both = await played(dir, ['gold', 'fine'], { out: path.join(dir, 'both') });
  assert.equal(both.status, 'incomplete');
  assert.deepEqual(
    both.stops.map(({ name, both: same, old, new: now }) => [name, same.length, old.length, now.length]),
    [['gold', 1, 0, 0]]
  );
  assert.match(fs.readFileSync(path.join(dir, 'both/review.txt'), 'utf8'), /stop at the same place in both versions/);
  assert.match(fs.readFileSync(path.join(dir, 'both/index.html'), 'utf8'), /没有查完[^]*两个版本都停在同一处/);
  // Only the present one ends early: that is a change.
  put(dir, { 'now/index.html': pageOf(...home('Shop').filter(one => one.id !== 'go')) });
  const broken = await played(dir, ['gold', 'fine'], { out: path.join(dir, 'broken') });
  assert.equal(broken.status, 'different');
  assert.deepEqual(
    broken.stops.map(({ name, both: same, new: now }) => [name, same.length, now.length]),
    [
      ['gold', 1, 0],
      ['fine', 0, 1]
    ]
  );
  // Steps that take no picture are of no use to either.
  put(dir, { 'none.mjs': 'export default async () => {};\n' });
  const none = await played(dir, ['none'], { out: path.join(dir, 'none') });
  assert.deepEqual([none.status, none.stops[0].both.length], ['incomplete', 1]);
});

test('a single way is not named in front of what stopped it', () => {
  assert.deepEqual(stopsOf({ steps: ['a'], failures: { old: ['shop: gone'], new: ['shop: gone', 'more'] } }), [
    { name: 'a', both: ['shop: gone'], old: [], new: ['more'] }
  ]);
  assert.deepEqual(stopsOf({ steps: ['a', 'b'], failures: { old: ['b: gone'], new: [] } }), [
    { name: 'b', both: [], old: ['gone'], new: [] }
  ]);
});

/* What the owner of the game reads */

test('why a way ended is told without any names of the code', () => {
  const line = 'Error: Nothing on the stage shows {"picture":"lantern_png"}. |     at 01.mjs:18';
  assert.deepEqual(whyStopped(line), [
    'the picture lantern_png is nowhere on the screen',
    '画面上找不到图片 lantern_png'
  ]);
  for (const [told, zh] of [
    ['shop: Nothing on the stage shows "Shop". | at x', '画面上找不到“Shop”'],
    ['Error: Nothing on the stage shows {"text":"Buy","near":"Oil"}. | at x', '画面上找不到“Buy”'],
    ['Error: "Go" lies behind #mask "Wait". | at x', '“Go”被别的东西挡住，点不到'],
    ['Error: The stage still shows "Loading". | at x', '“Loading”一直没有消失'],
    ['Error: The time ran out. Pass --seconds for more.', '时间用完了，还没有走完'],
    ['The page no longer answered.', '游戏卡住不动了'],
    ['The game did not start: The save is too old.', '游戏没有启动起来：The save is too old.'],
    ['page.goto: Timeout 3000ms exceeded.', '网页没有打开'],
    ['They took no picture. Is an `await` missing?', '步骤里没有拍下任何画面'],
    ['TypeError: x is null | at x', '中途出错：x is null']
  ])
    assert.equal(whyStopped(told)[1], zh);
});

test('the words of the game itself stay as they are where two versions are told apart', () => {
  assert.deepEqual(asChange(['The original does not say “the original”', '比原作晚出来，原版写着“原版”']), [
    'The earlier version does not say “the original”',
    '比改动前晚出来，改动前写着“原版”'
  ]);
});

/** Words as they stand in a command: a terminal of Windows would end them at a quotation mark. */
const typed = words => (process.platform === 'win32' ? words.replace(/“([^”]*)”/g, '「$1」') : words);
const WAYS = {
  '01-shop.mjs': `// Found by \`egret-migrate study --explore\`: what it presses comes from what it saw.
export default async player => {
  await player.shot('home');
  await player.tapOn('Shop');
  await player.shot('shop');
  await player.tapOn((await player.shows('Buy')) ? 'Buy' : '买');
  await player.shot('bought');
};
`,
  'x-old.mjs': '// 带着旧存档回来的老玩家\nexport default async player => player.shot("home");\n',
  'x-lost.mjs': '// 输掉一局\nexport default async player => player.shot("end");\n'
};
const PLACE = [400, 820, 80, 30],
  screen = (steps, name, more = {}) => ({
    ...{ name: `${steps}: ${name}`, steps, file: `${steps}_${name}`, status: 'same', words: [], regions: [] },
    ...more
  }),
  shop = { kind: 'replaced', words: 'Shop', now: '商店', at: [402, 822], status: 'different' },
  moon = { kind: 'other', at: [460, 60, 120, 120], status: 'different' };
/** What a look at two versions found, and what its owner is told of it. */
function looked(t, list, more = {}) {
  const dir = folder(t, WAYS),
    failures = { old: [], new: [], again: [], ...more.failures },
    review = {
      ...{ status: 'different', view: '640x960@1', steps: ['01-shop', 'x-old', 'x-lost'], renamed: [], states: [] },
      ...{ errors: { old: [], new: [] }, sounds: { status: 'same', notes: [], old: [], new: [] } },
      ...{ change: { from: ['the version that was kept last', '上次记下的样子'] }, ...more },
      ...{ failures, screens: { list } }
    };
  review.stops = stopsOf(review);
  const files = Object.keys(WAYS).map(name => path.join(dir, name)),
    changes = changesIn(review, files),
    page = (options = {}) =>
      changePage(review, changes, {
        title: 'Quay <7>',
        project: '/games/quay',
        migration: '/games/quay-migration',
        canAsk: true,
        chinese: true,
        ...options
      });
  return { ...{ review, changes, page }, told: toldOf(changes, true), head: headOf(review, changes, true) };
}

test('a change is told once, however many screens show it', t => {
  const words = { status: 'different', words: [shop], regions: [{ kind: 'other', at: PLACE, status: 'different' }] },
    { told, head, page, changes } = looked(t, [
      screen('01-shop', 'home', words),
      screen('01-shop', 'shop', { ...words, slower: 3 }),
      screen('x-old', 'home', { status: 'different', regions: [moon] }),
      // The same moon, a little larger in another light.
      screen('x-lost', 'end', { status: 'different', regions: [{ ...moon, at: [450, 60, 140, 120] }] })
    ]);
  assert.deepEqual(told.changes, [
    { text: '右下角的“Shop”变成了“商店”', screens: ['01-shop: home', '01-shop: shop'] },
    { text: '右上角看上去不一样', screens: ['x-old: home', 'x-lost: end'] }
  ]);
  assert.deepEqual([told.stopped, told.unseen, told.errors, head], [[], [], [], '玩家会注意到 2 处变化。']);
  const html = page();
  assert.match(html, /<title>Quay &lt;7&gt;：改动检查<\/title>/);
  assert.match(html, /按下“Shop”以后/, 'a screen is called by what was pressed to come to it');
  assert.match(html, /带着旧存档回来的老玩家/);
  assert.match(html, /new-01-shop_home\.png/);
  assert.match(
    html,
    process.platform === 'win32'
      ? /auto --run &quot;\/games\/quay-migration&quot; --note &quot;右下角的「Shop」变成了「商店」，把这处改回原来的样子&quot;/
      : /auto --run &#39;\/games\/quay-migration&#39; --note &#39;右下角的“Shop”变成了“商店”，把这处改回原来的样子&#39;/
  );
  // Each of them has a command of its own: what is meant and what is a slip stand side by side.
  assert.match(html, /--note &(?:quot|#39);右上角看上去不一样，把这处改回原来的样子/);
  assert.match(html, /guard --project &(?:quot|#39);\/games\/quay&(?:quot|#39); --keep/);
  assert.doesNotMatch(html, /原[作版]|重写版|undefined|\[object|<script/);
  // Without its migration nobody can ask the tool for more.
  assert.doesNotMatch(page({ canAsk: false }), / auto --/);
  const english = page({ chinese: false });
  assert.doesNotMatch(
    english.replace(/“[^”]*”|「[^」]*」/g, '').replace(/>[^<]*带着[^<]*</g, '><'),
    /[\u4e00-\u9fff](?![^<]*<\/b>)/
  );
  assert.match(english, /A player would notice 2 changes\./);
  assert.equal(changes.things[0].keys.length, 2);
});

// Break caught: a button with other words in another place was told four times: words that are missing, words that are
// new, a place that looks different, and another name without a picture.
test('a thing with other words in another place is one change', t => {
  const gone = { kind: 'missing', words: 'Go', at: [273, 876], status: 'different' },
    came = { kind: 'extra', words: 'Sail', at: [271, 806], status: 'different' },
    was = { kind: 'looks', at: [175, 875, 287, 60], status: 'different' },
    is = { kind: 'looks', at: [175, 805, 287, 56], status: 'different' },
    both = { status: 'different', words: [gone, came], regions: [was, is] },
    list = [
      // One window hides the new place, and another one all but the edge of the old one.
      screen('01-shop', 'shop', { status: 'different', words: [gone], regions: [{ ...was, at: [175, 882, 287, 53] }] }),
      screen('01-shop', 'bought', { status: 'different', regions: [{ ...was, at: [182, 921, 273, 14] }, moon] }),
      screen('01-shop', 'home', both),
      screen('x-old', 'home', both)
    ],
    renamed = ['01-shop', 'x-old'].map(steps => ({ steps, what: 'Go', now: 'Sail', names: [['Go', 'Sail']] })),
    { told, changes, head, page } = looked(t, list, { renamed }),
    [joined] = changes.things;
  assert.deepEqual(told.changes, [
    {
      text: '下方的“Go”变成了“Sail”，位置也挪了',
      screens: ['01-shop: home', '01-shop: shop', 'x-old: home', '01-shop: bought']
    },
    { text: '右上角看上去不一样', screens: ['01-shop: bought'] }
  ]);
  assert.equal(head, '玩家会注意到 2 处变化。');
  // The first picture shows both places, and the screens that show one of them follow.
  assert.deepEqual(
    [joined.at['01-shop: home'], joined.at['01-shop: shop']],
    [
      [175, 805, 287, 130],
      [175, 882, 287, 53]
    ]
  );
  assert.ok(page().includes(typed('下方的“Go”变成了“Sail”，位置也挪了，把这处改回原来的样子')));
  assert.match(page({ chinese: false }), /“Go” at the bottom says “Sail” now, and stands in another place/);
  // What only looks otherwise around both, and words that nobody knows to be the same thing, stay by themselves.
  const wide = { ...was, at: [100, 700, 460, 250] },
    apart = looked(t, [...list, screen('x-lost', 'end', { status: 'different', regions: [wide] })], { renamed });
  assert.deepEqual(apart.told.changes.at(-1), { text: '下方看上去不一样', screens: ['x-lost: end'] });
  assert.deepEqual(
    looked(t, list).told.changes.map(one => one.text),
    ['下方少了文字“Go”', '下方多了文字“Sail”', '下方看上去不一样', '右上角看上去不一样']
  );
});

// Break caught: somebody mistyped one price, and was told of 13 changes. Seven of them were the coins, once for each
// amount that was seen, and once more for the digits that look otherwise.
test('a number that is another one from then on is one change, whatever it says on each screen', t => {
  const count = (words, now, at) => ({
      ...{ kind: 'replaced', words, now, at, object: `#count "${words}"`, status: 'different' }
    }),
    price = count('80', '8', [435, 536]),
    digits = { kind: 'looks', at: [343, 291, 28, 21], status: 'different', old: ['#count "Coins 20"'], new: [] },
    { told, page } = looked(
      t,
      [
        screen('01-shop', 'home', { status: 'different', words: [price] }),
        screen('01-shop', 'shop', {
          status: 'different',
          words: [price, count('20', '12', [76, 31]), count('Coins 20', 'Coins 12', [268, 289])],
          regions: [digits]
        }),
        ...['115', '80', '1,020', '7'].map((was, n) =>
          screen('01-shop', `bought ${n}`, {
            status: 'different',
            words: [count(was, String(Number(was.replace(',', '')) + 72), [79, 31])]
          })
        )
      ],
      { renamed: [{ steps: '01-shop', what: 'Coins 280', now: 'Coins 352', names: [['Coins 280', 'Coins 352']] }] }
    );
  assert.deepEqual(
    told.changes.map(one => [one.text, one.screens.length]),
    [
      ['左上角的“20”变成了“12”，“115”变成了“187”，“80”变成了“152”，另外还有 2 个', 5],
      ['右边的“80”变成了“8”', 2],
      ['上方的“Coins 20”变成了“Coins 12”，“Coins 280”变成了“Coins 352”', 1]
    ]
  );
  // The picture shows the digits, and not the corner of the line in which they stand.
  assert.match(page(), /上方的“Coins 20”[^]*?<i style="left:\d+px;top:\d+px;width:38px;height:31px">/);
});

test('things at one corner are not one thing because they read alike', t => {
  const other = { ...moon, at: [440, 10, 60, 30] },
    { told } = looked(t, [
      screen('01-shop', 'home', { status: 'different', regions: [moon] }),
      screen('x-old', 'home', { status: 'different', regions: [other] })
    ]);
  assert.deepEqual(
    told.changes.map(one => [one.text, one.screens.length]),
    [
      ['右上角看上去不一样', 1],
      ['右上角看上去不一样', 1]
    ]
  );
  // The terminal has no pictures that would tell them apart.
  const lines = lastLines(
    'guard',
    { status: 'different', report: '/r.html', ...told },
    { chinese: true, isPerson: true }
  );
  assert.equal(lines.join('\n').match(/右上角看上去不一样/g).length, 1);
  assert.match(lines.join('\n'), /右上角看上去不一样（2 幅画面）/);
});

test('one mistake that ends many ways is told once, before all else', t => {
  const why = 'Error: Nothing on the stage shows {"picture":"close_png"}. | at x',
    gone = ['Quests', 'Sail 5 times', 'Score 200', 'Claim 60'].map((words, n) => ({
      ...{ kind: 'missing', words, at: [120, 200 + 40 * n], status: 'different' }
    })),
    { told, head, page } = looked(
      t,
      [
        screen('01-shop', 'home', { status: 'different', regions: [moon] }),
        screen('01-shop', 'shop', {
          ...{ status: 'different', words: gone, regions: [{ at: [80, 160, 480, 640], status: 'different' }] }
        }),
        screen('01-shop', 'bought', { status: 'missing', on: 'old' }),
        screen('x-old', 'home', { status: 'missing', on: 'old' }),
        screen('x-lost', 'end', { status: 'different', regions: [moon] })
      ],
      {
        failures: { new: [`01-shop: ${why}`, `x-old: ${why}`, 'x-old: quests: Nothing on the stage shows "+5".'] },
        errors: {
          old: ['exception: Error: known | at a'],
          new: [
            'exception: Error: known | at a',
            'exception: Error: no quest | at b',
            'exception: Error: no quest | at c'
          ]
        }
      }
    );
  assert.equal(head, '一共 3 条走法，现在的游戏有 2 条走到一半就停下了。');
  assert.deepEqual(told.stopped, [
    { why: '画面上找不到图片 close_png', ways: ['Shop', '带着旧存档回来的老玩家'], steps: ['01-shop', 'x-old'] }
  ]);
  assert.deepEqual(told.errors, ['no quest']);
  // What a way shows that goes through is sure. The rest most likely comes from the mistake.
  assert.deepEqual(told.changes, [{ text: '右上角看上去不一样', screens: ['01-shop: home', 'x-lost: end'] }]);
  assert.deepEqual(told.after, [
    { text: '中间少了“Quests”、“Sail 5 times”、“Score 200”等 4 处文字', screens: ['01-shop: shop'] }
  ]);
  const html = page();
  assert.ok(html.indexOf('先看这里') < html.indexOf('变了什么'));
  const [mend, keep] = ['--note', '--keep'].map(one => html.indexOf(one));
  assert.ok(mend > 0 && mend < keep, 'to mend it comes before to keep it');
  assert.ok(html.includes(typed('游戏会报错“no quest”，把它修好')));
  assert.match(html, /old-01-shop_bought\.png/, 'the first screen that nobody gets to any more');
  const lines = lastLines(
    'guard',
    { status: 'different', report: '/r.html', ...told },
    { chinese: true, isPerson: true }
  ).join('\n');
  assert.match(
    lines,
    /^现在的游戏会报错：no quest\n有 2 条走法，现在走到一半就停下了：\n {2}画面上找不到图片 close_png：“Shop”/
  );
  assert.match(lines, /停下的走法上还有 1 处不同[^]*先修好，再查一遍/);
});

test('what neither version gets to is told as not seen, and what only the earlier one lacked as a gain', t => {
  const why = 'Error: Nothing on the stage shows "Gold". | at x',
    both = looked(t, [screen('01-shop', 'home')], {
      ...{ status: 'incomplete', failures: { old: [`01-shop: ${why}`], new: [`01-shop: ${why}`] } }
    });
  assert.deepEqual([both.told.changes, both.told.stopped, both.told.after], [[], [], undefined]);
  assert.deepEqual(both.told.unseen, [{ why: '画面上找不到“Gold”', ways: ['Shop'], steps: ['01-shop'] }]);
  assert.match(both.head, /^看到的地方都和改动前一样，不过没有全部查完：3 条走法里有 1 条/);
  assert.match(both.page(), /没有查到的[^]*不是这次改动弄坏的/);
  const gain = looked(t, [screen('x-old', 'home', { status: 'missing', on: 'new' })], {
    failures: { old: [`x-old: ${why}`] }
  });
  assert.deepEqual(gain.told.changes, [
    { text: '“带着旧存档回来的老玩家”现在走得完了，改动前走不完：画面上找不到“Gold”', screens: [] }
  ]);
});

test('sounds, values and names that no picture shows are changes as well', t => {
  const { told } = looked(t, [screen('01-shop', 'home')], {
    sounds: {
      ...{ status: 'different', old: [{}], new: [] },
      notes: [
        { kind: 'never', status: 'different', sound: 'coin_mp3', times: 2 },
        { kind: 'music', status: 'different', old: ['sea_mp3'], new: ['rain_mp3'], screens: ['01-shop: home'] },
        { kind: 'volume', status: 'close', sound: 'tap_mp3', decibels: 2, old: 1, new: 0.8 }
      ]
    },
    states: [{ name: 'x-old: save', steps: 'x-old', old: 5, new: 7, status: 'different' }],
    renamed: [{ steps: 'x-old', what: 'Set', now: '设置', names: [['Set', '设置']] }]
  });
  assert.deepEqual(
    told.changes.map(one => one.values),
    [['coin_mp3'], ['rain_mp3'], ['x-old: save'], undefined]
  );
  assert.match(told.changes[2].text, /现在是 7，改动前是 5/);
  assert.equal(told.changes[3].text, '“Set”现在是“设置”');
  assert.deepEqual(troublesOf(['missing file /a.png', 'exception: TypeError: x | at y', 'note: z']), [
    'missing file /a.png',
    'x'
  ]);
});

// Break caught: two changes to a large game were told as six. The picture of the first showed a whole dark screen, and three
// small differences to look at were those two once more.
test('a change is pictured where it is seen best, and what differs a little right there is told beside it', t => {
  const late = at => ({ kind: 'late', at, status: 'close' }),
    looks = { kind: 'looks', at: PLACE, status: 'close' },
    { told, page } = looked(t, [
      // Under a shade the words are known, and no place looks different enough.
      screen('01-shop', 'home', { status: 'different', words: [shop] }),
      screen('01-shop', 'shop', { status: 'different', words: [shop], regions: [looks] }),
      // Half in the dark only the last letters show it.
      screen('01-shop', 'bought', {
        status: 'different',
        words: [shop],
        regions: [{ ...looks, at: [421, 833, 32, 16] }]
      }),
      // The same screen of another way, and another screen.
      screen('x-old', 'shop', { status: 'close', regions: [late([402, 824, 60, 20])] }),
      screen('x-lost', 'end', { status: 'close', regions: [late([402, 824, 60, 20])] })
    ]);
  assert.deepEqual(told.changes, [
    { text: '右下角的“Shop”变成了“商店”', screens: ['01-shop: home', '01-shop: shop', '01-shop: bought'] }
  ]);
  assert.deepEqual(
    [told.small, told.beside],
    [
      [{ text: '右下角变化的早晚不一样', screens: ['x-lost: end'] }],
      [{ text: '右下角变化的早晚不一样', screens: ['x-old: shop'] }]
    ]
  );
  const html = page(),
    [, first] = /<h2>变了什么<\/h2>[^]*?<figure class="near">([^]*?)<\/figure>/.exec(html);
  assert.match(first, /old-01-shop_shop\.png[^]*<i style="left:/);
  assert.match(html, /另有 1 处小的不同，就在上面改动的地方[^]*右下角变化的早晚不一样（1 幅画面）/);
  assert.match(page({ chinese: false }), /1 small difference right where something has changed/);

  // Words that all but stand where they stood say too little of a place that differs much.
  const much = { status: 'different', regions: [{ ...looks, status: 'different' }] },
    moved = { kind: 'changed', words: 'Shop', at: [402, 822], off: [0, 2], status: 'close' };
  assert.deepEqual(
    looked(t, [screen('01-shop', 'home', { ...much, words: [moved] })]).told.changes.map(one => one.text),
    ['右下角看上去不一样']
  );
});

// Break caught: a change that all but took the music away ended with `A player would notice no change.`
test('what is worth a second look is told as that, and not as no change', t => {
  const close = (name, more) => screen('01-shop', name, { status: 'close', ...more }),
    softer = { kind: 'volume', status: 'close', sound: 'sea_mp3', decibels: -9, old: 0.6, new: 0.2 },
    { told, head, page } = looked(
      t,
      [
        close('home', { slower: 1 }),
        close('shop', { regions: [{ kind: 'chance', at: PLACE, status: 'close' }] }),
        // Where so much moves that nobody can tell, nothing was found.
        close('bought', { regions: [{ kind: 'moves', at: [0, 0, 640, 900], large: true, status: 'close' }] })
      ],
      { status: 'close', sounds: { status: 'close', old: [{}], new: [{}], notes: [softer] } }
    );
  assert.deepEqual(told.changes, []);
  assert.deepEqual(
    told.small.map(({ text, screens }) => [text, screens]),
    [
      ['比改动前晚 1 秒出现', ['01-shop: home']],
      ['右下角由随机决定的东西，这次不一样', ['01-shop: shop']],
      ['sea_mp3 轻了 9 分贝：音量 0.6 → 0.2', []]
    ]
  );
  const end = { status: 'close', report: '/r.html', ...told },
    lines = lastLines('guard', end, { chinese: true, isPerson: true }).join('\n');
  assert.equal(head, '没有大的变化。有 3 处小的不同，请看一眼。');
  assert.match(
    lines,
    /^没有大的变化。有 3 处小的不同，请看一眼：\n {2}比改动前晚 1 秒出现\n[^]*轻了 9 分贝[^]*带图的报告/
  );
  const html = page();
  assert.match(html, /<h2>小的不同，请看一眼<\/h2>[^]*比改动前晚 1 秒出现[^]*new-01-shop_home\.png/);
  assert.match(html, /声音[^]*有小的不同，见下面。/);
  assert.match(html, /一共 3 幅画面：0 幅一样，2 幅有小的不同，1 幅里一直有东西在动，只能比个大概，没有发现不同。/);
  assert.match(html, /guard --project [^<]* --keep/);
  assert.match(page({ chinese: false }), /No large change\. 3 small differences to look at\./);

  // Five seconds are a change of their own where nothing else is to be seen, and nothing is told twice.
  const late = looked(t, [
    screen('01-shop', 'home', { status: 'different', slower: 5 }),
    screen('x-old', 'home', { status: 'different', words: [shop], slower: 5 })
  ]);
  assert.deepEqual(late.told.changes, [
    { text: '比改动前晚 5 秒出现', screens: ['01-shop: home'] },
    { text: '下方的“Shop”变成了“商店”', screens: ['x-old: home'] }
  ]);
  assert.equal(late.told.small, undefined);
});

// Break caught: a button with another name in the code, or a way that ends early in both versions, and the terminal said
// that nothing is to be seen, although the music was hardly heard any more.
test('a small difference is told beside a new name in the code and beside a way that ends early', t => {
  const softer = { kind: 'volume', status: 'close', sound: 'sea_mp3', decibels: -9, old: 0.6, new: 0.2 },
    more = { sounds: { status: 'close', old: [{}], new: [{}], notes: [softer] } },
    named = { steps: '01-shop', what: { name: 'startButton' }, now: { name: 'playButton' }, names: [] },
    why = 'x-old: Error: Nothing on the stage shows "Gold". | at x',
    said = (found, chinese) => {
      const end = { status: found.review.status, report: '/r.html', ...toldOf(found.changes, chinese) };
      return lastLines('guard', end, { chinese, isPerson: true }).join('\n');
    },
    inner = looked(t, [screen('01-shop', 'home')], { ...more, renamed: [named] }),
    half = looked(t, [screen('01-shop', 'home')], {
      ...{ ...more, status: 'incomplete' },
      failures: { old: [why], new: [why] }
    });
  assert.match(inner.head, /有 1 处小的不同/);
  assert.match(
    said(inner, true),
    /^没有大的变化。有 1 处小的不同，请看一眼：\n {2}sea_mp3 轻了 9 分贝[^\n]*\n步骤里要找的东西换了内部名字：startButton → playButton/
  );
  assert.match(
    said(inner, false),
    /^No large change\. 1 small difference to look at:\n[^]*under another name: startButton → playButton/
  );
  assert.match(half.head, /^没有大的变化，有 1 处小的不同，不过没有全部查完/);
  for (const [chinese, first, wrong] of [
    [true, /^没有大的变化。有 1 处小的不同，请看一眼：\n {2}sea_mp3 轻了 9 分贝/, /都和改动前一样/],
    [false, /^No large change\. 1 small difference to look at:\n {2}sea_mp3/, /What was seen is as before/]
  ]) {
    assert.match(said(half, chinese), first);
    assert.doesNotMatch(said(half, chinese), wrong);
  }
});

// Break caught: a file that was lost was not told where another one had been missing before, and a new name in the code
// ended the command with an error that nobody explained.
test('what only the code or the network knows is told as well, and never as no change', async t => {
  const game = (more, id = 'startButton') => ({
      ...pageOf(...home('Shop').map(one => (one.id === 'go' ? { ...one, id } : one))),
      ...more
    }),
    dir = folder(t, {
      ...{ 'playwright.mjs': standInBrowser(), 'earlier/index.html': game({ lacks: ['old.png', 'both.png'] }) },
      'start.mjs': `export default async player => {
        await player.until({ name: 'startButton' }, { within: 4 });
        await player.shot('home');
      };\n`
    }),
    look = async (out, now) => {
      put(dir, { 'now/index.html': now });
      const review = await played(dir, ['start'], { out: path.join(dir, out) }),
        { status } = review,
        changes = changesIn(review, [path.join(dir, 'start.mjs')]),
        told = toldOf(changes, true),
        end = lastLines('guard', { status, report: '/r.html', ...told }, { chinese: true, isPerson: true });
      return {
        ...{ status, told, head: headOf(review, changes, true), first: end.join('\n').split('\n')[0] },
        html: changePage(review, changes, { title: 'Quay', project: dir, chinese: true })
      };
    };
  const less = await look('less', game({ lacks: ['both.png'] }));
  assert.deepEqual([less.status, less.told.errors], ['same', []]);
  assert.match(less.head, /不会注意到任何变化/);
  // As many are missing as before, and one of them is another.
  const other = await look('other', game({ lacks: ['both.png', 'new.png'] }));
  assert.deepEqual([other.status, other.told.errors], ['different', ['missing file: /new.png']]);
  assert.match(other.head, /现在的游戏会报错，改动前不会/);
  assert.match(other.first, /现在的游戏会报错：missing file: \/new\.png/);
  // The same button with the same words, by another name in the code.
  const named = await look('named', game({}, 'playButton'));
  assert.deepEqual(
    [named.status, named.told.changes, named.told.inner],
    ['different', [], [['startButton', 'playButton']]]
  );
  assert.equal(named.first, '画面没有变，只是步骤里要找的东西换了内部名字：startButton → playButton');
  assert.match(named.html, /换了内部名字，画面没有变：[^]*startButton → playButton[^]*guard --project [^<]* --keep/);
});

// Break caught: a new line in the words of a button ended the command in the middle, and PowerShell read “ as a quote.
test('a command in the report is one line that a terminal reads as it stands', t => {
  assert.equal(quoted("it's “50%” of $HOME `id`", 'linux'), "'it'\\''s “50%” of $HOME `id`'");
  assert.equal(quoted('把“Go”改成„it"s"，50% $HOME `id`\\', 'win32'), `"把「Go」改成'it's'，50％ ＄HOME ｀id｀＼"`);
  assert.equal(quotedPlace("/home/it's", 'linux'), "'/home/it'\\''s'");
  assert.equal(quotedPlace('C:\\50% x', 'win32'), '"C:\\50% x"');
  const { page } = looked(t, [
      screen('01-shop', 'home', { status: 'different', words: [{ ...shop, words: 'Set\nsail', now: "It's\non" }] })
    ]),
    commands = [...page().matchAll(/<pre><code>([^]*?)<\/code><\/pre>/g)].map(([, text]) => text);
  assert.equal(commands.length, 3);
  for (const one of commands) assert.doesNotMatch(one, /\n/);
  // What was kept already needs no command for that.
  assert.match(commands.join(), /--keep/);
  const later = page({ isKept: true });
  assert.doesNotMatch(later, /--keep/);
  assert.match(later, /这些都已经记下了，不用再记/);
  assert.match(commands.join(), /Set sail/);
});

/* What is written down */

/** A project under Git, and what a look at it found a moment ago. */
async function kept(t, look = {}) {
  const dir = folder(t, {
      'game/wing.project.json': { id: 'quay', title: 'Quay' },
      'game/design/steps/01-shop.mjs': WAYS['01-shop.mjs'],
      'game/design/ledger.json': { units: {}, differences: { '01-shop: home': '标题换成了中文' } },
      'game/design/play.json': {
        schemaVersion: 1,
        migration: '../moved',
        names: [
          ['Go', '走'],
          ['Go', '离港']
        ],
        days: { '01-shop': [7] }
      },
      'game/src/home.ts': 'one\n'
    }),
    project = path.join(dir, 'game'),
    git = (...args) => execFileSync('git', args, { cwd: project, encoding: 'utf8' }).trim();
  git('init', '-q');
  git('add', '-A');
  git('-c', 'user.name=x', '-c', 'user.email=x@localhost', 'commit', '-qm', 'Begin');
  const nothing = { changes: [], stopped: [], unseen: [], errors: [], renamed: [] },
    // It may have been looked at more than once, with another save or in another window.
    seen = async (more = {}) =>
      put(path.join(project, '.git'), {
        'egret-guard.json': {
          ...{ tree: await treeOf(project), head: git('rev-parse', 'HEAD') },
          looks: {
            usual: { ...nothing, ...look },
            ...Object.fromEntries(Object.entries(more).map(([key, one]) => [key, { ...nothing, ...one }]))
          }
        }
      });
  return { dir, project, git, seen };
}

test('what is kept comes with its reasons, so that nobody changes it back', async t => {
  const { project, git, seen } = await kept(t, {
    changes: [{ text: '“Shop”变成了“商店”', screens: ['01-shop: home', '01-shop: shop'] }],
    after: [{ text: '少了声音', screens: [], values: ['coin_mp3'] }],
    renamed: [
      ['Shop', '商店'],
      // The earlier version was found by the name of the first change.
      ['Go', '出航', '走']
    ]
  });
  assert.deepEqual(await keepProject({ project }), {
    ...{ status: 'kept', project, isNew: false, changes: [], stopped: [], unseen: [], errors: [] }
  });
  put(project, { 'src/home.ts': 'two\n' });
  put(`${project}-web`, { 'index.html': '' });
  await seen();
  const done = await keepProject({ project, language: 'zh-CN' });
  // The folder for players was made before the change.
  assert.deepEqual([done.isNew, done.changes.length, done.web], [true, 1, `${project}-web`]);
  assert.equal(git('status', '--porcelain'), '');
  assert.equal(git('log', '-1', '--format=%s'), '记下游戏现在的样子：“Shop”变成了“商店”');
  assert.deepEqual(read(path.join(project, 'design/ledger.json')).differences, {
    '01-shop: home': '标题换成了中文；你自己改的：“Shop”变成了“商店”',
    '01-shop: shop': '你自己改的：“Shop”变成了“商店”',
    coin_mp3: '你自己改的：少了声音'
  });
  // A name that changes twice is known by the last one, and nothing else is lost: `Go` stands in two places by now.
  assert.deepEqual(read(path.join(project, 'design/play.json')), {
    ...{ schemaVersion: 1, migration: '../moved', days: { '01-shop': [7] } },
    names: [
      ['Go', '离港'],
      ['Shop', '商店'],
      ['Go', '出航']
    ]
  });
});

test('a game that was changed since it was looked at is looked at before it is kept', async t => {
  const { dir, project, git, seen } = await kept(t);
  put(project, { 'src/home.ts': 'two\n' });
  await seen();
  put(project, { 'src/home.ts': 'three\n' });
  const told = [],
    gone = path.join(dir, 'none.mjs'),
    options = { project, playwright: gone, wing: gone, engine: gone, esbuild: gone, typescript: gone };
  await assert.rejects(keepProject(options, { tell: line => told.push(line) }));
  assert.match(told[0], /^The report goes to /);
  assert.notEqual(git('status', '--porcelain'), '');
  assert.equal(git('rev-list', '--count', 'HEAD'), '1');
  // What a project holds has a name that says all of it, also what Git was not told of, and its index stays as it is.
  put(project, { 'src/new.ts': 'new\n' });
  const [one, again] = [await treeOf(project), await treeOf(project)];
  assert.equal(one, again);
  assert.match(git('status', '--porcelain'), /\?\? src\/new\.ts/);
  put(project, { 'src/new.ts': 'newer\n' });
  assert.notEqual(await treeOf(project), one);
});

/** Gives Git the settings of somebody who uses this computer. */
function userOf(t, dir, ...sections) {
  put(dir, { gitconfig: ['[user]\n\tname = x\n\temail = x@localhost', ...sections].join('\n') });
  const known = process.env.GIT_CONFIG_GLOBAL;
  process.env.GIT_CONFIG_GLOBAL = path.join(dir, 'gitconfig');
  t.after(() => {
    if (known === undefined) delete process.env.GIT_CONFIG_GLOBAL;
    else process.env.GIT_CONFIG_GLOBAL = known;
  });
}

// Break caught: many guides have people on Windows set both. Then Git refused every file that the tool itself had written,
// before anything was compared, and named one that its owner had never seen.
test('a project is kept with whatever its owner told Git about the ends of lines', async t => {
  const { dir, project, git } = await kept(t);
  userOf(t, dir, '[core]\n\tautocrlf = true\n\tsafecrlf = true');
  put(project, { 'src/home.ts': 'two\n' });
  assert.match(await treeOf(project), /^[0-9a-f]{40}/);
  assert.equal(await keepOwn(project, 'Mine'), true);
  assert.deepEqual([git('log', '-1', '--format=%s'), git('status', '--porcelain')], ['Mine', '']);
});

// Break caught: what somebody never wants in Git, such as the settings of an editor, was taken for a change. Nothing was
// ever as it had been kept, and `--keep` said each time that it had written something down.
test('what its owner has Git leave out is no change of the game', async t => {
  const { dir, project, git } = await kept(t),
    head = git('rev-parse', 'HEAD');
  userOf(t, dir, `[core]\n\texcludesFile = ${path.join(dir, 'ignored').replaceAll('\\', '/')}`);
  put(dir, { ignored: '.vscode/\n' });
  put(project, { '.vscode/settings.json': '{}' });
  assert.equal((await keepProject({ project })).isNew, false);
  assert.equal(git('rev-parse', 'HEAD'), head);
  // Whoever has Git name no new files wants to keep them all the same.
  userOf(t, dir, '[status]\n\tshowUntrackedFiles = no');
  put(project, { 'src/new.ts': 'new\n' });
  await assert.rejects(keepProject({ project, playwright: path.join(dir, 'none.mjs') }));
});

// Break caught: a file with keys, which the Git of its owner overlooks everywhere, was kept with the next version of the
// game. Whoever put the project on the web later would have put the keys there too.
test('what its owner has Git overlook everywhere goes into no version that the tool keeps', async t => {
  const { dir, project, git } = await kept(t),
    run = {},
    take = () => takeByHand({ run, change: edit => edit(run), note() {} }, project, false),
    files = () => git('ls-files').split('\n');
  userOf(t, dir, `[core]\n\texcludesFile = ${path.join(dir, 'ignored').replaceAll('\\', '/')}`);
  put(dir, { ignored: '.env.local\n.vscode/\n*.psd\n' });
  const before = files();
  put(project, {
    ...{ '.env.local': 'KEY=secret\n', '.vscode/settings.json': '{}', 'art/my boat [1]/a.psd': '1' },
    ...{ 'art/my boat [1]/a.png': '1', 'src/home.ts': 'mine\n' }
  });
  await take();
  assert.deepEqual(
    files().filter(one => !before.includes(one)),
    ['art/my boat [1]/a.png']
  );
  assert.deepEqual(run.byHand, ['art/my boat [1]/a.png', 'src/home.ts']);
  // Whatever the tool keeps by itself later goes without them as well.
  put(project, { 'src/later.ts': 'later\n' });
  await keep(project, 'Later');
  await take();
  assert.deepEqual(
    files().filter(one => /env|psd|vscode|later/.test(one)),
    ['src/later.ts']
  );
});

// Break caught: a mistake was mended that no way leads to, so nobody saw a change. Nothing said that the folder for the
// web site still held the game with the mistake.
test('whoever keeps a change that nobody saw hears that the folder for players is older', async t => {
  const { dir, project, seen } = await kept(t),
    web = `${project}-web`,
    keep = async files => {
      put(project, files);
      await seen();
      return (await keepProject({ project })).web;
    };
  put(web, { 'index.html': '' });
  // What only checks the game or tells of it is not in there.
  assert.equal(await keep({ 'tests/home.test.ts': 'one\n' }), undefined);
  assert.equal(await keep({ 'src/home.ts': 'two\n' }), web);
  // It was made anew before the change was kept.
  put(project, { 'src/home.ts': 'three\n' });
  put(web, { '.egret-web.json': '{}' });
  const later = new Date(Date.now() + 60_000);
  fs.utimesSync(path.join(web, '.egret-web.json'), later, later);
  await seen();
  assert.equal((await keepProject({ project })).web, undefined);
  fs.rmSync(path.join(project, 'src/home.ts'));
  await seen();
  assert.equal((await keepProject({ project })).web, web, 'nobody can tell when it went');
  fs.rmSync(web, { recursive: true });
  assert.equal(await keep({ 'src/home.ts': 'four\n' }), undefined);
  assert.ok(fs.existsSync(dir));
});

test('how the game was played is noted without its secrets, and what is missing is asked for', async t => {
  const { dir, project } = await kept(t),
    run = {
      ...{ title: 'Quay', tool: '1.7.1', engine: '7.7.0', jobs: [], screens: {}, decisions: [], stages: [], ways: {} },
      ...{ unreachable: [], questions: [], study: { place: 'study', does: 0 }, days: { '01-shop': [123.5] } },
      ...{ usage: { turns: 1 }, notes: [], began: '2026-12-28T00:00:00Z' },
      options: {
        ...{
          source: dir,
          query: ['seed=7&openKey=33', 'token=abc', 'room=blue-lagoon'],
          storage: path.join(dir, 's.json')
        },
        ...{ language: 'zh-CN', seed: 5, online: true }
      }
    },
    folderOfRun = path.join(dir, 'game-migration'),
    courses = { '01-shop': { steps: 'abc', places: [['find "Buy" 1', 12, 99.5, 7]] } };
  put(folderOfRun, { 'run.json': run, 'courses.json': courses });
  const state = { run, folder: folderOfRun, change: act => act(), note() {}, save() {} };
  fs.mkdirSync(path.join(project, 'src/parts'));
  await handOver(state, { project, blank: { units: [] }, language: 'zh-CN' });
  const noted = read(path.join(project, 'design/play.json'));
  assert.deepEqual(noted, {
    ...{
      schemaVersion: 1,
      migration: '../game-migration',
      with: { query: ['seed=7'], seed: 5, language: 'zh-CN', online: true }
    },
    ...{ lacks: ['openKey', 'token', 'room', 'storage'], days: { '01-shop': [123.5] } },
    names: [
      ['Go', '走'],
      ['Go', '离港']
    ]
  });
  // The way that the game went beside the original, each on a line of its own.
  assert.deepEqual(read(path.join(project, 'design/courses.json')), courses);
  assert.equal(fs.readFileSync(path.join(project, 'design/courses.json'), 'utf8').split('\n').length, 4);
  // With the migration gone, whoever looks hears what they would have to give.
  fs.rmSync(folderOfRun, { recursive: true });
  const told = [],
    gone = path.join(dir, 'none.mjs'),
    options = { project, playwright: gone, wing: gone, engine: gone, esbuild: gone, typescript: gone };
  await guardProject({ ...options, query: ['room=1'] }, { tell: (_, line) => told.push(line) }).catch(() => {});
  const lacking = told.filter(line => /当初试玩时/.test(line)).join('\n');
  assert.match(lacking, /openKey/);
  assert.match(lacking, /存档/);
  assert.doesNotMatch(lacking, /room|abc|blue/);
});

/* The whole way of the command */

/** A folder with the stand-ins of every tool that the command needs. What it leaves behind elsewhere goes there too. */
function tooled(t, files) {
  const dir = folder(t, {
      ...{ 'playwright.mjs': standInBrowser(), 'engine.mjs': '', 'esbuild.js': '', 'ts/typescript.js': '' },
      ...{ 'ts/tsc.js': '', 'ts/package.json': { name: 'typescript', version: '5.9.3' }, 'tmp/keep': '', ...files }
    }),
    at = name => path.join(dir, name);
  for (const [name, value] of Object.entries({ EGRET_MIGRATE_HOME: 'home', TMPDIR: 'tmp', TEMP: 'tmp' })) {
    const before = process.env[name];
    t.after(() => (before === undefined ? delete process.env[name] : (process.env[name] = before)));
    process.env[name] = at(value);
  }
  return {
    ...{ dir, at },
    options: {
      ...{ playwright: at('playwright.mjs'), engine: at('engine.mjs'), esbuild: at('esbuild.js') },
      typescript: at('ts/typescript.js')
    }
  };
}
/** A project under Git whose page is `page.json`, and what a look at it needs. */
function guarded(t, files) {
  const { dir, at, options } = tooled(t, {
      'game/wing.project.json': { id: 'quay', title: 'Quay', width: 40, height: 40 },
      'game/design/ledger.json': { units: {} }
    }),
    project = at('game'),
    wing = fileURLToPath(new URL('../fixtures/migrate-auto/wing-of-pages.mjs', import.meta.url)),
    git = (...args) => execFileSync('git', args, { cwd: project, encoding: 'utf8' }).trim(),
    keep = version => {
      put(project, version);
      git('add', '-A');
      git('-c', 'user.name=x', '-c', 'user.email=x@localhost', 'commit', '-qm', 'Next');
    };
  git('init', '-q');
  keep(files);
  return { dir, project, git, keep, options: { ...options, project, wing } };
}

test('guard exports the earlier and current snapshots with their own engines', async t => {
  const manifest = { id: 'quay', title: 'Quay', width: 40, height: 40, engineVersion: '7.6.0' },
    { dir, project, keep, options } = guarded(t, {
      'wing.project.json': { ...manifest, engine: '7.6.0' },
      'page.json': pageOf(...home('Shop')),
      'design/steps/home.mjs': 'export default game => game.shot("home");\n'
    }),
    log = path.join(dir, 'choices.txt');
  put(dir, {
    'wing.mjs': fs
      .readFileSync(options.wing, 'utf8')
      .replace(
        'if (folderPath)',
        `if (engine) fs.appendFileSync(${JSON.stringify(log)}, id + ' ' + engine + '\\n');\n    if (folderPath)`
      ),
    'zip.mjs': fs.readFileSync(path.join(path.dirname(options.wing), 'zip.mjs'), 'utf8')
  });
  const compare = async (name, now) => {
    put(project, { 'wing.project.json': now });
    await guardProject({ ...options, wing: path.join(dir, 'wing.mjs'), out: path.join(dir, name) });
    assert.deepEqual(read(path.join(project, 'wing.project.json')), now);
  };
  const selected = { ...manifest, engine: '7.7.0' };
  await compare('changed', selected);
  // Resetting the choice in Wing leaves engineVersion in the file. Each side may be the one without a choice.
  await compare('reset', manifest);
  keep({ 'wing.project.json': manifest });
  await compare('chosen', selected);
  assert.deepEqual(fs.readFileSync(log, 'utf8').trim().split('\n'), [
    'quay-earlier 7.6.0',
    'quay 7.7.0',
    'quay-earlier 7.6.0',
    'quay default',
    'quay-earlier default',
    'quay 7.7.0'
  ]);
});

test('a look under other conditions keeps the rest of them, and is written down beside the usual one', async t => {
  // With a token in its address the game shows something else.
  const page = (shop, prize, shade) => ({
      ...{ ...pageOf(...home(shop)), picture: tint(shade) },
      asked: { token: pageOf(label('prize', prize, 200, 400)) }
    }),
    { dir, project, git, options } = guarded(t, {
      ...{
        'page.json': page('Shop', 'Bonus', 200),
        'design/steps/home.mjs': 'export default game => game.shot("home");\n'
      },
      'design/play.json': {
        ...{ with: { query: ['level=12', 'a=0'], online: true, language: 'zh-CN' }, lacks: ['token', 'openId'] }
      }
    }),
    { started, visited } = await import(pathToFileURL(options.playwright).href),
    told = [];
  put(project, { 'page.json': page('Store', 'Prize', 90) });
  const look = await guardProject(
    { ...options, query: ['a=1&token=quiet'], out: path.join(dir, 'out') },
    { tell: (_, zh) => told.push(zh) }
  );
  assert.deepEqual([...new Set(visited)], ['?level=12&a=1&token=quiet']);
  assert.deepEqual(look.review.starts[0].parameters, ['level', 'a', 'token']);
  // It has its server as it had it in the migration.
  assert.doesNotMatch(started.at(-1).join(), /host-resolver-rules/);
  assert.deepEqual(told.join('\n').match(/(?<=当初试玩时网址里带着 )\w+/g), ['openId']);
  const [prize, whole, shopping] = [
    '右下角的“Bonus”变成了“Prize”',
    '整个画面看上去不一样',
    '右下角的“Shop”变成了“Store”'
  ];
  assert.deepEqual(
    look.changes.map(one => one.text),
    [prize, whole]
  );
  // Nobody has seen the game as it usually is, so that comes first. Then each of them has its reasons.
  const done = await keepProject(options);
  assert.equal(visited.at(-1), '?level=12&a=0');
  assert.deepEqual(
    done.changes.map(one => one.text),
    [prize, whole, shopping]
  );
  assert.equal(git('status', '--porcelain'), '');
  assert.equal(
    read(path.join(project, 'design/ledger.json')).differences.home,
    [prize, whole, shopping].map(one => `你自己改的：${one}`).join('；')
  );
  // Two looks are noted, and the token of the first one is in no file.
  const noted = read(path.join(project, '.git/egret-guard.json'));
  assert.equal(Object.keys(noted.looks).length, 2);
  assert.doesNotMatch(JSON.stringify(noted), /quiet/);
});

test('a look further back finds things in each version by the names that they had there', async t => {
  const version = (shop, names) => ({
      'page.json': { ...pageOf(...home(shop)), picture: tint(shop.length * 30) },
      'design/play.json': { names }
    }),
    { dir, project, git, keep, options } = guarded(t, {
      ...version('Shop', []),
      'design/steps/shop.mjs': `// 逛一逛商店
      export default async player => {
        await player.until('Shop', { within: 4 });
        await player.shot('shop');
      };\n`
    }),
    heard = [];
  for (const name of ['Store', 'Market']) keep(version(name, [['Shop', name]]));
  const { changes, stopped, unseen, renamed, review, isKept, unchanged } = await guardProject(
    { ...options, from: 'HEAD~1', language: 'zh-CN', out: path.join(dir, 'out') },
    { tell: (_, zh) => heard.push(zh) }
  );
  assert.deepEqual([stopped, unseen, renamed], [[], [], []]);
  // A way and a version go by what people know of them, and not by a file and a number alone.
  assert.ok(heard.includes('两边同玩 逛一逛商店（第 1 条，共 1 条）'), heard.join('\n'));
  assert.match(review.change.from[0], /^the version of [A-Z][a-z]+ \d+, \d\d:\d\d: “Next” \(HEAD~1\)$/);
  assert.match(review.change.from[1], /^\d+ 月 \d+ 日 \d\d:\d\d 的版本：“Next”（HEAD~1）$/);
  // Nobody is asked to write down what is written down.
  assert.deepEqual([isKept, unchanged], [true, undefined]);
  assert.doesNotMatch(fs.readFileSync(path.join(dir, 'out/report.html'), 'utf8'), /--keep/);
  assert.equal(changes[0].text, '右下角的“Store”变成了“Market”');
  assert.equal(git('worktree', 'list').split('\n').length, 1);
  // Once the game is kept as it is now, the steps ask by the new name, and no longer by the one before it.
  put(project, { 'page.json': version('Harbour')['page.json'] });
  await guardProject({ ...options, out: path.join(dir, 'last') });
  await keepProject(options);
  assert.deepEqual(read(path.join(project, 'design/play.json')).names, [['Shop', 'Harbour']]);
  // The game has no network, unless it was moved with one or somebody asks for it.
  const { started } = await import(pathToFileURL(options.playwright).href);
  assert.match(started.at(-1).join(), /host-resolver-rules/);
  await assert.rejects(runCli(['guard', '--online', '--project', path.join(dir, 'none')]), { code: 'GUARD_INPUT' });
});

// Break caught: a look at a large game takes half an hour, and nothing said so.
// Break caught: somebody changed a sentence that none of 69 ways leads to, and read that a player would notice no change.
test('what has changed and did not show is named, so that somebody goes there', async t => {
  const page = { ...pageOf(...home('Shop')), picture: tint(200) },
    { dir, project, options } = guarded(t, {
      ...{ 'page.json': page, 'src/panel/rules.ts': 'one\n', 'tests/rules.test.ts': 'one\n', 'assets/图/a.png': 'one' },
      'design/steps/home.mjs': "// 看一眼主页\nexport default player => player.shot('home');\n"
    }),
    look = async more => {
      const out = path.join(dir, `out-${more.name}`),
        found = await guardProject({ ...options, language: 'zh-CN', ...more, out });
      return { ...found, html: fs.readFileSync(path.join(out, 'report.html'), 'utf8') };
    };
  const none = await look({ name: 'none' });
  assert.equal(none.files, undefined);
  assert.match(none.html, /玩家不会注意到任何变化。一共比了 1 幅画面。/);

  // Its tests, its notes and its steps are no part of the game. What Git was not told of yet is.
  put(project, {
    'src/panel/rules.ts': 'two\n',
    'tests/rules.test.ts': 'two\n',
    'design.md': 'two\n',
    'assets/图/b.png': ''
  });
  const unseen = await look({ name: 'unseen' });
  assert.deepEqual([unseen.changes, unseen.files], [[], ['assets/图/b.png', 'src/panel/rules.ts']]);
  assert.match(unseen.html, /走到的地方都和改动前一样，一共 1 幅画面。改过的东西没有看到。/);
  assert.match(
    unseen.html,
    /这次改过 assets\/图\/b\.png、src\/panel\/rules\.ts。要么玩家看不出来，要么没有一条走法走到那里/
  );
  assert.match(unseen.html, /让你的 AI 在 design\/steps 里加一条走到那里的步骤/);
  const said = lastLines('guard', { status: 'same', report: '/r.html', ...unseen }, { chinese: true, isPerson: true });
  assert.match(said.join('\n'), /^走到的地方都和改动前一样。\n这次改过 assets[^\n]*请自己点到那里看一眼。\n报告：/);

  // What did show is told, and beside it which files have changed: not all of it may have shown.
  put(project, { 'page.json': { ...pageOf(...home('Store')), picture: tint(120) } });
  const { changes, html } = await look({ name: 'seen' });
  assert.notEqual(changes.length, 0);
  assert.match(html, /<dt>改过的文件<\/dt><dd>assets[^<]*。下面没有提到的改动，要么玩家看不出来/);
  assert.doesNotMatch(html, /请自己点到那里看一眼/);
});

// Break caught: one way ended early in both versions, as it always did, and from then on nobody heard which files had
// changed. Where the music was a little softer, the page said first that nothing had shown, and then that.
test('files that have changed are named whatever else there is to tell', t => {
  const files = ['src/a.ts'],
    why = 'x-old: Error: Nothing on the stage shows "Gold". | at x',
    softer = { kind: 'volume', status: 'close', sound: 'sea_mp3', decibels: -9, old: 0.6, new: 0.2 },
    told = (more, found = looked(t, [screen('01-shop', 'home')], more)) => {
      const changes = { ...found.changes, files },
        given = { title: 'Quay', project: '/games/quay', migration: '/games/quay-migration', canAsk: true },
        end = { status: found.review.status, report: '/r.html', ...toldOf(changes, true) };
      return {
        html: changePage(found.review, changes, { ...given, chinese: true }),
        said: lastLines('guard', end, { chinese: true, isPerson: true }).join('\n')
      };
    },
    row = /<dt>改过的文件<\/dt><dd>src\/a\.ts。下面没有提到的改动/;
  const half = told({ status: 'incomplete', failures: { old: [why], new: [why] } });
  assert.match(half.html, row);
  assert.match(
    half.said,
    /^看到的地方都和改动前一样。\n这次改过 src\/a\.ts。[^\n]*请自己点到那里看一眼。\n有 1 条走法没有查完/
  );
  const small = told({ status: 'close', sounds: { status: 'close', old: [{}], new: [{}], notes: [softer] } });
  assert.match(small.html, row);
  assert.match(small.html, /sea_mp3 轻了 9 分贝/);
  assert.doesNotMatch(small.html, /请自己点到那里看一眼|加一条走到那里的步骤/);
  const none = told({ status: 'same' });
  assert.doesNotMatch(none.html, row);
  assert.match(none.html, /这次改过 src\/a\.ts。[^<]*请自己点到那里看一眼/);
});

// Break caught: a report took 598 MB among the temporary files, and said nothing of it.
test('a heavy report says so, and a long list of files is cut short', () => {
  const files = ['a', 'b', 'c', 'd'].map(name => `src/${name}.ts`),
    end = (more, chinese) =>
      lastLines('guard', { status: 'same', report: '/r.html', ...more }, { chinese, isPerson: true }).join('\n');
  assert.match(end({ megabytes: 598 }, true), /报告：\/r\.html\n报告所在的文件夹占 598 MB，看完可以整个删掉。$/);
  assert.match(end({ megabytes: 598 }, false), /takes 598 MB\. Delete it once you have read it\.$/);
  assert.match(end({ megabytes: 12 }, true), /报告：\/r\.html$/);
  const changes = [{ text: '第 1 处', screens: ['a'] }];
  assert.match(
    end({ status: 'different', changes, megabytes: 598 }, true),
    /带图的报告：\/r\.html\n[^\n]*598 MB[^\n]*\n这正是你想要的/
  );
  assert.match(end({ files }, true), /这次改过 src\/a\.ts、src\/b\.ts、src\/c\.ts等 4 个文件。/);
  assert.match(end({ files }, false), /This has changed: src\/a\.ts, src\/b\.ts, src\/c\.ts and 1 more\./);
});

// Break caught: whoever signs what they keep and always wants to see the signatures had one line more before what Git was
// asked for, and `guard` ended with an error of the code. With the letters of an old Windows the version had no name.
test('a version has its time and its words whatever Git was told to add to them', async t => {
  const page = shop => ({ ...pageOf(...home(shop)), picture: tint(200) }),
    { dir, project, git, options } = guarded(t, {
      'page.json': page('Shop'),
      'design/steps/home.mjs': 'export default player => player.shot("home");\n'
    });
  userOf(t, dir, '[log]\n\tshowSignature = true\n[i18n]\n\tlogOutputEncoding = gbk\n\tcommitEncoding = gbk');
  // Nobody knows this signature, and Git says so before all else.
  const signed = git('cat-file', 'commit', 'HEAD').replace(
      /\n\n[^]*$/,
      '\ngpgsig -----BEGIN SSH SIGNATURE-----\n eA==\n -----END SSH SIGNATURE-----\n\n把商店改成绿色\n'
    ),
    commit = execFileSync('git', ['hash-object', '-t', 'commit', '-w', '--stdin'], {
      ...{ cwd: project, input: signed, encoding: 'utf8' }
    }).trim();
  git('reset', '-q', '--soft', commit);
  assert.doesNotMatch(git('log', '-1', '--format=%ct %s'), /^\d/);
  const { review } = await guardProject({ ...options, language: 'zh-CN', from: 'HEAD~0', out: path.join(dir, 'out') });
  assert.match(review.change.from[1], /^\d+ 月 \d+ 日 \d\d:\d\d 的版本：“把商店改成绿色”（HEAD~0）$/);
  // Break caught: the words of a new version were marked as letters of that Windows, and nobody could read them again.
  put(project, { 'src/home.ts': 'red\n' });
  await keepOwn(project, '改成红色');
  const raw = git('cat-file', 'commit', 'HEAD');
  assert.ok(raw.endsWith('改成红色') && !/^encoding /m.test(raw), raw);
});

test('a look says how long it takes yet, as soon as one way is over', async t => {
  const steps = Object.fromEntries(
      Array.from({ length: 5 }, (_, n) => [
        `design/steps/${n}.mjs`,
        `// 第 ${n} 样\nexport default game => game.shot('home');\n`
      ])
    ),
    { dir, options } = guarded(t, { 'page.json': { ...pageOf(...home('Shop')), picture: tint(200) }, ...steps }),
    { now } = Date,
    heard = [];
  let passed = 0;
  t.mock.method(Date, 'now', () => now() + passed);
  await guardProject(
    { ...options, language: 'zh-CN', out: path.join(dir, 'out') },
    {
      tell(en, zh) {
        if (!zh.startsWith('两边同玩')) return;
        heard.push([en, zh]);
        passed += 100_000;
      }
    }
  );
  assert.equal(heard.length, 5);
  assert.match(heard[0].join(), /\(1 of 5\),.*（第 1 条，共 5 条）$/);
  assert.match(heard[4][0], /\(5 of 5\), (?:about \d+ minutes|a minute or two) to go$/);
  assert.match(heard[4][1], /（第 5 条，共 5 条），(?:大约还要 \d+ 分钟|还要一两分钟)$/);
});

test('what a look cannot show is said before it begins', async t => {
  const { dir, project } = await kept(t),
    gone = path.join(dir, 'none.mjs'),
    options = { project, playwright: gone, wing: gone, engine: gone, esbuild: gone, typescript: gone },
    heard = async more => {
      const told = [];
      await guardProject({ ...options, ...more }, { tell: (_, zh) => told.push(zh) }).catch(() => {});
      return ['和上次记下的一样', '带着一份存档', '带着 room'].filter(one => told.join('\n').includes(one));
    };
  assert.deepEqual(await heard(), ['和上次记下的一样']);
  // The migration knows from when on the AI changed something for its owner.
  put(dir, { 'moved/run.json': { since: '0123456789abcdef' } });
  const words = [];
  await guardProject(options, { tell: (_, zh) => words.push(zh) }).catch(() => {});
  assert.match(words.join('\n'), /和上次记下的一样[^\n]*加上 --from 0123456。/);
  // The migration knows of a save, whose file is gone by now.
  const save = path.join(dir, 'save.json');
  put(dir, { 'moved/run.json': { options: { storage: save } } });
  assert.deepEqual(await heard({ from: 'HEAD~0' }), ['带着一份存档']);
  put(dir, { 'save.json': {} });
  put(project, { 'src/home.ts': 'two\n' });
  assert.deepEqual(await heard(), []);
  // Without the migration the project tells what it lacks, until that is given in whatever way.
  put(project, { 'design/play.json': { migration: '../none', lacks: ['room', 'storage'] } });
  assert.deepEqual(await heard(), ['带着一份存档', '带着 room']);
  assert.deepEqual(await heard({ storage: save, query: ['a=1&room=2'] }), []);
});

// Break caught: `auto --note` keeps what it did, so `guard` alone held the game against itself from then on.
test('whoever has the game changed by a wish hears how to see all that came of it', async t => {
  const place = 'src/Main.ts',
    main = {
      ...{ source: place, original: `design/original/${place}`, place, units: [place], classes: ['Main'], lines: 800 },
      ...{ kinds: ['entry'], things: 1, extends: [], uses: [], skins: [], steps: ['01'] }
    },
    { at, options } = tooled(t, {
      ...{ 'old/egretProperties.json': '{}', 'old/src/Main.ts': '' },
      'world.json': { plan: { files: [main] }, ways: ['01'], reaches: {} }
    });
  for (const name of ['command', 'wing', 'zip', 'agent', 'playwright'])
    fs.copyFileSync(new URL(`../fixtures/migrate-auto/${name}.mjs`, import.meta.url), at(`${name}.mjs`));
  const { agent } = await import(pathToFileURL(at('agent.mjs')).href);
  let turns = 0;
  agent.run = ({ folder: desk }) => {
    put(desk, { [place]: `export const done = ${++turns};\n` });
    const file = path.join(desk, 'design/work/ledger.json');
    if (fs.existsSync(file)) {
      const ledger = read(file);
      for (const entry of Object.values(ledger.units))
        for (const one of [entry, ...Object.values(entry.does)]) Object.assign(one, { at: place, status: 'done' });
      put(desk, { 'design/work/ledger.json': ledger });
    }
    return { text: '' };
  };
  const run = more =>
      runAuto(
        {
          ...{ ...options, source: at('old'), out: at('game'), wing: at('wing.mjs'), agent: [at('agent.mjs')] },
          ...{ language: 'zh-CN', 'no-judge': true, 'no-scout': true, 'no-open': true, ...more }
        },
        { command: at('command.mjs') }
      ),
    told = report => lastLines('auto', report, { chinese: true, isPerson: true }).join('\n'),
    first = await run(),
    last = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: at('game'), encoding: 'utf8' }).trim();
  assert.deepEqual([first.status, first.since], ['finished', undefined]);
  assert.doesNotMatch(told(first), /--from/);
  // Another run without a wish changes nothing.
  assert.equal((await run()).since, undefined);
  const second = await run({ note: ['把 Shop 改成 Store'] });
  assert.deepEqual([second.status, second.since], ['finished', last]);
  assert.match(told(second), new RegExp(`guard --from ${last.slice(0, 7)}\n`));
});

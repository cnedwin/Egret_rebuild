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
import { PNG } from 'pngjs';
import { changePage, changesIn, headOf, toldOf } from '../../tools/egret-migrate/auto/change.mjs';
import { lastLines } from '../../tools/egret-migrate/auto/command.mjs';
import { treeOf } from '../../tools/egret-migrate/auto/git.mjs';
import { guardProject, keepProject } from '../../tools/egret-migrate/auto/guard.mjs';
import { handOver } from '../../tools/egret-migrate/auto/handover.mjs';
import { whyStopped } from '../../tools/egret-migrate/auto/words.mjs';
import { createTrail } from '../../tools/egret-migrate/compare.mjs';
import { askedAnew, findOnStage, standIn } from '../../tools/egret-migrate/rewrite/find.mjs';
import { asChange } from '../../tools/egret-migrate/rewrite/review-report.mjs';
import { createMeetings, reviewChange, stopsOf, troublesOf } from '../../tools/egret-migrate/rewrite/review.mjs';

/** Writes files into a folder of their own, which goes away with the test. */
function folder(t, files = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'egret5-guard-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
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

/** A browser as far as a look at two versions needs one: the page of a game holds what it answers to each question. */
const standInBrowser = () => {
  const png = new PNG({ width: 40, height: 40 });
  png.data.fill(200);
  return `const data = '${PNG.sync.write(png).toString('base64')}';
const open = () => {
  let says;
  const page = {
    mouse: { move() {}, down() {}, up() {} },
    on() {},
    addInitScript() {},
    goto: async url => void (says = await (await fetch(url)).json()),
    evaluate: async (run, given) => {
      if (/compare\\.meet/.test(run)) return says.met ? undefined : ((says.met = true), { nth: 1, day: says.day ?? 12345 });
      const day = given?.day ?? given;
      if (/setDay/.test(run) && typeof day === 'number') says.describeGame.tree.children[0].text = 'at ' + day;
      return says[run.name] ?? null;
    }
  };
  return page;
};
const newContext = async () => ({
  newPage: async () => open(),
  newCDPSession: async () => ({ send: async () => ({ data }) }),
  close: async () => {}
});
export const chromium = { launch: async () => ({ newContext, close: async () => {} }) };
`;
};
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
      ? /auto --run &quot;\/games\/quay-migration&quot; --note &quot;把「商店」改回「Shop」&quot;/
      : /auto --run &#39;\/games\/quay-migration&#39; --note &#39;把“商店”改回“Shop”&#39;/
  );
  assert.match(html, /guard --project &(?:quot|#39);\/games\/quay&(?:quot|#39); --keep/);
  assert.doesNotMatch(html, /原[作版]|重写版|undefined|\[object|<script/);
  // Without its migration nobody can ask the tool for more.
  assert.doesNotMatch(page({ canAsk: false }), / auto --/);
  const english = page({ chinese: false });
  assert.doesNotMatch(
    english.replace(/“[^”]*”/g, '').replace(/>[^<]*带着[^<]*</g, '><'),
    /[\u4e00-\u9fff](?![^<]*<\/b>)/
  );
  assert.match(english, /A player would notice 2 changes\./);
  assert.equal(changes.things[0].keys.length, 2);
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
  assert.match(html, /游戏会报错“no quest”，把它修好/);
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
        names: [['Go', '走']],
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
  await seen();
  const done = await keepProject({ project, language: 'zh-CN' });
  assert.deepEqual([done.isNew, done.changes.length], [true, 1]);
  assert.equal(git('status', '--porcelain'), '');
  assert.equal(git('log', '-1', '--format=%s'), '记下游戏现在的样子：“Shop”变成了“商店”');
  assert.deepEqual(read(path.join(project, 'design/ledger.json')).differences, {
    '01-shop: home': '标题换成了中文；按主人的意思改的：“Shop”变成了“商店”',
    '01-shop: shop': '按主人的意思改的：“Shop”变成了“商店”',
    coin_mp3: '按主人的意思改的：少了声音'
  });
  // A name that changes twice is known by the last one, and nothing else is lost.
  assert.deepEqual(read(path.join(project, 'design/play.json')), {
    ...{ schemaVersion: 1, migration: '../moved', days: { '01-shop': [7] } },
    names: [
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

test('how the game was played is noted without its secrets, and what is missing is asked for', async t => {
  const { dir, project } = await kept(t),
    run = {
      ...{ title: 'Quay', tool: '1.7.0', engine: '7.6.0', jobs: [], screens: {}, decisions: [], stages: [], ways: {} },
      ...{ unreachable: [], questions: [], study: { place: 'study', does: 0 }, days: { '01-shop': [123.5] } },
      ...{ usage: { turns: 1 }, notes: [], began: '2026-12-28T00:00:00Z' },
      options: {
        ...{
          source: dir,
          query: ['seed=7&openKey=33', 'token=abc', 'room=blue-lagoon'],
          storage: path.join(dir, 's.json')
        },
        ...{ language: 'zh-CN', seed: 5 }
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
    ...{ schemaVersion: 1, migration: '../game-migration', with: { query: ['seed=7'], seed: 5, language: 'zh-CN' } },
    ...{ lacks: ['openKey', 'token', 'room', 'storage'], days: { '01-shop': [123.5] }, names: [['Go', '走']] }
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

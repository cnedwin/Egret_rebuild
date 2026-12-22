// SPDX-License-Identifier: Apache-2.0
// The cards of a game's milestones: how the agent is told to split a game, what it is asked for each step, what it may
// change of the plan while it builds, and what is kept of each step. And the design folder, which holds what the
// creator settled before the first of them.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  attachedPicturesText,
  designPictures,
  designPicturesText,
  picturesInArt,
  picturesShown,
  readBrief,
  referenceFiles,
  settledDesign,
  withoutPictures,
  writeDesignFiles
} from '../server/design-folder.mjs';
import {
  LAZY_PLAYS,
  apart,
  builtSoFar,
  changedCards,
  contentChanges,
  contentSnapshot,
  hasCards,
  holdPlan,
  insteadOf,
  lazyLine,
  lengthLine,
  milestoneAcceptance,
  milestonesOf,
  openProblems,
  planPutBack,
  planText,
  readCard,
  readPlanNotes,
  readStepRecords,
  readingRules,
  reviewScope,
  splitSection,
  stepBlocks,
  stepTopic,
  titleOf,
  titledPlan,
  unstopped,
  writeStepRecord
} from '../server/step-cards.mjs';

/** A folder of a game with `files`, each by its path, a value other than text as JSON. */
function gameDir(t, files = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-step-cards-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const [name, content] of Object.entries(files)) {
    const file = path.join(dir, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, typeof content === 'string' ? content : JSON.stringify(content));
  }
  return dir;
}

const TIDE = {
  title: '涨潮会赶人',
  build: '海水一轮比一轮快，玩家要在它到之前回到岸上',
  systems: ['潮汐'],
  pass: ['认真玩能撑过三次涨潮', '第三次涨潮比第一次快一倍'],
  lazy: '站在水边不动，撑不过第二次涨潮',
  trial: '最后一次涨潮时，看心里慌不慌',
  leave: '夜里的海滩，放在第 3 步'
};
const plan = () => ({
  kind: 'collecting',
  scale: '一片海湾、8 种贝壳',
  systems: [
    { name: '拾贝', what: '退潮时拾起贝壳', connects: '分数' },
    { name: '潮汐', what: '涨潮前要回到岸上' },
    { name: '图鉴', what: '记下见过的贝壳' }
  ],
  milestones: [
    { title: '拾贝壳', build: '在沙滩上走动，把贝壳拾进篮子', systems: ['拾贝'], pass: ['五分钟里拾得满八枚'] },
    structuredClone(TIDE),
    { title: '图鉴和收尾', build: '集齐八种，有开头有结尾', systems: ['图鉴'], pass: ['图鉴能翻满'] }
  ],
  minutes: { run: 5, whole: 40 }
});

test('a game is split by what would make its player leave, not by the clock or by the kind of work', () => {
  const told = splitSection({ genres: ['tower-defence'] });
  assert.ok(told.includes(readingRules().slice(0, 400)));
  assert.match(told, /The game decides how many there are/);
  assert.doesNotMatch(told, /twenty minutes/);
  // The laziest way to play is one of this game's own kind.
  assert.match(told, /塔防：只造一种/);
  assert.doesNotMatch(told, /节奏：一直连打/);
  // Of a kind Wing does not know, two far apart are shown, to think from: a list of every sort had read as one to copy.
  const wide = LAZY_PLAYS.filter(entry => entry.wide);
  assert.equal(wide.length, 2);
  const unknown = splitSection({});
  for (const entry of LAZY_PLAYS) assert.equal(unknown.includes(entry.plays[0]), wide.includes(entry), entry.name);
  // What is no genre of Wing's is known by the creator's words.
  assert.match(splitSection({ brief: '给五岁孩子认字的小游戏' }), /认字、学习：从头到尾不看字/);
  assert.match(splitSection({ genres: ['shooter'], brief: '跟朋友联机打坦克' }), /联机：全程躲着/);
  // What costs little now and much later is of the first milestone too.
  assert.match(told, /two languages, the title with its settings and credits, the pause and play by finger/);
});

test('a game friends play is promised no server Wing does not have, and splits no screen that follows one of them', () => {
  const told = splitSection({ brief: '跟朋友联机打坦克' });
  assert.match(told, /friends each on a phone of their own, which takes a server that the creator sets up/);
  assert.match(told, /Where one screen shows both players, that milestone is\s+two people on one computer/);
  assert.match(told, /Where the view follows one player, never split the screen/);
  const own = splitSection({ brief: '跟朋友联机打坦克', network: 'own' });
  assert.match(own, /may play over\s+it in the first milestone/);
  assert.doesNotMatch(own, /which takes a server|this\s+computer has no server/);
  assert.match(readingRules(), /which takes a server/);
  assert.doesNotMatch(readingRules({ network: 'own' }), /which takes a server/);
});

test('a plan made from the page the creator read keeps to it, and does not read their words again', () => {
  const alone = splitSection({ genres: ['survivors'] });
  const told = splitSection({ genres: ['survivors'], page: true });
  assert.match(alone, /1\. \*\*Read the creator's words\.\*\*[\s\S]*\n2\. \*\*Settle its size\.\*\*/);
  assert.match(told, /1\. \*\*Keep to the page above\.\*\*[\s\S]*\n2\. \*\*Rank what would make the player leave\*\*/);
  assert.doesNotMatch(told, /Read the creator's words|Settle its size/);
  // What is left is the same, but for its numbers and for the saving a page may promise.
  const saved = ', or the page says that it is saved';
  assert.ok(told.includes(`an open world)${saved};`));
  const from = text => text.slice(text.indexOf('**Rank what')).replace(/^\d\. /gm, '');
  assert.equal(from(told.replace(saved, '')), from(alone));
  // Only who writes the page may ask.
  assert.match(readingRules(), /What cannot be given here, unless you ask about it, goes in `decided` too/);
  assert.match(alone, /What cannot be given here goes in `decided` too/);
});

test('nothing is asked of a game that cannot be played well or badly, and no card tells how its story ends', () => {
  const told = splitSection({});
  assert.match(told, /Leave it out where nothing can be done well or badly, such as a wheel to spin/);
  assert.match(told, /Add nothing to the game to have something to write here/);
  assert.match(told, /answer or a turn of the story stands in design\.md alone, and in no card, title or `decided`/);
  assert.match(told, /A toy finishes in its first when there is no more to it/);
});

test('a card holds only what the plan says of a milestone, each within its bounds', () => {
  assert.deepEqual(readCard({ title: '拾贝壳', build: '拾起贝壳' }), {});
  assert.deepEqual(readCard({ pass: '能赢', lazy: 3, trial: '  手感  ', leave: '' }), {
    pass: ['能赢'],
    trial: '手感'
  });
  assert.equal(readCard({ pass: Array(9).fill('x'.repeat(500)) }).pass.length, 6);
  assert.equal(readCard({ pass: ['x'.repeat(500)] }).pass[0].length, 240);
  assert.equal(hasCards(plan()), true);
  assert.equal(hasCards({ milestones: [{ title: '拾贝壳', build: '拾起贝壳' }] }), false);
  // An earlier plan stays one when the builder of a milestone wrote how to tell that it is done, as Wing asks: its later
  // milestones still stand empty.
  const earlier = { milestones: [{ title: '拾贝壳', pass: ['拾得到'] }, { title: '图鉴' }] };
  assert.equal(hasCards(earlier), false);
  assert.equal(hasCards({ ...earlier, minutes: { run: 5 } }), true);

  assert.deepEqual(readPlanNotes({}), {});
  assert.deepEqual(
    readPlanNotes({
      minutes: { run: '5', whole: -1 },
      decided: ['画面横着', { what: '会存进度', instead: '换成：每次从头' }, { instead: '没说是什么' }],
      later: ['夜里的海滩', { what: '两个人一起拾' }, '']
    }),
    {
      minutes: { run: 5 },
      decided: [{ what: '画面横着' }, { what: '会存进度', instead: '每次从头' }],
      later: ['夜里的海滩', '两个人一起拾']
    }
  );
  // It is read after 可以换成, which it had begun with once more.
  assert.deepEqual(['换成不会输', '可以改成两个人玩', '改为 三条命', '不会输', '换装小铺'].map(insteadOf), [
    '不会输',
    '两个人玩',
    '三条命',
    '不会输',
    '换装小铺'
  ]);
  assert.equal(stepTopic(TIDE), '涨潮会赶人\n海水一轮比一轮快，玩家要在它到之前回到岸上\n潮汐');
});

test("the request of a step holds its card, the document's conditions, what the game has and what was left open", t => {
  const dir = gameDir(t, {
    'plan.json': plan(),
    'design.md': [
      '## 验收',
      '',
      '- 【起手】拇指按住小人，沙子先陷一点',
      '- 潮汐：三次涨潮，一次比一次快',
      '  - 最后一次漫过整片沙滩',
      '- 拾贝：每枚一到五分',
      '  - 篮子最多装二十枚',
      '- 整局约五分钟',
      '',
      '### 图鉴',
      '',
      '| 页 | 贝壳 |',
      '| --- | --- |',
      '| 第一页 | 八种 |'
    ].join('\n'),
    'tables.json': { shells: { label: '贝壳', rows: [{ id: 'fan' }, { id: 'conch' }] }, empty: { rows: [] } },
    'tuning.json': { parameters: [{ key: 'walk', label: '走路快慢', value: 180 }] },
    'slots.json': {
      slots: [
        { id: 'hero', file: 'assets/hero.png' },
        { id: 'gone', file: 'assets/gone.png' }
      ]
    },
    'assets/hero.png': 'x',
    'src/main.ts': 'export {};\n',
    'src/rules.ts': 'export {};\n',
    'tests/tide.test.ts': '',
    'design/look.png': 'x'
  });
  const blocks = stepBlocks(plan(), 1, { dir, open: ['The rule test "tide" fails.'] });
  assert.match(blocks.card, /It is done when:\n- 认真玩能撑过三次涨潮\n- 第三次涨潮比第一次快一倍/);
  assert.match(blocks.card, /The laziest way to play, and how far it gets at most: 站在水边不动/);
  assert.match(blocks.card, /policy: 'lazy'[^\n]*the test fails when it gets further than that/);
  assert.match(blocks.card, /The creator will then try this.*最后一次涨潮时/);
  assert.match(blocks.card, /What it leaves out, and when that comes: 夜里的海滩/);
  assert.match(blocks.systems, /潮汐: 涨潮前要回到岸上/);
  assert.match(blocks.pictures, /design\/look\.png/);
  assert.match(blocks.held, /潮汐：三次涨潮/);
  assert.match(blocks.held, /最后一次漫过整片沙滩/);
  assert.doesNotMatch(blocks.held, /拾贝：|篮子|整局约五分钟|起手|第一页/);
  assert.match(blocks.design, /^Build to design\.md/);
  assert.match(blocks.tests, /^Write tests\/<system>\.test\.ts/);
  assert.match(blocks.has, /shells 2/);
  assert.match(blocks.has, /走路快慢 180/);
  assert.match(blocks.has, /have their file: hero\./);
  assert.match(blocks.has, /src\/main\.ts, src\/rules\.ts/);
  assert.match(blocks.has, /tests\/tide\.test\.ts/);
  assert.match(blocks.has, /begin your reply with 前面已经做好/);
  assert.match(blocks.open, /The rule test "tide" fails\./);
  // The plan's last milestone is held to what the document says of the whole game too: what stands under its own
  // heading, without the head of the table, and nothing that stands under another system's line.
  assert.equal(milestoneAcceptance(dir, plan(), 2), '### 图鉴\n| 第一页 | 八种 |\n- 整局约五分钟');
  // Before the first milestone the game is its skeleton, which the task describes.
  assert.equal(stepBlocks(plan(), 0, { dir }).has, '');
  // A writer that answers with patches writes neither tests nor the plan, and is shown the pictures themselves.
  const patched = stepBlocks(plan(), 1, { dir, patch: true });
  assert.doesNotMatch(patched.card, /policy: 'lazy'|plan\.json/);
  assert.deepEqual([patched.pictures, patched.design, patched.tests], ['', '', '']);
  assert.doesNotMatch(patched.has, /前面已经做好|tide\.test/);
  assert.match(patched.has, /Rows in tables\.json, which a patch cannot change: shells 2/);

  // A milestone of an earlier plan says only what it builds: its builder writes first how to tell that it is done.
  const old = plan();
  old.milestones[1] = { title: '涨潮', build: '海水会涨', systems: ['潮汐'] };
  assert.match(stepBlocks(old, 1, { dir }).card, /Before you build, write in this milestone's card in plan\.json/);
  assert.doesNotMatch(stepBlocks(old, 1, { dir, patch: true }).card, /Before you build/);
  // Nothing is read, or said, of a game without a folder.
  assert.deepEqual((({ pictures, held, has, open }) => [pictures, held, has, open])(stepBlocks(plan(), 1)), [
    '',
    '',
    '',
    ''
  ]);
  assert.equal(builtSoFar(gameDir(t)), '');
  // The last milestone finishes the game, whatever of its play is there, and a game without a design has none to follow.
  assert.doesNotMatch(stepBlocks(plan(), 2, { dir }).has, /前面已经做好/);
  // The first milestone of a new game starts from its skeleton; one taken up again has what was made of it.
  assert.equal(stepBlocks(plan(), 0, { dir }).has, '');
  assert.match(stepBlocks(plan(), 0, { dir, later: true }).has, /^What the game has now/);
  assert.doesNotMatch(stepBlocks(plan(), 0, { dir, later: true }).has, /前面已经做好/);
  assert.equal(stepBlocks(plan(), 1, { dir: gameDir(t) }).design, '');
});

test('what the last check left open goes to the next step, but nothing of a version that is gone', () => {
  const record = {
    tests: { failed: [{ name: 'tide' }] },
    playtest: {
      systems: [
        { name: '潮汐', ok: false },
        { name: '图鉴', ok: false, later: true }
      ],
      screens: [{ id: 'play', findings: [{ kind: 'small', zh: '按钮太小' }] }]
    },
    review: { issues: [{ issue: 'Shells hide behind rocks.' }, { issue: 'Quiet.', severity: 'minor' }] }
  };
  assert.deepEqual(openProblems(record), [
    'The rule test "tide" fails.',
    'The system 潮汐 did not show at work while the game played itself.',
    'A reviewer who played it: Shells hide behind rocks.',
    'On the screen `play`: 按钮太小'
  ]);
  assert.deepEqual(openProblems({ ...record, stale: ['tests', 'playtest'] }), [
    'A reviewer who played it: Shells hide behind rocks.'
  ]);
  // Once looked at again, only what that look still found.
  const recheck = { open: [{ issue: 'Still hidden.', why: 'one rock is left' }], fresh: [], fixed: [{ issue: 'x' }] };
  assert.deepEqual(openProblems({ review: { ...record.review, polished: true, recheck } }), [
    'A reviewer who played it: Still hidden. Still: one rock is left'
  ]);
  assert.deepEqual(openProblems({ review: { ...record.review, polished: true } }), []);
  assert.deepEqual(openProblems(null), []);
});

test('a reviewer is told how far the game is built and what each card promised, not the whole plan', () => {
  const told = reviewScope(plan(), ['拾贝壳', '涨潮会赶人'], ['涨潮会赶人'], ['涨潮会赶人']);
  assert.match(told, /holds 2 of the 3 milestones/);
  assert.match(told, /do not list what a later milestone brings/);
  assert.match(told, /涨潮会赶人:\n- It is done when: 认真玩能撑过三次涨潮/);
  assert.match(told, /is no issue, and is never taken as held: it goes in `untold`/);
  // What only the creator can try is not asked of a reviewer, nor what cannot be told once more of the same build.
  assert.doesNotMatch(told, /看心里慌不慌/);
  assert.doesNotMatch(reviewScope(plan(), ['拾贝壳', '涨潮会赶人'], ['涨潮会赶人'], [], { again: true }), /untold/);
  assert.match(told, /Its builder wrote these lines, not the plan/);
  assert.doesNotMatch(told, /五分钟里拾得满八枚|图鉴能翻满/);
  // Without saying which are looked at, the last one built is.
  assert.match(reviewScope(plan(), ['拾贝壳']), /五分钟里拾得满八枚/);
  // A whole game of a plan without cards is judged as before, and one that is not begun has nothing to tell.
  const bare = { milestones: [{ title: '全部', build: '整款游戏' }] };
  assert.equal(reviewScope(bare, ['全部']), '');
  assert.equal(reviewScope(plan(), []), '');
});

test('while a step is built only the cards of the steps to come may change', t => {
  const dir = gameDir(t, { 'plan.json': plan() });
  const file = path.join(dir, 'plan.json');
  const before = planText(dir);
  const write = change => {
    const next = JSON.parse(before);
    change(next);
    fs.writeFileSync(file, JSON.stringify(next));
  };
  const read = () => JSON.parse(fs.readFileSync(file, 'utf8'));
  const step = { step: '涨潮会赶人', done: ['拾贝壳'] };

  assert.deepEqual(holdPlan(dir, before, step), { changed: [], own: false, putBack: [] });

  // The card of a step to come is put right, and the creator hears which of its conditions went and which came.
  write(next => {
    next.milestones[2].pass = ['图鉴能翻满八页'];
    next.systems[1].what = '涨潮三次';
  });
  const right = holdPlan(dir, before, step);
  const first = new Map(right.changed.map(({ title, card }) => [title, card]));
  assert.deepEqual([...first.keys()], ['图鉴和收尾']);
  assert.deepEqual(changedCards(dir, first), [{ title: '图鉴和收尾', was: ['图鉴能翻满'], now: ['图鉴能翻满八页'] }]);
  assert.deepEqual(right.putBack, []);
  assert.equal(read().systems[1].what, '涨潮三次');
  // Changed twice, it is told as it was first and as it is now; one put back as it was is not told.
  fs.writeFileSync(file, JSON.stringify(read()).replace('图鉴能翻满八页', '图鉴能翻一半'));
  assert.deepEqual(changedCards(dir, first), [{ title: '图鉴和收尾', was: ['图鉴能翻满'], now: ['图鉴能翻一半'] }]);
  fs.writeFileSync(file, JSON.stringify(read()).replace('图鉴能翻一半', '图鉴能翻满'));
  assert.deepEqual(changedCards(dir, first), []);

  // A card written otherwise and saying the same is no change: a space, one line that is no list, a field Wing does not
  // read, one of the plan's left out.
  write(next => {
    next.milestones[0].pass = '五分钟里拾得满八枚';
    next.milestones[1].pass[0] += ' ';
    next.milestones[1].note = '做完了';
    delete next.scale;
    delete next.kind;
  });
  assert.deepEqual(holdPlan(dir, before, step), { changed: [], own: false, putBack: [] });

  // Its own card, one already built, the size, the order and the number of the steps are put back.
  write(next => {
    next.milestones[0].pass = ['随便玩玩'];
    next.milestones[1].pass = ['能跑就行'];
    next.milestones[1].build = '海水会动';
    next.scale = '两片海湾';
    next.minutes = { run: 1 };
    next.milestones.reverse();
    next.milestones.push({ title: '多出来的一步', build: '没人要过' });
  });
  assert.deepEqual(holdPlan(dir, before, step), {
    changed: [],
    own: false,
    putBack: ['steps', 'built', 'pass', 'size'],
    refused: { was: TIDE.pass, now: ['能跑就行'] }
  });
  assert.deepEqual(read(), plan());
  // Each is told by its kind: a creator had been told of steps put in another order when a condition was loosened.
  write(next => {
    next.milestones[1].pass = [TIDE.pass[0], '第三次涨潮快一点'];
  });
  assert.deepEqual(holdPlan(dir, before, step), {
    changed: [],
    own: false,
    putBack: ['pass'],
    refused: { was: [TIDE.pass[1]], now: ['第三次涨潮快一点'] }
  });
  assert.match(planPutBack(['pass']), /what its card already said of the milestone you were building/);
  assert.doesNotMatch(planPutBack(['pass']), /titles, the order/);
  assert.equal(planPutBack([]), '');

  // A step to come that was taken out comes back; a plan that cannot be read is put back whole.
  write(next => next.milestones.splice(2, 1));
  assert.deepEqual(holdPlan(dir, before, step).putBack, ['steps']);
  assert.equal(read().milestones.length, 3);
  fs.writeFileSync(file, '{ "milestones": [');
  assert.deepEqual(holdPlan(dir, before, step).putBack, ['broken']);
  assert.equal(planText(dir), before);

  // What its card left unsaid the builder may write, and it is told apart from what the plan said.
  const unsaid = plan();
  delete unsaid.milestones[1].pass;
  const base = JSON.stringify(unsaid);
  fs.writeFileSync(file, JSON.stringify(plan()));
  const own = holdPlan(dir, base, step);
  assert.equal(own.own, true);
  assert.deepEqual(
    own.changed.map(({ title, card }) => [title, card.pass]),
    [['涨潮会赶人', undefined]]
  );
  assert.deepEqual(read().milestones[1].pass, TIDE.pass);
});

test('a change the creator asked for may change the plan, and what is built stays built', t => {
  const dir = gameDir(t, { 'plan.json': plan() });
  const before = planText(dir);
  const next = plan();
  next.milestones = [
    // The one that is built has lost its name, and another step was taken out and one put in.
    { ...next.milestones[0], title: '拾贝' },
    { title: '夜里的海滩', build: '天黑了还能拾', systems: ['拾贝'] }
  ];
  next.systems = next.systems.slice(1);
  next.scale = '两片海湾';
  fs.writeFileSync(path.join(dir, 'plan.json'), JSON.stringify(next));
  holdPlan(dir, before, { done: ['拾贝壳'], free: true });
  const kept = JSON.parse(planText(dir));
  assert.deepEqual(
    kept.milestones.map(milestone => milestone.title),
    ['拾贝壳', '夜里的海滩']
  );
  assert.equal(kept.scale, '两片海湾');
  // A system one of the steps still names stays in the plan.
  assert.ok(kept.systems.some(system => system.name === '拾贝'));

  // One the creator had taken out of the game leaves the step that built it: it had come back into the plan, and every
  // check after said that it did not show at work.
  const [shells, tide] = plan().milestones;
  const without = { ...plan(), systems: plan().systems.filter(system => system.name !== tide.systems[0]) };
  assert.ok(without.systems.length < plan().systems.length);
  fs.writeFileSync(path.join(dir, 'plan.json'), JSON.stringify(plan()));
  const whole = planText(dir);
  without.milestones[2].systems = [];
  fs.writeFileSync(path.join(dir, 'plan.json'), JSON.stringify(without));
  holdPlan(dir, whole, { done: [shells.title, tide.title], free: true });
  const dry = JSON.parse(planText(dir));
  assert.ok(!dry.systems.some(system => system.name === tide.systems[0]));
  assert.ok(!dry.milestones.some(milestone => milestone.systems.includes(tide.systems[0])));
  // Named by a step that is still to come, it stays in the plan for that step, and the step that built it is no longer
  // held to it.
  const awaited = structuredClone(without);
  awaited.milestones[2].systems = [...tide.systems];
  fs.writeFileSync(path.join(dir, 'plan.json'), JSON.stringify(awaited));
  holdPlan(dir, whole, { done: [shells.title, tide.title], free: true });
  const wet = JSON.parse(planText(dir));
  assert.ok(wet.systems.some(system => system.name === tide.systems[0]));
  assert.deepEqual(
    wet.milestones.map(milestone => milestone.systems.includes(tide.systems[0])),
    [false, false, true]
  );
  // An agent that wrote its plan without the list of systems had not taken them all out of the game.
  const { systems: _left, ...bare } = plan();
  fs.writeFileSync(path.join(dir, 'plan.json'), JSON.stringify(bare));
  holdPlan(dir, whole, { done: [shells.title, tide.title], free: true });
  assert.deepEqual(JSON.parse(planText(dir)).systems, plan().systems);
  assert.deepEqual(JSON.parse(planText(dir)).milestones[1].systems, tide.systems);

  // A fix of the documents of a game that is made may put its size right, and none of its steps.
  const done = plan().milestones.map(milestone => milestone.title);
  const sized = plan();
  sized.scale = '一片海湾、6 种贝壳';
  sized.milestones[1].pass = ['两次涨潮'];
  fs.writeFileSync(path.join(dir, 'plan.json'), JSON.stringify(sized));
  holdPlan(dir, before, { done, sized: true });
  assert.equal(JSON.parse(planText(dir)).scale, '一片海湾、6 种贝壳');
  assert.deepEqual(JSON.parse(planText(dir)).milestones, plan().milestones);
});

test('two steps of one title are told apart, and a title is one line', t => {
  const levels = {
    milestones: [
      { title: '新关卡', build: '森林五关', pass: ['五关都能打完'] },
      { title: ' 新\n关卡 ', build: '三关' },
      { title: '新关卡', build: '雪山五关', pass: ['会打滑'] }
    ]
  };
  assert.deepEqual(apart(['一', '二', '一', '一']), ['一', '二', '一（2）', '一（3）']);
  assert.ok(apart(['长'.repeat(40), '长'.repeat(40)]).every(title => title.length <= 40));
  assert.deepEqual(
    milestonesOf(levels).map(({ title, build }) => [title, build]),
    [
      ['新关卡', '森林五关'],
      [' 新\n关卡 ', '三关'],
      ['新关卡（2）', '雪山五关']
    ]
  );
  assert.deepEqual(milestonesOf(levels).map(titleOf), ['新关卡', '新 关卡', '新关卡（2）']);
  // The record of an earlier Wing kept what it was given, and is read the same way: a step it had built was offered
  // again for the line break in its title.
  const old = titledPlan({ scale: '一座山', milestones: levels.milestones.map(step => ({ ...step, done: true })) });
  assert.deepEqual(
    old.milestones.map(({ title, done }) => [title, done]),
    [
      ['新关卡', true],
      ['新 关卡', true],
      ['新关卡（2）', true]
    ]
  );
  assert.equal(old.scale, '一座山');
  assert.deepEqual([titledPlan(null), titledPlan({ scale: 'x' })], [null, { scale: 'x' }]);
  // Left as they are, neither is told as changed, and what one of them was asked is found again by its title.
  const dir = gameDir(t, { 'plan.json': levels });
  const before = planText(dir);
  fs.writeFileSync(path.join(dir, 'plan.json'), JSON.stringify(levels));
  assert.deepEqual(holdPlan(dir, before, { step: '新关卡', done: [] }), { changed: [], own: false, putBack: [] });
});

test('the creator hears what a step changed of what was there before it, not what it added', t => {
  const table = (rows, label = '贝壳') => ({ shells: { label, rows } });
  const at = (rows, walk) =>
    contentSnapshot(
      gameDir(t, {
        'tables.json': table(rows),
        'tuning.json': { parameters: [{ key: 'walk', label: '走路快慢', value: walk }] }
      })
    );
  const fan = { id: 'fan', name: '扇贝', score: 1 };
  const conch = { id: 'conch', name: '海螺', score: 3 };
  const pearl = { id: 'pearl', name: '珍珠贝', score: 5 };
  assert.equal(contentChanges(at([fan, conch], 180), at([fan, conch, pearl], 180)), '');
  assert.equal(
    contentChanges(at([fan, conch], 180), at([{ ...fan, score: 2 }, pearl], 220)),
    '「贝壳」改了 扇贝；「贝壳」删了 海螺；手感 走路快慢 180 → 220'
  );
  assert.equal(
    contentChanges(at([fan], 180), contentSnapshot(gameDir(t))),
    '删掉了「贝壳」整张表；手感 走路快慢 没有了'
  );
  // Words the player reads are told by one of them, as it was and as it is: their ids say nothing to the creator.
  const said = rows => contentSnapshot(gameDir(t, { 'tables.json': { strings: { label: '界面文字', rows } } }));
  const words = [
    { id: 'start', zh: '开始', en: 'Start' },
    { id: 'again', zh: '再来一次', en: 'Again' },
    { id: 'tide', zh: '涨潮了', en: 'Tide' }
  ];
  assert.equal(
    contentChanges(said(words), said([{ ...words[0], en: 'Begin' }, { ...words[1], zh: '再来一局' }, words[2]])),
    '「界面文字」改了 2 句，例如「再来一次」改成「再来一局」'
  );
  assert.equal(contentChanges(said(words), said(words.slice(0, 2))), '「界面文字」删了 1 句，例如「涨潮了」');

  // A column a later step adds, an id written as a word and a row put in before those without one change no row.
  assert.equal(
    contentChanges(
      at([fan, conch], 180),
      at(
        [
          { ...fan, price: 3 },
          { ...conch, price: 9 }
        ],
        180
      )
    ),
    ''
  );
  const waves = [
    { foes: 3, every: 2 },
    { foes: 5, every: 2 }
  ];
  assert.equal(contentChanges(at(waves, 180), at([{ foes: 1, every: 4 }, ...waves], 180)), '');
  assert.equal(contentChanges(at(waves, 180), at([waves[0], { foes: 9, every: 1 }], 180)), '「贝壳」改了 第 2 行');
  assert.equal(contentChanges(at(waves, 180), at([waves[1]], 180)), '「贝壳」删了 第 1 行');
  assert.equal(contentChanges(at([{ ...fan, id: 1 }], 180), at([{ ...fan, id: '1' }], 180)), '');
  // Rows of one id, as the lines of a talk, are told by their turn, and one that is as it was is not told as changed.
  const talk = [
    { id: 'ade', says: '你来了' },
    { id: 'ade', says: '潮水要来了' }
  ];
  assert.equal(contentChanges(at(talk, 180), at([...talk, { id: 'ade', says: '快走' }], 180)), '');
  assert.notEqual(contentChanges(at(talk, 180), at([talk[0], { id: 'ade', says: '还早' }], 180)), '');
  // A value the creator holds is put back after, and one that lost its number is gone.
  assert.equal(contentChanges(at([fan], 180), at([fan], 220), { held: ['walk'] }), '');
  assert.equal(contentChanges(at([fan], 180), at([fan], undefined)), '手感 走路快慢 没有了');
});

test('a run twice as long as promised is told, and a lazy way to play that nobody tried', () => {
  const run = (minutes, extra = {}) => ({ name: '一局', policy: 'fair', minutes, ...extra });
  assert.equal(lengthLine(plan(), { balance: [run(6)] }), '');
  assert.equal(lengthLine(plan(), {}), '');
  assert.equal(lengthLine({}, { balance: [run(60)] }), '');
  assert.match(lengthLine(plan(), { balance: [run(12), run(0.2, { policy: 'lazy' })] }), /约 5 分钟.*约 12 分钟.*太长/);
  const short = { slices: [run(1.5, { note: '每拾一枚算六秒。' })] };
  assert.match(lengthLine(plan(), short), /1\.5 分钟（每拾一枚算六秒）.*太短/);
  // While steps are still to come a run is shorter than the game is to have: nothing for the creator to put right.
  assert.equal(
    lengthLine(plan(), short, { whole: false }),
    '- **一局多长**：现在打完一局约 1.5 分钟（每拾一枚算六秒），整款做完时计划约 5 分钟'
  );
  // A test that played every level took as long as the whole game is to take; and nothing is said of a run that is
  // longer than planned while steps are still to come, nor by how a player who dawdles does.
  const levels = { minutes: { run: 3, whole: 45 } };
  assert.equal(lengthLine(levels, { balance: [run(45)] }), '');
  assert.match(lengthLine(levels, { balance: [run(12)] }), /计划约 3 分钟.*约 12 分钟.*太长/);
  assert.equal(lengthLine(levels, { slices: [run(12)] }, { whole: false }), '');
  assert.equal(lengthLine(levels, { balance: [run(4, { policy: 'strong' }), run(20, { policy: 'casual' })] }), '');

  assert.match(
    lazyLine({ ...TIDE, lazy: '站在水边不动，撑不过第二次涨潮。' }, { slices: [run(5)] }),
    /还没测过的偷懒玩法\*\*：站在水边不动，撑不过第二次涨潮。试玩时/
  );
  assert.equal(lazyLine(TIDE, { slices: [run(1, { policy: 'lazy' })] }), '');
  // The test an earlier step left does not stand for this one's.
  assert.equal(lazyLine(TIDE, { slices: [run(1, { policy: 'lazy', step: '涨潮会赶人' })] }), '');
  assert.match(lazyLine(TIDE, { slices: [run(1, { policy: 'lazy', step: '拾贝壳' })] }), /还没测过/);
  assert.equal(lazyLine({ title: '收尾' }, {}), '');
  // Of a game made in one go, each built step's is told, the ones no test played, and no more than three by their words.
  const steps = ['拾贝壳', '涨潮会赶人', '图鉴', '夜滩', '收尾'].map(title => ({ title, lazy: `${title}时偷懒。` }));
  const tried = { slices: [run(1, { policy: 'lazy', step: '涨潮会赶人' })] };
  assert.match(lazyLine(steps.slice(0, 3), tried), /还没测过的偷懒玩法\*\*：拾贝壳时偷懒；图鉴时偷懒。试玩时/);
  assert.match(lazyLine(steps, tried), /拾贝壳时偷懒；图鉴时偷懒；夜滩时偷懒；另外 1 种写在路线图里。试玩时/);
  assert.equal(lazyLine([], tried), '');
  // Nothing is said of it where no tests ran to tell by.
  assert.equal(lazyLine(TIDE, undefined), '');
  assert.equal(lazyLine(TIDE, { error: '测试没有运行' }), '');
  assert.equal(unstopped('手感脆不脆。； '), '手感脆不脆');
});

test('what was asked for a step and what came of it is kept in the game, each time it is built', t => {
  const dir = gameDir(t);
  const first = writeStepRecord(dir, {
    number: 2,
    title: TIDE.title,
    milestone: TIDE,
    writer: '本机 Codex',
    prompt: 'MILESTONE 2 of 3\n```\ncode\n```',
    answer: '海水会涨了',
    ok: false,
    error: 'usage limit\nreached',
    checks: ['- 规则测试：3 个通过']
  });
  assert.equal(first.file, '02.md');
  // More is known of it later: the same file.
  writeStepRecord(dir, { ...first, checks: ['- 评审：没有大问题'] });
  writeStepRecord(dir, { number: 2, title: TIDE.title, milestone: TIDE, prompt: 'again', ok: true, at: '2999-01-01' });
  const own = { pass: ['图鉴能翻满'] };
  writeStepRecord(dir, { number: 3, title: '图鉴和收尾', milestone: own, own: true, prompt: 'last', ok: true });
  assert.deepEqual(fs.readdirSync(path.join(dir, '.wing', 'steps')).sort(), ['02-2.md', '02.md', '03.md']);
  // Conditions its builder wrote itself are marked as those.
  assert.match(readStepRecords(dir, '图鉴和收尾')[0].text, /- 做到这些才算好（计划里没写，是 AI 动手前自己定的）：/);
  const records = readStepRecords(dir, TIDE.title);
  assert.deepEqual(
    records.map(record => record.name),
    ['02-2.md', '02.md']
  );
  const { text } = records[1];
  assert.match(text, /^# 第 2 步：涨潮会赶人\n/);
  assert.match(text, /- 结果：没有做完（usage limit reached）/);
  assert.match(text, /- 做到这些才算好：\n {2}- 认真玩能撑过三次涨潮/);
  // The fence is longer than any in the prompt, so that the prompt does not end it.
  assert.match(text, /\n````text\nMILESTONE 2 of 3\n```\ncode\n```\n````\n/);
  assert.match(text, /## 检查\n\n- 评审：没有大问题/);
  assert.deepEqual(readStepRecords(dir, '没有这一步'), []);
  assert.deepEqual(readStepRecords(gameDir(t), TIDE.title), []);
});

test('the pictures a creator gave say by their names what they are for, the chosen one first', t => {
  const from = gameDir(t, { 'a.PNG': 'a', 'b.jpg': 'b', 'c.webp': 'c', 'd.png': 'd', 'look.png': 'e' });
  const given = ['a.PNG', 'b.jpg', 'c.webp', 'd.png'].map(name => path.join(from, name));
  const files = referenceFiles(given, ['subject', '', 'subject', 'nonsense']);
  assert.deepEqual(
    files.map(file => file.name),
    ['subject-1.png', 'reference-1.jpg', 'subject-2.webp', 'reference-2.png']
  );

  const dir = gameDir(t);
  assert.deepEqual(designPictures(dir), []);
  assert.equal(designPicturesText([]), '');
  assert.equal(settledDesign(dir), null);
  writeDesignFiles(dir, [
    ...files,
    { name: 'look.png', file: path.join(from, 'look.png') },
    { name: 'brief.md', text: '# 《拾贝》开工前的一页说明\n\n## 这是什么游戏\n\n退潮时拾贝。\n' },
    { name: 'notes.txt', text: 'x' },
    // A name is no path, and a picture that is not there is passed over.
    { name: '../outside.png', file: path.join(from, 'look.png') },
    { name: 'gone.png', file: path.join(from, 'gone.png') }
  ]);
  const pictures = designPictures(dir);
  assert.deepEqual(
    pictures.map(picture => [picture.file, picture.judged]),
    [
      ['design/look.png', true],
      ['design/subject-1.png', false],
      ['design/subject-2.webp', false],
      ['design/reference-1.jpg', false],
      ['design/reference-2.png', false]
    ]
  );
  const told = designPicturesText(pictures);
  assert.match(told, /`design\/look\.png`: the screen the creator chose/);
  // What the creator settled is told apart from what is only gone by.
  assert.ok(told.indexOf('look.png') < told.indexOf('Pictures to go by, which settle nothing'));
  assert.ok(told.indexOf('subject-1.png') > told.indexOf('Pictures to go by, which settle nothing'));
  assert.match(told, /They are for reference, not the game's art/);
  // A writer that cannot open the folder is told what each picture is for, in the order it is shown them.
  assert.equal(attachedPicturesText([]), '');
  const shown = attachedPicturesText([
    { file: 'marked-frame.png', use: 'marked' },
    { file: 'attached-1.png', use: 'layout' },
    { file: 'attached-2.jpg', use: '' },
    { file: 'design/look.png' }
  ]);
  assert.match(shown, /in this order:\n1\. `marked-frame\.png`: the frame of the game the creator marked/);
  assert.match(shown, /\n2\. `attached-1\.png`: how the screen is divided and where things stand/);
  assert.match(shown, /\n3\. `attached-2\.jpg`: a picture the creator gave/);
  assert.match(shown, /\n4\. `design\/look\.png`: the screen the creator chose/);
  assert.equal(fs.existsSync(path.join(dir, 'outside.png')), false);
  assert.equal(readBrief(dir), '# 《拾贝》开工前的一页说明\n\n## 这是什么游戏\n\n退潮时拾贝。');

  // Read back as a guided creation hands it over, for a build taken up again and a game made anew: the page opens the
  // game's living bible where no document was settled.
  assert.equal(settledDesign(dir).doc, '## 这是什么游戏\n\n退潮时拾贝。');
  writeDesignFiles(dir, [
    { name: 'design-doc.md', text: '# 《拾贝》\n\n海边的一天。\n' },
    { name: 'music.wav', text: 'x' }
  ]);
  const settled = settledDesign(dir);
  assert.equal(settled.doc, '海边的一天。');
  assert.equal(path.basename(settled.music), 'music.wav');
  assert.match(settled.prompt, /开工前的一页说明[\s\S]*退潮时拾贝。[\s\S]*设定文档：\n海边的一天。/);
  assert.ok(settled.designFiles.some(file => file.name === 'look.png' && fs.existsSync(file.file)));
});

test('the pictures shown again at each step leave none out for an SVG no agent is handed as a picture', t => {
  const names = ['look.png', 'style.svg', 'hero.svg', 'cast.svg', 'subject-1.png', 'layout-1.png', 'mood.svg'];
  const dir = gameDir(t, Object.fromEntries(names.map(name => [`design/${name}`, name])));
  assert.deepEqual(
    picturesShown(dir, 2).map(picture => picture.name),
    ['look', 'style', 'hero', 'cast', 'subject-1']
  );
  assert.deepEqual(picturesShown(gameDir(t), 2), []);
});

test('Wing tells which of the creator’s pictures lie in the game’s art as they gave them', t => {
  const dir = gameDir(t, {
    'design/asset-1.png': 'cat',
    'design/asset-2.png': 'dog',
    'design/reference-1.jpg': 'sea',
    'design/reference-2.png': 'sky',
    'design/look.png': 'look',
    // The screen drawn for the game is its own; a picture to go by is not, wherever it was put.
    'assets/look.png': 'look',
    'assets/hero/cat.png': 'cat',
    'assets/backdrop.png': 'sky'
  });
  const { placed, missing, copied } = picturesInArt(dir);
  assert.deepEqual(
    [placed, missing, copied].map(pictures => pictures.map(({ name, number, art }) => [name, number, art])),
    [[['asset-1', 1, 'assets/hero/cat.png']], [['asset-2', 2, '']], [['reference-2', 2, 'assets/backdrop.png']]]
  );
  // One that is the only one of its kind has no number.
  assert.deepEqual(
    designPictures(gameDir(t, { 'design/asset-1.png': 'cat', 'design/look.png': 'x' })).map(({ number }) => number),
    [0, 0]
  );
  assert.deepEqual(picturesInArt(gameDir(t)), { placed: [], missing: [], copied: [] });
});

test('what a game’s bible opens with names no picture of the design folder', t => {
  const page = [
    '## 这是什么游戏',
    '',
    '退潮时拾贝。',
    '',
    '## 画面',
    '',
    '- `design/look.png`：挑中的画面',
    '- `design/subject-1.png`：照着画的（我的猫.png）',
    '',
    '## 先做哪一步',
    '',
    '拾起一枚。',
    '- `design/layout-1.png`：参考布局',
    '- 不限时'
  ].join('\n');
  assert.equal(withoutPictures(page), '## 这是什么游戏\n\n退潮时拾贝。\n\n## 先做哪一步\n\n拾起一枚。\n- 不限时');
  assert.equal(withoutPictures('# 《拾贝》\n\n## 玩法\n\n拾贝。'), '# 《拾贝》\n\n## 玩法\n\n拾贝。');
  // An agent is sent to look at the pictures that are there: a game restored from a version has none of these.
  const named = files => readBrief(gameDir(t, { 'design/brief.md': page, ...files })).match(/design\/[\w.-]+/g);
  assert.deepEqual(named({ 'design/look.png': 'a picture' }), ['design/look.png']);
  assert.equal(named({}), null);
  assert.equal(readBrief(gameDir(t, { 'design/brief.md': page })), withoutPictures(page));
  assert.equal(withoutPictures(''), '');
});

test('a link in the design folder’s place, or in it, leads out of the game and is not followed', t => {
  const elsewhere = gameDir(t, { 'brief.md': '# 别处的文件', 'look.png': 'private' });
  const dir = gameDir(t, { 'src/main.ts': '' });
  // On Windows a folder is linked by a junction, which needs no right of its own.
  fs.symlinkSync(elsewhere, path.join(dir, 'design'), 'junction');
  assert.deepEqual(designPictures(dir), []);
  assert.equal(readBrief(dir), '');
  assert.equal(settledDesign(dir), null);
  writeDesignFiles(dir, [{ name: 'new.png', text: 'x' }]);
  assert.deepEqual(fs.readdirSync(elsewhere).sort(), ['brief.md', 'look.png']);

  if (process.platform === 'win32') return;
  const other = gameDir(t, { 'design/look.png': 'x' });
  fs.symlinkSync(path.join(elsewhere, 'brief.md'), path.join(other, 'design', 'brief.md'));
  assert.equal(readBrief(other), '');
  assert.deepEqual(
    settledDesign(other).designFiles.map(({ name }) => name),
    ['look.png']
  );
});

test('a builder cannot replace the agreed brief or change what a system check measures', t => {
  const source = plan();
  source.decided = [{ what: '没有付费' }];
  source.later = ['联机'];
  source.systems[1].check = { key: 'tides', expect: 'increases' };
  const dir = gameDir(t, { 'plan.json': source });
  const before = planText(dir);
  const draft = structuredClone(source);
  draft.kind = 'action';
  draft.decided = [{ what: '允许付费' }];
  draft.later = [];
  draft.systems[1].check.key = 'feedbackEvents';
  draft.systems[1].what = '涨潮三次';
  draft.milestones[2].trial = '试试新图鉴';
  const write = value => fs.writeFileSync(path.join(dir, 'plan.json'), JSON.stringify(value));
  write(draft);
  const rule = { step: TIDE.title, done: ['拾贝壳'] };
  const result = holdPlan(dir, before, rule);
  const allowed = structuredClone(source);
  allowed.systems[1].what = draft.systems[1].what;
  allowed.milestones[2].trial = draft.milestones[2].trial;
  assert.deepEqual(JSON.parse(planText(dir)), allowed);
  assert.ok(result.putBack.includes('agreement'));
  assert.match(planPutBack(result.putBack), /system checks/);

  // A final consistency pass can reconcile table sizes, not withdraw an agreement.
  draft.scale = '九种贝壳';
  write(draft);
  holdPlan(dir, before, { done: source.milestones.map(entry => entry.title), sized: true });
  const reconciled = JSON.parse(planText(dir));
  assert.equal(reconciled.scale, draft.scale);
  assert.deepEqual(reconciled.decided, source.decided);
  assert.deepEqual(reconciled.later, source.later);
  assert.deepEqual(reconciled.systems[1].check, source.systems[1].check);
  assert.equal(reconciled.systems[1].what, draft.systems[1].what);

  // Changing just the observed counter is reported too. An explicit edit outside the roadmap can replace it.
  const counter = structuredClone(source);
  counter.systems[1].check.key = 'wavesReached';
  write(counter);
  const done = source.milestones.map(entry => entry.title);
  assert.deepEqual(holdPlan(dir, before, { done, sized: true }).putBack, ['agreement']);
  assert.equal(planText(dir), before);
  write(counter);
  assert.deepEqual(holdPlan(dir, before, { done, free: true }).putBack, []);
  assert.deepEqual(JSON.parse(planText(dir)), counter);

  const old = { milestones: [{ title: '最早的一步' }] };
  write({ ...old, scale: '收集 3 枚即可', minutes: { run: 1 } });
  assert.deepEqual(holdPlan(dir, JSON.stringify(old), { step: '最早的一步' }).putBack, ['size']);
  assert.deepEqual(JSON.parse(planText(dir)), old);
});

test('lazy play coverage belongs only to the exact named milestone', () => {
  const first = { title: '涨潮', lazy: '不跑' };
  const next = { title: '涨潮会赶人', lazy: '沿岸跑' };
  const tests = step => ({ slices: [{ step, policy: 'lazy', runs: 1 }] });
  assert.match(lazyLine([first, next], tests('涨潮')), /沿岸跑/);
  assert.match(lazyLine(first, tests('涨潮会赶人')), /不跑/);
  assert.match(lazyLine([first, next], tests('')), /不跑；沿岸跑/);
  assert.match(lazyLine(next, { slices: [{ step: next.title, policy: 'lazy', runs: 0 }] }), /沿岸跑/);
  assert.match(lazyLine(next, { slices: [{ step: next.title, policy: 'lazy' }] }), /沿岸跑/);
});

test('a quiet game or story needs no artificial penalty for playing its intended way', () => {
  const prompt = splitSection({ genres: ['idle', 'story'] });
  assert.match(prompt, /intended way to play/);
  assert.match(prompt, /equally valid endings/);
  assert.match(readingRules(), /progress is lost/);
  assert.match(readingRules(), /explicitly silent/);
});

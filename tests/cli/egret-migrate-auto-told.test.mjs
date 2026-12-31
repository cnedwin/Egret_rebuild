// SPDX-License-Identifier: Apache-2.0
// What the owner of a game is told at the end of `egret-migrate auto`. Agents write most of it along the way, each for
// its own part, and the game changes after they wrote. So one thing is told once, what somebody asked for goes by their
// own words, what holds no longer is left out, and what nobody has seen mended is named. The agent is a function here.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { doAct } from '../../tools/egret-migrate/auto/acts.mjs';
import { wantedOf, wishIn } from '../../tools/egret-migrate/auto/alike.mjs';
import { beginVersions, keep } from '../../tools/egret-migrate/auto/git.mjs';
import { handOver } from '../../tools/egret-migrate/auto/handover.mjs';
import { gather, reportPage } from '../../tools/egret-migrate/auto/report.mjs';
import { siteOf } from '../../tools/egret-migrate/auto/site.mjs';
import { checkTold } from '../../tools/egret-migrate/auto/told.mjs';
import { nameOfJob, nameOfScreen, toOwner, wordsOf } from '../../tools/egret-migrate/auto/words.mjs';
import { summaryIn } from '../../tools/egret-migrate/classic-project.mjs';
import { rm } from '../../tools/egret-migrate/files.mjs';

function folder(t, files = {}) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'egret5-told-')));
  t.after(() => rm(dir));
  for (const [name, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), typeof content === 'string' ? content : JSON.stringify(content));
  }
  return dir;
}
const NOTHING = { ledger: { reasons: [], unfinished: [] }, differences: [] },
  /** A run whose changes are made at once, with all that it noted. */
  stateOf = (run, dir) => {
    const noted = [];
    return { run, folder: dir, noted, change: act => act(), note: (code, more) => noted.push({ code, ...more }) };
  },
  plain = page =>
    page
      .replace(/<style>[^]*<\/style>/, '')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ');

test('what somebody asked for is known by what it is about, and not by the words that every wish has', () => {
  const wanted = [
    '把 Set sail 按钮上的字改成“开船”，别的不动',
    '把游戏的名字从 Lantern Quay 改成“灯笼码头”，首页的大标题和浏览器标签页上的名字都改',
    '商店里金币不够时弹出来的英文提示，换成中文“金币不够”',
    'Make the river wider near the harbour.'
  ];
  for (const [line, wish] of [
    ['首页大标题按你的要求从英文 “Lantern Quay” 换成“灯笼码头”，字数少了，标题比原来窄，仍然居中。', 1],
    ['你要求首页的按钮改成“开船”，商店窗口下边能看到这个按钮露出的一截。', 0],
    ['商店里金币不够时，提示用中文“金币不够”，其他文字仍是英文。', 2],
    ['The river near the harbour is wider now.', 3],
    // These share no more with a wish than any other change does.
    ['加载时如果有个别图片或声音读不到，游戏仍会开始，只是缺那一样；原版会一直停在加载画面。', undefined],
    ['任务窗口里的按钮改成了圆角，别的不动。', undefined],
    ['The back key closes the window on top.', undefined]
  ])
    assert.deepEqual(wishIn(line, wanted), { yours: wish !== undefined, wish: wanted[wish] }, line);
  // An agent may only say that it was asked to, without a word of what.
  assert.deepEqual(wishIn('The map is blue, as you asked.', wanted), { yours: true, wish: undefined });
  // Break caught: what an agent decided by itself was told as what the owner had asked for, and nobody could take it back.
  // Of a short wish, most words say how something is to be. Whoever is at work on one says in few words that it is done.
  const larger = '把开始按钮改大一点',
    hint = '商店里金币不够时，提示换成中文';
  for (const [line, at, isYours] of [
    ['返回按钮改大一点，手机上更好点。', undefined, false],
    ['返回按钮改大一点，手机上更好点。', larger, true],
    ['首页的出航按钮写“开船”，其他按钮仍是英文。', wanted[0], true],
    ['金币不够的提示现在是中文，框也窄了一点。', hint, true],
    ['存档读不出来时不再报错，直接从头开始。', hint, false],
    ['商店窗口打开时多了一个淡入动画，原作是直接出现。', hint, false]
  ])
    assert.equal(wishIn(line, [larger, hint], at).yours, isYours, `${line} ${at}`);
  const jobs = [
    { asked: 'b' },
    { asked: 'taken back', back: true },
    { asked: 'not done', status: 'aside' },
    { names: ['Shop'] }
  ];
  assert.deepEqual(wantedOf({ notes: [{ text: 'a' }, { text: 'as the original does', back: true }], jobs }), [
    'a',
    'b'
  ]);
});

// Break caught: seven agents told of two wishes, each in its own words, and the report listed all seven.
test('what the owner asked for is told once, in their own words, with every screen that shows it', () => {
  const home = '把 Set sail 按钮上的字改成“开船”，别的不动',
    screens = Object.fromEntries(
      ['home', 'shop', 'quests'].map(name => [`01: ${name}`, { way: '01', status: 'explained' }])
    ),
    run = {
      ...{ screens, notes: [], jobs: [{ id: 'wish-1', names: ['wish-1'], asked: home, met: true }] },
      decisions: [
        { job: 'wish-1', text: '首页的出航按钮现在写“开船”，其他按钮仍是英文。' },
        { job: 'home', text: '存档坏了就从头开始。' }
      ]
    },
    differences = [
      { name: 'home', why: '按游戏主人的要求，首页的按钮换成“开船”。' },
      { name: 'shop', why: '主人要求按钮写“开船”，商店窗口下边露出一截。' },
      { name: 'quests', why: '任务窗口的底色深了一点。' }
    ],
    reasons = [{ unit: 'src/Home.ts', status: 'changed', note: '按钮的字由 “Set sail” 换成“开船”。' }],
    things = gather(run, { ledger: { reasons }, differences });
  assert.deepEqual(
    things.map(one => [one.text, one.screens, Boolean(one.yours), Boolean(one.isCode)]),
    [
      [home, ['01: home', '01: shop'], true, false],
      ['存档坏了就从头开始。', [], false, false],
      ['任务窗口的底色深了一点。', ['01: quests'], false, false],
      // A programmer looks for it in the file.
      ['按钮的字由 “Set sail” 换成“开船”。', [], false, true]
    ]
  );
  // Each reason can still be read, and speaks to the owner.
  assert.deepEqual(things[0].others, [
    '首页的出航按钮现在写“开船”，其他按钮仍是英文。',
    '按你的要求，首页的按钮换成“开船”。',
    '你要求按钮写“开船”，商店窗口下边露出一截。'
  ]);
  // Where an agent found that a line for programmers says the same as one for the owner, the owner is told.
  run.told = { [things[1].first]: { as: reasons[0].note } };
  const [, , joined] = gather(run, { ledger: { reasons }, differences });
  assert.deepEqual(
    [joined.text, joined.others, joined.isCode, joined.entries],
    [reasons[0].note, ['存档坏了就从头开始。'], undefined, reasons]
  );
  delete run.told;
  // What was taken back is told as what the agents say it is.
  run.jobs[0].back = true;
  assert.equal(gather(run, NOTHING)[0].text, '首页的出航按钮现在写“开船”，其他按钮仍是英文。');
});

/** A run at its end: four lines for its owner, one of them with a screen, and two faults that somebody had found. */
const lately = () => ({
  screens: { '01: home': { way: '01', status: 'explained', after: '', old: 'o.png', new: 'n.png' } },
  decisions: [
    { job: 'a', text: 'With a broken save the game begins anew.' },
    { job: 'b', text: 'Whoever has lost the saved progress starts from the first island.' },
    { job: 'b', text: 'Loading goes on without a picture that is missing.' },
    { job: 'b', text: 'The `MovieClip` defers its first tick.' }
  ],
  jobs: [
    { id: 'a', names: ['a'], doubts: ['The shop is silent.', 'Two fingers win twice.'] },
    { id: 'b', names: ['b'] }
  ]
});

test('an agent reads once more what the owner will be told, and what holds no longer is left out', async () => {
  const state = stateOf(lately()),
    { run } = state,
    account = { ...NOTHING, differences: [{ name: 'home', why: 'The title is larger.' }] },
    asked = [],
    check = answer =>
      checkTold(state, {
        ...{ account, language: 'English' },
        turn: async prompt => (asked.push(prompt), answer)
      }),
    told = () => gather(run, account).map(one => one.text);
  await check({
    // The fifth line has a picture that shows it, so nobody can say that it is not so.
    text: 'Here it is: {"gone":[3,5,6],"same":[[1,2],[2,1]],"words":{"4":"An animation begins one picture later."}}'
  });
  assert.match(
    asked[0],
    /\n1\. With a broken save[^]*\n5\. The title is larger\.\n[^]*\n6\. The shop is silent\.\n7\. Two/
  );
  assert.deepEqual(told(), [
    'With a broken save the game begins anew.',
    'An animation begins one picture later.',
    'The title is larger.'
  ]);
  assert.deepEqual([run.jobs[0].doubts, run.jobs[0].confirms], [['Two fingers win twice.'], 1]);
  assert.deepEqual(state.noted, [
    { code: 'checks-told', lines: 5, faults: 2 },
    { code: 'told-checked', gone: 1, same: 1, mended: 1, left: 1 }
  ]);
  assert.match(
    wordsOf(state.noted[1], true),
    /有 1 条现在已经不是那样，去掉了。以前挑出的毛病，1 处已经改好。还有 1 处没改好/
  );

  // Nobody pays for the same question twice, also as long as a fault is still there.
  await check({ text: '{}' });
  assert.equal(asked.length, 1);

  // Something new brings all of them up again.
  // Break caught: the owner had said that the game begins anew with a broken save. An agent that knew nothing of it told
  // them as a fault that it does.
  assert.doesNotMatch(asked[0], /The owner asked for this/);
  run.notes = [{ text: 'Begin anew when the save is broken' }];
  run.decisions.push({ job: 'b', text: 'The river is wider.' });
  await check({ text: '{}' });
  assert.match(
    asked[1],
    /The owner asked for this, so what the new game does because of it is right:\n\n- Begin anew when the save is broken\n/
  );
  assert.match(asked[1], /faults that are mended or only tell of what the owner asked for/);
  // Break caught: the new game had mended a button that the original left dead. The agent took that for a fault that is
  // mended, and the owner never heard of the difference.
  assert.match(
    asked[1],
    /What was wrong in the old game and is right in the new one is a difference: such a line stays\./
  );

  // An answer that is none changes nothing. One that nobody can read is asked for once more, and one that hung is not.
  run.jobs[0].doubts = undefined;
  for (const [answer, times] of [
    [{ failure: 'It hung.' }, 1],
    [{ text: 'All is well.' }, 2],
    [{ text: '{"gone":"all","same":[4,"x"],"words":[1]}' }, 1]
  ]) {
    delete run.told['The river is wider.'];
    const [before, count] = [told(), asked.length];
    await check(answer);
    assert.deepEqual([told(), asked.length - count], [before, times]);
  }
  assert.deepEqual(told().at(-1), 'The title is larger.');
  assert.ok(told().includes('The river is wider.'));
  // A line that points at itself, by way of another one, still comes to an end.
  run.told = {
    'The river is wider.': { as: 'The title is larger.' },
    'The title is larger.': { as: 'The river is wider.' }
  };
  assert.ok(told().length >= 3);
});

// Break caught: the owner asked that Escape closes no window, as in the original. The game did as they said, and its ledger
// went on to say that Escape closes windows: the next agent would have gone by that.
test('what the ledger tells of a difference that is none any more stands in it as done', async t => {
  const escape = 'Escape closes the window on top, as the guide says.',
    dir = folder(t, {
      'boats/design/ledger.json': {
        units: {
          'src/Panels.ts': { at: 'src/panels.ts', status: 'changed', note: escape, does: {} },
          'src/Save.ts': {
            ...{ at: 'src/save.ts', status: 'done', note: '' },
            does: {
              load: { at: 'src/save.ts#load', status: 'changed', note: 'With a broken save the game begins anew.' },
              cloud: { status: 'dropped', note: 'The cloud of the old platform is closed.' }
            }
          }
        },
        differences: {}
      },
      'boats/src/panels.ts': '',
      'boats/src/save.ts': 'export const load = 1;\n',
      'boats/src/parts/index.ts': ''
    }),
    at = name => path.join(dir, name),
    ledger = () => JSON.parse(fs.readFileSync(at('boats/design/ledger.json'), 'utf8')).units,
    blank = {
      units: [
        { id: 'src/Panels.ts', kind: 'class', file: 'src/Panels.ts', does: [] },
        {
          ...{ id: 'src/Save.ts', kind: 'class', file: 'src/Save.ts' },
          does: [
            { id: 'load', what: 'load()' },
            { id: 'cloud', what: 'cloud()' }
          ]
        }
      ]
    },
    state = stateOf(
      {
        ...{ title: 'Boats', tool: '1.7.1', engine: '7.7.0', study: { place: 'study' }, questions: [], notes: [] },
        ...{ jobs: [], unreachable: [], usage: { turns: 0 }, options: { out: at('boats') } },
        decisions: [{ job: 'a', text: 'Loading goes on without a picture that is missing.' }]
      },
      at('boats-migration')
    ),
    asked = [],
    hand = answer =>
      handOver(state, {
        ...{ project: at('boats'), blank, language: 'en' },
        check: account =>
          checkTold(state, {
            ...{ account, language: 'English' },
            turn: async prompt => (asked.push(prompt), { text: JSON.stringify(answer) })
          })
      });
  fs.mkdirSync(state.folder);
  const before = ledger();
  // The lines for programmers come first. One that was left out names no place, so its entry stays whatever anybody says.
  await hand({ gone: [1, 3], words: { 2: 'A line for players.' } });
  const [order] = /\n1\. [^]*?\n\n/.exec(asked[0]);
  assert.deepEqual(
    order
      .trim()
      .split('\n')
      .map(line => line.slice(3)),
    [
      `${escape} (\`src/Panels.ts\`)`,
      `${before['src/Save.ts'].does.load.note} (\`src/Save.ts > load\`)`,
      `${before['src/Save.ts'].does.cloud.note} (\`src/Save.ts > cloud\`)`,
      state.run.decisions[0].text
    ]
  );
  assert.match(asked[0], /Lines 1 to 3 are for programmers, and name the places in the old code/);
  const after = ledger();
  assert.deepEqual(after['src/Panels.ts'], { at: 'src/panels.ts', status: 'done', note: '', does: {} });
  assert.deepEqual(after['src/Save.ts'], before['src/Save.ts']);
  assert.deepEqual(state.run.told[before['src/Save.ts'].does.load.note], {});
  const report = fs.readFileSync(at('boats-migration/report.md'), 'utf8');
  assert.doesNotMatch(report, /Escape|A line for players/);
  assert.match(report, /With a broken save the game begins anew\./);
  // The same lines cost nobody another turn.
  await hand({});
  assert.equal(asked.length, 1);
});

// Break caught: the list of the bag sprang back again, and an agent said so. The ledger said the same of the list of the
// shop from then on, which nobody had shown to that agent.
test('an agent judges every line by itself, and hears of each place that it is said of', async () => {
  const noted = what => `The list of the ${what} no longer springs back once it is at its end.`,
    reasons = [
      { unit: 'src/Bag.ts', thing: '3 rule', status: 'changed', note: noted('bag') },
      { unit: 'src/Shop.ts', thing: '4 rule', status: 'changed', note: noted('shop') },
      ...Array.from({ length: 8 }, (_, n) => ({ unit: `src/Row${n}.ts`, status: 'changed', note: noted('mail') }))
    ],
    state = stateOf({ decisions: [], jobs: [] }),
    asked = [],
    check = answer =>
      checkTold(state, {
        ...{ account: { ledger: { reasons }, differences: [] }, language: 'English' },
        turn: async prompt => (asked.push(prompt), { text: JSON.stringify(answer) })
      });
  assert.deepEqual(await check({ gone: [1] }), reasons.slice(0, 1));
  assert.match(
    asked[0],
    /\n1\. [^\n]* bag [^\n]*\(`src\/Bag\.ts > 3 rule`\)\n2\. [^\n]* shop [^\n]*\(`src\/Shop\.ts > 4 rule`\)\n3\. [^\n]* mail /
  );
  assert.match(asked[0], /\(`src\/Row0\.ts`, [^\n]*`src\/Row5\.ts` and 2 more\)\n/);
  assert.match(asked[0], /A line that names several places is one only when it holds in none of them\./);
  // What several places have in common is over for all of them, or for none.
  state.run.told = undefined;
  assert.deepEqual(await check({ gone: [3] }), reasons.slice(2));
});

// Break caught: the game was changed as its owner wanted, and what had been found of it before that was never looked at
// again. While nothing had changed, a fault that was still there had somebody look each time.
test('what was found of one version of the game holds for no other, and in the same one nobody looks twice', async t => {
  const dir = folder(t, { 'src/bag.ts': '1', 'docs/map.md': '1', 'design/steps/01.mjs': '1' }),
    [hint, missing] = [
      'The bag shows no hint while it is empty.',
      'Loading goes on without a picture that is missing.'
    ],
    state = stateOf({
      decisions: [hint, missing].map(text => ({ job: 'a', text })),
      jobs: [{ id: 'a', names: ['a'], doubts: ['The shop is silent.'] }]
    }),
    { run, noted } = state,
    asked = [],
    check = answer =>
      checkTold(state, {
        ...{ account: NOTHING, language: 'English', project: dir },
        turn: async prompt => (asked.push(prompt), answer)
      }),
    told = () => gather(run, NOTHING).map(one => one.text),
    change = async (name, text) => {
      fs.writeFileSync(path.join(dir, name), text);
      await keep(dir, name);
    };
  await beginVersions(dir, 'Begin');
  // Break caught: a quotation mark in the answer kept anybody from reading it. All of it counted as looked at, and the
  // owner was told that the fault had been looked at again and was still there.
  await check({ text: '{"gone":[1],"words":{"2":"It goes on "without" it."}}' });
  assert.equal(asked.length, 2);
  assert.match(asked[1], /The last answer to this was no JSON that can be read\./);
  assert.doesNotMatch(asked[0], /The last answer/);
  await check({ failure: 'It hung.' });
  assert.equal(asked.length, 3);
  assert.deepEqual([run.told, run.toldAt, run.jobs[0].confirms], [undefined, undefined, undefined]);
  assert.deepEqual(
    noted.map(one => one.code),
    ['checks-told', 'not-checked', 'checks-told', 'not-checked']
  );
  assert.match(wordsOf(noted.at(-1), true), /下次运行时再核对/);

  await check({ text: '{"gone":[1]}' });
  assert.deepEqual([asked.length, told(), run.jobs[0].confirms], [4, [missing], 1]);
  // An agent does something like it once more. That it was over once makes that no less true.
  const again = 'The bag no longer shows a hint while it is empty.';
  run.decisions.push({ job: 'b', text: again });
  assert.deepEqual(told(), [missing, again]);
  run.decisions.pop();

  await check({ text: '{}' });
  // What only tells of the game, or walks through it, changes nothing in it.
  await change('docs/map.md', '2');
  await check({ text: '{}' });
  await change('design/steps/01.mjs', '2');
  await check({ text: '{}' });
  assert.equal(asked.length, 4, 'nothing that a player sees has changed');
  await change('src/bag.ts', '2');
  await check({ text: '{}' });
  assert.match(asked[4], /\n1\. The bag shows no hint[^]*\n3\. The shop is silent\./);
  assert.deepEqual(told(), [hint, missing]);
});

// Break caught: two windows fade in, and the page listed one of them. Nobody could have the original back for the other.
test('each thing that was decided can be taken back, and those that say the same go together', async t => {
  const fade = what => `The window of the ${what} fades in, and in the original it is there at once.`,
    [soft, better] = ['Quests come up softly.', 'The quests come up softly now.'],
    { state, hand } = written(t, { decisions: ['quests', 'shop'].map(one => ({ job: 'a', text: fade(one) })) }),
    { run } = state,
    shown = () => run.decisions.map(one => [Boolean(one.hidden), one.words]);
  await hand('en');
  assert.deepEqual(shown(), [
    [false, undefined],
    [false, undefined]
  ]);
  // Somebody who read all of them found that two are one thing, and which of them says it best.
  run.decisions.push({ job: 'b', text: soft });
  run.told = { [fade('quests')]: { as: soft }, [fade('shop')]: {}, [soft]: { words: better } };
  await hand('en');
  assert.deepEqual(shown(), [
    [true, better],
    [false, undefined],
    [false, better]
  ]);
  doAct(state, 'undo', { decision: 2 }, { wake() {}, stop() {} });
  assert.deepEqual(
    run.decisions.map(one => Boolean(one.undone)),
    [true, false, true]
  );
  // It is said to whoever works on the game, and is no wish for something otherwise.
  assert.deepEqual([run.notes.length, wantedOf(run)], [1, []]);
  await hand('en');
  assert.deepEqual(
    gather(run, NOTHING).map(one => one.text),
    [fade('shop')]
  );
});

test('the report names what nobody has seen mended, and why the screens with a small difference have one', t => {
  const moving = { kind: 'moves', large: true, status: 'close', at: [0, 0, 640, 960], old: [], new: [] },
    screens = Object.fromEntries(
      ['home', 'sea', 'fight'].map(name => [
        `01: ${name}`,
        { way: '01', name, status: 'close', old: `${name}-old.png`, new: `${name}-new.png`, report: 'reviews/w-1' }
      ])
    ),
    run = {
      ...{ title: 'Boats', engine: '7.7.0', screens, unreachable: [], decisions: [], questions: [], notes: [] },
      ...{ usage: { turns: 0 }, agents: [], ways: { '01': { about: '打赢一仗' } } },
      jobs: [
        { id: 'way-01', kind: 'walk', names: ['01'], status: 'done', files: [], turns: 0 },
        ...[
          { doubts: ['The shop is silent.'], confirms: 2 },
          { doubts: Array.from({ length: 10 }, (_, n) => `Fault ${n}.`) }
        ].map((one, n) => ({
          id: `p${n}`,
          kind: 'piece',
          names: [`P${n}`],
          status: 'done',
          files: [],
          turns: 1,
          ...one
        }))
      ]
    },
    dir = folder(t, {
      'reviews/w-1/review.json': {
        view: '640x960@1',
        screens: {
          list: Object.keys(screens).map((name, n) => ({
            name,
            status: 'close',
            words: [],
            regions: n ? [moving] : []
          }))
        }
      }
    }),
    account = {
      ...{ ledger: { does: 1, done: 1, unfinished: [], reasons: [] }, walks: [run.jobs[0]], seen: 1, things: 1 },
      ...{ unchecked: [], unseen: [], aside: [], differences: [] }
    },
    page = reportPage({ run, folder: dir }, account, [], { project: '/games/boats', chinese: true }),
    [, doubts] = /<section class="calls">([^]*?)<\/section>/.exec(page),
    [, small] = /<h3 id="small">([^]*?)<\/section>/.exec(page);
  assert.match(
    plain(doubts),
    /^ ?上线前，请自己试一试这几处 .*回头再看，还没有改好： The shop is silent\. .*没有人再确认改没改好： Fault 0\./
  );
  assert.match(plain(doubts), /Fault 7\. 还有 2 处 Fault 8\. Fault 9\./);
  // The same words stand there once, over all screens that they are said of.
  assert.match(
    plain(small),
    /^很小的不同：3 幅 .*有几个点颜色稍有不同 .*一直自己在动，没法一点一点地比，请用眼睛看一眼（2 幅）/
  );
  assert.equal(small.match(/<img /g).length, 6);
  // Names of the code mean nothing to whoever only plays.
  assert.match(plain(small), /“打赢一仗”的第 1 幅.*“打赢一仗”的第 3 幅/);
  assert.doesNotMatch(plain(page), /undefined|01: |\bfight\b/);
});

test('screens and wishes go by names that say something to whoever did not write them', () => {
  const screens = {
      '01: home-with-dot': { way: '01' },
      '01: 海上起雾': { way: '01' },
      '01: shop': { way: '01', after: 'Shop' },
      '02: x': { way: '02', after: '' }
    },
    ways = { '01': { about: '第一次出航' } },
    named = (key, of) => nameOfScreen(screens, key, true, of);
  assert.deepEqual(
    [
      named('01: home-with-dot'),
      named('01: home-with-dot', ways),
      named('01: 海上起雾', ways),
      named('01: shop', ways)
    ],
    ['第 1 幅', '“第一次出航”的第 1 幅', '海上起雾', '按下“Shop”以后']
  );
  assert.equal(named('02: x', ways), '刚打开的样子');
  assert.equal(
    nameOfScreen(screens, '01: home-with-dot', false, { '01': { about: 'The first voyage' } }),
    'Picture 1 of “The first voyage”'
  );
  // What was asked for stands on the desk of whoever does it, and the desk is narrow.
  const asked = '把游戏的名字从 Lantern Quay 改成“灯笼码头”，首页的大标题和浏览器标签页上的名字都改',
    name = nameOfJob({ kind: 'walk', names: ['wish-1'], asked }, true, 2);
  assert.ok(name.length < 30 && name.includes('把游戏的名字从'), name);
  for (const [text, words] of [
    ['按照游戏主人的意思改的', '按照你的意思改的'],
    ['按游戏的主人的要求', '按你的要求'],
    ['这是主人要求的，按您的意思', '这是你要求的，按你的意思'],
    // Whoever owns a shop in the game is somebody else.
    ['商店的主人会说话', '商店的主人会说话']
  ])
    assert.equal(toOwner(text), words);
});

/** A project whose game is written, with the plan and the names that `rewrite` gave it. */
function written(t, more = {}) {
  const dir = folder(t, {
      'boats/design/ledger.json': '{ "units": {} }',
      'boats/src/parts/index.ts': '',
      'boats/wing.project.json': { id: 'boats', title: 'Boats' },
      'boats/wing.game.json': { title: 'Boats' },
      'boats/design.md':
        '# Boats: from Egret 5 to Egret 7\n\n## Steps\n\n1. Write the title.\n\n## Different on purpose\n\n- Nothing yet. Add one line for each.\n\n## Rules\n\n- None.\n'
    }),
    run = {
      ...{ title: 'Boats', tool: '1.7.1', engine: '7.7.0', study: { place: 'study' }, jobs: [], questions: [] },
      ...{ notes: [], unreachable: [], decisions: [], usage: { turns: 0 }, options: { out: path.join(dir, 'boats') } },
      ...more
    },
    state = stateOf(run, path.join(dir, 'boats-migration'));
  fs.mkdirSync(state.folder);
  return {
    ...{ dir, state, project: path.join(dir, 'boats') },
    read: name => fs.readFileSync(path.join(dir, name), 'utf8'),
    hand: (language, web) => handOver(state, { project: path.join(dir, 'boats'), blank: { units: [] }, language, web })
  };
}

test('whoever opens one of the three folders finds words for people in it, and their own stay', async t => {
  const { dir, read, hand, project, state } = written(t),
    web = async () => ({ folder: path.join(dir, 'boats-web'), files: 3, bytes: 1000 });
  await hand('en', web);
  const readme = read('boats/README.md');
  assert.match(readme, /^# Boats\n/);
  assert.match(readme, /A game of Egret 7\.7\.0\. Egret Migrate had it written anew after the original/);
  for (const command of ['npx --yes @egret/migrate@1.7.1 guard', 'npx --yes @egret/migrate@1.7.1 web'])
    assert.ok(readme.includes(`${command}\n`), command);
  assert.match(readme, /All files in the folder `\.\.\/boats-web`, beside this one, go to your web site/);
  assert.match(readme, /is in `\.\.\/boats-migration\/report\.html`/);
  // Break caught: the button that they were to look for is no button, and stands folded away at the end of a page.
  const guide = read('boats/AGENTS.md');
  for (const words of [readme, guide])
    assert.match(
      words,
      /「项目主页」 \(project home\).*「项目存放位置」.*「打开电脑上已有的游戏文件夹」.*「打开」 \(open\)/
    );
  // Break caught: written on Windows, half of the commands began with `npx.cmd`, and no other computer knows that name.
  const commands = `${readme}\n${guide}`.match(/^ *npx.*$/gm);
  assert.ok(commands.length > 6);
  for (const command of commands) assert.match(command, /^ *npx --yes /);
  assert.match(readme, /If Windows says that running scripts is disabled, write `npx\.cmd` in place of `npx`/);
  // Break caught: whoever cloned the project was sent from one refusal to the next.
  assert.match(
    readme,
    /This takes the folder `\.\.\/boats-migration`\. Where it is gone, or was never, as in a clone,/
  );
  const beside = read('boats-migration/README.md');
  assert.doesNotMatch(beside, /storage\.json/);
  assert.match(beside, /^# A migration\n/);
  assert.ok(beside.includes(`It is in \`${project}\`.`));
  assert.match(beside, /auto --run ['"]?[^\n]*boats-migration['"]? --show\n/);
  // The plan asks nobody for a line any more, and says first of all that it is done.
  const plan = read('boats/design.md');
  assert.match(plan, /^# Boats: from Egret 5 to Egret 7\n[^#]*All of this is written by now\./);
  assert.doesNotMatch(plan, /Different on purpose|Nothing yet/);
  assert.match(plan, /## Steps\n\n1\. Write the title\.\n\n## Rules\n\n- None\.\n$/);

  // What somebody wrote around it stays, and once more says nothing twice.
  fs.appendFileSync(path.join(project, 'README.md'), '\nAsk Mei about the music.\n');
  state.run.options.storage = path.join(state.folder, 'storage.json');
  await hand('zh-CN');
  // `guard` asks for the save once the folder is gone.
  assert.match(read('boats-migration/README.md'), /删之前先把 `storage\.json` 另存一份/);
  const again = read('boats/README.md');
  assert.match(again, /这是一款白鹭 7\.7\.0 的游戏[^]*\nAsk Mei about the music\.\n$/);
  assert.doesNotMatch(again, /A game of Egret 7/);
  assert.equal(read('boats/design.md').match(/已经全部写完了|is written by now/g).length, 1);
});

// Break caught: the game had another name on its title, and the guide of the project still began with the old one.
test('a new name reaches the first line of every guide as well', async t => {
  const { state, read, hand } = written(t);
  await hand('en');
  Object.assign(state.run, { title: 'Tides & $&', renamed: 'Tides & $&' });
  await hand('en');
  for (const [name, line] of [
    ['README.md', '# Tides & $&'],
    ['AGENTS.md', '# Tides & $&'],
    ['design.md', '# Tides & $&: from Egret 5 to Egret 7']
  ])
    assert.ok(read(`boats/${name}`).startsWith(line), `${name}: ${read(`boats/${name}`).split('\n')[0]}`);
  assert.equal(JSON.parse(read('boats/wing.game.json')).title, 'Tides & $&');
});

// Break caught: on a phone without WebGL 2 the new game was an empty page. On an iPhone before iOS 16.4 not even its code
// can be read.
test('the page of a game says why it stays empty, to its owner in the folder and to a player with an old phone', () => {
  const page =
      '<!DOCTYPE html><body><div id="wing"></div><script type="module" src="./wing-web.mjs"></script></body></html>',
    site = siteOf(
      new Map(
        Object.entries({ 'index.html': page, 'wing-web.mjs': "import './boot.mjs';", 'boot.mjs': '' }).map(
          ([name, text]) => [name, Buffer.from(text)]
        )
      )
    ),
    index = site.get('index.html').toString('utf8'),
    [, script] = /<script>([^]*?)<\/script>\s*<\/body>/.exec(index),
    opened = (
      events,
      { protocol = 'https:', language = 'de', lang = 'zh-CN', modules = true, canvas = null, later } = {}
    ) => {
      const said = [],
        heard = {},
        waiting = new Map();
      let isDrawn = Boolean(canvas);
      new Function(
        ...['location', 'navigator', 'document', 'window', 'HTMLScriptElement', 'setInterval', 'clearInterval'],
        script
      )(
        { protocol, href: `${protocol}//boats.example/play/?from=mail#top` },
        { language },
        {
          documentElement: { lang },
          createElement: () => ({ style: {} }),
          querySelector: () => (isDrawn ? {} : null),
          body: {
            appendChild: one => said.push(one.textContent),
            removeChild: one => said.splice(said.indexOf(one.textContent), 1)
          }
        },
        { addEventListener: (name, call) => (heard[name] = call) },
        { prototype: modules ? { noModule: false } : {} },
        call => (waiting.set(waiting.size + 1, call), waiting.size),
        id => waiting.delete(id)
      );
      const hear = list => {
        for (const [name, event] of list) heard[name](event);
        for (const call of [...waiting.values()]) call();
      };
      hear(events);
      if (later) {
        isDrawn = true;
        hear(later);
        assert.equal(waiting.size, 0);
      }
      return said;
    },
    unread = ['error', { error: new SyntaxError("Unexpected token '{'") }],
    undrawn = [
      'unhandledrejection',
      {
        reason: new Error('No start', {
          cause: Object.assign(new Error('No host'), { code: 'WEBGL2_CONTEXT_UNAVAILABLE' })
        })
      }
    ],
    old = [/^这台设备打不开这个游戏/, /^This game cannot run here/];
  // The owner is spoken to in the language of the computer, and a player in that of the game.
  assert.match(opened([], { protocol: 'file:', language: 'zh-CN' })[0], /^直接双击打不开这个游戏/);
  assert.match(opened([], { protocol: 'file:' })[0], /^A browser does not run this game from a folder/);
  assert.match(opened([], { modules: false })[0], old[0]);
  for (const event of [unread, undrawn])
    for (const [i, lang] of ['zh-CN', 'en'].entries()) {
      const said = opened([event, event], { lang });
      assert.equal(said.length, 1, 'once');
      assert.match(said[0], old[i]);
    }
  // A game that has begun draws, so its browser is not too old for it.
  assert.deepEqual(opened([unread, ['error', { error: new Error('Lost') }], ['error', {}]], { canvas: {} }), []);
  assert.deepEqual(opened([]), []);

  // Break caught: a counter that the owner had put on the page was wrong, or an ad blocker had answered it with nothing.
  // Everybody was told to get a newer phone, and the words stayed over the game that ran behind them.
  const pasted = new SyntaxError('missing ) after argument list'),
    broken = { error: pasted, filename: 'https://boats.example/play/?from=mail' },
    answered = ['unhandledrejection', { reason: new SyntaxError('Unexpected end of JSON input') }];
  assert.deepEqual(opened([answered, ['error', broken]]), []);
  assert.equal(opened([['error', { ...broken, filename: 'https://boats.example/play/wing-web.js?v=1' }]]).length, 1);
  assert.deepEqual(opened([['error', { ...broken, filename: 'https://boats.example/count.js' }]], { later: [] }), []);
  // What makes a game end stays there, whatever was drawn before.
  assert.equal(opened([undrawn], { later: [] }).length, 1);
  assert.equal(opened([unread], { later: [undrawn] }).length, 1);
});

test('what a page says of its game is taken over, and what every new project says is not', () => {
  const page = meta =>
    `<!DOCTYPE html><html><head><!-- <meta name="description" content="Old"> -->${meta}</head></html>`;
  for (const [meta, words] of [
    ['<meta name="description" content="Light every lantern on the quay.">', 'Light every lantern on the quay.'],
    ["<meta content='点亮码头上的 \"每一盏\" 灯' name='description'/>", '点亮码头上的 "每一盏" 灯'],
    ['<meta name="viewport" content="width=device-width">', ''],
    ['<meta name="description" content="egret" />', ''],
    ['<meta name="description">', '']
  ])
    assert.equal(summaryIn(page(meta)), words);
});

test('an agent tells how a player comes upon what never came up, and is asked once', async () => {
  const state = stateOf({ ...lately(), decisions: [], jobs: [] }),
    { run } = state,
    unseen = [
      { file: 'src/Skill.ts', id: '77 motion', what: 'egret.Tween.get(this.icon)' },
      { file: 'src/Bag.ts', id: '3 rule', what: 'sorts' }
    ],
    asked = [],
    check = (answer, known = unseen, language = 'Chinese') =>
      checkTold(state, {
        ...{ account: { ...NOTHING, unseen: known }, language },
        turn: async prompt => (asked.push(prompt), answer)
      });
  // Nothing came of it, so the next hand-over asks again.
  await check({ failure: 'It hung.' });
  assert.equal(run.tries, undefined);
  await check({ text: '{"tries":{"1":" 战斗：点还在冷却的技能。 ","2":7,"9":"没有这一条"}}' });
  assert.match(
    asked[1],
    /none of them came up[^]*\n1\. `src\/Skill\.ts:77 motion` egret\.Tween[^]*\n2\. `src\/Bag\.ts:3 rule` sorts/
  );
  assert.match(asked[1], /"tries":\{"1":/);
  assert.match(asked[1], /such as “战斗：/);
  assert.deepEqual(run.tries, { 'src/Skill.ts:77 motion': '战斗：点还在冷却的技能。', 'src/Bag.ts:3 rule': '' });
  await check({ text: '{}' });
  assert.equal(asked.length, 2);
  // One more thing brings them all up again, and what was said of the others stays where nothing better is said.
  await check({ text: '{}' }, [...unseen, { file: 'src/Mail.ts', id: '9 press', what: 'tap' }], 'English');
  assert.match(asked[2], /such as “Battle:/);
  assert.equal(run.tries['src/Skill.ts:77 motion'], '战斗：点还在冷却的技能。');
  assert.equal(run.tries['src/Mail.ts:9 press'], '');
  // The numbers go on after the lines and the faults, so that no two of them are the same.
  const more = stateOf(lately());
  await checkTold(more, {
    ...{ account: { ...NOTHING, unseen: unseen.slice(0, 1) }, language: 'English' },
    turn: async prompt => (asked.push(prompt), { text: '{"tries":{"7":"Battle: tap a skill."}}' })
  });
  assert.match(asked[3], /\n6\. Two fingers win twice\.\n[^]*\n7\. `src\/Skill/);
  assert.deepEqual(more.run.tries, { 'src/Skill.ts:77 motion': 'Battle: tap a skill.' });
});

// Break caught: a game with 150 such things had its owner told of the first 60, whenever it was handed over.
test('of very many things that never came up some are asked about at a time, until all are or nobody answers', async () => {
  const things = count =>
      Array.from({ length: count }, (_, n) => ({ file: 'src/A.ts', id: `${n} press`, what: 'tap' })),
    numbers = prompt => [...prompt.matchAll(/\n(\d+)\. `src\/A\.ts:(\d+) press`/g)].map(([, at, n]) => [+at, +n]),
    /** Says of each thing what it is, as an agent does that reads the code. */
    says = prompt => ({
      text: JSON.stringify({ tries: Object.fromEntries(numbers(prompt).map(([at, n]) => [at, `Way ${n}`])) })
    }),
    look = async (state, count, turn = says) => {
      const asked = [];
      await checkTold(state, {
        ...{ account: { ...NOTHING, unseen: things(count) }, language: 'English' },
        turn: async prompt => (asked.push(prompt), turn(prompt, asked.length))
      });
      return asked;
    },
    fresh = () => stateOf({ ...lately(), jobs: [] }),
    all = fresh(),
    asked = await look(all, 150);
  assert.deepEqual(
    asked.map(one => numbers(one).length),
    [60, 60, 30]
  );
  // Only the first turn has the lines to check, so the numbers of the others begin at 1.
  assert.match(asked[0], /With a broken save[^]*\n5\. `src\/A/);
  assert.match(asked[1], /There are no such lines\.[^]*\n1\. `src\/A\.ts:60 press`/);
  assert.deepEqual([all.run.tries['src/A.ts:0 press'], all.run.tries['src/A.ts:149 press']], ['Way 0', 'Way 149']);
  assert.deepEqual(await look(all, 150), [], 'nobody pays for it twice');
  // One more of them comes first, with others that were asked about before.
  assert.deepEqual(numbers((await look(all, 151))[0])[0], [5, 150]);

  // So many are left for the next time, and the report says so.
  const many = fresh();
  assert.equal((await look(many, 400)).length, 4);
  assert.equal(Object.keys(many.run.tries).length, 240);
  // An agent that fails, or answers with no JSON, is not asked over and over.
  for (const [bad, times] of [
    [{ failure: 'It hung.' }, 1],
    [{ text: 'I looked at all of them.' }, 2]
  ]) {
    const state = fresh();
    assert.equal((await look(state, 150, (prompt, n) => (n > 1 ? bad : says(prompt)))).length, 1 + times);
    assert.equal(Object.keys(state.run.tries).length, 60);
    assert.equal((await look(state, 150, () => bad)).length, times);
    assert.equal((await look(state, 150)).length, 2, 'the next time goes on from there');
  }
});

// Break caught: of a hundred things that agents had decided the last eighty were read once more, and the others never.
test('of very many lines each is read once more, those for players first', async () => {
  const decisions = Array.from({ length: 90 }, (_, n) => ({ job: 'a', text: `Level ${n} is ${n} steps longer.` })),
    reasons = Array.from({ length: 30 }, (_, n) => ({ unit: `src/T${n}.ts`, status: 'changed', note: `Timer ${n}.` })),
    state = stateOf({ decisions, jobs: [] }),
    asked = [];
  const over = await checkTold(state, {
    ...{ account: { ledger: { reasons }, differences: [] }, language: 'English' },
    // The first line of each turn holds no longer.
    turn: async prompt => (asked.push(prompt), { text: '{"gone":[1]}' })
  });
  assert.deepEqual(
    asked.map(one => [one.match(/\n\d+\. Level /g).length, one.match(/\n\d+\. Timer /g)?.length]),
    [
      [80, undefined],
      [10, 30]
    ]
  );
  // Those for programmers come first in their turn, as the task says.
  assert.match(asked[1], /Lines 1 to 30 are for programmers[^]*\n1\. Timer 0\.[^]*\n31\. Level 80 /);
  assert.deepEqual(over, reasons.slice(0, 1));
  assert.deepEqual([state.run.told[decisions[0].text], Object.keys(state.run.told).length], [{ gone: true }, 120]);

  // Where there are more than are ever read at once, the next look begins with the rest, and reads nothing for nothing.
  const many = stateOf({
      decisions: Array.from({ length: 330 }, (_, n) => ({ job: 'a', text: `Level ${n} is ${n} steps longer.` })),
      jobs: []
    }),
    look = async () => {
      asked.length = 0;
      await checkTold(many, {
        ...{ account: { ledger: { reasons: [] }, differences: [] }, language: 'English' },
        turn: async prompt => (asked.push(prompt), { text: '{}' })
      });
      return [asked.length, Object.keys(many.run.told).length];
    };
  assert.deepEqual(await look(), [4, 320]);
  assert.deepEqual(await look(), [1, 330]);
  assert.match(asked[0], /\n1\. Level 320 [^]*\n10\. Level 329 [^]*\n11\. Level 0 /);
  assert.deepEqual(await look(), [0, 330]);
});

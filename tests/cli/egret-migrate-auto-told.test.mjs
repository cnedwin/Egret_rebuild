// SPDX-License-Identifier: Apache-2.0
// What the owner of a game is told at the end of `egret-migrate auto`. Agents write most of it along the way, each for
// its own part, and the game changes after they wrote. So one thing is told once, what somebody asked for goes by their
// own words, what holds no longer is left out, and what nobody has seen mended is named. The agent is a function here.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { wantedOf, wishIn } from '../../tools/egret-migrate/auto/alike.mjs';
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
  const jobs = [{ asked: 'b' }, { asked: 'taken back', back: true }, { names: ['Shop'] }];
  assert.deepEqual(wantedOf({ notes: [{ text: 'a' }], jobs }), ['a', 'b']);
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
    text: 'Here it is: {"gone":[3,5,6],"same":[[1,2]],"words":{"4":"An animation begins one picture later."}}'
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

  // Nobody pays for the same question twice.
  run.jobs[0].doubts = undefined;
  await check({ text: '{}' });
  assert.equal(asked.length, 1);
  // Something new brings all of them up again, and an answer that is none changes nothing.
  run.decisions.push({ job: 'b', text: 'The river is wider.' });
  for (const answer of [
    { failure: 'It hung.' },
    { text: 'All is well.' },
    { text: '{"gone":"all","same":[4,"x"],"words":[1]}' }
  ]) {
    const before = told();
    await check(answer);
    assert.deepEqual(told(), before);
    delete run.told['The river is wider.'];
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
        ...{ title: 'Boats', tool: '1.7.0', engine: '7.6.0', study: { place: 'study' }, questions: [], notes: [] },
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
    [escape, before['src/Save.ts'].does.load.note, before['src/Save.ts'].does.cloud.note, state.run.decisions[0].text]
  );
  assert.match(asked[0], /Lines 1 to 3 are for programmers: leave their words as they are\./);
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

test('the report names what nobody has seen mended, and why the screens with a small difference have one', t => {
  const moving = { kind: 'moves', large: true, status: 'close', at: [0, 0, 640, 960], old: [], new: [] },
    screens = Object.fromEntries(
      ['home', 'sea', 'fight'].map(name => [
        `01: ${name}`,
        { way: '01', name, status: 'close', old: `${name}-old.png`, new: `${name}-new.png`, report: 'reviews/w-1' }
      ])
    ),
    run = {
      ...{ title: 'Boats', engine: '7.6.0', screens, unreachable: [], decisions: [], questions: [], notes: [] },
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
      ...{ title: 'Boats', tool: '1.7.0', engine: '7.6.0', study: { place: 'study' }, jobs: [], questions: [] },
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
  const { dir, read, hand, project } = written(t),
    web = async () => ({ folder: path.join(dir, 'boats-web'), files: 3, bytes: 1000 });
  await hand('en', web);
  const readme = read('boats/README.md');
  assert.match(readme, /^# Boats\n/);
  assert.match(readme, /A game of Egret 7\.6\.0\. Egret Migrate had it written anew after the original/);
  for (const command of ['npx --yes @egret/migrate@1.7.0 guard', 'npx --yes @egret/migrate@1.7.0 web'])
    assert.ok(readme.includes(`${command}\n`), command);
  assert.match(readme, /All files in the folder `\.\.\/boats-web`, beside this one, go to your web site/);
  assert.match(readme, /is in `\.\.\/boats-migration\/report\.html`/);
  const beside = read('boats-migration/README.md');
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
  await hand('zh-CN');
  const again = read('boats/README.md');
  assert.match(again, /这是一款白鹭 7\.6\.0 的游戏[^]*\nAsk Mei about the music\.\n$/);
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
    opened = (events, { protocol = 'https:', language = 'de', lang = 'zh-CN', modules = true, canvas = null } = {}) => {
      const said = [],
        heard = {};
      new Function('location', 'navigator', 'document', 'window', 'HTMLScriptElement', script)(
        { protocol },
        { language },
        {
          documentElement: { lang },
          createElement: () => ({ style: {} }),
          querySelector: () => canvas,
          body: { appendChild: one => said.push(one.textContent) }
        },
        { addEventListener: (name, call) => (heard[name] = call) },
        { prototype: modules ? { noModule: false } : {} }
      );
      for (const [name, event] of events) heard[name](event);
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

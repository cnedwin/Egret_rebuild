// SPDX-License-Identifier: Apache-2.0
// The report at the end of a migration. Every agent gives its reasons for every screen, so most of them say one thing
// many times: whoever reads the report hears it once. The page is for the owner of the game, and the text beside it
// keeps every single reason for programmers and agents. What either tells to run runs as it stands.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { changePage, changesIn } from '../../tools/egret-migrate/auto/change.mjs';
import { accountOf, handOver } from '../../tools/egret-migrate/auto/handover.mjs';
import { gather, mainReason, reportPage, reportText } from '../../tools/egret-migrate/auto/report.mjs';
import { calledAs, quoted, quotedPlace, startsWing } from '../../tools/egret-migrate/auto/say.mjs';
import { broughtOver, NO_WAY, outcomeOf, whyAside } from '../../tools/egret-migrate/auto/words.mjs';
import { rm } from '../../tools/egret-migrate/files.mjs';
import { checkLedger, stopsOf } from '../../tools/egret-migrate/rewrite/review.mjs';

const screens = {
    '01: home': { way: '01', name: 'home', after: '', status: 'explained', old: 'old 1.png', new: 'new-1.png' },
    '02: home': { way: '02', name: 'home', after: '', status: 'explained', old: 'old-2.png', new: 'new-2.png' },
    '02: shop': { way: '02', name: 'shop', after: 'Shop', status: 'explained', old: 'old-3.png', new: 'new-3.png' },
    '02: map': { way: '02', name: 'map', after: 'Map', status: 'same', old: 'old-4.png', new: 'new-4.png' }
  },
  decisions = [
    { job: 'a', text: '首页的大标题从“Lantern Quay”改成了「灯笼码头」，这是游戏主人的要求。别的字没动。' },
    { job: 'a', text: '按返回键会关掉最上面的窗口。' },
    { job: 'b', text: '存档坏了就从头开始。', undone: true }
  ],
  ledger = {
    ...{ units: 3, does: 4, done: 6, changed: 1, dropped: 0, unfinished: [] },
    reasons: [{ unit: 'src/Toast.ts', status: 'changed', note: 'One timer of the engine counts for all.' }]
  },
  differences = [
    { name: 'home', why: '主人要求把首页的大标题改成「灯笼码头」' },
    { name: '02: home', why: { note: '首页大标题改成了「灯笼码头」，是游戏主人的要求' } },
    { name: 'shop', why: '价格的颜色深了一点，看得更清楚' }
  ],
  /** Of a game in which nothing is otherwise on purpose. */
  ALIKE = { differences: [], ledger: { ...ledger, reasons: [] } },
  PLACES = { folder: '/games/boats 7-migration', project: '/games/boats 7' },
  AUTO = new URL('../../tools/egret-migrate/auto/', import.meta.url),
  BIN = fileURLToPath(new URL('../bin.mjs', AUTO));

test('a difference with many reasons is told once, with every screen that shows it', () => {
  const things = gather({ screens, decisions }, { ledger, differences });
  assert.deepEqual(
    things.map(one => [one.text.slice(0, 8), one.screens, one.said.length, Boolean(one.isCode)]),
    [
      ['首页的大标题从“', ['01: home', '02: home'], 2, false],
      ['按返回键会关掉最', [], 0, false],
      ['价格的颜色深了一', ['02: shop'], 1, false],
      ['One time', [], 1, true]
    ]
  );
  // Words that nearly every reason has do not make two decisions one.
  const two = ['The shop button is blue now.', 'The map button is gone now.'].map(text => ({ text }));
  assert.equal(gather({ decisions: two }, { ledger: { reasons: [] }, differences: [] }).length, 2);
  // Only what most of the screens differ by is their reason.
  assert.equal(mainReason(things, 3), undefined);
  assert.equal(
    mainReason(
      [
        { text: 'A. B', screens: ['x', 'y'] },
        { text: 'C', screens: ['y'] }
      ],
      2
    ),
    'A'
  );
  // What the owner asked for is no surprise, whoever tells of it and however.
  assert.deepEqual(
    [true, false].map(chinese => mainReason(things.slice(0, 2), 2, chinese)),
    ['是你要的改动', 'as you asked']
  );
  assert.equal(mainReason([], 0), undefined);
  assert.equal(mainReason([{ text: 'A. B', screens: ['x'] }], 1), 'A');
});

test('reasons that only begin or end alike stay apart, and one that was joined can be read all the same', () => {
  const told = reasons => {
      const named = reasons.map((why, n) => ({ name: `0${n}: x`, why })),
        run = {
          decisions: [],
          screens: Object.fromEntries(
            named.map(({ name }, n) => [name, { way: `0${n}`, after: 'x', status: 'explained', old: 'o', new: 'n' }])
          )
        },
        known = { ...ALIKE, differences: named };
      return { things: gather(run, known), words: plain(ended(run, known).page(true)) };
    },
    servers = [
      '排行榜的服务器已经不在了，这里只显示自己的成绩',
      '签到的服务器已经不在了，这里按手机日期来算',
      '邮件的服务器已经不在了，这里不再显示红点'
    ],
    // `guard --keep` begins every reason with the same words, and with others in earlier versions.
    kept = ['中间的「开始游戏」变成了「马上出航」', '右上角的「¥6」变成了「¥12」', '左上角少了文字「好友排行」'],
    [now, before] = ['你自己改的：', '按你的意思改的：'].map(begin => kept.map(one => begin + one));
  for (const reasons of [servers, now, before]) {
    const { things, words } = told(reasons);
    assert.deepEqual(
      things.map(one => [one.text, one.screens]),
      reasons.map((one, n) => [one, [`0${n}: x`]])
    );
    for (const one of reasons) assert.ok(words.includes(one), one);
    // No sentence at the end names one of them for all.
    assert.equal(mainReason(things, reasons.length), undefined);
  }
  const alike = ['ranking', 'mail'].map(one => `The ${one} server has been gone for years, so nothing is shown here`),
    { things, words } = told(alike);
  assert.equal(things.length, 1);
  assert.match(words, /另有 1 条说法相近的理由 The mail server has been gone/);

  // Break caught: two levels that last longer, and two buttons that wait no more, were told as one change each.
  for (const reasons of [
    ['第 3 关的倒计时比原作长一些，改成 60 秒', '第 5 关的倒计时比原作长一些，改成 90 秒'],
    ['按下「开始」以后马上出航，不再等一秒', '按下「继续」以后马上出航，不再等一秒']
  ])
    assert.equal(told(reasons).things.length, 2, reasons[0]);
  // Letters count only as long as nobody has read both and left them apart.
  const read = names =>
    gather(
      { decisions: [], screens: {}, told: Object.fromEntries(names.map(one => [one, {}])) },
      { ...ALIKE, differences: alike.map((why, n) => ({ name: `0${n}`, why })) }
    ).length;
  assert.deepEqual([[], alike.slice(0, 1), alike].map(read), [1, 1, 2]);
});

test('what held no longer once is told again as soon as there is something to show for it', () => {
  const [seen, unseen, code] = ['The title is larger.', 'The fee is lower.', 'One timer counts for all.'],
    told = (status, entry) =>
      gather(
        {
          ...{ decisions: [], told: Object.fromEntries([seen, unseen, code].map(one => [one, { gone: true }])) },
          screens: { '01: home': { way: '01', status } }
        },
        {
          ledger: { reasons: [{ unit: 'src/T.ts', status: entry, note: code }] },
          differences: [
            { name: 'home', why: seen },
            { name: 'fee', why: unseen }
          ]
        }
      ).map(one => one.text);
  assert.deepEqual(told('same', 'done'), []);
  // Break caught: the owner heard nothing of what a picture shows, or of what the ledger says anew.
  assert.deepEqual(told('explained', 'done'), [seen]);
  assert.deepEqual(told('same', 'changed'), [code]);
});

test('what was left out is told apart from what is written and never came up', t => {
  const project = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'egret5-account-'))),
    at = 'src/pay.ts',
    done = { at, status: 'done' };
  t.after(() => rm(project));
  fs.mkdirSync(path.join(project, 'src'));
  fs.mkdirSync(path.join(project, 'design'));
  fs.writeFileSync(path.join(project, at), 'export {};\n');
  fs.writeFileSync(
    path.join(project, 'design/ledger.json'),
    JSON.stringify({
      differences: {},
      units: {
        'src/Pay.ts': {
          ...done,
          does: { '1 buy': done, '2 open': done, '3 ad': { status: 'dropped', note: 'It shows no advertisements.' } }
        }
      }
    })
  );
  const does = Object.entries({ '1 buy': false, '2 open': true, '3 ad': false }).map(([id, ran]) => ({ id, ran })),
    account = accountOf(
      { run: { jobs: [], screens: {} } },
      { project, blank: { units: [{ id: 'src/Pay.ts', file: 'src/Pay.ts', does }] } }
    );
  assert.deepEqual([account.seen, account.unseen.map(one => one.id), account.absent], [1, ['1 buy'], 1]);
});

/**
 * A game whose report is written: three pieces of which one was set aside, two ways, a phone, and a wish. `known` is what
 * its ledger and its comparisons say instead.
 */
function ended(more = {}, known = {}) {
  const job = (id, rest) => ({ id, kind: 'piece', names: [id], status: 'done', files: [], turns: 1, ...rest }),
    way = (name, rest) => ({ ...job(`way-${name}`), kind: 'walk', names: [name], marks: ['Shop'], ...rest }),
    run = {
      ...{ title: 'Boats <7>', engine: '7.6.0', screens, decisions, unreachable: ['The end of the last level'] },
      jobs: [
        ...[job('Home'), job('Shop'), way('01'), way('02')],
        { ...way('phone'), id: 'window-phone', names: ['390x844'], view: '390x844', density: 3, steps: ['01.mjs'] },
        way('w1', { asked: '「Set sail」改成「出航」', met: true }),
        way('w2', { asked: '背景再亮一点？', maybe: true })
      ],
      questions: [{ text: 'Keep the <old> music?' }, { text: 'And the font?', answer: 'Yes' }],
      notes: [{ text: '背景再亮一点？' }, { text: '别加新的声音' }],
      usage: {
        ...{ turns: 9, input: 1_234_567, cached: 9_000_000, output: 45_600, dollars: 12.3 },
        milliseconds: 90 * 60_000
      },
      agents: [{ name: 'Claude Code', turns: 8 }, { name: 'Codex', turns: 1 }, { name: 'WorkBuddy' }],
      began: '2026-12-27T15:00:00.000Z',
      ...more
    },
    walks = run.jobs.filter(one => one.kind === 'walk'),
    account = {
      ...{ ledger, walks, seen: 3, things: 4, unchecked: [['b: nobody', 'b：没有人核对过']] },
      unseen: [{ file: 'src/Rank.ts', id: '4 rule', what: 'sorts' }],
      aside: run.jobs.filter(one => one.status === 'aside'),
      ...known
    },
    things = gather(run, { ledger, differences, ...known });
  return {
    page: (chinese, { folder, project } = PLACES) => reportPage({ run, folder }, account, things, { project, chinese }),
    text: chinese => reportText({ run }, account, things, chinese)
  };
}
const plain = page =>
  page
    .replace(/<style>[^]*<\/style>/, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ');

test('the page of the report speaks to the owner of the game, and runs nothing', () => {
  const page = ended().page(true),
    told = plain(page);
  assert.doesNotMatch(page, /<script|undefined|\[object|\{\w+\}<|onclick/);
  assert.match(page, /^<!DOCTYPE html>[^]*<html lang="zh-CN">[^]*Content-Security-Policy[^>]*default-src 'none'/i);
  assert.match(page, /<title>Boats &lt;7&gt;/);
  assert.match(told, /已经是白鹭 7\.6\.0 的游戏了，可以接着往下做。/);
  assert.match(told, /比了 4 幅画面：1 幅一致，3 幅画面有意和原作不同/);
  assert.match(told, /走了 2 条走法，每一条都是从打开游戏开始的一串点击；换成 390×844 的屏幕，又走了其中 1 条。/);
  assert.match(
    told,
    /一共会做 4 件事，新作里都有了着落。试玩时见到了其中 3 件，另外 1 件没碰到，上线前最好自己试一试（列在最下面「给懂代码的人」里）。/
  );
  // Whoever was never asked to do anything did nothing.
  assert.match(told, /Claude Code 干了 8 次活，Codex 干了 1 次活，加起来相当于让一个 AI 连续写了 ?一个半小时。/);
  assert.match(told, /包月的账号只占额度，不另外收钱；按量付费的话，照 API 的价目，Claude Code 那部分约合 13 美元。/);
  // Only what nobody answered waits for a word.
  assert.match(told, /想请你看一眼 Keep the &lt;old&gt; music\?/);
  assert.doesNotMatch(told, /And the font/);
  assert.match(told, /「Set sail」改成「出航」——改好了 /);
  assert.match(told, /背景再亮一点？——看过，不用改 /);
  assert.equal(told.match(/背景再亮一点/g).length, 1, 'a word that became a job is told once');
  assert.match(told, /别加新的声音/);
  assert.doesNotMatch(told, /存档坏了/, 'what was taken back is no difference');
  // Each command says which game it is about, so that it can be copied into any folder.
  const mark = process.platform === 'win32' ? '&quot;' : '&#39;',
    isTold = words => told.includes(` ${calledAs()} ${words.replaceAll("'", mark)} `);
  assert.ok(isTold("auto --run '/games/boats 7-migration' --note '想改什么，写在这里'"));
  assert.ok(isTold("guard --project '/games/boats 7'"));
  assert.match(told, /放到网上 运行下面的命令，会做出一个能放到网上的文件夹：/);
  assert.ok(isTold("web --project '/games/boats 7'"));
  const web = { folder: '/games/boats 7-web', files: 35, bytes: 2_297_815 };
  assert.match(
    plain(ended({ web }).page(true)),
    /到现在为止的改动都在里面，一共 35 个文件，2\.3 MB： \/games\/boats 7-web 把里面的全部文件传到你的网站上.*老玩家的存档.*以后改了游戏，重新做一份： egret-migrate(?:\.cmd)? web --project /
  );
  assert.match(told, /全部截图和工作进度都在下面这个文件夹里.*就可以删掉它，不影响游戏。 \/games\/boats 7-migration /);
  // Pictures lie beside the page, under whatever name.
  assert.match(page, /<img loading="lazy" src="old%201\.png" alt="原作">/);
  assert.match(
    told,
    /给懂代码的人 .*没有人核对过.*One timer of the engine.*src\/Rank\.ts:4 rule sorts.*The end of the last level/
  );
  // Nothing is missing in English either.
  assert.doesNotMatch(plain(ended({ decisions: [], questions: [], notes: [], jobs: [] }).page(false)), /undefined/);
});

// Break caught: somebody played the new game for three hours with WebGPU, and learnt from a guide that phones draw otherwise.
test('the report says how the pictures were drawn, and what was not looked at', () => {
  const told = (chinese, ...drew) =>
    plain(
      ended({
        jobs: drew.map((one, n) => ({
          ...{
            id: `way-${n}`,
            kind: 'walk',
            names: [`0${n}`],
            steps: [`0${n}.mjs`],
            files: [],
            status: 'done',
            plays: 1
          },
          ...(one && { drew: one })
        }))
      }).page(chinese)
    );
  assert.match(
    told(true, 'WebGPU', 'WebGL 2', 'WebGPU'),
    /画法 新的浏览器用 WebGPU 画，小游戏和不少手机用 WebGL 2 画。两种都比过，WebGL 2 是在手机屏幕上比的。/
  );
  assert.match(
    told(true, 'WebGPU'),
    /画法 这些画面都是用 WebGPU 画的。小游戏和不少手机用 WebGL 2 画，那一种没有比过。/
  );
  assert.match(told(true, 'WebGL 2'), /画法 这些画面都是用 WebGL 2 画的。新的浏览器用 WebGPU 画，那一种没有比过。/);
  assert.match(told(false, 'WebGPU, WebGL 2'), /Drawing New browsers draw with WebGPU, .* Both were compared/);
  assert.match(told(false, 'WebGPU'), /with WebGL 2, as in mini games and on many phones, was not compared\./);
  // A migration of an earlier version did not write it down.
  assert.doesNotMatch(told(true, undefined), /画法/);
});

test('what was set aside stands first in the report, with its reason and its pictures', () => {
  const why = 'different: 02: shop\ndifferent: 02: map',
    jobs = [
      { id: 'Home', kind: 'piece', names: ['Home'], status: 'done', files: [], turns: 1 },
      { ...{ id: 'way-02', kind: 'walk', names: ['02'], marks: ['Shop', 'Buy'], files: [] }, status: 'aside', why }
    ],
    wrong = { ...screens, '02: shop': { ...screens['02: shop'], status: 'different' } },
    page = ended({ jobs, screens: wrong, questions: [] }).page(true),
    [, waiting] = /<section class="calls">([^]*?)<\/section>/.exec(page);
  assert.match(plain(waiting), /想请你看一眼 Shop → Buy 按下“Shop”以后，画面和原作还对不上/);
  assert.equal(waiting.match(/<img /g).length, 2);
  assert.match(plain(page), /比了 4 幅画面：1 幅一致，2 幅画面有意和原作不同，1 幅还和原作不一样。/);
  assert.match(plain(page), /还有 1 幅画面没有改好，和原作不一样，见上面的「想请你看一眼」。/);
  assert.doesNotMatch(plain(page), /可以接着往下做/);
  assert.doesNotMatch(ended({ questions: [] }).page(true), /class="calls"/);
});

test('what waits for the owner is counted, and what only waits for that is told apart', () => {
  const job = (id, more) => ({ ...{ id, kind: 'feature', names: [id], files: [], status: 'done' }, ...more }),
    jobs = [
      ...['Home', 'Shop', 'Boat', 'Map'].map(id => job(id)),
      job('Rank', { status: 'aside', why: 'Type errors (3):' }),
      job('Score', { status: 'aside', why: 'It needs Rank, which is not written.' }),
      job('way-01', { kind: 'walk', names: ['01'] })
    ],
    told = (some, questions = []) => plain(ended({ jobs: some, questions }).page(true)),
    words = told(jobs, [{ text: 'Which address?' }, { text: 'Blue?', answer: 'Yes' }]);
  assert.match(words, /有 2 处需要你看一下，还有 1 处要等它们，其余都做完了。/);
  assert.match(words, /Score 要等 Rank 先写好/);
  assert.match(told(jobs.slice(3)), /4 处里完成了 2 处，另外 1 处需要你看一下，还有 1 处要等它们。/);
});

// Break caught: the windows that wait until any way agrees were counted as so many more things for the owner, and only
// the Chinese words told them apart.
test('a window that waits until a way agrees is no matter of its own, unless nothing else is the matter', () => {
  const aside = (id, why) => ({ id, status: 'aside', why }),
    windows = ['window-long', 'window-phone', 'window-last'].map(id => aside(id, NO_WAY)),
    jobs = [
      ...[aside('common', 'Type errors (3):'), aside('way-01', 'It needs common, which is not written.')],
      ...windows,
      ...Array.from({ length: 12 }, (_, n) => ({ id: `piece-${n}`, status: 'done' }))
    ],
    counts = list => {
      const { asks, waits } = outcomeOf({ jobs: list });
      return [asks, waits];
    };
  assert.deepEqual(counts(jobs), [1, 4]);
  assert.deepEqual(counts(windows), [3, 0]);
  assert.deepEqual(broughtOver(outcomeOf({ jobs })), [
    '1 thing needs you to look at it, and 4 more wait for it. The rest is done.',
    '有 1 处需要你看一下，还有 4 处要等它们，其余都做完了。'
  ]);
  assert.equal(
    broughtOver(outcomeOf({ jobs: [...jobs, aside('Rank', 'x'), aside('Shop', 'It needs Rank, which')] }))[0],
    'Part of it is done: 12 of 19. 2 things need you to look at them, and 5 more wait for them.'
  );
});

test('the report says that both games agree only where all that was compared does', () => {
  const told = (statuses, more = {}) =>
      plain(
        ended(
          {
            ...{ decisions: [], questions: [], ...more },
            screens: Object.fromEntries(
              statuses.map((one, n) => [`01: ${n}`, { way: '01', after: 'x', old: 'o.png', new: 'n.png', ...one }])
            )
          },
          ALIKE
        ).page(true)
      ),
    [same, close, different, missing] = ['same', 'close', 'different', 'missing'].map(status => ({ status })),
    agrees = '没有。对照过的地方都和原作一致。',
    isOpen = '还有 2 幅画面没有改好，和原作不一样，见上面的「想请你看一眼」。';
  for (const [statuses, count, rest] of [
    [[same, same], '2 幅一致', agrees],
    [[same, close], '1 幅一致，1 幅画面有很小的不同', '没有大的不同。 很小的不同：1 幅'],
    [[same, close, different, missing], '1 幅一致，1 幅画面有很小的不同，2 幅还和原作不一样', isOpen],
    // What agrees here differs in another window.
    [[same, different, { ...same, elsewhere: different }], '1 幅一致，2 幅还和原作不一样', isOpen]
  ]) {
    const words = told(statuses);
    assert.ok(words.includes(`比了 ${statuses.length} 幅画面：${count}。`), words);
    assert.ok(words.includes(`和原作不同的地方 ${rest}`), words);
    assert.equal(words.includes(agrees), rest === agrees);
  }
  // Where no way could be played, nobody knows.
  const nothing = told([], { jobs: [{ id: 'Home', kind: 'piece', names: ['Home'], status: 'done', files: [] }] });
  assert.equal(nothing.match(/都写好了，但新旧两边一幅画面都没有对照过/g).length, 2);
  assert.doesNotMatch(nothing, /可以接着往下做|都和原作一致/);
});

test('what differs in another window alone is told with the pictures from there', () => {
  const elsewhere = { status: 'different', old: 'long-old.png', new: 'long-new.png' },
    seen = { ...screens, '02: map': { ...screens['02: map'], elsewhere } };
  for (const [window, name, pictures] of [
    [{ view: '720x1560', names: ['720x1560'], steps: ['02.mjs'] }, '换成更长的屏幕（720×1560）', 2],
    // Only some of the ways may be left to play in the last look at all of them.
    [{ whole: true, names: ['720x1280'], steps: ['01.mjs'], all: ['01.mjs', '02.mjs'] }, '全部走法再走一遍', 2],
    [{ view: '390x844', density: 3, names: ['390x844'], steps: ['01.mjs'] }, '换成手机屏幕（390×844）', 0]
  ]) {
    const why = 'different: 02: map',
      jobs = [{ ...{ id: 'window', kind: 'walk', files: [], plays: 3 }, status: 'aside', why, ...window }],
      [, waiting] = /<section class="calls">([^]*?)<\/section>/.exec(
        ended({ jobs, screens: seen, questions: [] }).page(true)
      );
    assert.ok(plain(waiting).includes(`${name} 按下“Map”以后，画面和原作还对不上`));
    assert.deepEqual(
      [...waiting.matchAll(/ src="([^"]*)"/g)].map(([, one]) => one),
      ['long-old.png', 'long-new.png'].slice(0, pictures)
    );
  }
});

test('the report counts the ways that were played, and in which windows they were taken again', () => {
  const way = (name, more) => ({ ...{ id: name, kind: 'walk', names: [name], files: [], status: 'done' }, ...more }),
    waits = { status: 'aside', why: 'It needs Rank, which is not written.' },
    run = {
      jobs: [
        ...[way('01'), way('02'), way('03', { status: 'aside', plays: 2, why: 'different: 03: x' }), way('04', waits)],
        way('720x1560', { view: '720x1560', steps: ['01.mjs', '02.mjs'], leftOut: ['03.mjs'] }),
        // Not even the original gets through one of them on the screen of a phone.
        way('390x844', { view: '390x844', density: 3, steps: [], plays: 1, status: 'aside', why: 'x' })
      ]
    },
    told = chinese => plain(ended(run).page(chinese));
  assert.match(
    told(true),
    /走法 走了 3 条走法，每一条都是从打开游戏开始的一串点击；换成 720×1560 的屏幕，又走了其中 2 条。还有 1 条没能走。/
  );
  assert.match(
    told(false),
    /Ways 3 ways through the game, [^.]*\. In a window of 720×1560, 2 of them were taken again\. 1 more could not be played yet\./
  );
  const single = { jobs: [way('01'), way('720x1560', { view: '720x1560', steps: ['01.mjs'] })] };
  assert.match(
    plain(ended(single).page(false)),
    /Ways One way through the game, a row of clicks from its start\. In a window of 720×1560, 1 of them was taken again\./
  );
});

test('what is left to do or was never seen is counted thing by thing, and the text names all of it', () => {
  const units = Array.from({ length: 10 }, (_, n) => ({ id: `src/U${n}.ts`, does: [{ id: '1 rule' }] })),
    written = units
      .slice(0, 3)
      .map(({ id: at }) => [at, { at, status: 'done', does: { '1 rule': { at, status: 'done' } } }]),
    of100 = make => Array.from({ length: 100 }, (_, n) => make(n)),
    known = {
      ...{
        things: 111,
        seen: 4,
        unseen: of100(n => ({ file: 'src/Pay.ts', id: `${n} pay`, what: 'sells' })),
        absent: 7
      },
      ledger: {
        ...checkLedger(units, { units: Object.fromEntries(written) }, () => ''),
        reasons: of100(n => ({ unit: `src/T${n}.ts`, status: 'changed', note: 'One timer counts for all.' }))
      },
      differences: of100(n => ({ name: `0${n}: sea`, why: 'The river is wider.' }))
    },
    { page, text } = ended({ decisions: [] }, known),
    words = plain(page(true)),
    count = (all, pattern) => all.match(pattern).length;
  // Break caught: what was left out was told as something that its reader could still try.
  assert.match(
    words,
    /一共会做 111 件事，还有 7 件没有着落。试玩时见到了其中 4 件，有 7 件没有搬过来，另外 100 件没碰到，上线前/
  );
  assert.match(
    plain(page(false)),
    /4 were seen at work\. 7 more were not brought over\. 100 more never came up: try them/
  );
  assert.match(
    plain(ended({}, { things: 5, seen: 4, unseen: [], absent: 1 }).page(true)),
    /试玩时见到了其中 4 件，有 1 件没有搬过来。/
  );
  assert.equal(count(words, /Pay\.ts:\d+ pay/g), 60);
  assert.match(words, /59 pay sells ……还有 40 条，在 report\.md 里/);
  const all = text(true);
  for (const pattern of [/Pay\.ts:\d+ pay/g, /0\d+: sea: The river/g, /src\/T\d+\.ts：/g])
    assert.equal(count(all, pattern), 100);
  assert.doesNotMatch(all, /还有/);
  assert.doesNotMatch(plain(ended({}, { unseen: known.unseen.slice(40) }).page(true)), /还有 \d+ 条/);
});

test('the text of the report keeps every reason, for programmers and agents', () => {
  const text = ended().text(false);
  assert.match(text, /^# Boats <7>: how the migration went\n/);
  assert.match(text, /\| Parts of the game that are written \| 2 \/ 2 \|/);
  assert.match(
    text,
    /## Questions for you\n\n- Keep the <old> music\?\n\n## What you answered\n\n- And the font\? — Yes\n/
  );
  assert.match(text, /- 首页的大标题[^\n]*\n {2}- home: 你要求[^\n]*\n {2}- 02: home: 首页大标题/);
  assert.match(text, /## Different in the code only\n\n- .*src\/Toast\.ts.*One timer of the engine counts for all\./);
  assert.doesNotMatch(text, /存档坏了|undefined/);
});

test('why something was set aside is told in the language of its reader, whatever the tool noted', () => {
  const run = { screens, jobs: [{ id: 'rank', kind: 'feature', names: ['Rank'] }] },
    told = why => [false, true].map(chinese => whyAside({ why }, run, chinese)),
    noted = ['jobs', 'gates'].map(name => fs.readFileSync(new URL(`${name}.mjs`, AUTO), 'utf8')).join('\n');
  for (const [begin, end, ...words] of [
    ['the owner asks: ', '按钮改成红色', 'Not done as you asked yet: 按钮改成红色', '你要的还没有改成：按钮改成红色'],
    ['No turn changed anything.', '', 'The AI changed nothing', 'AI 试了几次，都没有动手改'],
    [...[NO_WAY, ''], ...['No way agrees with the original yet', '还没有一条走法和原作一致，这一步没法开始']],
    [
      ...['Against the rules of the guide:', '\n- src/rank.ts:3 takes `any`'],
      ...['Its code does not keep to the rules yet', '代码里还有不合规矩的写法没改好']
    ],
    ...[
      'These files still hold both versions of the same lines. Settle them:',
      'What you wrote and what others finished in the meantime collide in these files.',
      'Someone else changed or deleted these files at the same time.'
    ].map(one => [
      ...[one, '\n- src/rank.ts', 'It still collides with what others wrote', '和别处的改动撞在一起，还没有理顺']
    ]),
    [
      ...['ledger: ', 'src/Rank.ts > 7 pay'],
      ...['Some things of the original are not done yet', '原作会做的事，还有几件没做完']
    ],
    ['value: ', 'score', 'The value “score” is not as in the original', '数值「score」和原作不一样'],
    ['shader: ', 'glow', 'The effect “glow” is not drawn alike', '特效「glow」和原作画得不一样'],
    ['It needs ', 'rank, which is not written.', 'It waits for Rank', '要等 Rank 先写好']
  ]) {
    assert.deepEqual(told(begin + end), words);
    assert.ok(noted.includes(begin === NO_WAY ? 'setAside(job, NO_WAY,' : begin), `${begin}: noted no more`);
  }
  // What nobody foresaw is at least known for what it is.
  assert.deepEqual(told('write EPIPE\nat Socket'), ['write EPIPE', '没有改好。工具记下的原话：write EPIPE']);
  assert.equal(told('云是随机飘的')[1], '云是随机飘的');
});

/* What it tells to run */

test('no terminal reads anything of its own into the words of a command', () => {
  // Between these marks PowerShell and the Command Prompt read `$`, a backtick, `%` and curly marks as their own, and a
  // backslash at the end would take the last mark along.
  for (const [text, one] of [
    ['把“$5.99”改回“$4.99”', '把「＄5.99」改回「＄4.99」'],
    ['集市 `date` 打 5% 折', '集市 ｀date｀ 打 5％ 折'],
    ['It is "on", and “so on', "It is 'on', and 'so on"],
    ['D:\\games\\', 'D:\\games＼'],
    ['马上出航!', '马上出航!']
  ])
    assert.equal(quoted(text, 'win32'), `"${one}"`);
  // By another name a folder would not be found. Between double marks PowerShell would look for a `$5` of its own.
  assert.equal(quotedPlace('D:\\100% fun\\boats-migration', 'win32'), '"D:\\100% fun\\boats-migration"');
  assert.equal(quotedPlace("D:\\Tom's $5 boats", 'win32'), "'D:\\Tom''s $5 boats'");
  // It refuses `npx` and `egret-migrate` as well, until somebody allows scripts, and never these.
  const { npm_command: before } = process.env;
  try {
    for (const [command, elsewhere, onWindows] of [
      ['exec', /^npx --yes @egret\/migrate@\d+\.\d+\.\d+$/, /^npx\.cmd --yes @egret\/migrate@\d+\.\d+\.\d+$/],
      ['', /^egret-migrate$/, /^egret-migrate\.cmd$/]
    ]) {
      process.env.npm_command = command;
      assert.match(calledAs('linux'), elsewhere);
      assert.match(calledAs('win32'), onWindows);
    }
  } finally {
    if (before === undefined) delete process.env.npm_command;
    else process.env.npm_command = before;
  }
  assert.deepEqual([startsWing('darwin'), startsWing('win32')], ['npx --yes @egret/wing', 'npx.cmd --yes @egret/wing']);
  for (const system of ['darwin', 'linux'])
    for (const [text, one] of [
      ['把“$5.99”改回“`4.99`!”', "'把“$5.99”改回“`4.99`!”'"],
      ["/games/Tom's $5 boats", "'/games/Tom'\\''s $5 boats'"]
    ])
      assert.deepEqual([quoted(text, system), quotedPlace(text, system)], [one, one]);
});

function folder(t, files) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'egret5-report-')));
  t.after(() => rm(dir));
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), text, { mode: 0o755 });
  }
  return dir;
}

test('the commands of both reports run as they stand, whatever the game says and its folders are called', {
  skip: process.platform === 'win32'
}, t => {
  const dir = folder(t, { '01.mjs': '// The first way\n', 'egret-migrate': '#!/bin/sh\nprintf "%s\\n" "$@"\n' }),
    project = "/games/Tom's $5 `boats`",
    migration = `${project}-migration`,
    [was, is] = ["Tom's $4.99", 'Only `5.99`!'],
    price = { kind: 'replaced', words: was, now: is, at: [402, 822], status: 'different' },
    MARKS = { '#39': "'", quot: '"', lt: '<', gt: '>', amp: '&' },
    /** What each command brings with it when it is copied from a page into a terminal. */
    arrives = page =>
      [...page.matchAll(/<code>(egret-migrate [^<]*)<\/code>/g)].map(([, command]) =>
        execFileSync('sh', ['-c', command.replace(/&([^;]+);/g, (_, mark) => MARKS[mark])], {
          env: { ...process.env, PATH: `${dir}${path.delimiter}${process.env.PATH}` },
          encoding: 'utf8'
        })
          .trimEnd()
          .split('\n')
      ),
    review = {
      ...{ status: 'different', view: '640x960@1', steps: ['01'], renamed: [], states: [] },
      ...{ errors: { old: [], new: [] }, failures: { old: [], new: [], again: [] }, change: { from: ['x', 'x'] } },
      sounds: { status: 'same', notes: [], old: [], new: [] },
      screens: {
        list: [{ ...{ name: '01: home', steps: '01', file: 'home', status: 'different' }, words: [price], regions: [] }]
      }
    };
  review.stops = stopsOf(review);
  assert.deepEqual(arrives(ended().page(true, { folder: migration, project })), [
    ['web', '--project', project],
    ['auto', '--run', migration, '--note', '想改什么，写在这里'],
    ['guard', '--project', project],
    ['auto', '--run', migration, '--show']
  ]);
  const options = { title: 'Boats', project, migration, canAsk: true, chinese: true };
  assert.deepEqual(arrives(changePage(review, changesIn(review, [path.join(dir, '01.mjs')]), options)), [
    ['auto', '--run', migration, '--note', `下方的“${was}”变成了“${is}”，把这处改回原来的样子`],
    ['guard', '--project', project, '--keep']
  ]);
});

test('the commands in the guide of the new project can be copied line by line', async t => {
  const help = execFileSync(process.execPath, [BIN, '--help'], { encoding: 'utf8' });
  for (const language of ['zh-CN', 'en']) {
    const dir = folder(t, { 'my boats/design/ledger.json': '{ "units": {} }', 'my boats/src/parts/index.ts': '' }),
      run = {
        ...{ title: 'Boats', tool: '1.7.0', engine: '7.6.0', study: { place: 'study' }, jobs: [], questions: [] },
        ...{ notes: [], unreachable: [], usage: { turns: 0 } }
      },
      state = { run, folder: path.join(dir, 'my boats-migration'), change: act => act() },
      project = path.join(dir, 'my boats');
    fs.mkdirSync(state.folder);
    await handOver(state, { project, blank: { units: [] }, language });
    const guide = fs.readFileSync(path.join(project, 'AGENTS.md'), 'utf8'),
      lines = [...guide.matchAll(/```sh\n([^]*?)```/g)].flatMap(([, block]) => block.trim().split('\n')),
      [, again] = /`(npx [^`]* review [^`]*)`/.exec(guide);
    // A terminal of macOS takes a remark behind a command for more of the command.
    for (const line of lines) assert.doesNotMatch(line, /#/);
    assert.match(again, / --study "\.\.\/my boats-migration\/study" --game "[^"]+" .* --out "[^"]+"$/);
    for (const [name, line] of [
      ['guard', lines.at(-2)],
      ['web', lines.at(-1)],
      ['review', again]
    ]) {
      const known = help.split('\n').find(one => one.startsWith(`egret-migrate ${name} `));
      // Whoever has only npx has no command of the name `egret-migrate`.
      assert.ok(line.startsWith(`npx --yes @egret/migrate@1.7.0 ${name} --`), line);
      for (const [option] of line.matchAll(/--(?!yes)[a-z-]+/g)) assert.ok(known.includes(option), `${name} ${option}`);
    }
  }
});

// Break caught: 24 things that never came up stood in the report as lines of code, and its reader was to try them.
test('what never came up is told in the words of a player, and once for all that comes up together', () => {
  const unseen = [
      { file: 'src/Skill.ts', id: '77 motion', what: 'egret.Tween.get(this.icon)' },
      { file: 'src/Skill.ts', id: '78 sound', what: 'play("no")' },
      { file: 'src/Bag.ts', id: '3 rule', what: 'sorts' }
    ],
    known = { unseen, seen: 1 },
    shake = '战斗：点一个还在冷却的技能，图标会左右晃几下',
    tries = { 'src/Skill.ts:77 motion': shake, 'src/Skill.ts:78 sound': shake, 'src/Bag.ts:3 rule': '' },
    told = plain(ended({ tries }, known).page(true));
  assert.match(told, /另外 3 件没碰到，上线前最好自己试一试（玩家看得出来的列在下面「自己试一试」里）/);
  assert.match(told, /自己试一试 .*上线前照着点一遍： 战斗：点一个还在冷却的技能，图标会左右晃几下 .*放到网上/);
  assert.equal(told.match(/图标会左右晃几下/g).length, 1);
  assert.match(ended({ tries }, known).text(true), /`src\/Skill\.ts:78 sound` play\("no"\) — 战斗：点一个/);
  assert.match(ended({ tries }, known).text(true), /`src\/Bag\.ts:3 rule` sorts\n/);
  // Nobody said how to get there, as in a migration without a second look.
  for (const none of [undefined, { 'src/Bag.ts:3 rule': '' }]) {
    const words = plain(ended({ tries: none }, known).page(true));
    assert.match(words, /列在最下面「给懂代码的人」里/);
    assert.doesNotMatch(words, /上线前照着点一遍/);
  }
  // Break caught: of 150 things the first 60 were told, and the report said that all of them were.
  const more = { unseen: [...unseen, { file: 'src/Mail.ts', id: '9 press', what: 'tap' }], seen: 1 },
    [zh, en] = [true, false].map(chinese => plain(ended({ tries }, more).page(chinese)));
  assert.match(zh, /列在下面「自己试一试」里，还有 1 件只写在 report\.md 里）/);
  assert.match(zh, /这还不是全部：另外 1 件没来得及说明怎么试/);
  assert.match(en, /is listed below, and 1 more stands in report\.md alone\)/);
  assert.match(en, /That is not all: 1 more stands in report\.md/);
  for (const words of [told, ...[true, false].map(chinese => plain(ended({ tries }, known).page(chinese)))])
    assert.doesNotMatch(words, /不是全部|not all|只写在 report|report\.md alone/);
});

test('the report tells what came of a wish, that a window was turned, and when the game was changed last', () => {
  const walk = more => ({
      ...{ kind: 'walk', status: 'done', files: [], units: [], turns: 1, plays: 1, steps: ['01.mjs'] },
      ...more
    }),
    jobs = view => [
      walk({ id: 'way-01', names: ['01'] }),
      walk({ id: 'window-long', names: [view], view, turned: true }),
      walk({ id: 'wish-1', names: ['w'], asked: '打赢以后画面不动了', met: true, answer: '打赢打输都好了。' }),
      walk({ id: 'wish-2', names: ['w'], asked: '再亮一点', status: 'aside', answer: '背景亮了。' })
    ],
    told = (view, more) => plain(ended({ jobs: jobs(view), notes: [], ...more }).page(true));
  assert.match(told('720x1560'), /一串点击；先横着打开、玩到一半再竖过来（720×1560），又走了其中 1 条。/);
  assert.match(told('1560x720'), /；先竖着打开、玩到一半再横过来（1560×720），/);
  assert.match(told('720x1560'), /打赢以后画面不动了——改好了 打赢打输都好了。 /);
  // Nobody says of what could not be done that it was.
  assert.doesNotMatch(told('720x1560'), /背景亮了/);
  assert.match(told('720x1560'), /12月27日[^。]* 开始，[^。]* 做完。 /);
  const done = { firstDone: '2026-12-28T01:00:00.000Z' };
  assert.match(
    told('720x1560', { ...done, changedAt: '2027-01-03T01:00:00.000Z' }),
    /12月27日[^。]* 开始，12月2[78]日[^。]* 做完。后来又改过，最近一次是 1月[23]日[^。]*。/
  );
  // Break caught: whoever ran the same command once more, and had nothing changed, read that the game had been changed.
  assert.match(told('720x1560', done), /12月27日[^。]* 开始，12月2[78]日[^。]* 做完。 /);
});

// Break caught: Codex had written the game, and Claude Code did the last wish. The report knew Claude Code alone.
test('everybody who worked on the game is told of, whoever goes on with it', () => {
  const agents = [{ name: 'Claude Code', turns: 2 }],
    words = more => plain(ended({ agents, ...more }).page(true));
  assert.match(words({ earlier: [{ name: 'Codex', turns: 40 }] }), /Claude Code 干了 2 次活[^。]*Codex 干了 40 次活/);
  assert.doesNotMatch(words({}), /Codex/);
});

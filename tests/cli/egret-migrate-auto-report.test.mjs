// SPDX-License-Identifier: Apache-2.0
// The report at the end of a migration. Every agent gives its reasons for every screen, so most of them say one thing
// many times: whoever reads the report hears it once. The page is for the owner of the game, and the text beside it
// keeps every single reason for programmers and agents.
import assert from 'node:assert/strict';
import test from 'node:test';
import { gather, mainReason, reportPage, reportText } from '../../tools/egret-migrate/auto/report.mjs';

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
  ];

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
  assert.equal(mainReason(things.slice(0, 2), 2), '首页的大标题从“Lantern Quay”改成了「灯笼码头」，这是游戏主人的要求');
  assert.equal(mainReason([], 0), undefined);
  assert.equal(mainReason([{ text: 'A. B', screens: ['x'] }], 1), 'A');
});

/** A game whose report is written: three pieces of which one was set aside, two ways, a phone, and a wish. */
function ended(more = {}) {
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
      ...{ usage: { turns: 9, input: 1_234_567, cached: 9_000_000, output: 45_600, dollars: 12.3 } },
      agents: [{ name: 'Claude Code', turns: 8 }, { name: 'Codex', turns: 1 }, { name: 'WorkBuddy' }],
      began: '2026-12-27T15:00:00.000Z',
      ...more
    },
    walks = run.jobs.filter(one => one.kind === 'walk'),
    account = {
      ...{ ledger, walks, seen: 3, things: 4, unchecked: [['b: nobody', 'b：没有人核对过']] },
      unseen: [{ file: 'src/Rank.ts', id: '4 rule', what: 'sorts' }],
      aside: run.jobs.filter(one => one.status === 'aside')
    },
    things = gather(run, { ledger, differences });
  return {
    page: chinese =>
      reportPage({ run, folder: '/games/boats 7-migration' }, account, things, { project: '/games/boats 7', chinese }),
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
  assert.match(told, /数出 4 个功能点，新作里都有了着落；试玩时见过其中 3 个运行。/);
  // Whoever was never asked to do anything did nothing.
  assert.match(told, /Claude Code 干了 8 次活，Codex 干了 1 次活。/);
  assert.match(told, /约合 13 美元；用包月账号的话只占额度，不另外收钱。/);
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
    isTold = words => told.includes(` egret-migrate ${words.replaceAll("'", mark)} `);
  assert.ok(isTold("auto --run '/games/boats 7-migration' --note '想改什么，写在这里'"));
  assert.ok(isTold("guard --project '/games/boats 7'"));
  assert.match(told, /放到网上 运行下面的命令，会做出一个能放到网上的文件夹：/);
  assert.ok(isTold("web --project '/games/boats 7'"));
  const web = { folder: '/games/boats 7-web', files: 35, bytes: 2_297_815 };
  assert.match(
    plain(ended({ web }).page(true)),
    /一共 35 个文件，2\.3 MB： \/games\/boats 7-web 把里面的全部文件传到你的网站上.*老玩家的存档.*以后改了游戏，重新做一份： egret-migrate web --project /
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
  assert.doesNotMatch(plain(page), /可以接着往下做/);
  assert.doesNotMatch(ended({ questions: [] }).page(true), /class="calls"/);
});

test('the text of the report keeps every reason, for programmers and agents', () => {
  const text = ended().text(false);
  assert.match(text, /^# Boats <7>: how the migration went\n/);
  assert.match(text, /\| Parts of the game that are written \| 2 \/ 2 \|/);
  assert.match(
    text,
    /## Questions for you\n\n- Keep the <old> music\?\n\n## What you answered\n\n- And the font\? — Yes\n/
  );
  assert.match(text, /- 首页的大标题[^\n]*\n {2}- home: 主人要求[^\n]*\n {2}- 02: home: 首页大标题/);
  assert.match(text, /## Different in the code only\n\n- .*src\/Toast\.ts.*One timer of the engine counts for all\./);
  assert.doesNotMatch(text, /存档坏了|undefined/);
});

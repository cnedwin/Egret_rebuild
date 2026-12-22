// SPDX-License-Identifier: Apache-2.0
// What a game ready for players has, read from its folder: games Wing made had every system working and no settings,
// no second language, no saves, no credits and no way in for a new player.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  READINESS_ITEMS,
  readiness,
  readinessLine,
  readinessPrompt,
  readinessWanted
} from '../server/commercial-readiness.mjs';
import { runStudio } from '../server/game-studio.mjs';
import { runGameTests } from '../server/game-tests.mjs';

function game(t, files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-readiness-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const [file, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), typeof text === 'string' ? text : JSON.stringify(text));
  }
  return dir;
}

/** The store page of the bay: its name, summary and description in both languages, and its version. */
const RELEASE = {
  version: '1.0.0',
  name: { zh: '海湾拾贝', en: 'Shell Bay' },
  summary: { zh: '退潮时拾贝，涨潮前回岸。', en: 'Gather shells at low tide, and be ashore before it turns.' },
  description: { zh: '三次涨潮，八种贝壳。', en: 'Three tides, eight shells.' }
};
const ICON = { slots: [{ id: 'icon', kind: 'sprite2d' }] };

const DESIGN = [
  '## 玩法',
  '',
  '每一局玩家在海湾里拾贝，退潮时贝壳出现，涨潮前要回到岸上。每枚贝壳按稀有度得一到五分，三次涨潮后结算总分。',
  '方向键或手指拖动移动，空格或轻点拾取；集齐八种贝壳获胜，被潮水追上就失去这一轮的贝壳。潮水从右往左漫上沙滩。',
  '每次涨潮前三十秒响起警告，潮线每秒前进十个单位，最后一次涨潮会漫过整个沙滩；稀有贝壳只在最后一次退潮时出现。',
  '',
  '## 内容',
  '',
  '- 贝壳：八种，各有分值、出现的位置和被潮水带走的概率，图鉴里逐一记录，稀有的只在最后一次退潮出现。',
  '- 潮汐：三次，一次比一次来得快，警告的时间也越来越短，玩家要提前规划回岸的路线。',
  '',
  '## 画面',
  '',
  '- 标题：开始、继续、设置和制作人员。',
  '- 海滩：玩家、贝壳、潮线和计时，右上角是分数，左上角是暂停。',
  '- 结算：这一局拾到的贝壳、新记入图鉴的种类和最高分，可以再来一局或回到标题。',
  '',
  '## 界面',
  '',
  '令牌：主色琥珀 0xf2a93b，主色上的字 0x2a1600；次要色深蓝 0x2a3550；底色 0x172033；标题 30，正文 22，注释 16；圆角 14；主按钮高 64，次按钮高 52。',
  '',
  '- 标题：主操作 继续（没有存档时为开始）；次要 设置、制作人员；先看 游戏名和海湾的远景。',
  '- 海滩：主操作 拾起；次要 暂停；先看 潮线和计时，再看分数。',
  '- 结局：主操作 再来一局；次要 回到标题；先看 拾到的贝壳，再看新记入图鉴的种类。',
  '',
  '## 美术',
  '',
  '水彩风格，暖色的沙滩和透亮的海水，人物圆润可爱。',
  '',
  '- hero：拾贝的孩子',
  '- shell：贝壳',
  '- bay：海湾',
  '- tide：潮水',
  '',
  '## 声音',
  '',
  '- 海浪：一直在背景里，涨潮时更响',
  '- 拾起：清脆的一声，稀有贝壳更亮',
  '- 警告：低沉的海螺号，提醒回岸',
  '',
  '## 验收',
  '',
  '- 拾贝：靠近贝壳按空格或轻点，贝壳消失，分数按它的分值增加，状态里的分数和图鉴随之变化。',
  '- 整局：从标题开始，三次涨潮后进入结算，每个画面都能进入和返回。',
  ''
].join('\n');

const WORDS = ['start', 'continue', 'score', 'tide', 'win', 'lose', 'shell', 'hint', 'save', 'again', 'title'].map(
  id => ({
    id,
    zh: `词${id}`,
    en: `word ${id}`
  })
);

const READY_MAIN = `import { wingPlay } from '@egret/wing/runtime';
await wingPlay({
  pauseButton: true,
  async setup(game, wing) {
    wing.scenes.register('title', {
      pause: false,
      front: { resume: (g, w) => { Object.assign(state, w.progress.load('auto')); void w.scenes.goto('beach'); } },
      setup(g, w) { g.button(w.text('start'), { x: 480, y: 300 }, () => void w.scenes.goto('beach')); }
    });
    wing.scenes.register('beach', {
      setup(g, w) {
        g.music.play('calm');
        g.hints([{ action: w.text('hint'), key: 'space', touch: w.text('hint') }]);
        g.sfx.play('coin');
        g.sfx.play('click');
        g.sfx.play('hurt');
        g.sfx.play('win');
        g.sfx.play('lose');
        w.commercial.track('level_start', { level: 1 });
        w.commercial.track('level_win', { level: 1, seconds: 40 });
        w.commercial.track('level_lose', { level: 1, seconds: 12 });
        w.progress.save('auto', state);
      }
    });
    await wing.scenes.start('title', game);
  }
});
const state = { score: 0 };
`;

test('a bare game misses what players expect, and a game built in part is asked for its foundation alone', t => {
  const dir = game(t, { 'src/main.ts': "game.text('开始', { x: 1 });\n" });
  const result = readiness(dir, {});
  // Feel, a low-end phone and the screens' hierarchy are judged only once a playtest has seen the game.
  assert.equal(result.total, READINESS_ITEMS.length - 3);
  const missing = result.items.filter(item => !item.ok).map(item => item.id);
  for (const id of ['languages', 'front', 'phone', 'saves', 'credits', 'onboarding', 'music', 'tests', 'design']) {
    assert.ok(missing.includes(id), id);
  }
  assert.match(result.items.find(item => item.id === 'languages').saw, /1 Chinese words written in the view's code/);
  assert.deepEqual(
    readinessWanted(result, { complete: false }).map(item => item.id),
    ['languages', 'front', 'phone']
  );
  assert.ok(readinessWanted(result).length > 3);
  const prompt = readinessPrompt(readinessWanted(result, { complete: false }));
  assert.match(prompt, /^Wing checked the game against what a game ready for players has/);
  assert.match(prompt, /- 中英双语: strings has 0 rows/);
  assert.match(prompt, /`pauseButton: true`/);
  assert.match(readinessLine(result), /^- \*\*上线准备\*\*：\d+\/15 项（还差：中英双语、标题页的设置与制作人员、/);
  // While milestones are to come, only what the game should have by now is named, and the rest counted.
  const partly = readinessLine(result, { complete: false });
  assert.match(
    partly,
    /^- \*\*上线准备\*\*：现在还差中英双语、标题页的设置与制作人员、手机上能玩能暂停，另外 \d+ 项留给后面几步/
  );
  assert.doesNotMatch(partly, /制作人员表|存档与继续/);
});

test('a game with the foundation, its saves, credits, hints, music, sounds, tests, design and art is ready', t => {
  const dir = game(t, {
    'src/main.ts': READY_MAIN,
    'design.md': DESIGN,
    'tables.json': { strings: { rows: WORDS }, credits: { rows: [{ role: '策划', name: '阿岚' }] } },
    'release.json': RELEASE,
    'wing.game.json': ICON
  });
  const tests = { files: ['tests/a.test.ts'], passed: 3, failed: [], balance: [{ runs: 12, wins: 0.5 }] };
  const result = readiness(dir, { tests, undrawn: [] });
  assert.deepEqual(
    result.items.filter(item => !item.ok).map(item => `${item.id}: ${item.saw}`),
    []
  );
  assert.equal(readinessLine(result), '- **上线准备**：15/15 项，全部具备');
  // A store page in one language, or a game without an icon slot, is not ready for a store.
  fs.writeFileSync(path.join(dir, 'release.json'), JSON.stringify({ ...RELEASE, description: { zh: '三次涨潮。' } }));
  const half = readiness(dir, { tests, undrawn: [] }).items.find(item => item.id === 'release');
  assert.equal(half.ok, false);
  assert.equal(half.saw, 'release.json has name, summary in both languages, version 1.0.0; an icon');
  fs.writeFileSync(path.join(dir, 'release.json'), JSON.stringify(RELEASE));
  // A game whose tests measure no balance lacks that item alone.
  assert.deepEqual(
    readiness(dir, { tests: { ...tests, balance: undefined } })
      .items.filter(item => !item.ok)
      .map(item => item.id),
    ['balance']
  );
  // What the stage saw counts: a key the strings table lacks, words still Chinese in English, a stand-in shown.
  const seen = readiness(dir, {
    tests,
    shell: { missingText: ['wave'], standIns: ['hero'], hanLeft: ['海湾', '贝壳', '潮水'] }
  });
  assert.deepEqual(
    seen.items.filter(item => !item.ok).map(item => item.id),
    ['languages', 'art']
  );
  assert.match(seen.items[0].saw, /in English the screen still showed 3 words of Chinese/);
  // Once a playtest has seen the game play itself, its feel counts: a game of still pictures and few sounds is not ready.
  const feel = (feedback, sounds, moved) => ({
    seconds: 20,
    counts: { slotActors: 0, images: 6 },
    perMinute: { feedback, sounds },
    moved
  });
  const still = readiness(dir, { tests, shell: { feel: feel(6, 3, 0.001) } });
  assert.equal(still.total, 16);
  const item = still.items.find(entry => entry.id === 'feel');
  assert.equal(item.ok, false);
  assert.match(item.saw, /^6 feedback effects and 3 sounds a minute of self-play; 0\.1% of the stage moved/);
  assert.equal(
    readiness(dir, { tests, shell: { feel: feel(60, 40, 0.05) } }).items.find(entry => entry.id === 'feel').ok,
    true
  );
  // A self-play that ended before its moments of play were taken leaves what moves unmeasured, and unjudged: a card
  // game's end screen had read as a game in which nothing moves.
  const ended = readiness(dir, { tests, shell: { feel: feel(60, 40, null) } }).items.find(entry => entry.id === 'feel');
  assert.equal(ended.ok, true);
  assert.match(ended.saw, /what moves was not measured, as the self-play had ended/);
  // Once a walk has measured it on a slow processor, a low-end phone counts: under 30 frames a second it stutters.
  const phone = fps => ({ held: 'landscape', on: 'beach', fps, slowdown: 4 });
  const slow = readiness(dir, { tests, shell: { phone: phone(18) } });
  assert.equal(slow.total, 16);
  const lowEnd = slow.items.find(entry => entry.id === 'lowEnd');
  assert.equal(lowEnd.ok, false);
  assert.equal(lowEnd.saw, '18 frames a second on beach with the processor 4 times slower');
  assert.match(readinessPrompt([lowEnd]), /30 frames a second or more/);
  assert.equal(
    readiness(dir, { tests, shell: { phone: phone(60) } }).items.find(entry => entry.id === 'lowEnd').ok,
    true
  );
});

test('a whole game is asked once for what it lacks, and the reply counts what it has', async t => {
  const dir = game(t, {});
  const plan = { kind: 'collecting', systems: [{ name: '拾贝' }], milestones: [{ title: '海湾', build: '拾贝' }] };
  const asked = [];
  const run = async prompt => {
    asked.push(prompt);
    if (asked.length === 1) {
      fs.writeFileSync(path.join(dir, 'plan.json'), JSON.stringify(plan));
      fs.writeFileSync(path.join(dir, 'design.md'), DESIGN);
      return { ok: true, text: 'PLANNED', session: 's' };
    }
    if (/^MILESTONE 1 of 1/.test(prompt)) {
      // A game of its systems alone, with a rule test.
      fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
      fs.mkdirSync(path.join(dir, 'tests'), { recursive: true });
      fs.writeFileSync(path.join(dir, 'src', 'main.ts'), 'wingPlay({ setup() {} });\n');
      fs.writeFileSync(
        path.join(dir, 'tests', 'shell.test.ts'),
        "import test from 'node:test';\ntest('a shell', () => {});\n" +
          "test('twelve runs', t => t.diagnostic('balance ' + JSON.stringify({ runs: 12, wins: 0.5 })));\n"
      );
      fs.writeFileSync(
        path.join(dir, 'wing.game.json'),
        JSON.stringify({ title: '海湾', slots: ['hero', 'shell', 'bay', 'tide'].map(id => ({ id, kind: 'sprite2d' })) })
      );
      return { ok: true, text: '可以拾贝', session: 's' };
    }
    if (/^Wing checked the game against what a game ready for players has/.test(prompt)) {
      fs.writeFileSync(path.join(dir, 'src', 'main.ts'), READY_MAIN);
      fs.writeFileSync(
        path.join(dir, 'tables.json'),
        JSON.stringify({ strings: { rows: WORDS }, credits: { rows: [{ role: '策划', name: '阿岚' }] } })
      );
      fs.writeFileSync(path.join(dir, 'release.json'), JSON.stringify(RELEASE));
      const described = JSON.parse(fs.readFileSync(path.join(dir, 'wing.game.json'), 'utf8'));
      described.slots.push(...ICON.slots);
      fs.writeFileSync(path.join(dir, 'wing.game.json'), JSON.stringify(described));
      return { ok: true, text: '补上了设置、存档和双语', session: 's' };
    }
    return { ok: true, text: 'DONE', session: 's' };
  };
  const outcome = await runStudio({
    dir,
    task: 'task',
    kind: 'codex',
    run,
    checkEngine: async () => ({ problems: [], checked: true }),
    playtest: async () => ({ skipped: 'none' }),
    runTests: folder => runGameTests(folder),
    previewId: 'readiness',
    rounds: 0
  });
  assert.equal(outcome.ok, true, outcome.error);
  const readinessAsks = asked.filter(prompt => /^Wing checked the game against/.test(prompt));
  assert.equal(readinessAsks.length, 1);
  for (const label of [
    '中英双语',
    '标题页的设置与制作人员',
    '手机上能玩能暂停',
    '存档与继续',
    '制作人员表',
    '新手引导',
    '上架信息（商店介绍与图标）',
    '上线数据（记下关键时刻）'
  ]) {
    assert.match(readinessAsks[0], new RegExp(`- ${label}: `));
  }
  assert.equal(readinessLine(outcome.readiness), '- **上线准备**：15/15 项，全部具备');
  assert.equal(readinessLine(outcome.readiness, { complete: false }), '- **上线准备**：现在该有的都有了');
});

test('a front given its resume in shorthand and a load naming its type continue a save, and a drawn icon counts', t => {
  const dir = game(t, {
    'src/main.ts': [
      'const resume = (g, w) => Object.assign(state, w.progress.load<State>("auto"));',
      "wing.scenes.register('title', { pause: false, front: { y: 776, resume } });",
      "w.progress.save('auto', state);"
    ].join('\n'),
    'release.json': RELEASE,
    'assets/icon.png': 'png'
  });
  const items = readiness(dir, {}).items;
  assert.equal(items.find(item => item.id === 'saves').ok, true);
  const release = items.find(item => item.id === 'release');
  assert.equal(release.ok, true, release.saw);
  assert.match(release.saw, /; an icon$/);
});

// SPDX-License-Identifier: Apache-2.0
// The creator's lasting habits, read from what they say. A request to read a game's 手感默认值 from its tables had
// been kept as a preference for every game, because 默认 stood inside it.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { bibleNow, MemoryEngine } from '../server/memory-engine.mjs';
test('local action records expire without deleting thumbnails, leaving originals or leaking to agent briefs', t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-sparks-'));
  const prev = process.env.EGRET_WING_HOME;
  process.env.EGRET_WING_HOME = home;
  t.after(() => {
    if (prev === undefined) delete process.env.EGRET_WING_HOME;
    else process.env.EGRET_WING_HOME = prev;
    fs.rmSync(home, { recursive: true, force: true });
  });
  const game = path.join(home, 'original');
  fs.mkdirSync(game);
  const store = new MemoryEngine(home, () => game);
  const packet = {
    version: 1,
    projectId: 'game',
    id: 'test-1',
    scene: 'play',
    stepSeconds: 1 / 60,
    checkpoint: { name: 'private test state' },
    actions: [{}],
    expected: {},
    skip: 0
  };
  const save = replay =>
    store.captureSpark({ projectId: 'game', replay, text: 'keep', snapshotDataUrl: 'image', revision: 7 }, true);
  for (const invalid of [
    { projectId: 'other' },
    { stepSeconds: 0 },
    { skip: 1 },
    { actions: [null] },
    { actions: [{ n: 'x'.repeat(4097) }] },
    { checkpoint: JSON.parse('{"__proto__":{}}') },
    { expected: { n: 'x'.repeat(160000) } }
  ])
    save({ ...packet, ...invalid });
  assert.equal(
    store.stageSparks('game').some(s => s.replay),
    false
  );
  const first = save(packet);
  for (let i = 0; i < 4; i++) save(packet);
  const current = store.stageSparks('game');
  assert.equal(current.filter(s => s.replay).length, 4);
  assert.equal(current[0].revision, 7);
  assert.equal(current.find(s => s.id === first.id).snapshotDataUrl, 'image');
  assert.equal(current.find(s => s.id === first.id).replay, undefined);
  assert.equal(
    store.getSparks('game').some(s => s.replay),
    false
  );
  assert.doesNotMatch(store.buildAgentMemoryBrief('game'), /private test state/);
  assert.deepEqual(fs.readdirSync(game), []);
  assert.equal(store.getSparks(null).length, 0);
  assert.doesNotMatch(store.buildAgentMemoryBrief(null), /\bkeep\b/);
  store.clearReplays('game');
  assert.equal(
    store.stageSparks('game').some(s => s.replay),
    false
  );
  assert.equal(store.stageSparks('game').length, current.length);
});
test('a locked tuning control keeps its original domain even when the rewrite drops the parameter', t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-pin-'));
  const prev = process.env.EGRET_WING_HOME;
  process.env.EGRET_WING_HOME = home;
  t.after(() => {
    if (prev === undefined) delete process.env.EGRET_WING_HOME;
    else process.env.EGRET_WING_HOME = prev;
    fs.rmSync(home, { recursive: true, force: true });
  });
  const store = new MemoryEngine(home, () => home);
  const size = { key: 'size', value: 5, min: 0, max: 10, step: 1 };
  fs.writeFileSync(path.join(home, 'tuning.json'), JSON.stringify({ parameters: [size] }));
  store.setPin('game', { key: 'size', value: 8 });
  fs.unlinkSync(path.join(home, 'tuning.json'));
  for (const parameters of [[], [{ key: 'size', value: 0, min: 0, max: 2 }]]) {
    const result = store.enforcePinsOnTuning('game', { parameters });
    assert.deepEqual(result.protectedKeys, ['size']);
    assert.deepEqual(result.tuningDoc.parameters, [{ ...size, value: 8 }]);
  }
});

test('a habit is a clause that begins as one, not a word inside a request', t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-habits-'));
  const previousHome = process.env.EGRET_WING_HOME;
  process.env.EGRET_WING_HOME = home;
  t.after(() => {
    if (previousHome === undefined) delete process.env.EGRET_WING_HOME;
    else process.env.EGRET_WING_HOME = previousHome;
    fs.rmSync(home, { recursive: true, force: true });
  });
  const memory = new MemoryEngine(home, id => path.join(home, id));
  assert.deepEqual(memory.getTasteProfile().traits, []);
  assert.doesNotMatch(memory.buildAgentMemoryBrief(null), /偏爱深色|高对比暖光/);
  const defaults = [
    {
      id: 'taste-direct-play',
      category: '开场节奏',
      rule: '首屏直入可操作画面，避免冗长新手弹窗打断心流',
      source: '初始创作者画像',
      confidence: 0.92,
      createdAt: '2026-12-03T06:00:00.000Z'
    },
    {
      id: 'taste-contrast-art',
      category: '视觉审美',
      rule: '偏爱深色氛围远景 + 高对比暖光主角与清晰预兆信号（三层明度构图）',
      source: '初始创作者画像',
      confidence: 0.88,
      createdAt: '2026-12-03T06:00:00.000Z'
    }
  ];
  const kept = { ...defaults[1], rule: '喜欢明亮的白纸雕塑' };
  fs.writeFileSync(memory.tasteFile, JSON.stringify({ traits: [defaults[0], kept], rejectedPatterns: [] }));
  const reloaded = new MemoryEngine(home);
  assert.deepEqual(reloaded.getTasteProfile().traits, [kept]);
  assert.match(reloaded.buildAgentMemoryBrief(null), /喜欢明亮/);
  assert.equal(JSON.parse(fs.readFileSync(memory.tasteFile, 'utf8')).traits.length, 2);
  assert.deepEqual(memory.learnFromUserPrompt('仅这款游戏，我喜欢日光下的白纸风格'), []);

  assert.deepEqual(memory.learnFromUserPrompt('以后所有游戏都不要开场弹窗'), ['所有游戏都不要开场弹窗']);
  assert.deepEqual(memory.learnFromUserPrompt('默认用竖屏，按钮大一点'), ['用竖屏，按钮大一点']);
  assert.deepEqual(memory.learnFromUserPrompt('我喜欢暖色的画面和慢节奏'), ['暖色的画面和慢节奏']);
  assert.deepEqual(memory.learnFromUserPrompt('记住：结算画面先给星星'), ['结算画面先给星星']);
  assert.deepEqual(
    memory.learnFromUserPrompt('把这款游戏整理好：src/data.ts 不再手抄数据表和手感默认值，改为用 wing.table 读取'),
    []
  );
  assert.deepEqual(memory.learnFromUserPrompt('别让战斗默认太难，给新手留余地'), []);
});

// Wing 1.6 wrote how far a game was built into its living bible, and every later change was told of it as it stood then.
test('an agent is not told of the steps an old bible says are still to come', t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-bible-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const game = path.join(home, 'bay');
  fs.mkdirSync(path.join(game, '.wing'), { recursive: true });
  const memory = new MemoryEngine(home, () => game);
  memory.saveBible(
    'bay',
    [
      '# 《拾贝》作品活体设定集',
      '',
      '- **系统**：拾贝、潮汐',
      '- **搭建步骤**：①拾贝壳 ✅  ②图鉴 ⏭',
      '- **没有完成的步骤**：夜滩',
      '- **下一步**：「图鉴」。在副导演台点「搭建这一步」',
      '- **生成引擎**：本机 Codex'
    ].join('\n')
  );
  const brief = memory.buildAgentMemoryBrief('bay');
  assert.match(brief, /- \*\*系统\*\*：拾贝、潮汐\n- \*\*生成引擎\*\*：本机 Codex/);
  assert.doesNotMatch(brief, /搭建步骤|没有完成的步骤|下一步/);
  // The bible itself is the creator's and stays as it is.
  assert.match(memory.getBible('bay'), /搭建步骤/);
});

test('the living bible follows the name and the plan of its game, and what the creator wrote in it stays', () => {
  const now = { title: '月光海湾', facts: ['- **规模**：两片海湾', '- **系统**：拾贝、灯塔'] };
  const bible = (title, ...facts) =>
    `# 《${title}》作品活体设定集\n\n- **原始灵感**：拾贝\n${facts.join('\n')}\n\n主角叫阿海，见《海湾拾贝》。\n`;
  assert.equal(
    bibleNow(bible('海湾拾贝', '- **规模**：一片海湾', '- **系统**：拾贝'), now),
    bible('月光海湾', ...now.facts)
  );
  // One the creator wrote from its first line on says what they want it to.
  const own = '# 海边的故事\n\n主角叫阿海。\n';
  assert.equal(bibleNow(own, now), own);
});

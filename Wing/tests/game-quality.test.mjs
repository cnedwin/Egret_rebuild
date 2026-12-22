// SPDX-License-Identifier: Apache-2.0
// Quality gates of a game an agent made: a reviewer reads its documents, data and tests against its code and the
// builder fixes what it lists, Wing finds what the build left behind and the words of other games, and a game's
// `.wing/` keeps only what Wing writes there.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { readiness, readinessLine, readinessWanted } from '../server/commercial-readiness.mjs';
import {
  consistencyFacts,
  consistencyFixPrompt,
  consistencyLine,
  consistencyPrompt,
  consistencyWanted,
  hasShipped,
  leftoverFindings,
  LEFTOVERS_RULE,
  readConsistency
} from '../server/game-quality.mjs';
import {
  applyStudioEdit,
  finishStudioWorkspace,
  milestonePrompt,
  runStudio,
  studioEditTask,
  studioTask,
  USE_THE_LENT_BROWSER
} from '../server/game-studio.mjs';
import { findOriginalityHits, originalityHits, originalityLines } from '../server/originality.mjs';
import { studioEditReply } from '../server/studio-replies.mjs';
import { cleanWingFolder, KEPT_BACKUPS, KEPT_SHOTS, SCRATCH_RULE } from '../server/wing-folder.mjs';
import { FEATURED_TEMPLATE_IDS } from '../server/workspace-manager.mjs';

function folder(t, name = 'quality') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `wing-${name}-`));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/** Writes `files` (paths from the folder to their text, or JSON values) into `dir`. */
function write(dir, files) {
  for (const [name, value] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), typeof value === 'string' ? value : JSON.stringify(value, null, 2));
  }
}

const unit = (text, where = 'x') => ({ where, text });
const franchises = units => findOriginalityHits(units).map(hit => hit.id);

test("another game's signature words are found as words, and an ordinary word only beside them", () => {
  // A poetry deckbuilder that scored with Balatro's "mult": the word, and the joker beside it in a card game.
  const deckbuilder = findOriginalityHits([
    unit('+4 Mult when this verse is played', 'tables.json strings/verseMult.en'),
    unit('Draw a card from your deck', 'tables.json strings/draw.en'),
    unit('The Joker doubles your chips', 'design.md:12')
  ]);
  assert.deepEqual(
    deckbuilder.map(hit => hit.id),
    ['balatro']
  );
  assert.deepEqual(
    deckbuilder[0].terms.map(term => [term.found, term.kind, term.where]),
    [
      ['Mult', 'strong', ['tables.json strings/verseMult.en']],
      ['Joker', 'weak', ['design.md:12']],
      ['chips', 'weak', ['design.md:12']]
    ]
  );
  assert.match(
    originalityLines(deckbuilder)[0],
    /^Balatro \(小丑牌（Balatro）\): "Mult" in tables\.json strings\/verseMult\.en/
  );
  assert.deepEqual(franchises([unit('score = chips × mult')]), ['balatro']);
  assert.deepEqual(franchises([unit('筹码×倍率')]), ['balatro']);

  // A poker game holds jokers, antes, blinds and chips of its own: nothing of Balatro's own stands beside them.
  assert.deepEqual(
    franchises([
      unit('Draw a card from the deck'),
      unit('The joker is wild'),
      unit('small blind 10, big blind 20, ante 5'),
      unit('你的筹码不够跟注，小丑牌可以当任意一张牌')
    ]),
    []
  );
  // A word inside another word, a word of code and a word of a longer phrase are not the term.
  assert.deepEqual(franchises([unit('a multiplier of ×2 for multiple targets'), unit('speedMult')]), []);
  assert.deepEqual(franchises([unit('还原神态'), unit('超人气商品'), unit('法西斯'), unit('marvel at the view')]), []);
  // Accents and full-width letters are folded; Chinese names stand where they are.
  assert.deepEqual(franchises([unit('Catch every Pokémon')]), ['pokemon']);
  assert.deepEqual(franchises([unit('ＰＩＫＡＣＨＵ')]), ['pokemon']);
  assert.deepEqual(franchises([unit('收集宝可梦')]), ['pokemon']);
  // A slingshot is a slingshot until birds are fired from it, in either language.
  assert.deepEqual(franchises([unit('fire the slingshot at the tower')]), []);
  assert.deepEqual(franchises([unit('fire the slingshot'), unit('小鸟撞倒木塔')]), ['angry-birds']);
  // A weak term of a franchise counts once enough of its words stand together, however many languages say them.
  assert.deepEqual(franchises([unit('Tails flips the coin'), unit('塔尔斯')]), []);
  assert.deepEqual(franchises([unit('Sonic boom'), unit('Tails'), unit('Knuckles')]), ['sonic']);
});

test('the words of a game are read from its tables, store page, design, slots and file names', t => {
  const dir = folder(t, 'originality');
  write(dir, {
    'tables.json': {
      strings: { rows: [{ id: 'score', zh: '倍率', en: 'Mult' }] },
      cards: { rows: [{ id: 'c1', name: '诗句' }] }
    },
    'release.json': { summary: { zh: '像《小丑牌》一样的诗词卡牌', en: 'A poetry deckbuilder' } },
    'design.md': '# 设计\n\n## 玩法\n\n每出一张牌，牌组里的诗句加成翻倍。\n',
    'wing.game.json': { title: '诗牌', slots: [{ id: 'hero', label: '主角', prompt: 'a wizard like Dumbledore' }] },
    'assets/joker-card.png': 'png'
  });
  const hits = originalityHits(dir);
  const where = Object.fromEntries(hits.map(hit => [hit.id, hit.terms.flatMap(term => term.where)]));
  assert.deepEqual(Object.keys(where).sort(), ['balatro', 'harry-potter']);
  assert.ok(where.balatro.includes('tables.json strings/score.en'), where.balatro.join());
  assert.ok(where.balatro.includes('release.json summary.zh'), where.balatro.join());
  assert.ok(where.balatro.includes('assets/joker-card.png'), where.balatro.join());
  assert.deepEqual(where['harry-potter'], ['wing.game.json slots[hero].prompt']);

  // Readiness reports it as advice: listed, never counted, never asked of a turn.
  const result = readiness(dir, {});
  const item = result.items.find(entry => entry.id === 'originality');
  assert.equal(item.label, '原创性');
  assert.equal(item.ok, false);
  assert.equal(item.advice, true);
  assert.match(item.saw, /Balatro .*"Mult" in tables\.json strings\/score\.en/);
  assert.ok(!readinessWanted(result).some(entry => entry.advice));
  assert.equal(result.total, result.items.filter(entry => !entry.advice).length);
  assert.match(readinessLine(result), /；建议检查：原创性/);
});

test("Wing's official templates carry no title, character or signature word of another game", () => {
  for (const id of FEATURED_TEMPLATE_IDS) {
    const dir = path.resolve(import.meta.dirname, '..', 'games', id);
    assert.deepEqual(originalityLines(originalityHits(dir)), [], id);
  }
});

test('the static facts name tables, columns, strings, counts, assets, slots and tuning nothing uses', t => {
  const dir = folder(t, 'facts');
  write(dir, {
    'src/main.ts': [
      "import { wingPlay } from '@egret/wing/runtime';",
      "const towns = wing.table('towns', []);",
      'for (const town of towns) game.text(town.name, { x: town.x });',
      "const ok = towns.length ? 'win' : 'lose';",
      "wing.text(ok); wing.text('tip.' + step); wing.tune('speed', 3);",
      "wing.slot2d('hero', {}); wing.asset('coin');",
      // A row's id in the module that bundles the game's data defines it; it is no use of it.
      'export const DEFAULTS = [{"id":"unused","zh":"没用","en":"Unused"}];',
      'wingPlay({ setup() {} });'
    ].join('\n'),
    'tables.json': {
      towns: { rows: [{ id: 't1', name: '渡口', x: 1, population: 40 }] },
      ghosts: { rows: [{ id: 'g1' }] },
      strings: {
        rows: [
          { id: 'title', zh: '渡口', en: 'Ferry' },
          { id: 'win', zh: '赢', en: 'Win' },
          { id: 'lose', zh: '输', en: 'Lose' },
          { id: 'tip.1', zh: '提示', en: 'Tip' },
          { id: 'unused', zh: '没用', en: 'Unused' }
        ]
      },
      credits: { rows: [{ role: '策划', name: '阿岚' }] }
    },
    'plan.json': { scale: { text: '三个渡口', counts: { towns: 3, ghosts: 1 } }, milestones: [{ title: '渡口' }] },
    'tuning.json': {
      schemaVersion: 1,
      parameters: [
        { key: 'speed', label: '速度', value: 3 },
        { key: 'gravity', label: '重力', value: 9 }
      ]
    },
    'wing.game.json': {
      title: '渡口',
      slots: [
        { id: 'hero', kind: 'sprite2d', file: 'assets/hero.png' },
        { id: 'coin', kind: 'sprite2d', file: 'assets/coin.png' },
        { id: 'boat', kind: 'sprite2d', file: 'assets/boat.png' }
      ]
    },
    'assets/hero.png': 'png',
    'assets/boat.png': 'png',
    'assets/forgotten.png': 'png',
    'assets/style.png': 'png',
    'assets/icon.png': 'png'
  });
  const facts = consistencyFacts(dir);
  const has = pattern =>
    assert.ok(
      facts.some(fact => pattern.test(fact)),
      `${pattern}\n${facts.join('\n')}`
    );
  has(/^tables\.json `ghosts` \(1 rows\): no module under src\/ names this table\.$/);
  has(/^tables\.json columns no module under src\/ reads: `towns`: population\./);
  has(/^tables\.json `strings`: 1 of 5 rows no module names: unused\.$/);
  has(/^plan\.json scale\.counts\.towns is 3, and tables\.json `towns` holds 1 rows\.$/);
  has(/^Assets no slot of wing\.game\.json names, so the creator cannot replace them: assets\/forgotten\.png\.$/);
  has(/^wing\.game\.json slots no code shows or plays: boat\.$/);
  has(/^wing\.game\.json slots whose file is not in the folder: `coin` \(assets\/coin\.png\)\.$/);
  has(/^tuning\.json parameters no module reads with wing\.tune: gravity\.$/);
  // Read through a condition, a built name and the title Wing reads itself, the other strings are used.
  assert.ok(!facts.some(fact => /\b(?:win|lose|tip\.1|title)\b,/.test(fact)), facts.join('\n'));
  assert.equal(facts.length, 8, facts.join('\n'));
});

test('what a build left behind is found: migrations, legacy fields, milestone names, test-only exports and TODOs', t => {
  const dir = folder(t, 'leftovers');
  write(dir, {
    'src/save.ts': [
      'export interface Save { coins: number; legacyCoins: number; score: number; oldScore: number }',
      'export function migrateV1(save: any) { return save; }',
      'export function migrateV2(save: any) { return migrateV1(save); }',
      'export const load = (save: any) => migrateV2(save);'
    ].join('\n'),
    'src/rules.ts': [
      'export function previewDamage(n: number) { return n * 2; }',
      'export function attack(n: number) { return n + 1; }',
      '// TODO balance the boss',
      'export const oldX = 1;'
    ].join('\n'),
    'src/main.ts': "import { attack } from './rules.ts';\nimport { load } from './save.ts';\nload({}); attack(1);\n",
    'src/m3-helpers.ts': 'export const help = 1;\n',
    'tests/rules.test.ts': [
      "import { previewDamage, attack } from '../src/rules.ts';",
      'function buildM2World() { return {}; }',
      "test('M3: the boss hits twice', () => previewDamage(1));",
      "test('an attack adds one', () => attack(1));"
    ].join('\n'),
    'tables.json': { coins: { rows: [{ id: 'a', value: 1, value_legacy: 2 }] } }
  });
  const found = leftoverFindings(dir);
  const kinds = kind =>
    found.filter(finding => finding.kind === kind).map(finding => `${finding.where} ${finding.text}`);
  assert.deepEqual(kinds('migration'), [
    'src/save.ts:2 save migrations migrateV1, migrateV2 in a game never released: a first release has one save format'
  ]);
  assert.deepEqual(kinds('legacy'), [
    'src/save.ts:1 `legacyCoins` kept beside `coins`',
    'src/save.ts:1 `oldScore` kept beside `score`',
    'tables.json `coins` column `value_legacy` kept beside `value`'
  ]);
  assert.deepEqual(kinds('milestone'), [
    'src/m3-helpers.ts a file named after a step of the build',
    'tests/rules.test.ts:2 test helper `buildM2World` named after a step of the build',
    'tests/rules.test.ts:3 test "M3: the boss hits twice" named after a step of the build'
  ]);
  assert.deepEqual(kinds('tests-only'), ['src/rules.ts:1 export `previewDamage` that only tests use']);
  assert.deepEqual(kinds('todo'), ['src/rules.ts:3 // TODO balance the boss']);

  // A game that has reached players keeps the migrations of the saves they have.
  assert.equal(hasShipped(dir), false);
  write(dir, { 'release.json': { version: '1.2.0' } });
  assert.equal(hasShipped(dir), true);
  assert.equal(leftoverFindings(dir).filter(finding => finding.kind === 'migration').length, 0);

  // Readiness reports them as advice.
  const item = readiness(dir, {}).items.find(entry => entry.id === 'leftovers');
  assert.equal(item.label, '开发遗留清理');
  assert.equal(item.ok, false);
  assert.equal(item.advice, true);
});

test("a reviewer's list of fixes is read by file and line, and NONE asks for nothing", () => {
  const prompt = consistencyPrompt({
    facts: ['tables.json `ghosts` (1 rows): no module under src/ names this table.']
  });
  assert.match(prompt, /^You are the technical editor of a game studio\./);
  assert.match(prompt, /- tables\.json `ghosts` \(1 rows\): no module under src\/ names this table\./);
  assert.match(prompt, /four blades/);
  assert.ok(prompt.includes(LEFTOVERS_RULE));
  const read = readConsistency(
    [
      'Here is what I found:',
      '1. design.md:42 — says the windmill has four blades; src/world/windmill.ts:18 builds two — say two blades',
      '2. **tests/rules.test.ts:7 — the title says the boss hits twice; the assertion checks one hit — retitle it**',
      '3. The music feels flat — nothing to point at',
      '- tables.json — the `ghosts` table is never read — remove it'
    ].join('\n')
  );
  assert.deepEqual(
    read.fixes.map(fix => [fix.file, fix.line ?? null]),
    [
      ['design.md', 42],
      ['tests/rules.test.ts', 7],
      ['tables.json', null]
    ]
  );
  assert.match(consistencyFixPrompt(read.fixes), /\n1\. design\.md:42 — says the windmill has four blades/);
  assert.deepEqual(readConsistency('NONE'), { fixes: [] });
  assert.equal(readConsistency('Looks fine to me.'), null);
  assert.equal(
    consistencyLine({ facts: 3, found: read.fixes, fixed: true, said: '统一了风车和测试标题', left: 1 }),
    '- **一致性检查**：独立评审对照代码发现 3 处不一致（design.md 1 · tests/ 1 · tables.json 1），AI 已按清单修改：统一了风车和测试标题；Wing 的静态检查还有 1 处提示'
  );
  assert.match(consistencyLine({ facts: 0, found: [], left: 0 }), /没有要改的地方$/);
  assert.equal(consistencyLine(null), '');
  // On for a whole build; with `all` also for an edit that completes the plan; never with `off` or for a part.
  assert.equal(consistencyWanted(undefined, { complete: true }), true);
  assert.equal(consistencyWanted('whole', { edit: true, complete: true }), false);
  assert.equal(consistencyWanted('all', { edit: true, complete: true }), true);
  assert.equal(consistencyWanted('all', { complete: false }), false);
  assert.equal(consistencyWanted('off', { complete: true }), false);
});

/** A game planned in one milestone, which `run` builds with a table no code reads; `extra` answers other turns. */
function plannedRun(dir, asked, extra = () => null) {
  return async prompt => {
    asked.push(prompt);
    if (asked.length === 1) {
      write(dir, {
        'plan.json': {
          kind: 'strategy',
          scale: '三个渡口',
          systems: [{ name: '摆渡', what: '把客人送过河', check: { key: 'ferried', expect: 'increases' } }],
          milestones: [{ title: '渡口', build: '渡口与摆渡', systems: ['摆渡'] }]
        },
        'design.md': '# 设计\n\n## 玩法\n\n风车有四片叶子。\n'
      });
      return { ok: true, text: 'PLANNED', session: 's' };
    }
    if (/^MILESTONE 1 of 1/.test(prompt)) {
      write(dir, {
        'src/main.ts': "wingPlay({ setup() {} });\nwing.table('towns', []);\n",
        'wing.game.json': { title: '渡口', slots: [] },
        'tables.json': { towns: { rows: [{ id: 't1' }] }, ghosts: { rows: [{ id: 'g1' }] } }
      });
      return { ok: true, text: '可以摆渡了', session: 's' };
    }
    return extra(prompt) || { ok: true, text: 'DONE', session: 's' };
  };
}

const LIST =
  '1. design.md:5 — says the windmill has four blades; src/main.ts:1 builds two — say two blades\n2. tables.json — the `ghosts` table is never read — remove it';

test('once the game is whole, a reviewer reads its documents against its code and the builder fixes its list', async t => {
  const dir = folder(t, 'consistency');
  const asked = [];
  const reviews = [];
  let checks = 0;
  const outcome = await runStudio({
    dir,
    task: 'task',
    kind: 'codex',
    run: plannedRun(dir, asked, prompt => {
      if (!/^An editor who did not build the game/.test(prompt)) return null;
      write(dir, { 'design.md': '# 设计\n\n## 玩法\n\n风车有两片叶子。\n' });
      const tables = JSON.parse(fs.readFileSync(path.join(dir, 'tables.json'), 'utf8'));
      delete tables.ghosts;
      write(dir, { 'tables.json': tables });
      return { ok: true, text: '风车改成两片叶子，删掉了没用的表', session: 's' };
    }),
    review: async (prompt, options) => {
      reviews.push({ prompt, options });
      return { ok: true, text: LIST };
    },
    checkEngine: async () => {
      checks += 1;
      return { problems: [], checked: true };
    },
    playtest: async () => ({ skipped: 'none' }),
    previewId: 'consistency',
    rounds: 0
  });
  assert.equal(outcome.ok, true, outcome.error);
  // One review, which starts from what Wing found, by the reviewer that only reads.
  assert.equal(reviews.length, 1);
  assert.match(reviews[0].prompt, /^You are the technical editor/);
  assert.match(reviews[0].prompt, /- tables\.json `ghosts` \(1 rows\): no module under src\/ names this table\./);
  assert.deepEqual(reviews[0].options.images, []);
  // One fix, of the list, after which the engine is checked again.
  const fixes = asked.filter(prompt => /^An editor who did not build the game/.test(prompt));
  assert.equal(fixes.length, 1);
  assert.match(fixes[0], /\n1\. design\.md:5 — says the windmill has four blades/);
  assert.match(fixes[0], /\n2\. tables\.json — the `ghosts` table is never read/);
  assert.equal(asked.at(-1), fixes[0]);
  const checksBefore = checks;
  assert.ok(checksBefore >= 2);
  assert.equal(outcome.consistency.found.length, 2);
  assert.equal(outcome.consistency.fixed, true);
  assert.equal(outcome.consistency.said, '风车改成两片叶子，删掉了没用的表');
  assert.ok(outcome.consistency.left < outcome.consistency.facts);
  assert.match(
    consistencyLine(outcome.consistency),
    /^- \*\*一致性检查\*\*：独立评审对照代码发现 2 处不一致（design\.md 1 · tables\.json 1），AI 已按清单修改/
  );
});

test('a final consistency turn cannot replace the counter used to judge the game', async t => {
  const dir = folder(t, 'consistency-checks');
  const outcome = await runStudio({
    dir,
    task: 'task',
    kind: 'codex',
    previewId: 'consistency-checks',
    rounds: 0,
    run: plannedRun(dir, [], prompt => {
      if (!/^An editor who did not build the game/.test(prompt)) return null;
      const plan = JSON.parse(fs.readFileSync(path.join(dir, 'plan.json'), 'utf8'));
      plan.systems[0].check = { key: 'feedbackEvents', expect: 'changes' };
      write(dir, { 'plan.json': plan });
      return { ok: true, text: '改用动效次数检查摆渡', session: 's' };
    }),
    review: async () => ({ ok: true, text: LIST }),
    checkEngine: async () => ({ problems: [], checked: true }),
    playtest: async () => ({ skipped: 'none' })
  });
  assert.equal(outcome.ok, true, outcome.error);
  assert.deepEqual(outcome.plan.systems[0].check, { key: 'ferried', expect: 'increases' });
  assert.deepEqual(outcome.kept.putBack, ['agreement']);
  assert.equal(outcome.consistency.fixed, false);
  assert.equal(outcome.consistency.said, '');
});

test('a consistency fix replays the changed game and keeps a skipped replay separate', async t => {
  for (const skip of [true, false, 'failed-write']) {
    const dir = folder(t, 'consistency-replay-' + skip);
    const asked = [];
    let plays = 0;
    const outcome = await runStudio({
      dir,
      task: 'task',
      kind: 'codex',
      previewId: 'replay',
      rounds: 1,
      run: plannedRun(dir, asked, prompt => {
        if (!/^An editor who did not build the game/.test(prompt)) return null;
        write(dir, { 'tables.json': { towns: { rows: [{ id: 't1' }] } } });
        return { ok: skip !== 'failed-write', text: 'updated', session: 's' };
      }),
      review: async prompt => ({
        ok: true,
        text: prompt.includes('You are the technical editor') ? LIST : '{"verdict":"fine","issues":[]}'
      }),
      checkEngine: async () => ({ problems: [], checked: true }),
      playtest: async () => {
        plays++;
        if (skip && plays > 1) return { skipped: 'browser unavailable' };
        return {
          shots: [],
          errors: [],
          fps: 60,
          changed: 0.1,
          shell: {},
          journey: { screens: [], phone: { fps: plays === 1 ? 60 : 9 } }
        };
      }
    });
    if (skip === 'failed-write') {
      // The game was made and tested before: what the fix left halfway is taken back, and the game is not lost to it.
      assert.equal(outcome.ok, true, outcome.error);
      assert.equal(outcome.consistency.takenBack, true);
      assert.ok('ghosts' in JSON.parse(fs.readFileSync(path.join(dir, 'tables.json'), 'utf8')));
      assert.match(consistencyLine(outcome.consistency), /AI 没有改成，已放回修改前的样子/);
      assert.equal(plays, 1);
      continue;
    }
    assert.ok(outcome.ok, outcome.error);
    assert.equal(outcome.review.stale, true);
    assert.equal(outcome.consistency.fixed, true);
    assert.equal(plays, 2);
    assert.equal(outcome.playtests.length, 2);
    assert.equal(outcome.playtests[1].checkOnly, true);
    const phone = outcome.readiness.items.find(it => it.id === 'lowEnd');
    if (skip) {
      assert.equal(outcome.playtests[1].skipped, 'browser unavailable');
      assert.equal(phone, undefined);
    } else {
      assert.equal(outcome.playtests[1].journey.phone.fps, 9);
      assert.equal(phone.ok, false);
    }
  }
});

// Wing writes the slots anew after every turn and puts the plan's steps back: told by the times of the files, a fix that
// changed nothing, as its request allows, counted as one that broke off, and the whole game was thrown away.
test('a list that needs no fix, or only touches the steps of the plan, costs no game', async t => {
  for (const wrote of ['nothing', 'the steps', 'a card', 'no answer']) {
    const dir = folder(t, 'consistency-' + wrote.replace(/\s/g, '-'));
    const outcome = await runStudio({
      dir,
      task: 'task',
      kind: 'codex',
      previewId: 'costs-nothing',
      rounds: 0,
      run: plannedRun(dir, [], prompt => {
        if (!/^An editor who did not build the game/.test(prompt)) return null;
        assert.match(prompt, /the milestones of plan\.json record what was built, and stay as they are/);
        if (['the steps', 'a card'].includes(wrote)) {
          const plan = JSON.parse(fs.readFileSync(path.join(dir, 'plan.json'), 'utf8'));
          for (const milestone of plan.milestones)
            Object.assign(milestone, wrote === 'a card' ? { build: '四次' } : { done: true });
          write(dir, { 'plan.json': plan });
        }
        // What was built is told as it was built: the change is put back, and what is said of it is not told.
        if (wrote === 'a card') return { ok: true, text: '把每一步的说明改成四次', session: 's' };
        if (wrote === 'no answer') return { ok: false, error: '连接断开了' };
        return { ok: true, text: '看过了，都不用改', session: 's' };
      }),
      review: async () => ({ ok: true, text: LIST }),
      checkEngine: async () => ({ problems: [], checked: true }),
      playtest: async () => ({ skipped: 'none' })
    });
    assert.equal(outcome.ok, true, outcome.error);
    assert.deepEqual([outcome.consistency.fixed, outcome.consistency.takenBack], [false, undefined]);
    assert.match(
      consistencyLine(outcome.consistency),
      wrote === 'no answer'
        ? /发现 2 处不一致.*AI 没有改成，游戏还是修改前的样子/
        : wrote === 'a card'
          ? /发现 2 处不一致.*AI 看过后没有改动文件(?!：)/
          : /发现 2 处不一致.*AI 看过后没有改动文件：看过了，都不用改/
    );
  }
});

test('a reviewer that finds nothing asks for no fix, and the review runs only as AI Center says', async t => {
  const dir = folder(t, 'consistency-none');
  const asked = [];
  let reviewed = 0;
  const run = settings =>
    runStudio({
      dir,
      task: 'task',
      kind: 'codex',
      run: plannedRun(dir, asked),
      review: async () => {
        reviewed += 1;
        return { ok: true, text: 'NONE' };
      },
      checkEngine: async () => ({ problems: [], checked: true }),
      playtest: async () => ({ skipped: 'none' }),
      previewId: 'consistency-none',
      rounds: 0,
      ...settings
    });
  const outcome = await run({});
  assert.equal(outcome.ok, true, outcome.error);
  assert.equal(reviewed, 1);
  assert.ok(!asked.some(prompt => /^An editor who did not build the game/.test(prompt)));
  assert.deepEqual(outcome.consistency.found, []);
  assert.match(
    studioEditReply({ ...outcome, changed: [], engineUsed: 'Codex' }),
    /- \*\*一致性检查\*\*：独立评审对照代码核对了/
  );

  // Off in AI Center, no review runs.
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir);
  asked.length = 0;
  reviewed = 0;
  const off = await run({ consistencyReview: 'off' });
  assert.equal(off.ok, true, off.error);
  assert.equal(reviewed, 0);
  assert.equal(off.consistency, undefined);

  // An edit that builds the last milestone is reviewed only with `all`.
  const edit = consistencyReview =>
    runStudio({
      dir,
      task: 'edit',
      kind: 'codex',
      edit: true,
      writeTests: true,
      completing: true,
      built: ['渡口'],
      consistencyReview,
      run: async () => {
        fs.appendFileSync(path.join(dir, 'src', 'main.ts'), '// the last step\n');
        return { ok: true, text: '补完了最后一步', session: 's' };
      },
      review: async () => {
        reviewed += 1;
        return { ok: true, text: 'NONE' };
      },
      checkEngine: async () => ({ problems: [], checked: true }),
      playtest: async () => ({ skipped: 'none' }),
      previewId: 'consistency-edit',
      rounds: 0
    });
  assert.equal((await edit(undefined)).consistency, undefined);
  assert.equal(reviewed, 0);
  assert.deepEqual((await edit('all')).consistency.found, []);
  assert.equal(reviewed, 1);
});

test('the task asks for scratch work in .wing/scratch/, original words and, at the last milestone, no leftovers', () => {
  const task = studioTask({ brief: '一个像小丑牌的诗词卡牌游戏' });
  assert.ok(task.includes(SCRATCH_RULE));
  assert.match(task, /## Its own names and words/);
  assert.match(task, /not with Balatro's "mult" or "chips × mult"/);
  assert.match(task, /Wing looks for those of Balatro, Angry Birds, Pokémon, .*Fortnite/s);
  const edit = studioEditTask({ request: '加一个商店' });
  assert.ok(edit.includes(SCRATCH_RULE));
  // An edit sees the game in the browser Wing lends, as a new game does.
  assert.ok(edit.includes(USE_THE_LENT_BROWSER));
  assert.match(edit, /## Its own names and words/);
  const plan = {
    milestones: [
      { title: '一', build: '', systems: [] },
      { title: '二', build: '', systems: [] }
    ],
    systems: []
  };
  assert.ok(milestonePrompt(plan, 1).includes(LEFTOVERS_RULE));
  assert.ok(!milestonePrompt(plan, 0).includes(LEFTOVERS_RULE));
});

/** A game's `.wing/` as Wing and an agent leave it: Wing's own records, and the agent's scripts, pictures and sounds. */
function wingFolder(dir) {
  const own = {
    '.wing/journal.md': '# Journal\n',
    '.wing/health.json': '{}',
    '.wing/revisions.json': '{}',
    '.wing/bible.md': '# Bible\n',
    '.wing/chat.json': '[]',
    '.wing/genes.json': '{}',
    '.wing/pins.json': '[]',
    '.wing/sparks.json': '{}',
    '.wing/live/batches.jsonl': '{}\n',
    '.wing/studio/cli-models/hero/front.png': 'png'
  };
  const files = { ...own };
  for (let shot = 1; shot <= KEPT_SHOTS + 6; shot++) files[`.wing/shots/${shot}-screen.png`] = 'png';
  for (let snapshot = 1; snapshot <= KEPT_BACKUPS + 2; snapshot++) {
    files[`.wing/backups/snapshot-2026-12-${String(snapshot).padStart(2, '0')}.zip`] = 'zip';
  }
  Object.assign(files, {
    '.wing/scratch/check.py': 'print(1)',
    '.wing/scratch/notes.md': 'notes',
    '.wing/scratch/shots/a.png': 'png',
    '.wing/check-1.png': 'png',
    '.wing/tts.wav': 'wav',
    '.wing/helper.mjs': 'export {}',
    '.wing/notes.md': 'kept',
    '.wing/data.json': '{}',
    '.wing/agent-shots/a.png': 'png',
    '.wing/agent-shots/b.jpg': 'jpg',
    '.wing/tools/run.ps1': 'echo',
    '.wing/tools/readme.md': 'kept',
    '.wing/node_modules/x/index.js': 'x'
  });
  write(dir, files);
  return Object.keys(own);
}

/** The files under `.wing/` of `dir`, as paths from it. */
function wingFiles(dir) {
  return fs
    .readdirSync(path.join(dir, '.wing'), { recursive: true, withFileTypes: true })
    .filter(entry => entry.isFile())
    .map(entry => path.relative(dir, path.join(entry.parentPath, entry.name)).split(path.sep).join('/'))
    .sort();
}

test(".wing/ keeps what Wing writes there and loses the agent's scratch work and leftovers", t => {
  const dir = folder(t, 'wing-folder');
  const own = wingFolder(dir);
  const removed = cleanWingFolder(dir);
  const left = wingFiles(dir);
  for (const file of own) assert.ok(left.includes(file), file);
  assert.ok(
    left.includes('.wing/notes.md') && left.includes('.wing/data.json') && left.includes('.wing/tools/readme.md')
  );
  for (const file of [
    '.wing/scratch/check.py',
    '.wing/scratch/notes.md',
    '.wing/check-1.png',
    '.wing/tts.wav',
    '.wing/helper.mjs',
    '.wing/agent-shots/a.png',
    '.wing/tools/run.ps1',
    '.wing/node_modules/x/index.js'
  ]) {
    assert.ok(!left.includes(file), file);
    assert.ok(removed.includes(file.slice('.wing/'.length)), file);
  }
  assert.ok(!fs.existsSync(path.join(dir, '.wing', 'scratch')));
  assert.ok(!fs.existsSync(path.join(dir, '.wing', 'agent-shots')));
  // Only the owner of an automatic snapshot may rotate it. Unregistered archives all survive.
  const shots = left.filter(file => file.startsWith('.wing/shots/'));
  assert.equal(shots.length, KEPT_SHOTS);
  assert.ok(shots.includes('.wing/shots/1-screen.png') && !shots.includes(`.wing/shots/${KEPT_SHOTS + 1}-screen.png`));
  const backups = left.filter(file => file.startsWith('.wing/backups/'));
  assert.equal(backups.length, KEPT_BACKUPS + 2);
  assert.ok(backups.includes('.wing/backups/snapshot-2026-12-01.zip'));
  assert.ok(backups.includes(`.wing/backups/snapshot-2026-12-${KEPT_BACKUPS + 2}.zip`));
  // A second pass finds nothing more.
  assert.deepEqual(cleanWingFolder(dir), []);
  assert.deepEqual(cleanWingFolder(path.join(dir, 'missing')), []);
});

test('a finished build and an applied edit clean the game’s .wing/', t => {
  const dir = folder(t, 'wing-finish');
  write(dir, {
    'AGENTS.md': 'task',
    '.wing/studio/playtest/round-1/1-opening.png': 'png',
    '.wing/journal.md': '# Journal\n',
    '.wing/scratch/probe.py': 'print(1)',
    '.wing/say.aiff': 'aiff'
  });
  finishStudioWorkspace(dir);
  assert.deepEqual(wingFiles(dir), ['.wing/journal.md', '.wing/shots/1-opening.png']);

  const copy = folder(t, 'wing-edit-copy');
  const target = folder(t, 'wing-edit-target');
  write(copy, { 'src/main.ts': 'wingPlay({});\n// changed\n' });
  write(target, {
    'src/main.ts': 'wingPlay({});\n',
    '.wing/health.json': '{}',
    '.wing/scratch/old-check.mjs': 'export {}',
    '.wing/frame-12.png': 'png'
  });
  applyStudioEdit({ dir: copy, target, previewId: 'studio-copy', projectId: 'game' });
  assert.deepEqual(wingFiles(target), ['.wing/health.json']);
});

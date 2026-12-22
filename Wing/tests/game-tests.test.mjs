// SPDX-License-Identifier: Apache-2.0
// The rule tests a game carries: Wing runs them on a JavaScript copy of the game, allowed to read that copy alone, and
// sends the agent what failed, with its message and its place in the game's own files.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { applyStudioEdit, measuredLines, prepareStudioEdit, runStudio } from '../server/game-studio.mjs';
import { gameHealth, recordBuild } from '../server/game-health.mjs';
import {
  balanceLine,
  gameTestFiles,
  runGameTests,
  testsLine,
  testsPrompt,
  testsWanted
} from '../server/game-tests.mjs';
import { isolateWingHome } from './wing-home.mjs';

// The commit records and engine versions these tests write go to a Wing home of their own, removed at the end.
isolateWingHome();

function game(t, files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-game-tests-case-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const [file, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), text);
  }
  return dir;
}

const RULES = [
  'export enum Side { Red, Blue }',
  'export class Army {',
  '  constructor(public side: Side, public men: number) {}',
  '}',
  '/** The larger army wins; a tie goes to the defender, the second. */',
  'export function clash(attacker: Army, defender: Army): Side {',
  '  return attacker.men >= defender.men ? attacker.side : defender.side;',
  '}',
  ''
].join('\n');

const RULE_TESTS = [
  "import test from 'node:test';",
  "import assert from 'node:assert/strict';",
  "import { Army, Side, clash } from '../src/rules';",
  "import tables from '../tables.json' with { type: 'json' };",
  "test('the larger army wins', () => assert.equal(clash(new Army(Side.Red, 9), new Army(Side.Blue, 4)), Side.Red));",
  "test('a tie goes to the defender', () => {",
  "  assert.equal(clash(new Army(Side.Red, 5), new Army(Side.Blue, 5)), Side.Blue, 'the defender holds a tie');",
  '});',
  "test('the map holds three cities', () => assert.equal(tables.cities.rows.length, 3));",
  ''
].join('\n');

test("a game's rule tests run as TypeScript, with enums, extensionless imports and its tables", async t => {
  const dir = game(t, {
    'src/rules.ts': RULES,
    'tests/rules.test.ts': RULE_TESTS,
    'tables.json': JSON.stringify({ cities: { rows: [{ id: 'a' }, { id: 'b' }, { id: 'c' }] } })
  });
  assert.deepEqual(gameTestFiles(dir), ['tests/rules.test.ts']);
  const result = await runGameTests(dir);
  assert.equal(result.error, undefined);
  assert.equal(result.passed, 2);
  assert.deepEqual(
    result.failed.map(failure => failure.name),
    ['a tie goes to the defender']
  );
  // What failed, as the agent reads it: the message, the values and the line in the game's own test file.
  assert.match(result.failed[0].detail, /the defender holds a tie/);
  assert.match(result.failed[0].detail, /expected 1, got 0/);
  assert.match(result.failed[0].detail, /at tests\/rules\.test\.ts:6/);
  assert.ok(testsWanted(result));
  const prompt = testsPrompt(result);
  assert.match(
    prompt,
    /^Wing ran the game's tests with `node --test` \(tests\/rules\.test\.ts\): 2 passed, 1 failed\./
  );
  assert.match(prompt, /- a tie goes to the defender \(the defender holds a tie/);
  // How far a lazy way to play may get stands in the milestone's card: a test that fails for it is not to be loosened.
  assert.match(
    prompt,
    /change a test only where it asks for what neither design\.md nor a milestone's\ncard in plan\.json says/
  );
  assert.match(prompt, /change the rules or the numbers, not how far the card\nlets it get/);
  assert.equal(testsLine(result), '- **规则测试**：3 个里有 1 个没有通过（a tie goes to the defender）');
  // The game's own folder is left as it was: the copy that ran is gone.
  assert.deepEqual(fs.readdirSync(dir).sort(), ['src', 'tables.json', 'tests']);
});

test('the tests read the copy of the game and nothing else, and start no process', async t => {
  const outside = path.join(os.tmpdir(), `wing-game-tests-outside-${process.pid}.txt`);
  const dir = game(t, {
    'tests/sandbox.test.mjs': [
      "import test from 'node:test';",
      "import assert from 'node:assert/strict';",
      "import fs from 'node:fs';",
      "import { execSync } from 'node:child_process';",
      `test('writes outside', () => fs.writeFileSync(${JSON.stringify(outside)}, 'x'));`,
      `test('reads outside', () => fs.readdirSync(${JSON.stringify(os.homedir())}));`,
      "test('starts a process', () => execSync('echo hi'));",
      "test('reads its own folder', () => assert.ok(fs.readdirSync('.').includes('tests')));",
      ''
    ].join('\n')
  });
  const result = await runGameTests(dir);
  assert.equal(result.passed, 1, JSON.stringify(result));
  assert.deepEqual(
    result.failed.map(failure => failure.name),
    ['writes outside', 'reads outside', 'starts a process']
  );
  for (const failure of result.failed)
    assert.match(failure.detail, /ERR_ACCESS_DENIED|Access to this API has been restricted/);
  assert.equal(fs.existsSync(outside), false);
});

test('a balance test plays whole runs and what it measured reaches the creator', async t => {
  const dir = game(t, {
    'src/rules.ts': RULES,
    'tests/balance.test.ts': [
      "import test from 'node:test';",
      "import assert from 'node:assert/strict';",
      "import { Army, Side, clash } from '../src/rules.ts';",
      "test('the larger army wins about half the time over twelve seeds', t => {",
      '  let wins = 0;',
      '  for (let seed = 1; seed <= 12; seed++) if (clash(new Army(Side.Red, seed), new Army(Side.Blue, 6)) === Side.Red) wins++;',
      "  t.diagnostic('balance ' + JSON.stringify({ runs: 12, wins: wins / 12, 红方剩余: 3.456, side: 'red', note: '红方先攻。' }));",
      '  assert.ok(wins / 12 > 0.4 && wins / 12 < 0.7);',
      '});',
      "test('a second table', t => t.diagnostic('balance ' + JSON.stringify({ minutes: 4.25 })));",
      "test('a word that is not a measurement', t => t.diagnostic('balance is good'));",
      // A test of part of the game prints `slice`: it is kept apart from the whole game's.
      "test('the first two stages', t => t.diagnostic('slice ' + JSON.stringify({ stages: 2, runs: 12, wins: 12 })));",
      ''
    ].join('\n')
  });
  const result = await runGameTests(dir);
  assert.equal(result.passed, 4);
  assert.deepEqual(result.balance, [
    { runs: 12, wins: 7 / 12, 红方剩余: 3.456, side: 'red', note: '红方先攻。' },
    { minutes: 4.25 }
  ]);
  assert.deepEqual(result.slices, [{ stages: 2, runs: 12, wins: 12 }]);
  // The whole game first, then the slice, in words; what only the code has a name for is left out.
  assert.equal(
    balanceLine(result),
    '- **数值平衡**：整局打了 12 局，赢 58%，红方剩余 3.46（红方先攻）；整局打，一局约 4.25 分钟；其中一段打了 12 局，赢 12 局'
  );
  assert.equal(balanceLine({ files: ['x'], passed: 1, failed: [] }), '');
  assert.equal(balanceLine({ balance: [{ runs: 12, redWins: 0.5 }] }), '');
});

// Eight measurements were kept in all: of a plan of ten steps the later ones' lazy ways to play fell out, and the
// creator was told that nobody had tried them.
test('the lazy way to play of every step of a long plan is kept beside what was measured of fair play', async t => {
  const dir = game(t, {
    'src/rules.ts': RULES,
    'tests/steps.test.ts': [
      "import test from 'node:test';",
      "import '../src/rules.ts';",
      "test('each step, played well and lazily', t => {",
      '  for (let step = 1; step <= 10; step++)',
      "    for (const policy of ['fair', 'lazy']) t.diagnostic('slice ' + JSON.stringify({ step: `第 ${step} 步`, policy, runs: 9 }));",
      '});',
      ''
    ].join('\n')
  });
  const { slices } = await runGameTests(dir);
  const steps = policy => slices.filter(slice => slice.policy === policy).map(slice => slice.step);
  assert.equal(steps('lazy').length, 10);
  assert.equal(steps('lazy').at(-1), '第 10 步');
  assert.equal(steps('fair').length, 8);
});

test('a game without tests is asked for them, and one whose tests cannot load says why', async t => {
  const none = game(t, { 'src/main.ts': 'export const x = 1;\n' });
  const empty = await runGameTests(none);
  assert.deepEqual(empty, { files: [], passed: 0, failed: [] });
  assert.ok(testsWanted(empty));
  assert.match(
    testsPrompt(empty),
    /^The game has no tests yet \(see Tests in AGENTS\.md\)\. Write `tests\/<system>\.test\.ts`/
  );
  assert.equal(testsLine(empty), '- **规则测试**：游戏还没有规则测试');
  // A test of a module that loads the engine cannot run outside the stage: the failure names the import.
  const engine = game(t, {
    'src/view.ts': "import { play } from '@egret/2d';\nexport const view = play;\n",
    'tests/view.test.ts':
      "import test from 'node:test';\nimport { view } from '../src/view.ts';\ntest('a view', () => view);\n"
  });
  const loaded = await runGameTests(engine);
  assert.equal(loaded.passed, 0);
  assert.equal(loaded.failed.length, 1);
  assert.match(loaded.failed[0].detail, /@egret\/2d/);
});

test("an edit's tests and design come back to the game with its modules", async t => {
  const target = game(t, {
    'src/main.ts': 'export const a = 1;\n',
    'tests/old.test.ts': "import test from 'node:test';\ntest('old', () => {});\n",
    'checks/phone.mjs': 'console.log("old");\n',
    'tools/stale.mjs': 'console.log("stale");\n',
    'types/egret/engine.d.ts': 'export {};\n'
  });
  // The game's own scripts come back with its modules; the engine's declarations Wing writes into types/ do not.
  const copy = game(t, {});
  await prepareStudioEdit({
    dir: copy,
    source: target,
    previewId: 'p',
    projectId: 'q',
    slots: [],
    title: '规则',
    request: '调整'
  });
  for (const file of ['tests/old.test.ts', 'tools/stale.mjs']) fs.unlinkSync(path.join(copy, file));
  for (const [file, text] of Object.entries({
    'src/main.ts': 'export const a = 2;\n',
    'tests/rules.test.ts': "import test from 'node:test';\ntest('a rule', () => {});\n",
    'design.md': '## 玩法\n\n新的规则。\n',
    'checks/phone.mjs': 'console.log("fixed");\n',
    'tools/prepare.mjs': 'console.log("new");\n',
    'types/egret/engine.d.ts': 'export declare const changed: 1;\n'
  })) {
    fs.mkdirSync(path.dirname(path.join(copy, file)), { recursive: true });
    fs.writeFileSync(path.join(copy, file), text);
  }
  const { changed } = applyStudioEdit({ dir: copy, target, previewId: 'p', projectId: 'q' });
  assert.deepEqual(changed.map(entry => entry.file).sort(), [
    'checks/phone.mjs',
    'design.md',
    'src/main.ts',
    'tests/old.test.ts',
    'tests/rules.test.ts',
    'tools/prepare.mjs',
    'tools/stale.mjs'
  ]);
  assert.equal(fs.readFileSync(path.join(target, 'checks', 'phone.mjs'), 'utf8'), 'console.log("fixed");\n');
  assert.ok(!fs.existsSync(path.join(target, 'tools', 'stale.mjs')));
  assert.equal(fs.readFileSync(path.join(target, 'types', 'egret', 'engine.d.ts'), 'utf8'), 'export {};\n');
  assert.equal(changed.find(entry => entry.file === 'tests/old.test.ts').deltaSummary, '已删除');
  assert.deepEqual(gameTestFiles(target), ['tests/rules.test.ts']);
  assert.equal(fs.readFileSync(path.join(target, 'design.md'), 'utf8'), '## 玩法\n\n新的规则。\n');
});

test("an edit's slots come back to the game's own wing.game.json, and a picture it removed leaves the game", async t => {
  const declared = [
    { id: 'lamp-lit', kind: 'sprite2d', label: '亮灯', file: 'assets/lamp-lit.png' },
    { id: 'lamp-unlit', kind: 'sprite2d', label: '暗灯', file: 'assets/lamp-unlit.png' }
  ];
  const target = game(t, {
    'src/main.ts': "wing.slot2d('lamp-lit');\n",
    'assets/lamp-lit.png': 'lit',
    'assets/lamp-unlit.png': 'unlit',
    'wing.game.json': JSON.stringify({ title: '灯湾', summary: '一条夜市街', genes: ['g'], slots: declared }, null, 2)
  });
  const live = declared.map(({ file, ...slot }) => ({ ...slot, url: `/games-live/q/${file}` }));
  const edit = async (change = () => {}) => {
    const work = game(t, {});
    await prepareStudioEdit({
      dir: work,
      source: target,
      previewId: 'p',
      projectId: 'q',
      slots: live,
      title: '灯湾',
      request: '整理'
    });
    change(work);
    return applyStudioEdit({ dir: work, target, previewId: 'p', projectId: 'q' });
  };
  // An edit that leaves the slots and the pictures alone leaves the game's own file as it was.
  const before = fs.readFileSync(path.join(target, 'wing.game.json'), 'utf8');
  await edit();
  assert.equal(fs.readFileSync(path.join(target, 'wing.game.json'), 'utf8'), before);
  // The agent drops the picture no screen shows, with its slot, and declares a sound; the creator puts a picture
  // into the game while it works.
  const { changed } = await edit(work => {
    fs.rmSync(path.join(work, 'assets', 'lamp-unlit.png'));
    const shown = JSON.parse(fs.readFileSync(path.join(work, 'wing.game.json'), 'utf8'));
    shown.slots = [
      ...shown.slots.filter(slot => slot.id !== 'lamp-unlit'),
      { id: 'sfx-water', kind: 'audio_sfx', label: '水声' }
    ];
    fs.writeFileSync(path.join(work, 'wing.game.json'), JSON.stringify(shown));
    fs.writeFileSync(path.join(target, 'assets', 'banner.png'), 'banner');
  });
  assert.deepEqual(fs.readdirSync(path.join(target, 'assets')).sort(), ['banner.png', 'lamp-lit.png']);
  const own = JSON.parse(fs.readFileSync(path.join(target, 'wing.game.json'), 'utf8'));
  assert.equal(own.summary, '一条夜市街');
  assert.deepEqual(own.genes, ['g']);
  assert.deepEqual(own.slots, [
    { id: 'lamp-lit', kind: 'sprite2d', label: '亮灯', file: 'assets/lamp-lit.png' },
    { id: 'sfx-water', kind: 'audio_sfx', label: '水声' }
  ]);
  assert.equal(changed.find(entry => entry.file === 'assets/lamp-unlit.png')?.deltaSummary, '已删除');
  assert.ok(changed.some(entry => entry.file === 'wing.game.json' && entry.addedLines > 0));
  assert.ok(!changed.some(entry => entry.file === 'assets/banner.png'));
});

test('a studio game is asked to test its rules after a milestone, and to fix the rules its tests find wrong', async t => {
  const dir = game(t, {});
  const plan = {
    kind: 'strategy',
    systems: [{ name: '战斗', check: { key: 'cities', expect: 'increases' } }],
    milestones: [
      { title: '一场战斗', build: '两军交战', systems: ['战斗'] },
      { title: '地图', build: '三座城', systems: [] }
    ]
  };
  const asked = [];
  const run = async prompt => {
    asked.push(prompt);
    if (asked.length === 1) {
      fs.writeFileSync(path.join(dir, 'plan.json'), JSON.stringify(plan));
      return { ok: true, text: 'PLANNED', session: 's' };
    }
    if (/^MILESTONE 1 of 2/.test(prompt)) {
      // The core, with a rule its design states otherwise, and no tests.
      fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
      fs.writeFileSync(path.join(dir, 'src', 'main.ts'), 'wingPlay({ setup() {} });\n');
      fs.writeFileSync(path.join(dir, 'src', 'rules.ts'), RULES);
      fs.writeFileSync(path.join(dir, 'wing.game.json'), JSON.stringify({ title: '战', slots: [] }));
      fs.writeFileSync(
        path.join(dir, 'tables.json'),
        JSON.stringify({ cities: { rows: [{ id: 'a' }, { id: 'b' }, { id: 'c' }] } })
      );
      return { ok: true, text: '可以打一场仗', session: 's' };
    }
    if (/^The game has no tests yet/.test(prompt)) {
      fs.mkdirSync(path.join(dir, 'tests'), { recursive: true });
      fs.writeFileSync(path.join(dir, 'tests', 'rules.test.ts'), RULE_TESTS);
      return { ok: true, text: '补上了战斗的测试', session: 's' };
    }
    if (/^Wing ran the game's tests/.test(prompt)) {
      fs.writeFileSync(path.join(dir, 'src', 'rules.ts'), RULES.replace('>=', '>'));
      return { ok: true, text: '平局归守方', session: 's' };
    }
    // A milestone changes the game: one that changed nothing is not built.
    if (/^MILESTONE 2 of 2/.test(prompt)) fs.appendFileSync(path.join(dir, 'src', 'main.ts'), '// the map\n');
    return { ok: true, text: '地图做好了', session: 's' };
  };
  const outcome = await runStudio({
    dir,
    task: 'task',
    kind: 'codex',
    run,
    checkEngine: async () => ({ problems: [], checked: true }),
    playtest: async () => ({ skipped: 'none' }),
    runTests: folder => runGameTests(folder),
    previewId: 'rule-tests',
    rounds: 0
  });
  assert.equal(outcome.ok, true, outcome.error);
  // Each milestone is asked for the tests of its rules.
  assert.match(
    asked.find(prompt => /^MILESTONE 1 of 2/.test(prompt)),
    /Write tests\/<system>\.test\.ts for the rules this milestone brings/
  );
  const kind = prompt =>
    /^MILESTONE \d/.exec(prompt)?.[0] ??
    (/^Wing read design\.md/.test(prompt)
      ? 'design'
      : /^The game has no tests/.test(prompt)
        ? 'no tests'
        : /^Wing ran the game's tests/.test(prompt)
          ? 'tests failed'
          : /^Wing checked the game against what a game ready for players has/.test(prompt)
            ? 'ready'
            : 'plan');
  // The core is asked for its tests, which then find its tie rule wrong; the last milestone's checks send that back,
  // and the whole game is then asked for what a game ready for players has.
  assert.deepEqual(asked.map(kind), [
    'plan',
    'design',
    'MILESTONE 1',
    'no tests',
    'MILESTONE 2',
    'tests failed',
    'ready'
  ]);
  assert.match(asked.at(-2), /once more: 2 passed, 1 failed\.\n- a tie goes to the defender/);
  assert.match(asked.at(-1), /- 数值平衡测试: no test prints a balance measurement/);
  assert.equal(outcome.tests.passed, 3);
  assert.deepEqual(outcome.tests.failed, []);
  assert.equal(testsLine(outcome.tests), '- **规则测试**：3 个全部通过（1 个文件）');
});

test('a partial rules run reports skipped and pending tests without claiming a full pass', async t => {
  const dir = game(t, {
    'tests/rules.test.mjs': [
      "import test from 'node:test';",
      "test('works', () => {});",
      "test.skip('not run', () => {});",
      "test.todo('later');"
    ].join('\n')
  });
  const result = await runGameTests(dir);
  assert.equal(result.passed, 1);
  assert.equal(result.skipped, 1);
  assert.equal(result.todo, 1);
  assert.doesNotMatch(testsLine(result), /全部通过/);
  assert.match(testsLine(result), /1 个通过.*1 个跳过.*1 个待实现/);
  assert.match(measuredLines(result)[0], /1 skipped, 1 pending/);
  recordBuild(dir, { outcome: { tests: result } });
  const health = gameHealth(dir);
  assert.equal(health.tests.skipped, 1);
  assert.equal(health.tests.todo, 1);
  assert.equal(health.readiness.items.find(item => item.id === 'tests').ok, false);
});

test('a failing process cannot be reported as passing on the strength of a partial TAP summary', async t => {
  const dir = game(t, {
    'tests/rules.test.mjs': "import test from 'node:test'; test('part', () => {}); process.exitCode = 2;"
  });
  const result = await runGameTests(dir);
  assert.ok(result.error || result.failed.length, JSON.stringify(result));
  assert.doesNotMatch(testsLine(result), /全部通过/);
});

test('test modules that would overwrite each other in the copy are not reported as passing', async t => {
  const dir = game(t, {
    'tests/rules.test.ts': "import test from 'node:test'; test('first', () => {});",
    'tests/rules.test.mjs': "import test from 'node:test'; test('second', () => {});"
  });
  const result = await runGameTests(dir);
  assert.match(result.error, /同名/);
});

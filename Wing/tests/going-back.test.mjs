// SPDX-License-Identifier: Apache-2.0
// What going back to an earlier version of a game takes with it, and what of the creator's it leaves: through a Wing
// server without an AI, on a game whose versions are written here as the steps of a build leave them.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { revisionCoverage } from '../server/memory-engine.mjs';
import { roadmapBack } from '../server/step-cards.mjs';
import { isolateWingHome } from './wing-home.mjs';
import { startWing } from './wing-with-agent.mjs';

isolateWingHome();

const json = value => `${JSON.stringify(value, null, 2)}\n`;
const passing = name => `import test from 'node:test';\ntest(${JSON.stringify(name)}, () => {});\n`;

/** A Wing without an AI, and the game `bay` in it: `write` puts files in it and `keep` keeps it as a revision. */
async function bay(t) {
  const wing = await startWing(t, null);
  const dir = path.join(wing.gamesRoot, 'bay');
  const read = name => (fs.existsSync(path.join(dir, name)) ? fs.readFileSync(path.join(dir, name), 'utf8') : null);
  const write = files => {
    for (const [name, value] of Object.entries(files)) {
      if (value === null) {
        fs.rmSync(path.join(dir, name));
        continue;
      }
      fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
      fs.writeFileSync(path.join(dir, name), typeof value === 'string' ? value : json(value));
    }
  };
  const project = () => JSON.parse(read('wing.project.json'));
  const keep = (revision, summary) => {
    const src = fs.readdirSync(path.join(dir, 'src'), { recursive: true }).filter(name => /\.ts$/.test(name));
    write({ 'wing.project.json': { ...project(), revision } });
    wing.app.memory.saveRevisionSnapshot('bay', {
      revision,
      summary,
      code: "import './src/main.ts';\n",
      tuning: JSON.parse(read('tuning.json')),
      sourceFiles: Object.fromEntries(src.map(name => [`src/${name}`, read(`src/${name}`)])),
      project: project()
    });
  };
  const back = async (revision, more = {}) => {
    const scope = await wing.call('/api/projects/bay/rollback', { revision, preview: true });
    assert.equal(scope.status, 200, scope.error);
    const done = await wing.call('/api/projects/bay/rollback', { revision, baseline: scope.baseline, ...more });
    assert.equal(done.status, 200, done.error);
    return { scope, done };
  };
  return { ...wing, dir, read, write, project, keep, back };
}

const STEPS = [
  { title: '拾贝壳', build: '在沙滩上拾贝壳', systems: ['拾贝'], pass: ['拾得满八枚'] },
  { title: '涨潮会赶人', build: '海水一轮比一轮快', systems: ['潮汐'], pass: ['能撑过三次涨潮'] },
  { title: '图鉴', build: '集齐八种', systems: ['图鉴'], pass: ['图鉴能翻满'] }
];
const SYSTEMS = ['拾贝', '潮汐', '图鉴'].map(name => ({ name, what: `${name}怎样玩` }));
const planned = (built, more = {}) => ({
  kind: 'collecting',
  scale: '一片海湾',
  systems: SYSTEMS,
  milestones: STEPS.map((step, index) => ({ ...step, done: index < built })),
  ...more
});
const written = ({ milestones, ...plan }) => ({ ...plan, milestones: milestones.map(({ done, ...step }) => step) });

/** The game as its first step left it. */
const FIRST = {
  'wing.project.json': { id: 'bay', title: '海湾拾贝', mode: '2d', width: 960, height: 540, plan: planned(1) },
  'src/main.ts':
    "import './rules.ts';\nimport { wingPlay } from '@egret/wing/runtime';\nawait wingPlay({ setup() {} });\n",
  'src/rules.ts': 'export const shells = 8;\n',
  'game.mjs': "import './src/main.ts';\n",
  'tuning.json': { schemaVersion: 1, parameters: [{ key: 'speed', label: '速度', value: 3, min: 1, max: 9 }] },
  'tables.json': { shells: { rows: [{ id: 'conch' }] } },
  'slots.json': { slots: [{ id: 'hero', kind: 'sprite2d', label: '主角', url: '/games-live/bay/assets/hero.svg' }] },
  'assets/hero.svg': '<svg xmlns="http://www.w3.org/2000/svg"/>',
  'plan.json': written(planned(1)),
  'design.md': '# 海湾\n\n只有贝壳。\n',
  'tests/shells.test.ts': passing('shells are eight'),
  '.wing/bible.md':
    '# 《海湾拾贝》作品活体设定集\n\n- **原始灵感**：拾贝壳\n- **规模**：一片海湾\n- **系统**：拾贝\n\n我自己记的：主角叫阿海。\n'
};

test('going back takes what later steps brought, and leaves what the creator put in and asked for since', async t => {
  const game = await bay(t);
  game.write(FIRST);
  game.keep(1, '拾贝壳');
  // The second step: a module, a test, rows, a picture, words in the design, and the step ticked off.
  game.write({
    'src/main.ts': `import './tide.ts';\n${FIRST['src/main.ts']}`,
    'src/tide.ts': 'export const tides = 3;\n',
    'tests/tide.test.ts': passing('tides are three'),
    'tests/shells.test.ts': passing('shells are nine'),
    'tables.json': { shells: { rows: [{ id: 'conch' }] }, tides: { rows: [{ id: 'spring' }] } },
    'slots.json': {
      slots: [
        ...FIRST['slots.json'].slots,
        { id: 'tide', kind: 'sprite2d', label: '海水', url: '/games-live/bay/assets/tide.svg' }
      ]
    },
    'assets/tide.svg': '<svg xmlns="http://www.w3.org/2000/svg"/>',
    'design.md': '# 海湾\n\n海水会涨。\n',
    'plan.json': written(planned(2)),
    'wing.project.json': { ...FIRST['wing.project.json'], plan: planned(2) },
    '.wing/bible.md': FIRST['.wing/bible.md'].replace('**系统**：拾贝', '**系统**：拾贝、潮汐')
  });
  game.keep(2, '涨潮会赶人');
  // The creator since: a picture of their own, a test of their own, a step added and one put off.
  const added = { title: '灯塔', build: '夜里亮起来', done: false };
  const album = { title: '图鉴', build: '集齐八种', systems: ['图鉴'], pass: ['图鉴能翻满'] };
  const now = planned(2, { added: ['灯塔：夜里亮起来'], aside: [{ ...album, parts: [SYSTEMS[2]] }] });
  now.milestones.splice(2, 1, added);
  now.systems = SYSTEMS.slice(0, 2);
  const own = JSON.parse(game.read('slots.json'));
  own.slots[0].url = '/games-live/bay/assets/hero-upload-1760000000000.png';
  game.write({
    'wing.project.json': { ...game.project(), title: '月光海湾', plan: now },
    'plan.json': written({ ...now, aside: undefined, added: undefined }),
    'slots.json': own,
    'assets/hero-upload-1760000000000.png': 'a picture of theirs',
    'tests/mine.test.ts': passing('mine'),
    '.wing/health.json': {
      schemaVersion: 1,
      at: '2026-12-22T00:00:00.000Z',
      stale: [],
      tests: { passed: 2, failed: [] }
    }
  });

  const { scope } = await game.back(1);
  assert.deepEqual(scope.removed.toSorted(), ['src/tide.ts', 'tests/tide.test.ts']);
  for (const name of ['plan.json', 'tables.json', 'design.md', 'slots.json', 'tests/shells.test.ts', '.wing/bible.md'])
    assert.ok(scope.restored.includes(name), name);
  assert.deepEqual([scope.stepsAdded, scope.stepsAside], [['灯塔'], ['图鉴']]);
  assert.deepEqual([scope.roadmapStays, scope.filesStay], [undefined, undefined]);

  // The code, its tests, its rows and its words are those of the first step again.
  for (const name of ['src/main.ts', 'src/rules.ts', 'tests/shells.test.ts', 'design.md', '.wing/bible.md'])
    assert.equal(game.read(name), FIRST[name], name);
  assert.deepEqual(JSON.parse(game.read('tables.json')), FIRST['tables.json']);
  for (const name of ['src/tide.ts', 'tests/tide.test.ts']) assert.equal(game.read(name), null, name);
  // Theirs stay: the picture, whose slot is there still, the test no revision knows, the name and the two steps.
  assert.deepEqual(
    JSON.parse(game.read('slots.json')).slots.map(slot => [slot.id, slot.url]),
    [['hero', '/games-live/bay/assets/hero-upload-1760000000000.png']]
  );
  assert.equal(game.read('tests/mine.test.ts'), passing('mine'));
  const { title, plan, revision } = game.project();
  assert.deepEqual([title, revision], ['月光海湾', 1]);
  assert.deepEqual(
    plan.milestones.map(step => [step.title, step.done]),
    [
      ['拾贝壳', true],
      ['涨潮会赶人', false],
      ['灯塔', false]
    ]
  );
  assert.deepEqual(
    plan.aside.map(step => step.title),
    ['图鉴']
  );
  assert.deepEqual(
    JSON.parse(game.read('plan.json')).milestones.map(step => step.title),
    ['拾贝壳', '涨潮会赶人', '灯塔']
  );
  // What a build found of the version left is not told of this one.
  const { health } = await game.call('/api/projects/bay/health');
  assert.equal(health.tests, null);

  // And forward again, to the version of the second step.
  await game.back(2);
  assert.equal(game.read('src/tide.ts'), 'export const tides = 3;\n');
  assert.equal(game.read('tests/tide.test.ts'), passing('tides are three'));
  assert.deepEqual(
    game.project().plan.milestones.map(step => [step.title, step.done]),
    [
      ['拾贝壳', true],
      ['涨潮会赶人', true],
      ['灯塔', false]
    ]
  );
});

test('a game made anew goes back whole, its store page with it, and one saved by an earlier Wing says what stays', async t => {
  const game = await bay(t);
  game.write({ ...FIRST, 'release.json': { version: '1.0.0', tagline: '拾贝壳去', analyticsUrl: '' } });
  game.keep(1, '拾贝壳');
  const other = {
    kind: 'action',
    scale: '一座灯塔',
    systems: [{ name: '点灯', what: '把灯点亮' }],
    milestones: [
      { title: '点灯', build: '把灯点亮', systems: ['点灯'], done: true },
      { title: '暴风雨', build: '风一阵比一阵大', done: false }
    ]
  };
  game.write({
    'src/rules.ts': 'export const lamps = 1;\n',
    'src/lamp.ts': 'export const lit = true;\n',
    'tests/shells.test.ts': null,
    'tests/lamp.test.ts': passing('the lamp is lit'),
    'tables.json': null,
    'design.md': '# 灯塔\n',
    'plan.json': written(other),
    'release.json': { version: '1.0.0', tagline: '点亮灯塔', analyticsUrl: 'https://example.com/a' },
    'wing.project.json': { ...FIRST['wing.project.json'], remadeAt: 2, plan: other }
  });
  game.keep(2, '重新生成');

  const { scope } = await game.back(1);
  assert.deepEqual(scope.removed.toSorted(), ['src/lamp.ts', 'tests/lamp.test.ts']);
  assert.equal(game.read('tests/shells.test.ts'), FIRST['tests/shells.test.ts']);
  assert.deepEqual(JSON.parse(game.read('tables.json')), FIRST['tables.json']);
  const { plan, remadeAt } = game.project();
  assert.deepEqual([remadeAt, plan.scale], [undefined, '一片海湾']);
  assert.deepEqual(
    plan.milestones.map(step => step.title),
    ['拾贝壳', '涨潮会赶人', '图鉴']
  );
  // The words on the store page are the old game's again; the address only the creator gives is still theirs.
  const page = JSON.parse(game.read('release.json'));
  assert.deepEqual([page.tagline, page.analyticsUrl], ['拾贝壳去', 'https://example.com/a']);

  const history = JSON.parse(game.read('.wing/revisions.json'));
  for (const revision of history.revisions) {
    for (const field of ['roadmap', 'about', 'facts', 'kept']) delete revision[field];
    revision.coverage = revisionCoverage(revision);
  }
  game.write({ '.wing/revisions.json': history });
  const old = await game.call('/api/projects/bay/rollback', { revision: 2, preview: true });
  assert.equal(old.status, 200, old.error);
  assert.deepEqual([old.roadmapStays, old.filesStay], [true, true]);
  assert.ok(!old.restored.includes('tables.json') && !old.removed.includes('tests/shells.test.ts'));
});

test('the roadmap goes back to what was built then, with the creator’s latest word on what is to come', () => {
  const titles = plan => plan.milestones.map(step => `${step.title}${step.done ? '✓' : ''}`).join(' ');
  const then = { file: json(written(planned(1))), plan: planned(1) };
  // Nothing of theirs since: the roadmap is the one of then, to the byte.
  const plain = roadmapBack(then, { file: json(written(planned(3))), plan: planned(3) });
  assert.equal(titles(plain.plan), '拾贝壳✓ 涨潮会赶人 图鉴');
  assert.equal(plain.file, then.file);
  assert.deepEqual([plain.added, plain.aside], [[], []]);
  // The order they gave the steps to come holds, and a step that failed since is only not built.
  const moved = planned(1);
  moved.milestones = [moved.milestones[0], { ...moved.milestones[2], failed: '额度用完' }, moved.milestones[1]];
  assert.equal(titles(roadmapBack(then, { file: null, plan: moved }).plan), '拾贝壳✓ 图鉴 涨潮会赶人');
  // One the version had built is not put off, whatever became of it since.
  const off = planned(3);
  off.aside = [{ title: '拾贝壳' }, { title: '图鉴' }];
  off.milestones = off.milestones.slice(1, 2);
  const put = roadmapBack(then, { file: null, plan: off });
  assert.equal(titles(put.plan), '拾贝壳✓ 涨潮会赶人');
  assert.deepEqual([put.plan.aside, put.aside], [[{ title: '图鉴' }], ['图鉴']]);
  // A game made anew since had another plan altogether.
  assert.equal(
    titles(roadmapBack(then, { file: null, plan: moved }, { remade: true }).plan),
    '拾贝壳✓ 涨潮会赶人 图鉴'
  );
});

test('a single-answer game restored after regeneration has no roadmap from the replacement', async t => {
  const game = await bay(t);
  const files = { ...FIRST };
  delete files['plan.json'];
  game.write({ ...files, 'wing.project.json': { ...FIRST['wing.project.json'], plan: undefined } });
  game.keep(1, '没有路线图');
  game.write({
    'wing.project.json': { ...FIRST['wing.project.json'], remadeAt: 2 },
    'plan.json': written(planned(1))
  });
  game.keep(2, '重新生成');
  const { scope } = await game.back(1);
  assert.equal(scope.roadmapStays, undefined);
  assert.ok(scope.removed.includes('plan.json'));
  assert.equal(game.read('plan.json'), null);
  assert.equal(game.project().plan, undefined);
});

test('restoring a paid slot with a revised prompt keeps its latest upload', async t => {
  const game = await bay(t);
  const slots = (url, prompt) => ({ slots: [{ id: 'hero', kind: 'sprite2d', url, prompt, lastProvider: 'image' }] });
  game.write({ ...FIRST, 'slots.json': slots('first.png', 'first') });
  game.keep(1, '第一版');
  const latest = slots('hero-upload-1234.png', 'second');
  game.write({ 'slots.json': latest });
  game.keep(2, '第二版');
  await game.back(1);
  assert.deepEqual(JSON.parse(game.read('slots.json')), latest);
});

async function scorePatch(t) {
  const { AgentOrchestrator } = await import('../server/agent-orchestrator.mjs');
  const game = await bay(t);
  game.write({
    ...FIRST,
    'src/main.ts': "import '../scoreA';\n" + FIRST['src/main.ts'],
    'scoreA.ts': 'export const score = 1;\n',
    'scoreB.ts': "import './bonus';\nexport const score = 2;\n",
    'bonus.ts': 'export const bonus = 3;\n'
  });
  const patches = [{ file: 'src/main.ts', search: '../scoreA', replace: '../scoreB' }];
  const writer = new AgentOrchestrator({
    gamesRoot: game.gamesRoot,
    memory: game.app.memory,
    byok: {
      loadRawConfig: () => ({ studio: false }),
      getPublicStatus: () => ({ preferredBrain: 'fixture' }),
      resolveLocalClis: () => [],
      pickAvailableLlm: () => 'fixture',
      generateMultimodalText: async () => ({ provider: 'fixture', text: JSON.stringify({ patches }) })
    }
  });
  return { ...game, edit: () => writer.writeEdit({ projectId: 'bay', prompt: '换个计分规则' }) };
}

test('an AI patch keeps only the newly reachable dependencies for history and rollback', async t => {
  const game = await scorePatch(t);
  await game.edit();
  const [before, after] = game.app.memory.getRevisions('bay');
  assert.equal(before.sourceFiles['scoreA.ts'], game.read('scoreA.ts'));
  assert.equal(before.sourceFiles['scoreB.ts'], undefined);
  assert.equal(after.sourceFiles['scoreA.ts'], undefined);
  for (const file of ['src/main.ts', 'scoreB.ts', 'bonus.ts']) assert.equal(after.sourceFiles[file], game.read(file));
  assert.match(after.code, /const bonus = 3/);
  assert.match(after.code, /const score = 2/);
  game.write({ 'bonus.ts': 'export const bonus = 8;\n' });
  const { previewOrigin } = await game.call('/api/bootstrap');
  const saved = await fetch(previewOrigin + '/games-live/bay/bonus.ts?rev=' + after.revision);
  assert.equal(saved.status, 200);
  assert.match(await saved.text(), /const bonus = 3/);
  await game.back(before.revision);
  const blocked = await game.call('/api/projects/bay/rollback', { revision: after.revision, preview: true });
  assert.equal(blocked.status, 409);
  assert.equal(game.read('bonus.ts'), 'export const bonus = 8;\n');
  game.write({ 'bonus.ts': after.sourceFiles['bonus.ts'] });
  await game.back(after.revision);
  assert.equal(game.read('src/main.ts'), after.sourceFiles['src/main.ts']);
});

test('an AI patch refuses a changed dependency between snapshot planning and commit', async t => {
  const game = await scorePatch(t);
  const memory = game.app.memory;
  const plan = memory.planRevisionSnapshot.bind(memory);
  const original = game.read('src/main.ts');
  memory.planRevisionSnapshot = (id, snapshot) => {
    const prepared = plan(id, snapshot);
    if (snapshot.revision === 2) game.write({ 'bonus.ts': 'export const bonus = 9;\n' });
    return prepared;
  };
  await assert.rejects(game.edit(), { code: 'PROJECT_CONFLICT', status: 409 });
  assert.equal(game.read('bonus.ts'), 'export const bonus = 9;\n');
  assert.equal(game.read('src/main.ts'), original);
  assert.equal(memory.getRevisions('bay').length, 1);
});

test('regeneration refuses to overwrite an intervening edit or to install an unbuildable game', async t => {
  const { AgentOrchestrator } = await import('../server/agent-orchestrator.mjs');
  const game = await bay(t);
  game.write(FIRST);
  game.keep(1, '第一版');
  const writer = new AgentOrchestrator({ memory: game.app.memory, gamesRoot: game.gamesRoot });
  const remake = () => writer.regenerateProject({ projectId: 'bay', prompt: '重新生成' });
  const original = game.read('.wing/revisions.json');
  const rows = { shells: { rows: [{ id: 'conch', price: 19 }] } };
  writer.writeNewGame = async () => {
    game.write({ 'tables.json': rows });
    return { spec: { gameMjs: 'export {};' } };
  };
  await assert.rejects(remake, { code: 'PROJECT_CONFLICT' });
  assert.deepEqual(JSON.parse(game.read('tables.json')), rows);
  writer.writeNewGame = async () => ({ spec: { gameMjs: 'export const x = ;' } });
  await assert.rejects(remake);
  assert.equal(game.read('.wing/revisions.json'), original);
  for (const name of ['src/main.ts', 'src/rules.ts', 'tests/shells.test.ts', 'design.md', 'assets/hero.svg'])
    assert.equal(game.read(name), FIRST[name]);
  assert.deepEqual(JSON.parse(game.read('plan.json')), FIRST['plan.json']);
});

test('regeneration stages modules, art and history before replacing the game as a whole', async t => {
  const { AgentOrchestrator } = await import('../server/agent-orchestrator.mjs');
  const game = await bay(t);
  game.write({
    ...FIRST,
    'assets/hero-upload-42.png': 'my picture',
    'assets/.DS_Store': 'finder',
    'src/.gitkeep': 'preserved',
    'tests/.cache/plan.json': 'private',
    'design/look.png': 'my reference',
    '.wing/journal.md': 'former game',
    '.wing/steps/01.md': 'former step',
    'wing.game.json': { slots: [{ id: 'hero' }] }
  });
  game.keep(1, '第一版');
  const memory = game.app.memory;
  const writer = new AgentOrchestrator({ memory, gamesRoot: game.gamesRoot });
  const remake = () => writer.regenerateProject({ projectId: 'bay', prompt: '重新生成' });
  const gameMjs = fs.readFileSync(path.join(import.meta.dirname, 'fixtures/games/catch-the-moon/game.mjs'), 'utf8');
  writer.writeNewGame = async () => ({ spec: { gameMjs, slots: [] }, engineUsed: 'fixture' });
  const before = game.read('.wing/revisions.json');
  const snapshot = memory.planRevisionSnapshot;
  memory.planRevisionSnapshot = () => {
    throw new Error('snapshot unavailable');
  };
  await assert.rejects(remake, /snapshot unavailable/);
  assert.equal(game.read('.wing/revisions.json'), before);
  assert.equal(game.read('src/rules.ts'), FIRST['src/rules.ts']);
  assert.equal(game.read('.wing/steps/01.md'), 'former step');
  memory.planRevisionSnapshot = snapshot;
  await remake();
  for (const name of [
    'plan.json',
    'design.md',
    'wing.game.json',
    '.wing/journal.md',
    '.wing/steps/01.md',
    'src/rules.ts'
  ])
    assert.equal(game.read(name), null, name);
  assert.equal(game.read('assets/hero-upload-42.png'), 'my picture');
  assert.equal(game.read('design/look.png'), 'my reference');
  assert.equal(game.read('assets/.DS_Store'), 'finder');
  assert.equal(game.read('src/.gitkeep'), 'preserved');
  assert.equal(game.read('tests/.cache/plan.json'), 'private');
  assert.equal(game.project().revision, 2);
  await game.back(1);
  assert.equal(game.read('src/rules.ts'), FIRST['src/rules.ts']);
  assert.deepEqual(JSON.parse(game.read('plan.json')), FIRST['plan.json']);
  await game.back(2);
  assert.equal(game.project().plan, undefined);
  assert.equal(game.read('plan.json'), null);
  assert.equal(game.read('assets/hero-upload-42.png'), 'my picture');
});

test('a legacy single-file game needs no pre-existing modules, roadmap or history to regenerate', async t => {
  const { AgentOrchestrator } = await import('../server/agent-orchestrator.mjs');
  const game = await bay(t);
  game.write({
    'wing.project.json': { id: 'bay', title: '海湾拾贝', width: 960, height: 540, mode: '2d' },
    'game.mjs': 'export const game = 1;',
    'assets/.DS_Store': 'leave me',
    'assets/portrait.png': 'existing picture'
  });
  const writer = new AgentOrchestrator({ memory: game.app.memory, gamesRoot: game.gamesRoot });
  const gameMjs = fs.readFileSync(path.join(import.meta.dirname, 'fixtures/games/catch-the-moon/game.mjs'), 'utf8');
  writer.writeNewGame = async () => ({ spec: { gameMjs, slots: [] }, engineUsed: 'fixture' });
  await writer.regenerateProject({ projectId: 'bay', prompt: '重新生成' });
  assert.equal(game.project().revision, 2);
  assert.ok(game.read('src/main.ts'));
  assert.equal(game.read('assets/.DS_Store'), 'leave me');
  assert.equal(game.read('assets/portrait.png'), 'existing picture');
});

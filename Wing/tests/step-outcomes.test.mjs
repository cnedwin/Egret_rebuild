// SPDX-License-Identifier: Apache-2.0
// What becomes of a step that does not simply go well, through a Wing server: one there is nothing to build of, one an
// earlier step had built, one the creator changed the game beside, one whose work cannot be joined with theirs, and a
// new game that fails after some of its steps.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { isolateWingHome } from './wing-home.mjs';
import { startWing } from './wing-with-agent.mjs';

const wingHome = isolateWingHome();

const PLAN = {
  kind: 'collecting',
  scale: '一片海湾',
  systems: [
    { name: '拾贝', what: '退潮时拾起贝壳' },
    { name: '潮汐', what: '涨潮前回到岸上' }
  ],
  milestones: [
    { title: '拾贝壳', build: '在退潮的沙滩上拾贝壳', systems: ['拾贝'], pass: ['五分钟里拾得满八枚'] },
    { title: '涨潮会赶人', build: '在海水到之前回到岸上', systems: ['潮汐'], pass: ['认真玩能撑过三次涨潮'] },
    { title: '图鉴和收尾', build: '集齐八种，有开头有结尾', systems: ['拾贝'], pass: ['图鉴能翻满'] }
  ]
};

/** A folder for what a test tells the stand-in for its agent. */
const files = () => fs.mkdtempSync(path.join(wingHome, 'outcomes-'));

/** Waits until `check` gives something, while `work` is under way: work that has ended will not bring it. */
async function during(work, check) {
  let ended = false;
  work.then(
    () => (ended = true),
    () => (ended = true)
  );
  for (;;) {
    const found = await check();
    if (found) return found;
    if (ended) assert.fail(`it ended first: ${JSON.stringify(await work).slice(0, 400)}`);
    await new Promise(resolve => setTimeout(resolve, 10));
  }
}

test('a step there is nothing to build of is answered, and neither the game nor its versions change', async t => {
  const wing = await startWing(t, null, { preferredBrain: 'builtin-synth' });
  const { project, status, error } = await wing.call('/api/projects/spark-create', { brief: '在海湾里拾贝壳' });
  assert.equal(status, 200, error);
  const dir = path.join(wing.gamesRoot, project.id);
  // The game has the plan of one an agent began in a folder of its own.
  const file = path.join(dir, 'wing.project.json');
  const milestones = PLAN.milestones.map((milestone, index) => ({ ...milestone, done: index === 0 }));
  fs.writeFileSync(path.join(dir, 'plan.json'), JSON.stringify(PLAN));
  fs.writeFileSync(
    file,
    JSON.stringify({ ...JSON.parse(fs.readFileSync(file, 'utf8')), plan: { ...PLAN, milestones } })
  );
  const kept = ['wing.project.json', 'tuning.json', 'plan.json', 'src/main.ts', '.wing/revisions.json'];
  const bytes = () => kept.map(name => fs.readFileSync(path.join(dir, name), 'utf8'));
  const before = bytes();
  const builds = (await wing.call('/api/builds')).recent.length;

  const ask = body => wing.call(`/api/projects/${project.id}/iterate`, body);
  for (const [request, told] of [
    // The built-in mode turns the numbers of a game, and had answered a step with one of them.
    [{ prompt: '继续搭建第 2 步：涨潮会赶人', milestone: 1 }, /搭建步骤要由 AI 来写代码.*这次没有动游戏/],
    [{ prompt: '贝壳太难找，继续搭建' }, /搭建步骤要由 AI 来写代码/],
    [{ prompt: '继续搭建第 1 步：拾贝壳', milestone: 0 }, /第 1 步「拾贝壳」已经做好了。下一步是第 2 步「涨潮会赶人」/],
    [{ prompt: '做第三步' }, /第 3 步「图鉴和收尾」排在它后面/],
    [{ prompt: '继续搭建第 2 步：灯塔', milestone: 1 }, /路线图已经改过，「灯塔」不在上面了/]
  ]) {
    const answer = await ask(request);
    assert.deepEqual([answer.status, answer.answered], [200, true], answer.error);
    assert.match(answer.assistantMessage.text, told);
    assert.equal(answer.project.revision, 1);
    // Both are in the chat, as the creator would look for them there.
    const [asked, said] = answer.bundle.chat.slice(-2);
    assert.deepEqual([asked.role, asked.text], ['user', request.prompt]);
    assert.deepEqual([said.role, said.text], ['assistant', answer.assistantMessage.text]);
  }
  assert.deepEqual(bytes(), before);
  assert.equal((await wing.call('/api/builds')).recent.length, builds, 'nothing was built');

  // A step is known by its name on the roadmap too: another window had put it elsewhere since.
  const roadmap = change => wing.call(`/api/projects/${project.id}/roadmap`, change);
  const skipped = await roadmap({ action: 'skip', index: 1, title: '图鉴和收尾' });
  assert.equal(skipped.status, 200, skipped.error);
  const read = JSON.parse(fs.readFileSync(file, 'utf8')).plan;
  assert.deepEqual(
    [read.milestones.map(step => step.title), read.aside.map(step => step.title)],
    [['拾贝壳', '涨潮会赶人'], ['图鉴和收尾']]
  );
  const gone = await roadmap({ action: 'skip', index: 1, title: '图鉴和收尾' });
  assert.deepEqual([gone.status, gone.code], [409, 'ROADMAP_CHANGED']);
  assert.match(gone.error, /「图鉴和收尾」不在原来的位置了，请刷新后再试/);
});

test('what the creator changes while a step is built stays, and is told as theirs', async t => {
  const own = files();
  const [plan, turn, began, go] = ['plan.json', 'turn.mjs', 'began', 'go'].map(name => path.join(own, name));
  fs.writeFileSync(plan, JSON.stringify(PLAN));
  fs.writeFileSync(
    turn,
    `import fs from 'node:fs';
const wait = async () => {
  fs.writeFileSync(${JSON.stringify(began)}, '');
  while (!fs.existsSync(${JSON.stringify(go)})) await new Promise(resolve => setTimeout(resolve, 10));
  fs.rmSync(${JSON.stringify(go)});
};
const turns = [
  ['Build milestone 2 of 3 of plan.json', '涨潮会把人赶回岸上', () => {
    const tuning = JSON.parse(fs.readFileSync('tuning.json', 'utf8'));
    tuning.parameters[0].value = 5;
    fs.writeFileSync('tuning.json', JSON.stringify(tuning));
    fs.writeFileSync('src/tide.ts', 'export const tide = 3;\\n');
    fs.appendFileSync('src/main.ts', '// the tide\\n');
  }],
  ['Build milestone 3 of 3 of plan.json', '前面已经做好：图鉴在第 1 步就能翻了', () => {}],
  ['沙子再细一点', '沙子更细了', () => fs.appendFileSync('src/main.ts', '// finer sand\\n')],
  ['贝壳再亮一点', '贝壳更亮了', () => fs.appendFileSync('src/main.ts', '// brighter shells\\n')]
];
export default async specification => {
  for (const [index, [asked, reply, write]] of turns.entries()) {
    if (!specification.includes(asked)) continue;
    // Asked again of the same, as a round of a review does, it has nothing to add.
    const did = ${JSON.stringify(began)} + index;
    if (fs.existsSync(did)) return reply;
    fs.writeFileSync(did, '');
    write();
    await wait();
    return reply;
  }
};
`
  );
  const wing = await startWing(t, { FAKE_AGENT_PLAN_FILE: plan, FAKE_AGENT_TURN: turn });
  const created = await wing.call('/api/projects/spark-create', { brief: '在海湾里拾贝壳' });
  assert.equal(created.status, 200, created.error);
  const { id } = created.project;
  const dir = path.join(wing.gamesRoot, id);
  const read = name => JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'));
  /** Asks for `request`, and has `change` happen while the agent works on it. */
  const meanwhile = async (request, change) => {
    const asked = wing.call(`/api/projects/${id}/iterate`, request);
    await during(asked, () => fs.existsSync(began));
    fs.rmSync(began);
    await change();
    fs.writeFileSync(go, '');
    return asked;
  };

  // The agent and the creator both move the speed: it stays where the creator left it, and is not told as moved by the
  // agent, which they could have wanted back.
  const grown = await meanwhile({ prompt: '继续搭建' }, async () => {
    const moved = await wing.call(`/api/projects/${id}/tuning`, { values: { speed: 4.5 } });
    assert.equal(moved.status, 200, moved.error);
  });
  assert.equal(grown.status, 200, grown.error);
  assert.equal(read('tuning.json').parameters[0].value, 4.5);
  const reply = grown.assistantMessage.text;
  assert.match(reply, /✋[^\n]*「速度」，按你改的留下了/);
  assert.doesNotMatch(reply, /原有内容也变了|3 → 5/);
  // What is told of the game to whoever builds the next step is as the game is by now, and by the name it has by then.
  const bible = () => fs.readFileSync(path.join(dir, '.wing', 'bible.md'), 'utf8');
  assert.match(bible(), /^- \*\*工程架构\*\*：.*`src\/tide\.ts`/m);

  // An earlier step had brought all of the last one: it is built, and the whole game is checked and on record as whole.
  // The name the creator gave the game meanwhile had gone back to the old one.
  const last = await meanwhile({ prompt: '继续搭建' }, async () => {
    const named = await wing.call(`/api/projects/${id}/rename`, { title: '月光海湾' });
    assert.equal(named.status, 200, named.error);
  });
  assert.equal(last.status, 200, last.error);
  assert.match(last.assistantMessage.text, /第 3 步「图鉴和收尾」前面已经做好，这次没有改动，在路线图上记为做完/);
  assert.deepEqual([last.project.title, last.project.revision], ['月光海湾', 2]);
  assert.equal(read('wing.project.json').title, '月光海湾');
  assert.match(bible(), /^# 《月光海湾》作品活体设定集\n/);
  assert.deepEqual(
    read('wing.project.json').plan.milestones.map(step => step.done),
    [true, true, true]
  );
  const { health } = await wing.call(`/api/projects/${id}/health`);
  assert.deepEqual([health.lastBuild.complete, health.lastBuild.builds, health.tests.passed], [true, 3, 1]);

  // Both wrote the same module: neither is lost. What the agent wrote lies beside the games, the latest few of its like.
  const aside = () => fs.readdirSync(wing.gamesRoot).filter(name => name.startsWith('.wing-conflict-'));
  for (const age of [1, 2, 3, 4, 5]) {
    const old = path.join(wing.gamesRoot, `.wing-conflict-old-${age}`);
    fs.mkdirSync(old);
    const at = new Date(Date.now() - age * 60_000);
    fs.utimesSync(old, at, at);
  }
  const main = path.join(dir, 'src', 'main.ts');
  const refused = await meanwhile({ prompt: '沙子再细一点' }, () => fs.appendFileSync(main, '// by hand\n'));
  assert.equal(refused.status, 409);
  const [, copy] = /AI 写好的那一份留在 (.+)（最多留最近 5 份）$/.exec(refused.error) ?? [];
  assert.ok(copy, refused.error);
  assert.match(fs.readFileSync(path.join(copy, 'src', 'main.ts'), 'utf8'), /\/\/ finer sand\n$/);
  assert.match(fs.readFileSync(main, 'utf8'), /\/\/ by hand\n$/);
  assert.doesNotMatch(wing.calls().at(-1).specification, /海湾拾贝/);
  assert.deepEqual(
    aside().sort(),
    [path.basename(copy), ...[1, 2, 3, 4].map(age => `.wing-conflict-old-${age}`)].sort()
  );

  // Another agent, over MCP, wrote the next version of the game meanwhile: none of this one's files go back into it.
  const late = await meanwhile({ prompt: '贝壳再亮一点' }, () => {
    const file = path.join(dir, 'wing.project.json');
    fs.writeFileSync(file, JSON.stringify({ ...read('wing.project.json'), revision: 3 }));
  });
  assert.equal(late.status, 409);
  assert.match(late.error, /^制作期间游戏换到了别的版本，未提交候选。AI 写好的那一份留在 /);
  assert.match(fs.readFileSync(main, 'utf8'), /\/\/ by hand\n$/);
});

test('a new game that fails after some of its steps keeps them, and is gone on with', async t => {
  const own = files();
  const [plan, turn, mended] = ['plan.json', 'turn.mjs', 'mended'].map(name => path.join(own, name));
  fs.writeFileSync(plan, JSON.stringify({ ...PLAN, milestones: PLAN.milestones.slice(0, 2) }));
  // The second step leaves a file of the game that cannot be read, and no turn after it puts that right.
  fs.writeFileSync(
    turn,
    `import fs from 'node:fs';
export default async specification => {
  if (fs.existsSync(${JSON.stringify(mended)})) return;
  if (specification.includes('MILESTONE 2 of 2')) fs.writeFileSync('tables.json', '{ "shells": ');
  else if (!specification.startsWith('Wing')) return;
  return '写好了';
};
`
  );
  const wing = await startWing(t, { FAKE_AGENT_PLAN_FILE: plan, FAKE_AGENT_TURN: turn });
  const failed = await wing.call('/api/projects/spark-create', {
    brief: '在海湾里拾贝壳',
    choices: { build: 'whole' }
  });
  assert.equal(failed.status, 502, failed.error);
  assert.match(
    failed.error,
    /^按你的描述生成游戏没有完成（.*tables\.json.*做好的 2 步都留着，点「继续这次制作」接着做。$/
  );
  const [job] = (await wing.call('/api/builds')).recent;
  assert.deepEqual([job.state, job.resumable], ['failed', true]);
  assert.deepEqual(
    fs.readdirSync(wing.gamesRoot).filter(name => name.startsWith('studio-')).length,
    1,
    'its folder is kept'
  );

  fs.writeFileSync(mended, '');
  const resumed = await wing.call(`/api/builds/${job.id}/resume`, {});
  assert.equal(resumed.status, 200, resumed.error);
  assert.deepEqual(
    resumed.project.plan.milestones.map(step => step.done),
    [true, true]
  );
  assert.deepEqual(
    fs.readdirSync(wing.gamesRoot).filter(name => name.startsWith('studio-')),
    []
  );
});

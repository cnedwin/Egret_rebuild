// SPDX-License-Identifier: Apache-2.0
// A game built one step at a time through a Wing server, with a stand-in for the local agent: what each step is asked,
// what the creator hears of it, what a step may change of the plan, and what going back to an earlier version undoes.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { encodeRgbaToPng } from '../server/atlas-baker.mjs';
import { isolateWingHome } from './wing-home.mjs';
import { startWing } from './wing-with-agent.mjs';

const wingHome = isolateWingHome();

const CARDS = {
  milestones: [
    {
      title: '拾贝壳',
      build: '在退潮的沙滩上走动，把贝壳拾进篮子',
      systems: ['拾贝'],
      pass: ['五分钟里拾得满八枚'],
      lazy: '站着不动，一枚也拾不到',
      trial: '拾起一枚时，看手感脆不脆',
      leave: '涨潮，放在第 2 步'
    },
    {
      title: '涨潮会赶人',
      build: '海水一轮比一轮快，要在它到之前回到岸上',
      systems: ['潮汐'],
      pass: ['认真玩能撑过三次涨潮'],
      lazy: '站在水边不动，撑不过第二次涨潮',
      trial: '最后一次涨潮时，看心里慌不慌',
      leave: '图鉴，放在第 3 步'
    },
    { title: '图鉴和收尾', build: '集齐八种，有开头有结尾', systems: ['拾贝'], pass: ['图鉴能翻满'] }
  ],
  minutes: { run: 5, whole: 40 },
  decided: [{ what: '会存进度', instead: '每次从头来' }],
  later: ['夜里的海滩']
};

test('each step is asked by its card, tells what to try, and can be taken back with its plan', async t => {
  const files = fs.mkdtempSync(path.join(wingHome, 'steps-plans-'));
  const planFile = path.join(files, 'plan.json');
  const stepFile = path.join(files, 'step.json');
  fs.writeFileSync(planFile, JSON.stringify(CARDS));
  // The first step keeps the plan as it is.
  fs.writeFileSync(stepFile, JSON.stringify({ kind: 'collecting', scale: '一片海湾', systems: [], ...CARDS }));
  const wing = await startWing(t, { FAKE_AGENT_PLAN_FILE: planFile, FAKE_AGENT_STEP_PLAN_FILE: stepFile });

  const photo = `data:image/png;base64,${encodeRgbaToPng(2, 2, Buffer.alloc(16, 200)).toString('base64')}`;
  const created = await wing.call('/api/projects/spark-create', {
    brief: '在海湾里拾贝壳，带着我的猫一起',
    attachments: [{ name: '我的猫.png', mimeType: 'image/png', dataUrl: photo, use: 'subject' }]
  });
  assert.equal(created.status, 200, created.error);
  const { id } = created.project;
  const dir = path.join(wing.gamesRoot, id);

  // The first step is asked by its card, and for nothing of the steps after it.
  const first = wing.calls().find(call => /^MILESTONE 1 of 3/.test(call.specification)).specification;
  assert.match(first, /It is done when:\n- 五分钟里拾得满八枚/);
  assert.match(first, /The laziest way to play, and how far it gets at most: 站着不动，一枚也拾不到/);
  assert.match(first, /What it leaves out, and when that comes: 涨潮，放在第 2 步/);
  assert.match(first, /design\/subject-1\.png`: someone or something in the game/);
  assert.match(first, /That is the whole game's: bring the rows this milestone needs/);
  assert.doesNotMatch(first, /图鉴能翻满|Before you build, write in this milestone's card/);
  // The photo says who is in the game; it is none of the game's art.
  assert.ok(fs.existsSync(path.join(dir, 'design', 'subject-1.png')));
  assert.ok(!fs.readdirSync(path.join(dir, 'assets')).some(name => /subject|我的猫/.test(name)));

  // The plan the workbench shows holds the cards, and the reply what to try and what was settled for the creator.
  const { plan } = created.project;
  assert.deepEqual(plan.milestones[1], { ...CARDS.milestones[1], done: false });
  assert.deepEqual([plan.minutes, plan.decided, plan.later], [CARDS.minutes, CARDS.decided, CARDS.later]);
  const opened = await wing.call(`/api/projects/${id}`);
  const told = opened.chat.at(-1).text;
  assert.match(told, /请你先试这一下\*\*：拾起一枚时，看手感脆不脆/);
  assert.match(told, /会存进度/);
  assert.match(told, /还没测过的偷懒玩法\*\*：站着不动/);
  assert.match(told, /夜里的海滩/);
  // What the creator does next is told first, and how the game was made last.
  const order = ['**操作**', '**请你先试这一下**', '**替你定的**', '**下一步**', '**上线准备**', '**驱动内核**'];
  const places = order.map(name => told.indexOf(name));
  assert.ok(!places.includes(-1), told);
  assert.deepEqual(
    places,
    places.toSorted((a, b) => a - b)
  );
  // What the steps to come bring is not counted as missing of the first.
  assert.match(told, /\*\*上线准备\*\*：现在[^\n]*，另外 \d+ 项留给后面几步/);
  // The bible is told to whoever changes the game later, and written once: it says nothing of how far the game is built.
  const bible = fs.readFileSync(path.join(dir, '.wing', 'bible.md'), 'utf8');
  assert.match(bible, /\*\*规模\*\*：/);
  assert.doesNotMatch(bible, /搭建步骤|下一步|请你先试/);
  const card = opened.coDirectorCards.find(entry => entry.kind === 'milestone');
  assert.deepEqual([card.milestone, card.title], [1, `搭建「${CARDS.milestones[1].title}」`]);

  // The next step, with what the creator had written: asked with its card and their words. Its builder puts right a
  // card after it, which holds, and moves the steps about, which does not.
  const moved = structuredClone(CARDS);
  moved.milestones[2].pass = ['图鉴能翻满八页'];
  moved.milestones.reverse();
  fs.writeFileSync(stepFile, JSON.stringify({ kind: 'collecting', scale: '两片海湾', systems: [], ...moved }));
  const building = wing.call(`/api/projects/${id}/iterate`, {
    prompt: card.actionPrompt,
    milestone: card.milestone,
    words: '拾贝的声音太闷了'
  });
  // Meanwhile the roadmap waits: a change would be lost under the plan the build brings back.
  while (!(await wing.call('/api/builds')).running.some(build => build.projectId === id)) {
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  const refused = await wing.call(`/api/projects/${id}/roadmap`, { action: 'add', title: '夜里的海滩' });
  assert.deepEqual([refused.status, refused.code], [409, 'BUILD_RUNNING']);
  assert.match(refused.error, /等这一步做完再改路线图/);
  // So do the version of the game and that of its engine: the step comes back to the game it began with. A look at what
  // going back would change does no harm, and the game's name is the creator's to change at any time.
  const going = await wing.call(`/api/projects/${id}/rollback`, { revision: 1 });
  assert.deepEqual([going.status, going.code], [409, 'BUILD_RUNNING']);
  assert.match(going.error, /等这一步做完或先停止，再回退/);
  assert.equal((await wing.call(`/api/projects/${id}/rollback`, { revision: 1, preview: true })).status, 200);
  const engine = await wing.call(`/api/projects/${id}/engine`, { engine: 'builtin' });
  assert.deepEqual([engine.status, engine.code], [409, 'BUILD_RUNNING']);
  const named = await wing.call(`/api/projects/${id}/rename`, { title: '月光海湾' });
  assert.equal(named.status, 200, named.error);
  const grown = await building;
  assert.equal(grown.status, 200, grown.error);
  assert.equal(grown.project.title, '月光海湾');
  const second = wing.calls().findLast(call => /Build milestone 2 of 3/.test(call.specification)).specification;
  assert.match(second, /认真玩能撑过三次涨潮/);
  assert.match(second, /The creator played what is built and says this[^\n]*拾贝的声音太闷了/);
  assert.match(second, /What the game has now/);
  const { milestones, scale } = grown.project.plan;
  assert.deepEqual(
    milestones.map(milestone => [milestone.title, milestone.done]),
    [
      ['拾贝壳', true],
      ['涨潮会赶人', true],
      ['图鉴和收尾', false]
    ]
  );
  assert.deepEqual(milestones[2].pass, ['图鉴能翻满八页']);
  assert.notEqual(scale, '两片海湾');
  const reply = grown.assistantMessage.text;
  assert.match(reply, /第 2 步「涨潮会赶人」已搭建/);
  assert.match(reply, /请你先试这一下\*\*：最后一次涨潮时，看心里慌不慌/);
  assert.match(reply, /「图鉴和收尾」怎样才算好，把“图鉴能翻满”改成了“图鉴能翻满八页”/);
  assert.match(reply, /AI 想改步骤的次序或数目，Wing 没有收/);
  assert.match(reply, /AI 想改这款游戏的规模或时长，Wing 没有收/);
  assert.doesNotMatch(reply, /怎样才算好\*\*：AI 想/);
  assert.match((await wing.call(`/api/projects/${id}`)).chat.at(-2).text, /拾贝的声音太闷了/);

  // What each step was asked, answered and checked is there to read, and only under its own title.
  const { records } = await wing.call(`/api/projects/${id}/steps?title=${encodeURIComponent('涨潮会赶人')}`);
  assert.equal(records.length, 1);
  assert.match(
    records[0].text,
    /# 第 2 步：涨潮会赶人[\s\S]*拾贝的声音太闷了[\s\S]*## AI 的回答\n\n涨潮会把人赶回岸上/
  );
  assert.equal((await wing.call(`/api/projects/${id}/steps?title=nothing`)).records.length, 0);

  // Going back to the version before takes the step off the roadmap again, with the card it changed.
  const scope = await wing.call(`/api/projects/${id}/rollback`, { revision: 1, preview: true });
  assert.ok(scope.restored.includes('plan.json'));
  const back = await wing.call(`/api/projects/${id}/rollback`, { revision: 1, baseline: scope.baseline });
  assert.equal(back.status, 200, back.error);
  assert.deepEqual(
    back.bundle.project.plan.milestones.map(milestone => milestone.done),
    [true, false, false]
  );
  const written = JSON.parse(fs.readFileSync(path.join(dir, 'plan.json'), 'utf8'));
  assert.deepEqual(written.milestones[2].pass, ['图鉴能翻满']);

  // Said in the creator's own words, the next step is asked the same way.
  fs.writeFileSync(stepFile, JSON.stringify({ kind: 'collecting', scale: '一片海湾', systems: [], ...CARDS }));
  const again = await wing.call(`/api/projects/${id}/iterate`, { prompt: '贝壳太难找，继续搭建' });
  assert.equal(again.status, 200, again.error);
  assert.equal(again.project.plan.milestones[1].done, true);
  const asked = wing.calls().findLast(call => /Build milestone 2 of 3/.test(call.specification)).specification;
  assert.match(asked, /The creator played what is built and says this[^\n]*贝壳太难找/);

  // The reply says how to take the step back, and taken back so, all it changed goes at once.
  assert.match(again.assistantMessage.text, /不满意这一步\*\*[^\n]*撤销上次 AI 修改/);
  const now = await wing.call(`/api/projects/${id}`);
  assert.ok(now.agentChange.files.includes('wing.project.json'));
  const undone = await wing.call(`/api/projects/${id}/agent-change`, now.agentChange, {
    'x-wing-project-key': now.project.projectKey
  });
  assert.equal(undone.status, 200, undone.error);
  assert.equal(undone.bundle.project.plan.milestones[1].done, false);
  // What was found of the step that is gone is not told of the game as it is now.
  const { health } = await wing.call(`/api/projects/${id}/health`);
  assert.equal(health.tests, null);
});

test('a step written in patches says what was not checked of it, and is on record like any other', async t => {
  const wing = await startWing(t, {}, { studio: false });
  const { project, status, error } = await wing.call('/api/projects/spark-create', { brief: '在海湾里拾贝壳' });
  assert.equal(status, 200, error);
  const dir = path.join(wing.gamesRoot, project.id);
  // The game has the plan of one an agent began in a folder of its own.
  const plan = { kind: 'collecting', scale: '一片海湾', systems: [], ...CARDS };
  const file = path.join(dir, 'wing.project.json');
  const milestones = CARDS.milestones.map((milestone, index) => ({ ...milestone, done: index === 0 }));
  fs.writeFileSync(path.join(dir, 'plan.json'), JSON.stringify(plan));
  fs.writeFileSync(
    file,
    JSON.stringify({ ...JSON.parse(fs.readFileSync(file, 'utf8')), plan: { ...plan, milestones } })
  );
  // The first step brought a rule and its test, and the change breaks neither.
  fs.mkdirSync(path.join(dir, 'tests'), { recursive: true });
  const holds = value =>
    `import test from 'node:test';\nimport assert from 'node:assert/strict';\ntest('the bay holds', () => assert.ok(${value}));\n`;
  fs.writeFileSync(path.join(dir, 'tests', 'bay.test.ts'), holds(true));
  const opening = 'setup(game, wing) {';
  const patch = {
    file: 'src/scenes/stage.scene.ts',
    search: opening,
    replace: `${opening}\n    // The tide comes in.`
  };
  fs.writeFileSync(wing.answer, JSON.stringify({ summary: '涨潮会把人赶回岸上', patches: [patch] }));

  const grown = await wing.call(`/api/projects/${project.id}/iterate`, {
    prompt: '继续搭建第 2 步：涨潮会赶人',
    milestone: 1,
    words: '拾贝的声音太闷了'
  });
  assert.equal(grown.status, 200, grown.error);
  assert.equal(grown.project.plan.milestones[1].done, true);
  const reply = grown.assistantMessage.text;
  assert.match(reply, /第 2 步「涨潮会赶人」已搭建/);
  assert.match(reply, /没有试玩，也没有独立评审，后面几步的说明没有跟着改/);
  // Said once: the line of the change itself had said it too.
  assert.equal(reply.match(/试玩/g).length, 1);
  // Codex is there, and writes in patches because the creator turned its working in a folder off.
  assert.match(reply, /在「AI 模型中心」勾上「工作区」才会做/);
  assert.match(reply, /规则测试\*\*：1 个全部通过/);
  assert.match(
    wing.calls().at(-1).specification,
    /You can change only the modules shown to you|You can change the modules shown to you and the values of `tuning`/
  );
  const { records } = await wing.call(`/api/projects/${project.id}/steps?title=${encodeURIComponent('涨潮会赶人')}`);
  assert.equal(records.length, 1);
  assert.match(
    records[0].text,
    /认真玩能撑过三次涨潮[\s\S]*拾贝的声音太闷了[\s\S]*## AI 的回答\n\n涨潮会把人赶回岸上[\s\S]*规则测试[\s\S]*没有试玩/
  );
  const { health } = await wing.call(`/api/projects/${project.id}/health`);
  assert.equal(health.tests.passed, 1);

  // A later change that breaks the rule is told, and so is one that never came to be.
  fs.writeFileSync(path.join(dir, 'tests', 'bay.test.ts'), holds(false));
  const lines = '    // The tide comes in.';
  fs.writeFileSync(
    wing.answer,
    JSON.stringify({ summary: '海水更快了', patches: [{ ...patch, search: lines, replace: `${lines} Fast.` }] })
  );
  const faster = await wing.call(`/api/projects/${project.id}/iterate`, { prompt: '海水再快一点' });
  assert.equal(faster.status, 200, faster.error);
  assert.match(faster.assistantMessage.text, /规则测试\*\*：1 个里有 1 个没有通过（the bay holds）/);
  fs.writeFileSync(wing.answer, JSON.stringify({ summary: 'x', patches: [{ ...patch, search: 'no such line' }] }));
  const failed = await wing.call(`/api/projects/${project.id}/iterate`, { prompt: '继续搭建' });
  assert.equal(failed.status, 502);
  assert.match(failed.error, /^搭建第 3 步「图鉴和收尾」没有完成/);
  const { records: tried } = await wing.call(
    `/api/projects/${project.id}/steps?title=${encodeURIComponent('图鉴和收尾')}`
  );
  assert.equal(tried.length, 1);
  assert.match(tried[0].text, /OpenAI Codex CLI[\s\S]*没有做完[\s\S]*图鉴能翻满/);

  // A version kept before the roadmap went with it goes back without it, and the creator is told beforehand.
  const history = path.join(dir, '.wing', 'revisions.json');
  const kept = JSON.parse(fs.readFileSync(history, 'utf8'));
  for (const revision of kept.revisions) delete revision.roadmap;
  fs.writeFileSync(history, JSON.stringify(kept));
  const old = await wing.call(`/api/projects/${project.id}/rollback`, { revision: 1, preview: true });
  assert.equal(old.status, 200, old.error);
  assert.deepEqual([old.roadmapStays, old.restored.includes('plan.json')], [true, false]);
});

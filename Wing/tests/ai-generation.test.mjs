// SPDX-License-Identifier: Apache-2.0
// A new game and an edit are written by the creator's AI. When that AI is missing or fails, the API answers with a
// code and makes nothing in its place. With no AI at all, Wing names the offline genre it used, and the game is named
// in the creator's own words.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { text } from 'node:stream/consumers';
import test from 'node:test';
import { samePhysicalPath } from '../../tools/lib/file-identity.mjs';
import { autoBones, motionDirection, motionLead, bindPortrait } from '../server/character-motion.mjs';
import { AgentOrchestrator, creatorChoices } from '../server/agent-orchestrator.mjs';
import { encodeRgbaToPng } from '../server/atlas-baker.mjs';
import { isGame3d } from '../server/creation-format.mjs';
import {
  tryRunLocalAgentCli,
  agentFailure,
  answerMilestones,
  describeAgentCommand,
  readAgentEvent
} from '../server/local-agents.mjs';
import { inferRichGameBlueprint } from '../server/gameplay-dna-library.mjs';
import { createWingServer } from '../server/index.mjs';
import { referenceGuard } from '../server/design-folder.mjs';
import { createModelDesigns } from '../server/model-design.mjs';
import { findAppBundledCli } from '../server/multimodal-byok.mjs';
import { isolateAgentDiscovery } from './wing-with-agent.mjs';

const wingDir = path.resolve(import.meta.dirname, '..');
// Early single-file Wing games, kept as fixtures: a game the AI is said to have written, and a project to edit.
const fixtureGames = path.join(wingDir, 'tests', 'fixtures', 'games');
const FISHING_BRIEF =
  '一个写实3D加二次元渲染的游戏，玩家在海边开船到处移动，海里随机出现一些鱼口，玩家下网有概率捞到鱼，鱼的种类很多，由低到高，还有收集系统和成就系统。';

const emptyFolder = isolateAgentDiscovery();

function tempDir(t, name) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `wing-${name}-`));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/** A workbench with its own home, AI settings and a copy of one game. */
async function startWing(t, providers) {
  const home = tempDir(t, 'ai-home');
  const previousHome = process.env.EGRET_WING_HOME;
  process.env.EGRET_WING_HOME = home;
  // These cases are of the agents that answer in one message; tests/game-studio.test.mjs covers the studio.
  if (providers)
    fs.writeFileSync(path.join(home, 'providers.local.json'), JSON.stringify({ studio: false, ...providers }));
  const gamesRoot = path.join(home, 'games');
  fs.cpSync(path.join(fixtureGames, 'catch-the-moon'), path.join(gamesRoot, 'catch-the-moon'), { recursive: true });
  const app = await createWingServer({ gamesRoot, port: 0, modelModules: false });
  t.after(async () => {
    await app.close();
    if (previousHome === undefined) delete process.env.EGRET_WING_HOME;
    else process.env.EGRET_WING_HOME = previousHome;
  });
  const call = async (route, body) => {
    const res = await fetch(app.url + route, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    return { status: res.status, ...(await res.json()) };
  };
  return { call, url: app.url, gamesRoot, projects: () => fs.readdirSync(gamesRoot).sort() };
}

/** Collects the progress the workbench is sent, as the editor's socket receives it. */
async function watchProgress(t, url) {
  const { WebSocket } = await import('ws');
  const socket = new WebSocket(url.replace(/^http/, 'ws') + '/ws', { origin: url });
  const progress = [];
  socket.on('message', raw => {
    const message = JSON.parse(raw);
    if (message.event === 'agent-progress') progress.push(message);
  });
  await new Promise((resolve, reject) => {
    socket.once('open', resolve);
    socket.once('error', reject);
  });
  t.after(() => socket.close());
  return progress;
}

/**
 * A local agent at a path of its own, which fails, is not signed in or answers with a game, and records what it was
 * given. Each agent carries its own mode, so two can run in one test. `gameMjs` replaces the game it writes, and `fix`
 * is the patches it answers with when Wing asks it to repair what the engine check found.
 */
function fakeAgent(t, mode, name = 'codex', { gameMjs, fix, slots = [] } = {}) {
  const dir = tempDir(t, 'ai-agent');
  const script = path.join(wingDir, 'tests', 'fixtures', 'fake-agent.mjs');
  const log = path.join(dir, 'log.jsonl');
  const game = path.join(dir, 'game.json');
  const env = { FAKE_AGENT_MODE: mode, FAKE_AGENT_LOG: log, FAKE_AGENT_GAME: game };
  if (fix) {
    env.FAKE_AGENT_FIX_FILE = path.join(dir, 'fix.json');
    fs.writeFileSync(env.FAKE_AGENT_FIX_FILE, JSON.stringify(fix));
  }
  let bin;
  if (process.platform === 'win32') {
    bin = path.join(dir, name + '.cmd');
    const sets = Object.entries(env).map(([key, value]) => `@set "${key}=${value}"\r\n`);
    fs.writeFileSync(bin, `${sets.join('')}@"${process.execPath}" "${script}" %*\r\n`);
  } else {
    bin = path.join(dir, name);
    const exports = Object.entries(env).map(([key, value]) => `${key}='${value}'`);
    fs.writeFileSync(bin, `#!/bin/sh\nexport ${exports.join(' ')}\nexec "${process.execPath}" "${script}" "$@"\n`, {
      mode: 0o755
    });
  }
  fs.writeFileSync(
    game,
    JSON.stringify({
      title: '海边捕鱼图鉴',
      subtitle: '开船、下网、收集每一种鱼',
      controls: '方向键开船，空格下网',
      summary: '海边捕鱼的首玩版本',
      gameMjs: gameMjs ?? fs.readFileSync(path.join(fixtureGames, 'catch-the-moon', 'game.mjs'), 'utf8'),
      slots
    })
  );
  const calls = () =>
    fs
      .readFileSync(log, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map(line => JSON.parse(line));
  return { bin, calls, given: () => calls()[0], answerFile: game };
}

/** Four views, each with something in it, as the preview dialog draws them. */
function fourViews() {
  const rgba = Buffer.alloc(1000 * 720 * 4, 255);
  for (let y = 0; y < 720; y++)
    for (let x = 0; x < 1000; x++)
      if (x % 500 > 200 && y % 360 > 100) rgba.fill(40, (y * 1000 + x) * 4, (y * 1000 + x) * 4 + 3);
  return rgba.toString('base64');
}

test('the Codex and Claude apps install their agents where Wing finds the newest build', t => {
  const local = tempDir(t, 'ai-localappdata');
  const place = (file, seconds) => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, '');
    fs.utimesSync(file, seconds, seconds);
    return file;
  };
  place(path.join(local, 'OpenAI', 'Codex', 'bin', 'old', 'codex.exe'), 1_000);
  const codex = place(path.join(local, 'OpenAI', 'Codex', 'bin', 'new', 'codex.exe'), 2_000);
  const claude = place(
    path.join(local, 'Claude-Data', 'profile', 'claude-code', '2.1.0', 'build', 'claude.exe'),
    1_500
  );
  if (process.platform === 'win32') {
    assert.equal(findAppBundledCli('codex', local), codex);
    assert.equal(findAppBundledCli('claude', local), claude);
  } else {
    assert.equal(findAppBundledCli('codex', local), null);
  }
  assert.equal(findAppBundledCli('gemini', local), null);
  assert.equal(findAppBundledCli('codex', emptyFolder), null);
});

test('a game is named in the words of its description', () => {
  const titles = {
    [FISHING_BRIEF]: '写实3D加二次元渲染',
    请帮我设计一款霓虹弹球: '霓虹弹球',
    做一个关于猫的游戏: '猫的游戏',
    海岛钓鱼大亨: '海岛钓鱼大亨',
    "他说'你好'的游戏": '他说你好',
    'Make a fishing game, with boats': 'fishing game'
  };
  for (const [brief, title] of Object.entries(titles)) {
    assert.equal(inferRichGameBlueprint(brief).shortTitle, title, brief);
  }
  assert.equal(inferRichGameBlueprint('').shortTitle, inferRichGameBlueprint('').theme.name);
});

test('a game is flat or solid as its description says, and what it is not says neither', () => {
  for (const brief of ['一座 3D 的灯塔', '第一人称探洞', '立体的积木城堡']) assert.ok(isGame3d(brief), brief);
  for (const brief of ['古风世界的恋爱故事', '山谷里的钓鱼小屋', '不要 3D，做成剪纸风格', '一本 2D 的立体书']) {
    assert.ok(!isGame3d(brief), brief);
  }
  // What the creator picked decides.
  // What stands before the 的 is ruled out, and what follows it is the game.
  for (const brief of [
    '不要太复杂的3D赛车',
    '不用联网的 3D 割草',
    'not a simple 3D racer',
    '单机 不用联网 3D赛车',
    '不要抽卡 3D 冒险',
    '不需要登录 3D 解谜',
    '没有血腥画面 3D射击'
  ])
    assert.ok(isGame3d(brief), brief);
  for (const brief of [
    '不需要3D的卡牌',
    '没有 3D',
    '别用三维',
    '不要做成 3D 的',
    'a card game, not in 3D',
    'without any 3D'
  ])
    assert.ok(!isGame3d(brief), brief);
  assert.ok(isGame3d('剪纸风格的灯塔', '3d'));
  assert.ok(!isGame3d('一座 3D 的灯塔', '2d'));
});

test('a page the creator waits for is wanted by a time, and what nobody wrote is given back with why', async t => {
  const slow = fakeAgent(t, 'hang');
  const quick = fakeAgent(t, 'game', 'claude');
  const codex = { id: 'codex', name: 'Codex', binaryPath: slow.bin };
  const claude = { id: 'claude', name: 'Claude Code', binaryPath: quick.bin };
  const write = (clis, minutes, more = { optional: true }) => {
    const byok = {
      loadRawConfig: () => ({}),
      getPublicStatus: () => ({ preferredBrain: 'local-cli' }),
      resolveLocalClis: () => clis,
      pickAvailableLlm: () => null
    };
    const orchestrator = new AgentOrchestrator({ gamesRoot: tempDir(t, 'ai-page'), byok, resolveProjectDir: () => '' });
    const until = Date.now() + minutes * 60_000;
    return orchestrator.runDesignStep({ prompt: () => 'Write.', accept: () => null, label: '写说明', until, ...more });
  };
  // The time is the whole step's: with the first agent it ran out for the next too, which is not asked.
  const late = await write([codex, claude], 0.02);
  assert.deepEqual([late.parsed, late.late], [undefined, true]);
  assert.deepEqual(
    late.attempts.map(attempt => attempt.name),
    ['Codex']
  );
  assert.ok(!fs.existsSync(path.join(path.dirname(quick.bin), 'log.jsonl')));
  const written = await write([claude], 1);
  assert.deepEqual([written.parsed.title, Boolean(written.late)], ['海边捕鱼图鉴', false]);
  // A step that has no way on without an answer tells the creator who was asked and why nothing came of it.
  await assert.rejects(
    write([codex], 0.02, {}),
    error => error.code === 'AI_GENERATION_FAILED' && /Codex/.test(error.message)
  );
});

test('an AI there is nothing to ask of is passed over, and what came of the others is told', async t => {
  // As when pictures are wanted, which only Codex can draw: what was wrong with it was lost once Wing turned to another.
  const failing = fakeAgent(t, 'fail');
  const other = fakeAgent(t, 'game', 'claude');
  const asked = [];
  const byok = {
    loadRawConfig: () => ({}),
    getPublicStatus: () => ({ preferredBrain: 'auto', providers: { openai: { name: 'OpenAI' } } }),
    resolveLocalClis: () => [
      { id: 'codex', name: 'Codex', binaryPath: failing.bin },
      { id: 'claude', name: 'Claude Code', binaryPath: other.bin }
    ],
    pickAvailableLlm: () => 'openai',
    async generateMultimodalText(request) {
      asked.push(request);
      throw new Error('连不上');
    }
  };
  const orchestrator = new AgentOrchestrator({ gamesRoot: tempDir(t, 'ai-over'), byok, resolveProjectDir: () => '' });
  const step = (...kinds) =>
    orchestrator.runDesignStep({
      prompt: kind => (kinds.includes(kind) ? 'Draw.' : ''),
      accept: () => null,
      label: '画图',
      optional: true
    });
  const { parsed, attempts } = await step('codex');
  assert.equal(parsed, undefined);
  assert.deepEqual(
    attempts.map(({ name, ran }) => [name, ran]),
    [['Codex', true]]
  );
  assert.match(attempts[0].detail, /Usage limit reached/);
  assert.ok(!fs.existsSync(path.join(path.dirname(other.bin), 'log.jsonl')), 'no agent is started for it');
  assert.deepEqual(asked, []);
  // A model that is asked goes by the name AI Center has for it.
  const failed = await step('llm');
  assert.deepEqual(
    failed.attempts.map(({ name, detail }) => [name, detail]),
    [['OpenAI', '请求失败：连不上']]
  );
});

test('the chosen local agent writes the game from the creator description', async t => {
  const agent = fakeAgent(t, 'game');
  const wing = await startWing(t, {
    preferredBrain: 'local-cli',
    preferredCli: 'codex',
    customCliPaths: { codex: agent.bin }
  });
  const boot = await wing.call('/api/bootstrap');
  assert.deepEqual(boot.byokStatus.gameWriters, [{ kind: 'local-cli', id: 'codex', name: 'OpenAI Codex CLI' }]);

  const created = await wing.call('/api/projects/spark-create', { brief: FISHING_BRIEF });
  assert.equal(created.status, 200);
  assert.equal(created.project.title, '海边捕鱼图鉴');
  assert.equal(created.project.synthesizedBy, '本机 OpenAI Codex CLI');
  assert.equal(created.project.notice, undefined);
  const given = agent.given();
  const [answerFile] = given.args.splice(given.args.indexOf('--output-last-message') + 1, 1);
  assert.deepEqual(given.args, [
    'exec',
    '--skip-git-repo-check',
    '--sandbox',
    'read-only',
    '--ephemeral',
    '--json',
    '--output-last-message',
    '-'
  ]);
  assert.equal(path.dirname(answerFile), os.tmpdir());
  assert.equal(fs.existsSync(answerFile), false);
  assert.ok(given.specification.includes(FISHING_BRIEF));
  assert.ok(given.specification.includes("THE CREATOR'S DESCRIPTION DEFINES THE GAME"));
  // Use complete API rows from the selected release. The full guide stays available on demand.
  const guide = fs.readFileSync(path.join(wingDir, 'vendor', 'egret3d', 'llms.txt'), 'utf8').trim();
  assert.ok(!given.specification.includes(guide));
  assert.match(given.specification, /<egret_engine_guide>[\s\S]*game\.box\([\s\S]*<\/egret_engine_guide>/);
  assert.equal(agent.calls().length, 1, 'a game the engine check finds nothing in is not sent back');
  const tuning = JSON.parse(fs.readFileSync(path.join(wing.gamesRoot, created.project.id, 'tuning.json'), 'utf8'));
  assert.deepEqual(tuning, { schemaVersion: 1, parameters: [], presets: [] });
});

test('a one-message game keeps its editable numbers and column labels and refuses malformed tables', async t => {
  const agent = fakeAgent(t, 'game');
  const wing = await startWing(t, {
    preferredBrain: 'local-cli',
    preferredCli: 'codex',
    customCliPaths: { codex: agent.bin }
  });
  const tables = {
    levels: {
      label: '关卡',
      columns: { duration: { label: '时长', unit: '秒', min: 1, step: 1 } },
      rows: [{ id: 'first', duration: 30, stars: [10, 20, 30] }]
    }
  };
  const gameMjs = `import { wingPlay } from '/runtime/wing-sdk.mjs';
  let remaining;
  await wingPlay({width:960,height:540,background:0,
    setup(game,wing){remaining=wing.table('levels',[])[0].duration;},
    update(dt,game,wing){remaining=Math.max(0,remaining-dt);wing.state({remaining});}
  });`;
  const create = async tables => {
    fs.writeFileSync(agent.answerFile, JSON.stringify({ title: 'Countdown', gameMjs, tables, slots: [] }));
    return wing.call('/api/projects/spark-create', { brief: '按关卡表倒计时' });
  };
  const created = await create(tables);
  assert.equal(created.status, 200);
  const given = agent.given();
  assert.match(given.specification, /"tables":/);
  assert.match(given.specification, /wing\.table\(/);
  assert.match(given.specification, /"columns"/);
  const dir = path.join(wing.gamesRoot, created.project.id);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'tables.json'), 'utf8')), tables);
  const before = wing.projects();
  const refused = await create({ levels: { rows: 5 } });
  assert.equal(refused.status, 502);
  assert.match(refused.error, /tables/);
  assert.deepEqual(wing.projects(), before);
});

for (const [id, mode] of [
  ['codex', 'codex-events'],
  ['claude', 'claude-events'],
  ['codex', 'fail']
]) {
  test(`table advice uses a private read-only ${id} turn (${mode}) and leaves the project untouched`, async t => {
    const agent = fakeAgent(t, mode, id);
    const wing = await startWing(t, {
      preferredBrain: 'local-cli',
      preferredCli: id,
      customCliPaths: { [id]: agent.bin }
    });
    const file = path.join(wing.gamesRoot, 'catch-the-moon', 'tables.json');
    const before = JSON.stringify({ levels: [{ id: 'first', duration: 30, hidden: 'unselected' }] });
    fs.writeFileSync(file, before);
    const route = '/api/projects/catch-the-moon/table-advice';
    const request = {
      prompt: '加长第一关',
      tableKey: 'levels',
      cells: [{ id: 'c0', label: 'first · 时长 duration', value: 30 }]
    };
    const proposal = { changes: [{ id: 'c0', value: 35 }], summary: '多留五秒。' };
    fs.writeFileSync(agent.answerFile, JSON.stringify(proposal));
    assert.equal((await wing.call(route, { ...request, cells: [] })).status, 400);
    const response = await wing.call(route, request);
    if (mode === 'fail') assert.equal(response.status, 502);
    else assert.deepEqual(response, { status: 200, ...proposal });
    assert.equal(fs.readFileSync(file, 'utf8'), before);
    assert.equal(agent.calls().length, 1);
    const { args, specification, cwd, pictures } = agent.given();
    assert.deepEqual(pictures, []);
    assert.ok(specification.includes(JSON.stringify(request)));
    assert.doesNotMatch(specification, /unselected|catch-the-moon/);
    // A Windows TEMP can use an 8.3 alias. Resolve both existing parents, after the private child is gone.
    const actualParent = fs.realpathSync.native(path.dirname(cwd));
    const temporaryRoot = fs.realpathSync.native(os.tmpdir());
    assert.ok(samePhysicalPath(actualParent, temporaryRoot));
    assert.match(path.basename(cwd), /^wing-table-advice-[a-zA-Z0-9]{6}$/);
    assert.equal(fs.existsSync(cwd), false);
    if (id === 'codex') {
      assert.equal(args[args.indexOf('--sandbox') + 1], 'read-only');
      assert.ok(args.includes('--ephemeral'));
      assert.ok(args.includes('--ignore-user-config'));
      assert.ok(args.includes('shell_tool'));
      assert.equal(path.dirname(args[args.indexOf('--output-last-message') + 1]), cwd);
    } else {
      assert.equal(args[args.indexOf('--tools') + 1], '');
      assert.ok(args.includes('--no-session-persistence'));
      assert.ok(args.includes('--strict-mcp-config'));
      assert.ok(!args.includes('acceptEdits'));
    }
  });
}

test('leaving a model preview cancels a pending or running local turn', async t => {
  const agent = fakeAgent(t, 'codex-pending');
  const dir = fs.realpathSync.native(tempDir(t, 'model-design'));
  const turn = new AbortController();
  const run = () =>
    tryRunLocalAgentCli(agent.bin, 'codex', 'draft', dir, {
      textOnly: true,
      signal: turn.signal,
      onActivity: () => turn.abort()
    });
  assert.equal((await run()).stopped, true);
  assert.equal((await run()).stopped, true);
  assert.equal(agent.calls().length, 1);
  // The preview can release its working directory as soon as cancellation completes, even with PATH empty.
  fs.rmdirSync(dir);
});

test('cancelling from the last event wins even if the local agent omitted its final newline', async t => {
  const agent = fakeAgent(t, 'codex-unterminated');
  const dir = fs.realpathSync.native(tempDir(t, 'model-design'));
  const turn = new AbortController();
  const answer = await tryRunLocalAgentCli(agent.bin, 'codex', 'draft', dir, {
    textOnly: true,
    signal: turn.signal,
    onActivity: () => turn.abort()
  });
  assert.equal(turn.signal.aborted, true);
  assert.equal(answer.stopped, true);
  assert.equal(answer.ok, false);
});

test('model refinement hands a single Wing view sheet to a fresh read-only Codex turn', async t => {
  const agent = fakeAgent(t, 'codex-events');
  const dir = fs.realpathSync.native(tempDir(t, 'model-design'));
  const file = path.join(dir, 'model-views.png');
  const png = encodeRgbaToPng(1000, 720, Buffer.alloc(1000 * 720 * 4, 255));
  fs.writeFileSync(file, png);
  const result = await tryRunLocalAgentCli(agent.bin, 'codex', 'refine the rim', dir, {
    textOnly: true,
    modelSheet: true
  });
  assert.equal(result.ok, true, result.error);
  assert.deepEqual(result.pictures, []);
  assert.equal(agent.calls().length, 1);
  const { args, pictures, cwd, specification } = agent.given();
  assert.deepEqual(pictures, [{ file, bytes: png.length }]);
  assert.equal(specification, 'refine the rim');
  assert.ok(samePhysicalPath(cwd, dir));
  assert.equal(args[args.indexOf('--sandbox') + 1], 'read-only');
  assert.equal(path.dirname(args[args.indexOf('--output-last-message') + 1]), dir);
  for (const option of [
    '--ephemeral',
    '--ignore-user-config',
    '--ignore-rules',
    'mcp_servers={}',
    'web_search="disabled"'
  ])
    assert.ok(args.includes(option), option);
  for (const feature of [
    'shell_tool',
    'unified_exec',
    'apps',
    'plugins',
    'hooks',
    'image_generation',
    'multi_agent',
    'computer_use',
    'browser_use',
    'view_image',
    'skill_mcp_dependency_install'
  ])
    assert.equal(args[args.indexOf(feature) - 1], '--disable', feature);
  assert.equal(args.at(-1), '-');
});

test('a local Codex corrects its own refinement once, in a fresh private folder and without the four views', async t => {
  const agent = fakeAgent(t, 'codex-events');
  const wing = await startWing(t, {
    preferredBrain: 'local-cli',
    preferredCli: 'codex',
    preferred3dProvider: 'agent',
    customCliPaths: { codex: agent.bin }
  });
  const game = path.join(wing.gamesRoot, 'snow-shrine-3d');
  fs.cpSync(path.join(fixtureGames, 'snow-shrine-3d'), game, { recursive: true });
  const slots = fs.readFileSync(path.join(game, 'slots.json'));
  const route = '/api/projects/snow-shrine-3d/slots/lantern-bearer-3d/model-design';
  const plan = { parts: [{ name: 'lamp', shape: 'sphere' }] };
  fs.writeFileSync(agent.answerFile, JSON.stringify(plan));
  const draft = await wing.call(route, { action: 'preview', prompt: '一盏石灯' });
  assert.equal(draft.status, 200, draft.error);
  assert.equal(draft.corrected, false);
  assert.equal(draft.canSeeViews, true);
  assert.equal(agent.calls().length, 1);

  fs.writeFileSync(agent.answerFile, JSON.stringify({ edits: [{ name: 'lamp', set: { roughness: 4 } }] }));
  const refine = { action: 'refine', token: draft.token, prompt: '更粗糙', views: fourViews() };
  const refused = await wing.call(route, refine);
  assert.equal(refused.status, 502);
  assert.match(refused.error, /lamp roughness 应为 0 到 1 之间的有限数。已把原因发回同一个模型改正一次/);
  const [, first, second, ...more] = agent.calls();
  assert.deepEqual(more, [], 'one correction and no third turn');
  // The creator sent the views for the first turn alone; the second repeats the text, the answer and the reason.
  assert.equal(first.pictures.length, 1);
  assert.match(first.specification, /four attached Egret renders/);
  assert.deepEqual(second.pictures, []);
  assert.doesNotMatch(second.specification, /attached/);
  assert.match(second.specification, /previousAnswer/);
  assert.match(second.specification, /lamp roughness 应为/);
  assert.match(second.specification, /一盏石灯/);
  // Both turns only read, keep no session, and work in private folders of their own that are gone with them.
  assert.notEqual(first.cwd, second.cwd);
  for (const { args, cwd } of [first, second]) {
    assert.equal(args[args.indexOf('--sandbox') + 1], 'read-only');
    assert.ok(args.includes('--ephemeral'));
    assert.match(path.basename(cwd), /^wing-model-design-[a-zA-Z0-9]{6}$/);
    assert.equal(fs.existsSync(cwd), false);
  }
  assert.equal((await wing.call(route, { action: 'restore', token: draft.token })).available, true);
  assert.deepEqual(fs.readFileSync(path.join(game, 'slots.json')), slots);
});

test('a local agent looks once at the model its code made, and only Codex is handed the picture', async t => {
  const dir = fs.realpathSync.native(tempDir(t, 'model-code'));
  fs.writeFileSync(path.join(dir, 'slots.json'), JSON.stringify({ slots: [{ id: 'hero', kind: 'model3d' }] }));
  const project = () => ({ id: 'island', dir, isTemplate: false, storageSource: 'workspace' });
  const views = fourViews();
  const modelStats = { parts: 1, triangles: 12 };
  const modules = {
    canRun: () => true,
    modelOfModule: async source => ({ source, model: Buffer.from('glTF'), modelStats, clips: [], report: 'R12', views })
  };
  for (const [id, pictures] of [
    ['codex', 1],
    ['claude', 0]
  ]) {
    const agent = fakeAgent(t, 'plain', id);
    fs.writeFileSync(agent.answerFile, 'export default E => new E.Object3D();');
    const byok = {
      loadRawConfig: () => ({ preferredBrain: 'local-cli', preferredCli: id }),
      resolveLocalClis: () => [{ id, binaryPath: agent.bin }]
    };
    const design = createModelDesigns({ byok, resolveProject: project, ensureWritableTarget: project, modules });
    const draft = await design('island', 'hero', { action: 'preview', prompt: '一盏石灯' });
    assert.equal(draft.route, 'code');
    const [asked, look, ...more] = agent.calls();
    assert.deepEqual(more, []);
    assert.deepEqual(asked.pictures, []);
    assert.match(look.specification, /"report":"R12"/);
    assert.equal(look.pictures.length, pictures);
  }
});

for (const [mode, message] of [
  ['signed-out', /请先登录所选的本机 Agent/],
  ['fail', /本机 Agent 未完成建模/]
])
  test(`a local agent that ends as ${mode} is not asked for a model again`, async t => {
    const agent = fakeAgent(t, mode, 'claude');
    const wing = await startWing(t, {
      preferredBrain: 'local-cli',
      preferredCli: 'claude',
      customCliPaths: { claude: agent.bin }
    });
    fs.cpSync(path.join(fixtureGames, 'snow-shrine-3d'), path.join(wing.gamesRoot, 'snow-shrine-3d'), {
      recursive: true
    });
    const answer = await wing.call('/api/projects/snow-shrine-3d/slots/lantern-bearer-3d/model-design', {
      action: 'preview',
      prompt: '一盏石灯'
    });
    assert.equal(answer.status, 502);
    assert.match(answer.error, message);
    assert.equal(agent.calls().length, 1);
  });

test('a model view is never an arbitrary image, a project, a prior session or a different agent', async t => {
  const agent = fakeAgent(t, 'plain');
  const dir = fs.realpathSync.native(tempDir(t, 'model-design'));
  const other = fs.realpathSync.native(tempDir(t, 'ordinary'));
  const file = path.join(dir, 'model-views.png');
  const outside = path.join(other, 'model-views.png');
  const png = encodeRgbaToPng(1000, 720, Buffer.alloc(1000 * 720 * 4, 255));
  const refuse = async (cwd = dir, overrides = {}, kind = 'codex') => {
    const result = await tryRunLocalAgentCli(agent.bin, kind, 'refine', cwd, {
      textOnly: true,
      modelSheet: true,
      ...overrides
    });
    assert.equal(result.ok, false);
    assert.match(result.error, /多视图|纯文本/);
  };
  await refuse();
  fs.writeFileSync(file, png);
  fs.writeFileSync(outside, png);
  await refuse(other);
  await refuse(path.basename(dir));
  await refuse(dir + path.sep + '.');
  await refuse(dir, {}, 'claude');
  await refuse(dir, { resume: 'previous' });
  await refuse(dir, { write: true });
  await refuse(dir, { textOnly: false });
  await refuse(dir, { modelSheet: file });
  await refuse(dir, { images: [file] });
  await refuse(dir, { images: [outside] });
  await refuse(dir, { images: null });
  await refuse(dir, { modelSheet: false, images: [file] });
  const extra = path.join(dir, 'extra.png');
  fs.writeFileSync(extra, png);
  await refuse();
  fs.unlinkSync(extra);
  // A valid header alone cannot admit a compressed stream longer than the advertised dimensions.
  const overlong = encodeRgbaToPng(1000, 721, Buffer.alloc(1000 * 721 * 4));
  png.copy(overlong, 0, 0, 33);
  const bad = Buffer.from(png);
  bad[42] ^= 1;
  for (const bytes of [
    encodeRgbaToPng(1001, 720, Buffer.alloc(1001 * 720 * 4)),
    encodeRgbaToPng(1000, 719, Buffer.alloc(1000 * 719 * 4)),
    bad,
    overlong,
    png.subarray(0, 33),
    Buffer.concat([png, Buffer.from([0])]),
    Buffer.alloc(4 * 1024 * 1024 + 1)
  ]) {
    fs.writeFileSync(file, bytes);
    await refuse();
  }
  fs.unlinkSync(file);
  fs.mkdirSync(file);
  await refuse();
  fs.rmdirSync(file);
  fs.linkSync(outside, file);
  await refuse();
  fs.unlinkSync(file);
  if (process.platform !== 'win32') {
    fs.symlinkSync(outside, file);
    await refuse();
    fs.unlinkSync(file);
  }
  const linked = fs.realpathSync.native(tempDir(t, 'model-design'));
  fs.rmdirSync(linked);
  fs.symlinkSync(other, linked, 'junction');
  await refuse(linked);
  fs.unlinkSync(linked);
  // No refusal reached the executable. Ordinary text-only mode still sends no image.
  const result = await tryRunLocalAgentCli(agent.bin, 'codex', 'text only', dir, { textOnly: true });
  assert.ok(result.ok, result.error);
  assert.equal(agent.calls().length, 1);
  assert.deepEqual(agent.given().pictures, []);
});

// What each agent's events read as: plain Chinese, a command described by what it does, and never the command itself.
for (const [id, name, notes] of [
  ['codex', 'OpenAI Codex CLI', ['开始构思这款游戏', '正在构思玩法与画面', '查阅资料', '先搭建海湾和沙滩场景。']],
  [
    'claude',
    'Claude Code CLI',
    [
      '开始构思这款游戏',
      '正在构思玩法与画面',
      '先把要做的拆成几步。',
      '查阅资料「llms.txt」',
      '定下游戏名《海边捕鱼图鉴》',
      '开始写游戏代码',
      '列出可替换的美术与音效'
    ]
  ]
]) {
  test(`what ${name} is doing reaches the workbench while it writes`, async t => {
    const agent = fakeAgent(t, id + '-events', id);
    const wing = await startWing(t, {
      preferredBrain: 'local-cli',
      preferredCli: id,
      customCliPaths: { [id]: agent.bin }
    });
    const progress = await watchProgress(t, wing.url);
    const created = await wing.call('/api/projects/spark-create', { brief: FISHING_BRIEF });
    assert.equal(created.status, 200);
    assert.equal(created.project.title, '海边捕鱼图鉴');
    await new Promise(resolve => setTimeout(resolve, 100));

    const start = progress.find(event => event.phase === 'cli');
    assert.equal(start.agent, name);
    const activity = progress.filter(event => event.phase === 'cli-activity');
    assert.ok(activity.every(event => event.agent === name && Number.isInteger(event.chars)));
    const said = activity.map(event => event.note).filter(Boolean);
    // Claude Code's answer streams in: how far its code has got is told in lines, as many times as it grows.
    assert.deepEqual(
      said.filter(note => !/^游戏代码已写到第 \d+ 行$/.test(note)),
      notes
    );
    assert.ok(
      said.every(note => !/powershell|Get-Content|\.codex|C:\//i.test(note)),
      said.join(' / ')
    );
    if (id === 'claude')
      assert.ok(
        said.some(note => /^游戏代码已写到第 \d+ 行$/.test(note)),
        said.join(' / ')
      );
    // The agent's plan arrives as steps, each ticked as it is done.
    const plans = activity.filter(event => event.plan).map(event => event.plan);
    assert.deepEqual(plans.at(-1), [
      { text: '搭建海湾与沙滩场景', done: true },
      { text: '设计八种鱼和它们的稀有度', done: true },
      { text: '编写下网与捕获判定', done: false }
    ]);
    assert.ok(plans[0].every(step => !step.done));
    // Codex sends its answer whole; Claude Code streams it, and the count grows as it writes.
    const written = activity.at(-1).chars;
    if (id === 'claude') assert.ok(written > 1000, `${written} characters`);
    else assert.equal(written, 0);
  });
}

test('what an agent does is told in plain words, never as the command it runs', () => {
  for (const [command, told] of [
    [
      '"C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe" -Command \'Get-Content C:/Users/someone/.codex/plugins/cache/SKILL.md\'',
      '查阅资料'
    ],
    ["powershell.exe -Command 'Get-Content docs/llms.txt'", '查阅资料「llms.txt」'],
    ["bash -lc 'sed -n 1,200p src/scenes/stage.scene.ts'", '查阅资料「stage.scene.ts」'],
    ['rg -n "look(" src', '搜索资料'],
    ['Get-ChildItem -Recurse', '浏览文件夹'],
    ['node --check game.mjs', '试运行检查'],
    ['bash -lc "node .wing/studio/look.mjs src/models/knight.ts --draw clay"', '查看模型的样子'],
    ['cat .wing/studio/look.mjs', '查阅资料「look.mjs」'],
    ['whoami', '做一项准备工作']
  ]) {
    assert.equal(describeAgentCommand(command), told, command);
  }
  // Thinking in another language is told as thinking; a Chinese line is told as it is; an answer is not a step.
  assert.deepEqual(readAgentEvent('codex', { type: 'item.completed', item: { type: 'reasoning', text: '**Plan**' } }), {
    notes: ['正在构思玩法与画面']
  });
  assert.deepEqual(
    readAgentEvent('claude', {
      type: 'assistant',
      message: { content: [{ type: 'tool_use', name: 'mcp__wing__look_at_model', input: { model: 'src/a.ts' } }] }
    }).notes,
    ['查看模型的样子']
  );
  assert.deepEqual(
    readAgentEvent('codex', { type: 'item.completed', item: { type: 'reasoning', text: '**设计鱼的稀有度**' } }),
    { notes: ['构思：设计鱼的稀有度'] }
  );
  assert.deepEqual(
    readAgentEvent('codex', {
      type: 'item.completed',
      item: { type: 'agent_message', text: '```json\n{"title":"x"}\n```' }
    }),
    { final: '```json\n{"title":"x"}\n```' }
  );
  // An answer streamed in tells its milestones once each.
  const seen = new Set();
  const partial = '```json\n{"title":"浅海渔光","gameMjs":"' + 'line\\n'.repeat(85);
  assert.deepEqual(answerMilestones(partial, seen), [
    '定下游戏名《浅海渔光》',
    '开始写游戏代码',
    '游戏代码已写到第 80 行'
  ]);
  assert.deepEqual(answerMilestones(partial + '","tuning":{', seen), ['设定手感参数']);
});

// A 3D game whose look is written the way three.js writes fog: a colour with near, which hides the whole world.
const THREE_STYLE_LOOK = 'game.look({ fog: 0x233d56, fogNear: 28 });';
const threeStyleGame = () =>
  fs
    .readFileSync(path.join(fixtureGames, 'snow-shrine-3d', 'game.mjs'), 'utf8')
    .replace('setup(game, wing) {', `setup(game, wing) {\n    ${THREE_STYLE_LOOK}`);

test('engine calls the engine refuses go back to their writer, and the game shows only when they are right', async t => {
  const agent = fakeAgent(t, 'game', 'codex', {
    gameMjs: threeStyleGame(),
    fix: [{ search: THREE_STYLE_LOOK, replace: "game.look('dusk');" }]
  });
  const wing = await startWing(t, {
    preferredBrain: 'local-cli',
    preferredCli: 'codex',
    customCliPaths: { codex: agent.bin }
  });
  const progress = await watchProgress(t, wing.url);
  const created = await wing.call('/api/projects/spark-create', { brief: FISHING_BRIEF });
  assert.equal(created.status, 200);
  assert.equal(created.project.notice, undefined);

  const [, repair] = agent.calls();
  assert.equal(agent.calls().length, 2);
  assert.ok(repair.specification.includes("'fogNear' does not exist in type 'PlayLook3D'"));
  assert.ok(repair.specification.includes('0x233d56 hides the whole world'));
  assert.ok(repair.specification.includes(THREE_STYLE_LOOK));
  assert.ok(repair.specification.includes('<egret_engine_guide>'));
  const scene = fs.readFileSync(
    path.join(wing.gamesRoot, created.project.id, 'src', 'scenes', 'stage.scene.ts'),
    'utf8'
  );
  assert.ok(scene.includes("game.look('dusk');"));
  assert.ok(!scene.includes('fogNear'));

  await new Promise(resolve => setTimeout(resolve, 100));
  assert.ok(progress.some(event => event.phase === 'check'));
  assert.ok(
    progress.some(
      event => event.phase === 'cli' && /引擎检查发现 2 处调用与白鹭引擎 7 的接口不符/.test(event.detail) && event.agent
    )
  );
});

test('what a writer leaves wrong after its repairs is named in the notice', async t => {
  const agent = fakeAgent(t, 'game', 'codex', { gameMjs: threeStyleGame(), fix: [] });
  const wing = await startWing(t, {
    preferredBrain: 'local-cli',
    preferredCli: 'codex',
    customCliPaths: { codex: agent.bin }
  });
  const created = await wing.call('/api/projects/spark-create', { brief: FISHING_BRIEF });
  assert.equal(created.status, 200);
  assert.equal(agent.calls().length, 2, 'a repair that changes nothing ends the rounds');
  assert.match(created.project.notice, /^⚠️ 按白鹭引擎 7 的类型声明检查，代码里还有 2 处调用与引擎接口不符/);
  assert.ok(created.project.notice.includes("'fogNear' does not exist in type 'PlayLook3D'"));
});

test('an edit is checked against the engine too, and asked only about what it changed', async t => {
  const added = '\n    game.particles(3);';
  const agent = fakeAgent(t, 'game', 'codex', {
    fix: [{ file: 'src/scenes/stage.scene.ts', search: 'game.particles(3);', replace: 'game.shake(0.1, 0.2);' }]
  });
  const wing = await startWing(t, {
    preferredBrain: 'local-cli',
    preferredCli: 'codex',
    customCliPaths: { codex: agent.bin }
  });
  const created = await wing.call('/api/projects/spark-create', { brief: FISHING_BRIEF });
  assert.equal(created.status, 200);
  const sceneFile = path.join(wing.gamesRoot, created.project.id, 'src', 'scenes', 'stage.scene.ts');
  // A problem the game had before the edit is the game's, not the edit's.
  fs.writeFileSync(
    sceneFile,
    fs.readFileSync(sceneFile, 'utf8') +
      '\nexport const before = { fogNear: 1 } satisfies import("@egret/3d").PlayLook3D;\n'
  );

  // The edit adds a call the engine does not have.
  fs.writeFileSync(
    agent.answerFile,
    JSON.stringify({
      summary: '加入粒子',
      patches: [
        { file: 'src/scenes/stage.scene.ts', search: 'setup(game, wing) {', replace: 'setup(game, wing) {' + added }
      ]
    })
  );
  const edit = await wing.call(`/api/projects/${created.project.id}/iterate`, { prompt: '加点粒子' });
  assert.equal(edit.status, 200);
  assert.equal(edit.notice, undefined);
  const calls = agent.calls();
  assert.equal(calls.length, 3);
  assert.ok(calls[2].specification.includes("Property 'particles' does not exist on type 'PlayGame'"));
  assert.ok(!calls[2].specification.includes("'fogNear' does not exist"));
  const scene = fs.readFileSync(sceneFile, 'utf8');
  assert.ok(!scene.includes('game.particles'));
  assert.ok(scene.includes('game.shake(0.1, 0.2);'));
});

test('what the creator picks for a new game is told to the writer, and an unknown pick is left to the brief', () => {
  // An agent in its folder builds the core of a game first unless the whole game is picked.
  assert.deepEqual(creatorChoices({}), {
    dimension: undefined,
    orientation: undefined,
    animation: undefined,
    build: 'core',
    prompt: ''
  });
  assert.equal(creatorChoices({ build: 'whole' }).build, 'whole');
  assert.equal(creatorChoices({ build: 'everything' }).build, 'core');
  const picked = creatorChoices({ dimension: '2d', orientation: 'portrait', animation: 'spine' });
  assert.deepEqual([picked.dimension, picked.orientation, picked.animation], ['2d', 'portrait', 'spine']);
  assert.match(picked.prompt, /^创作者在新建时的选择（必须遵守）：/);
  assert.match(picked.prompt, /2D 游戏：用 wingPlay 编写/);
  assert.match(picked.prompt, /竖屏：舞台宽 450、高 800/);
  assert.match(picked.prompt, /kind 为 spine2d/);
  // A 3D game has no 2D animation to pick, and nonsense is no pick. Its world is models; its interface is pictures.
  assert.equal(creatorChoices({ dimension: '3d', animation: 'spine' }).animation, undefined);
  const threeD = creatorChoices({ dimension: '3d' }).prompt;
  assert.match(threeD, /世界里的人物、生物和建筑用 model3d 槽位/);
  assert.match(threeD, /界面上的头像、图标、地图和菜单底图是图片，用 sprite2d 槽位/);
  assert.doesNotMatch(threeD, /不要 sprite2d/);
  assert.deepEqual(creatorChoices({ dimension: '4d', orientation: 'round' }).prompt, '');
});

test('a game of the other dimension than the one picked is not shown', async t => {
  const agent = fakeAgent(t, 'game');
  const wing = await startWing(t, {
    preferredBrain: 'local-cli',
    preferredCli: 'codex',
    customCliPaths: { codex: agent.bin }
  });
  const before = wing.projects();
  const refused = await wing.call('/api/projects/spark-create', { brief: FISHING_BRIEF, choices: { dimension: '3d' } });
  assert.equal(refused.status, 502);
  assert.equal(refused.code, 'AI_GENERATION_FAILED');
  assert.match(refused.error, /你选择了 3D 游戏，写出来的却是 2D 游戏/);
  // The AI was there and answered: told that it was not, a creator would look for what to put right in vain.
  assert.match(refused.error, /AI 写的内容没能用上（OpenAI Codex CLI：.*）。换个说法再试一次。$/);
  assert.doesNotMatch(refused.error, /AI 不可用/);
  const task = agent.given().specification;
  assert.ok(task.includes('3D 游戏：用 wingPlay3d 编写'));
  assert.match(task, /In 2D, draw/);
  assert.match(task, /In 3D, build world objects as .*model3d/);
  assert.match(task, /Math\.PI/);
  assert.doesNotMatch(task, /Art: draw every character/);
  assert.deepEqual(wing.projects(), before);
});

for (const format of ['bones', 'spine'])
  test(
    'a 2D game picked with a ' + format + ' character opens with its skeleton made and its slots as its code uses them',
    async t => {
      const agent = fakeAgent(t, 'game', 'codex', {
        slots: [
          { id: 'seal-hero', type: 'sprite2d', label: '马戏团小海豹', description: 'circus seal balancing a pearl' },
          { id: 'boat', type: 'model3d', label: '用不上的 3D 船' }
        ]
      });
      const wing = await startWing(t, {
        preferredBrain: 'local-cli',
        preferredCli: 'codex',
        customCliPaths: { codex: agent.bin }
      });
      const created = await wing.call('/api/projects/spark-create', {
        brief: FISHING_BRIEF,
        choices: { dimension: '2d', orientation: 'landscape', animation: format }
      });
      assert.equal(created.status, 200);
      assert.equal(created.project.mode, '2d');
      assert.equal(created.project.aspect, '16:9');
      assert.equal(created.project.notice, undefined);
      assert.ok(agent.given().specification.includes(format === 'bones' ? '白鹭龙骨' : '主角有 Spine 骨骼动画'));
      const { slots } = JSON.parse(
        fs.readFileSync(path.join(wing.gamesRoot, created.project.id, 'slots.json'), 'utf8')
      );
      // The hero comes first and has its skeleton; the 3D boat the code never uses is gone; the moon the code uses is added.
      assert.deepEqual(
        slots.map(slot => [slot.id, slot.kind]),
        [
          ['seal-hero', 'spine2d'],
          ['full-moon-emblem', 'sprite2d']
        ]
      );
      assert.ok(slots[0].url.endsWith('.' + format + '.json'));
      assert.equal(slots[0].animated, true);
      assert.equal(slots[0].prompt, 'circus seal balancing a pearl');
      assert.ok(
        fs.existsSync(path.join(wing.gamesRoot, created.project.id, 'assets', slots[0].url.split('/assets/')[1]))
      );
    }
  );

test('a slot that would show nothing in its game is refused before anything is written', async t => {
  const wing = await startWing(t);
  const slotsFile = path.join(wing.gamesRoot, 'catch-the-moon', 'slots.json');
  const before = fs.readFileSync(slotsFile, 'utf8');
  const refused = await wing.call('/api/projects/catch-the-moon/slots', { label: '3D 月亮', kind: 'model3d' });
  assert.equal(refused.status, 400);
  assert.equal(refused.code, 'SLOT_KIND_INVALID');
  assert.equal(fs.readFileSync(slotsFile, 'utf8'), before);
  const added = await wing.call('/api/projects/catch-the-moon/slots', { label: '星星', kind: 'sprite2d' });
  assert.equal(added.status, 200);
  assert.equal(added.slot.kind, 'sprite2d');
  // A 3D game shows pictures on its interface, but no skeleton.
  fs.cpSync(path.join(fixtureGames, 'snow-shrine-3d'), path.join(wing.gamesRoot, 'snow-shrine-3d'), {
    recursive: true
  });
  const skeleton = await wing.call('/api/projects/snow-shrine-3d/slots', { label: '雪狐骨骼', kind: 'spine2d' });
  assert.equal(skeleton.status, 400);
  assert.equal(skeleton.code, 'SLOT_KIND_INVALID');
  const portrait = await wing.call('/api/projects/snow-shrine-3d/slots', { label: '雪狐头像', kind: 'sprite2d' });
  assert.equal(portrait.status, 200, portrait.error);
  assert.equal(portrait.slot.kind, 'sprite2d');
});

test('a local agent that fails makes no game, and the API says why', async t => {
  const agent = fakeAgent(t, 'fail');
  const wing = await startWing(t, { preferredBrain: 'auto', customCliPaths: { codex: agent.bin } });
  const before = wing.projects();
  const refused = await wing.call('/api/projects/spark-create', { brief: FISHING_BRIEF });
  assert.equal(refused.status, 502);
  assert.equal(refused.code, 'AI_GENERATION_FAILED');
  assert.match(refused.error, /因为 AI 不可用（[^）]*Usage limit reached/);
  assert.match(refused.error, /没有用离线模板代替你的描述/);
  assert.deepEqual(
    refused.attempts.map(attempt => [attempt.name, attempt.ran]),
    [['OpenAI Codex CLI', true]]
  );
  assert.deepEqual(wing.projects(), before);
});

test('an agent is reported in its own words, from either stream', () => {
  assert.equal(
    agentFailure(1, '', 'Not logged in · Please run /login\n'),
    '没有登录（它的回复：“Not logged in · Please run /login”）。请先用它登录，或在「AI 模型中心」改选其他 AI'
  );
  assert.equal(
    agentFailure(3, 'starting\nUsage limit reached\n', ''),
    '运行失败（退出码 3）：starting Usage limit reached'
  );
  assert.equal(agentFailure(2, '', ''), '运行失败：退出码 2');
  assert.equal(agentFailure(0, '', ''), '没有输出任何内容');
});

test('an agent that is not signed in passes the game to the next installed one, and the creator is told', async t => {
  const claude = fakeAgent(t, 'signed-out', 'claude');
  const codex = fakeAgent(t, 'game');
  const wing = await startWing(t, { preferredBrain: 'auto', customCliPaths: { claude: claude.bin, codex: codex.bin } });
  const boot = await wing.call('/api/bootstrap');
  assert.deepEqual(
    boot.byokStatus.gameWriters.map(writer => writer.id),
    ['claude', 'codex']
  );

  const created = await wing.call('/api/projects/spark-create', { brief: FISHING_BRIEF });
  assert.equal(created.status, 200);
  assert.equal(created.project.synthesizedBy, '本机 OpenAI Codex CLI');
  assert.ok(claude.given().specification.includes(FISHING_BRIEF));
  assert.equal(
    created.project.notice,
    'ℹ️ Claude Code CLI：没有登录（它的回复：“Not logged in · Please run /login”）。请先用它登录，或在「AI 模型中心」改选其他 AI。这次由本机 OpenAI Codex CLI编写。接下来半小时，Wing 会先用其他 AI，不再每次先试没有登录的那个；登录后在「AI 模型中心」保存一次设置，就会立即再用它。'
  );
  assert.ok(created.bundle.chat.at(-1).text.startsWith(created.project.notice));

  // Told once: the next game goes straight to Codex, without asking Claude Code or saying so again.
  const again = await wing.call('/api/projects/spark-create', { brief: FISHING_BRIEF });
  assert.equal(again.status, 200);
  assert.equal(claude.calls().length, 1);
  assert.equal(again.project.notice, undefined);
  // Saved settings are a fresh start: Claude Code is asked again.
  await wing.call('/api/byok', { preferredBrain: 'auto' });
  await wing.call('/api/projects/spark-create', { brief: FISHING_BRIEF });
  assert.equal(claude.calls().length, 2);
});

test('an agent that answers in one message works in an empty folder of its own, never among the games', async t => {
  const agent = fakeAgent(t, 'game');
  const wing = await startWing(t, {
    preferredBrain: 'local-cli',
    preferredCli: 'codex',
    customCliPaths: { codex: agent.bin }
  });
  const created = await wing.call('/api/projects/spark-create', { brief: FISHING_BRIEF });
  assert.equal(created.status, 200);
  const creating = agent.calls().length;
  // A single-file game's edit sends its code and numbers with the request: the agent needs nothing of its folder.
  const edit = await wing.call('/api/projects/catch-the-moon/iterate', { prompt: '加一个收集图鉴' });
  assert.equal(edit.status, 200, edit.error);
  const calls = agent.calls();
  assert.ok(calls.length > creating, 'the edit asked the agent');
  const temporary = fs.realpathSync.native(os.tmpdir());
  for (const { cwd } of calls) {
    assert.match(path.basename(cwd), /^wing-agent-message-[a-zA-Z0-9]{6}$/);
    // A Windows TEMP can use an 8.3 alias: compare the parents as they resolve, once the folder is gone.
    assert.ok(samePhysicalPath(fs.realpathSync.native(path.dirname(cwd)), temporary), cwd);
    assert.equal(fs.existsSync(cwd), false);
  }
  // Each turn has a folder of its own.
  assert.equal(new Set(calls.map(call => call.cwd)).size, calls.length);
});

test('a chosen agent that is not installed makes and changes nothing', async t => {
  const wing = await startWing(t, { preferredBrain: 'local-cli', preferredCli: 'codex' });
  const boot = await wing.call('/api/bootstrap');
  assert.deepEqual(boot.byokStatus.gameWriters, []);
  const before = wing.projects();
  const refused = await wing.call('/api/projects/spark-create', { brief: FISHING_BRIEF });
  assert.equal(refused.status, 503);
  assert.equal(refused.code, 'AI_UNAVAILABLE');
  assert.deepEqual(
    refused.attempts.map(attempt => [attempt.name, attempt.ran]),
    [['Codex', false]]
  );
  assert.deepEqual(wing.projects(), before);

  const revision = (await wing.call('/api/projects/catch-the-moon')).project.revision;
  const edit = await wing.call('/api/projects/catch-the-moon/iterate', { prompt: '加一个收集图鉴' });
  assert.equal(edit.status, 503);
  assert.equal(edit.code, 'AI_UNAVAILABLE');
  assert.equal((await wing.call('/api/projects/catch-the-moon')).project.revision, revision);
});

test('with no AI at all the offline game says it is not the one described', async t => {
  const wing = await startWing(t);
  const created = await wing.call('/api/projects/spark-create', { brief: FISHING_BRIEF });
  assert.equal(created.status, 200);
  assert.equal(created.project.title, '写实3D加二次元渲染');
  assert.match(created.project.notice, /「3D 首领战」，和你的描述不同/);
  const reply = created.bundle.chat.at(-1);
  assert.ok(reply.text.startsWith(created.project.notice));
  assert.equal(reply.meta.offline, true);

  const edit = await wing.call(`/api/projects/${created.project.id}/iterate`, { prompt: '加一个收集图鉴' });
  assert.equal(edit.status, 200);
  assert.match(edit.notice, /没有可用的 AI/);
  assert.equal(edit.assistantMessage.meta.offline, true);
});

/** A picture of `size` by `size` in one shade, clear but for its middle when `cut`, as a file and as a creator attaches it. */
function picture(shade, { size = 2, cut = false } = {}) {
  const rgba = Buffer.alloc(size * size * 4, shade);
  if (cut) for (let at = 0; at < size * size; at++) rgba[at * 4 + 3] = at === (size * size + size) / 2 ? 255 : 0;
  return encodeRgbaToPng(size, size, rgba);
}
const attached = (name, shade, use) => ({
  name,
  mimeType: 'image/png',
  dataUrl: `data:image/png;base64,${picture(shade).toString('base64')}`,
  ...(use ? { use } : {})
});

test('only the exact picture the creator uploads to a slot becomes approved art in this game', async t => {
  const wing = await startWing(t);
  const dir = path.join(wing.gamesRoot, 'catch-the-moon');
  const design = path.join(dir, 'design');
  fs.mkdirSync(design);
  fs.writeFileSync(path.join(design, 'reference-1.png'), picture(90));
  fs.writeFileSync(path.join(design, 'style-1.png'), picture(120));
  assert.ok(referenceGuard(dir).matches(picture(90)));
  const result = await wing.call('/api/projects/catch-the-moon/slots/seal-hero/upload', attached('moon.png', 90));
  assert.equal(result.status, 200, result.error);
  assert.equal(referenceGuard(dir).matches(picture(90)), false);
  assert.ok(referenceGuard(dir).matches(picture(120)));
});

// A writer that answers in one message was handed the pictures under names its words gave to others, and no picture the
// creator wanted in the game could reach any place but the main character's.
test('a picture for the game goes into the slot its writer names, and one to go by stays out of it', async t => {
  const hero = { id: 'seal-hero', label: '小海豹主角', kind: 'sprite2d', prompt: '一只海豹' };
  const moon = { id: 'full-moon-emblem', label: '满月', kind: 'sprite2d', prompt: '一轮满月' };
  const agent = fakeAgent(t, 'game', 'codex', { slots: [hero, { ...moon, picture: 'asset-1.png' }] });
  const wing = await startWing(t, {
    preferredBrain: 'local-cli',
    preferredCli: 'codex',
    customCliPaths: { codex: agent.bin }
  });
  const created = await wing.call('/api/projects/spark-create', {
    brief: '海豹接月亮',
    attachments: [attached('月亮.png', 90, 'asset'), attached('参考.png', 200), attached('画风.png', 120, 'style')]
  });
  assert.equal(created.status, 200, created.error);

  // It is handed each picture by the name its words give it.
  const given = agent.given();
  const names = given.pictures.map(({ file }) => path.basename(file));
  assert.deepEqual(names, ['style-1.png', 'asset-1.png', 'reference-1.png']);
  names.forEach((name, at) => assert.ok(given.specification.includes(`\n${at + 1}. \`design/${name}\`: `), name));
  assert.match(given.specification, /give that slot `"picture": "asset-1\.png"`/);
  assert.equal(
    fs.existsSync(path.dirname(path.dirname(given.pictures[0].file))),
    false,
    'they are gone once it is written'
  );

  const dir = path.join(wing.gamesRoot, created.project.id);
  const slots = () => JSON.parse(fs.readFileSync(path.join(dir, 'slots.json'), 'utf8')).slots;
  const urls = () => slots().map(({ id, url }) => [id, url ? path.posix.basename(url) : '']);
  assert.deepEqual(urls(), [
    ['seal-hero', ''],
    ['full-moon-emblem', 'asset-1.png']
  ]);
  assert.ok(slots().every(slot => !('picture' in slot)));
  assert.deepEqual(fs.readFileSync(path.join(dir, 'assets', 'asset-1.png')), picture(90));
  assert.deepEqual(fs.readdirSync(path.join(dir, 'design')).sort(), [...names].sort());
  assert.ok(!fs.readdirSync(path.join(dir, 'assets')).some(name => /^(?:style|reference)-/.test(name)));
  const reply = created.bundle.chat.at(-1).text;
  assert.match(reply, /\*\*要放进游戏的图\*\*：放在「满月」里/);
  assert.match(reply, /\*\*你附的图\*\*：AI 看着它们写的，没有直接放进游戏/);

  // Made anew by a writer that names no slot, the picture goes to the main character.
  const answer = JSON.parse(fs.readFileSync(agent.answerFile, 'utf8'));
  fs.writeFileSync(agent.answerFile, JSON.stringify({ ...answer, slots: [hero, moon] }));
  const again = (more = '') =>
    wing.call(`/api/projects/${created.project.id}/iterate`, { prompt: `重新生成这个游戏${more}` });
  const made = await again('，画面要暗黑风');
  assert.equal(made.status, 200, made.error);
  assert.deepEqual(urls(), [
    ['seal-hero', 'asset-1.png'],
    ['full-moon-emblem', '']
  ]);
  assert.match(made.assistantMessage.text, /\*\*要放进游戏的图\*\*：放在「小海豹主角」里/);
  // A game written in one answer has no roadmap: the steps the creator put on the last one, or took off it, wait for
  // the next one made anew.
  const manifest = path.join(dir, 'wing.project.json');
  const record = () => JSON.parse(fs.readFileSync(manifest, 'utf8'));
  const added = [{ title: '钓鱼', build: '在码头钓鱼' }];
  const aside = [{ title: '联机', build: '两个人一起守夜' }];
  fs.writeFileSync(manifest, JSON.stringify({ ...record(), plan: { milestones: [], added, aside } }));
  assert.equal((await again()).status, 200);
  assert.deepEqual([record().plan, record().roadmapWishes], [undefined, { added, aside }]);
  // Unless the creator settled who the main character is: a hero cut out of its background keeps its place.
  fs.writeFileSync(path.join(dir, 'design', 'hero.png'), picture(60, { size: 8, cut: true }));
  assert.equal((await again()).status, 200);
  // What they asked of the last one made anew holds for the next.
  assert.match(agent.calls().at(-1).specification, /创作者之后提过这些修改，新版本也要做到：\n- 画面要暗黑风/);
  assert.match(
    agent.calls().at(-1).specification,
    /创作者自己在路线图里加过这些，新版本也要做到：\n- 钓鱼：在码头钓鱼/
  );
  assert.match(agent.calls().at(-1).specification, /收了起来，新版本先不做：\n- 联机：两个人一起守夜/);
  assert.deepEqual(urls(), [
    ['seal-hero', 'seal-hero-design.png'],
    ['full-moon-emblem', 'asset-1.png']
  ]);
});

for (const [when, providers] of [
  ['with no AI to be found', undefined],
  ['of the templates alone, as the creator chose', { preferredBrain: 'builtin-synth' }]
])
  test(`a game made ${when} says that the pictures wait for one, and keeps them`, async t => {
    const wing = await startWing(t, providers);
    const created = await wing.call('/api/projects/spark-create', {
      brief: '割草游戏',
      attachments: [attached('参考.png', 200)]
    });
    assert.equal(created.status, 200, created.error);
    assert.match(created.bundle.chat.at(-1).text, /\*\*你附的图\*\*：离线模板不看图，图留在工程里/);
    const dir = path.join(wing.gamesRoot, created.project.id);
    assert.deepEqual(fs.readdirSync(path.join(dir, 'design')), ['reference-1.png']);
    // Nor does the game tell its player of them.
    const scenes = path.join(dir, 'src', 'scenes');
    for (const file of fs.readdirSync(scenes))
      assert.doesNotMatch(fs.readFileSync(path.join(scenes, file), 'utf8'), /参考图/, file);
  });

// A model that reads only words was sent a request that told it to look at the pictures, and the creator was told that
// it had written the game from them.
test('a model that reads only words is told so, and the creator that their pictures were not looked at', async t => {
  const asked = [];
  let answer = {
    title: '守夜的海豹',
    summary: '写好了',
    controls: '方向键移动',
    tuning: { parameters: [] },
    slots: [{ id: 'seal-hero', label: '小海豹主角', kind: 'sprite2d', prompt: '一只海豹' }],
    gameMjs: fs.readFileSync(path.join(fixtureGames, 'catch-the-moon', 'game.mjs'), 'utf8')
  };
  const service = http.createServer(async (req, res) => {
    asked.push(JSON.parse(await text(req)));
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ choices: [{ message: { content: '```json\n' + JSON.stringify(answer) + '\n```' } }] }));
  });
  await new Promise(resolve => service.listen(0, '127.0.0.1', resolve));
  t.after(() => service.close());
  const wing = await startWing(t, {
    preferredBrain: 'deepseek',
    deepseek: {
      apiKey: 'test-key',
      baseUrl: `http://127.0.0.1:${service.address().port}/v1`,
      textModel: 'deepseek-flash'
    }
  });
  const unseen = /\*\*你附的图\*\*：这次用的模型看不了图/;
  const create = attachments => wing.call('/api/projects/spark-create', { brief: '守夜的海豹', attachments });
  const created = await create([attached('参考.png', 200), attached('海豹.png', 90, 'asset')]);
  assert.equal(created.status, 200, created.error);
  assert.match(asked[0].messages.at(-1).content, /You read words only, and are shown no picture/);
  const told = created.bundle.chat.at(-1).text;
  assert.match(told, unseen);
  assert.doesNotMatch(told, /AI 看着它们写的/);
  // One that goes into the game as it is needs no looking at: Wing puts it there.
  const own = await create([attached('海豹.png', 90, 'asset')]);
  assert.doesNotMatch(own.bundle.chat.at(-1).text, unseen);
  assert.match(own.bundle.chat.at(-1).text, /小海豹主角/);
  // Without a picture, nothing is said of any.
  const before = asked.length;
  assert.doesNotMatch((await create([])).bundle.chat.at(-1).text, unseen);
  assert.doesNotMatch(asked[before].messages.at(-1).content, /You read words only/);
  // An edit with a picture says so too.
  const { id } = created.project;
  const [line] = fs.readFileSync(path.join(wing.gamesRoot, id, 'src', 'main.ts'), 'utf8').match(/^import .*$/m);
  answer = { summary: '改好了', patches: [{ file: 'src/main.ts', search: line, replace: `// 海豹\n${line}` }] };
  const edited = await wing.call(`/api/projects/${id}/iterate`, {
    prompt: '海豹照这张图画',
    attachments: [attached('参考.png', 200)]
  });
  assert.equal(edited.status, 200, edited.error);
  assert.match(edited.assistantMessage.text, unseen);
  assert.match(asked.at(-1).messages.at(-1).content, /You read words only/);
});

test('motion respects the creator, resolves written requests and never infers Spine from a mention', () => {
  const resolve = (brief, choices = {}) => creatorChoices({ animation: 'auto', ...choices }, brief);
  assert.equal(resolve('使用 Spine 4.3 做主角').animation, 'spine');
  assert.equal(resolve('用龙骨给人物绑定').animation, 'bones');
  assert.equal(resolve('Use DragonBones for the lead').animation, 'bones');
  assert.equal(resolve('不要用 Spine，改用白鹭龙骨').animation, 'bones');
  assert.equal(resolve('不要用龙骨或 Spine，只用静态图').animation, 'static');
  assert.equal(resolve('Spine vs 龙骨，哪种好？').animation, undefined);
  assert.equal(resolve('像 Spine 一样流畅').animation, undefined);
  assert.equal(resolve('使用 Spine', { animation: 'frames' }).animation, 'frames');
  assert.equal(resolve('用龙骨', { dimension: '3d' }).animation, undefined);
  assert.equal(resolve('不要 Spine，做一个跑步角色').animation, undefined);
});

test('a space after an existing asset qualifier does not change an explicit format choice', () => {
  const choice = brief => creatorChoices({ dimension: '2d' }, brief).animation;
  for (const [name, format] of [
    ['Spine', 'spine'],
    ['DragonBones', 'bones']
  ]) {
    assert.equal(choice('保留已有 ' + name), format);
    assert.equal(choice('保留已有' + name), format);
    assert.equal(choice('主角使用现有的  ' + name), format);
    assert.equal(choice('导入原来的 ' + name), format);
    assert.equal(choice('不保留已有 ' + name), undefined);
    assert.equal(choice('不要使用现有的 ' + name), undefined);
    assert.equal(choice('能否保留已有 ' + name + '？'), undefined);
    assert.equal(choice('项目里已有 ' + name), undefined);
  }
  assert.equal(choice('不要保留已有 Spine，改用龙骨'), 'bones');
  assert.equal(choice('保留已有 Spine 或 DragonBones'), undefined);
});

test('motion direction follows the actor and rules clock, leaving unrelated requests alone', () => {
  for (const [mode, brief] of [
    ['2d', '给角色头像和开始按钮加回弹'],
    ['2d', '比较 Spine 和龙骨，哪个更方便？'],
    ['3d', 'GLB 建筑加一排窗户'],
    ['3d', 'Ocean waves and a static menu']
  ]) {
    assert.equal(motionDirection(mode, undefined, brief), '', brief);
  }
  const flat = motionDirection('2d', 'static', '角色按住蓄力，松手挥剑');
  assert.match(flat, /支点.*道具/);
  assert.doesNotMatch(flat, /wing\.act|"motion":"bones"/);
  const model = motionDirection('3d', undefined, '主角冲刺起跳后落地');
  assert.match(model, /GLB.*wing\.slot3d.*wing\.act/);
  assert.doesNotMatch(model, /slot2d|setAnimationLayers/);
  const spine = motionDirection('2d', 'spine', '保留主角现有动作');
  assert.match(spine, /Spine 4\.3.*待机.*移动.*自动.*wing\.act.*一次/);
  assert.doesNotMatch(spine, /setAnimationLayers/);
  for (const text of [flat, model, spine, motionDirection('2d', 'bones', '主角换装')]) {
    assert.match(text, /规则时钟.*1\/60 秒.*停帧.*复播/);
  }
});

test('automatic motion uses the playable lead after scenery and creates the requested action on the rig', async t => {
  const agent = fakeAgent(t, 'game', 'codex', {
    slots: [
      { id: 'full-moon-emblem', kind: 'sprite2d', label: '月亮图标' },
      { id: 'seal-hero', kind: 'sprite2d', label: '主角' }
    ]
  });
  const wing = await startWing(t, {
    preferredBrain: 'local-cli',
    preferredCli: 'codex',
    customCliPaths: { codex: agent.bin }
  });
  const created = await wing.call('/api/projects/spark-create', {
    brief: '2D 游戏，让小狐狸边跑边招手，脚底不要滑',
    choices: { dimension: '2d', animation: 'auto' }
  });
  assert.equal(created.status, 200);
  const dir = path.join(wing.gamesRoot, created.project.id);
  const { slots } = JSON.parse(fs.readFileSync(path.join(dir, 'slots.json'), 'utf8'));
  const lead = slots.find(x => x.id === 'seal-hero');
  assert.match(lead.url ?? '', /\.bones\.json$/);
  assert.ok(lead.spineMeta.animations.includes('wave'));
  assert.match(created.bundle.chat.at(-1).text, /自动选择白鹭龙骨.*wave/);
  assert.equal(slots.find(x => x.id === 'full-moon-emblem').kind, 'sprite2d');
  assert.match(agent.given().specification, /wing\.setAnimationLayers/);
  assert.match(agent.given().specification, /规则时钟.*1\/60 秒.*停帧.*复播/);
});

test('automatic motion accepts the writer’s choice for a named actor, never a silent Spine dependency', async t => {
  const agent = fakeAgent(t, 'game', 'codex', {
    slots: [
      { id: 'full-moon-emblem', kind: 'sprite2d', label: '标志', motion: 'spine' },
      {
        id: 'seal-hero',
        kind: 'sprite2d',
        label: '小海豹',
        motion: 'bones',
        actions: ['jump', 'cheer', '__proto__', 'not-a-preset']
      }
    ]
  });
  const wing = await startWing(t, {
    preferredBrain: 'local-cli',
    preferredCli: 'codex',
    customCliPaths: { codex: agent.bin }
  });
  const created = await wing.call('/api/projects/spark-create', {
    brief: FISHING_BRIEF,
    choices: { dimension: '2d', animation: 'auto' }
  });
  assert.equal(created.status, 200);
  const { slots } = JSON.parse(fs.readFileSync(path.join(wing.gamesRoot, created.project.id, 'slots.json'), 'utf8'));
  const lead = slots.find(x => x.id === 'seal-hero');
  assert.match(lead.url ?? '', /\.bones\.json$/);
  assert.deepEqual(lead.spineMeta.animations, ['idle', 'move', 'attack', 'hit', 'jump', 'cheer']);
  assert.ok(!slots.some(x => x.url?.endsWith('.spine.json')));
});

test('creation distinguishes a requested format from UI, questions, comparisons and an implicit model', () => {
  for (const brief of [
    '使用静态图标，主角边跑边招手',
    'UI使用序列帧，主角边跑边招手',
    '如果我用 Spine 会有什么区别',
    '保留 Spine 兼容性，做一个纯文字游戏',
    'Use Spine-like motion',
    'Can I use Spine for the hero?',
    '不用骨骼，主角使用静态图标',
    '不要使用 Spine，保留现有素材',
    '主角禁用 Spine',
    '主角使用 Spine 以外的方案',
    '不能使用 Spine',
    '没有使用 Spine',
    '请勿使用 Spine',
    '不采用 Spine',
    '用 Spine 风格设计一张静态海报',
    'Use Spine-style motion',
    '主角用 Spine 或龙骨',
    '角色使用 Spine 还是龙骨',
    'Use Spine or DragonBones for the hero'
  ]) {
    assert.equal(creatorChoices({}, brief).animation, undefined, brief);
  }
  for (const brief of [
    '主角用 Spine 4.3 做动画',
    'Use Spine for the hero',
    '主角使用 Spine，不用龙骨',
    '使用 Spine 做不倒翁主角'
  ]) {
    assert.equal(creatorChoices({}, brief).animation, 'spine', brief);
  }
  assert.equal(inferRichGameBlueprint('2D 山谷世界').is3D, false);
  assert.equal(inferRichGameBlueprint('3D 游戏，附带 2D 图标').is3D, true);
  assert.equal(inferRichGameBlueprint('主角使用龙骨，探索山谷世界').is3D, false);
  assert.equal(creatorChoices({}, '主角使用龙骨，探索山谷世界').animation, 'bones');
  assert.equal(inferRichGameBlueprint('用 GLB 自带动作').is3D, true);
  assert.equal(inferRichGameBlueprint('用 glTF 自带动作', [], { dimension: '2d' }).is3D, false);
  assert.equal(creatorChoices({}, '3D 山谷世界，用 Spine 做角色').animation, undefined);
});

test('auto binds only the intended character and refuses untrusted portraits and ambiguous formats', async () => {
  const lead = { id: 'hero', kind: 'sprite2d' };
  const other = { id: 'npc', kind: 'sprite2d', motion: 'static' };
  const code = "wing.slot2d('hero', {}); wing.slot2d('npc', {});";
  assert.equal(motionLead([other, lead], code), lead);
  assert.equal(motionLead([{ ...other, motion: 'bones' }, lead], code, true), lead);
  assert.equal(motionLead([lead], "wing.asset('hero'); // wing.slot2d('hero')"), undefined);
  assert.equal(
    motionLead([lead, { ...other, id: 'player', motion: undefined }], code.replace('npc', 'player')),
    undefined
  );
  assert.equal(autoBones(lead, 'Spine 和龙骨有什么区别？'), false);
  assert.equal(autoBones(lead, '像 Spine 一样流畅'), false);
  assert.equal(autoBones(lead, '主角需要骨骼动画'), true);
  assert.equal(autoBones({ ...lead, motion: 'bones' }, '主角禁用龙骨'), false);
  assert.equal(autoBones({ ...lead, motion: 'bones' }, '不要再使用龙骨'), false);
  assert.equal(autoBones({ ...lead, motion: 'bones' }, 'Do not use rigging for the character'), false);
  assert.equal(autoBones(lead, '使用静态图标，主角边跑边招手'), true);
  assert.equal(autoBones({ ...lead, motion: 'bones' }, '请不要使用骨骼，主角边跑边招手'), false);
  assert.equal(autoBones({ ...lead, motion: 'static' }, '主角边跑边招手'), false);
  for (const url of [
    '/games-live/other/assets/hero.png',
    '/games-live/game/assets/../hero.png',
    'https://example.invalid/hero.png'
  ]) {
    await assert.rejects(bindPortrait({ projectId: 'game' }, url), /本工程/);
  }
});

test('automatic motion cannot replace a character with an existing rig', async t => {
  const agent = fakeAgent(t, 'game', 'codex', {
    slots: [{ id: 'seal-hero', kind: 'sprite2d', motion: 'bones', url: 'existing.spine.json' }]
  });
  const wing = await startWing(t, {
    preferredBrain: 'local-cli',
    preferredCli: 'codex',
    customCliPaths: { codex: agent.bin }
  });
  const created = await wing.call('/api/projects/spark-create', {
    brief: '2D 主角边跑边招手',
    choices: { animation: 'auto' }
  });
  assert.equal(created.status, 200);
  const { slots } = JSON.parse(fs.readFileSync(path.join(wing.gamesRoot, created.project.id, 'slots.json'), 'utf8'));
  assert.equal(slots.find(x => x.id === 'seal-hero').url, 'existing.spine.json');
  assert.doesNotMatch(created.bundle.chat.at(-1).text, /自动选择白鹭龙骨/);
});

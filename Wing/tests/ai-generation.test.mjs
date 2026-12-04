// SPDX-License-Identifier: Apache-2.0
// A new game and an edit are written by the creator's AI. When that AI is missing or fails, the API answers with a
// code and makes nothing in its place. With no AI at all, Wing names the offline genre it used, and the game is named
// in the creator's own words.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test, { after } from 'node:test';
import { agentFailure } from '../server/agent-orchestrator.mjs';
import { inferRichGameBlueprint } from '../server/gameplay-dna-library.mjs';
import { createWingServer } from '../server/index.mjs';
import { findAppBundledCli } from '../server/multimodal-byok.mjs';

const wingDir = path.resolve(import.meta.dirname, '..');
const FISHING_BRIEF =
  '一个写实3D加二次元渲染的游戏，玩家在海边开船到处移动，海里随机出现一些鱼口，玩家下网有概率捞到鱼，鱼的种类很多，由低到高，还有收集系统和成就系统。';

// No agent installed on this machine may run here: PATH and LOCALAPPDATA name an empty folder for the whole file.
const emptyFolder = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-ai-none-'));
process.env.PATH = emptyFolder;
process.env.LOCALAPPDATA = emptyFolder;
after(() => fs.rmSync(emptyFolder, { recursive: true, force: true }));

function tempDir(t, name) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `wing-${name}-`));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/** A workbench with its own home, AI settings and a copy of one template. */
async function startWing(t, providers) {
  const home = tempDir(t, 'ai-home');
  const previousHome = process.env.EGRET_WING_HOME;
  process.env.EGRET_WING_HOME = home;
  if (providers) fs.writeFileSync(path.join(home, 'providers.local.json'), JSON.stringify(providers));
  const gamesRoot = path.join(home, 'games');
  fs.cpSync(path.join(wingDir, 'games', 'catch-the-moon'), path.join(gamesRoot, 'catch-the-moon'), { recursive: true });
  const app = await createWingServer({ gamesRoot, port: 0 });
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
function fakeAgent(t, mode, name = 'codex', { gameMjs, fix } = {}) {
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
      gameMjs: gameMjs ?? fs.readFileSync(path.join(wingDir, 'games', 'catch-the-moon', 'game.mjs'), 'utf8'),
      slots: []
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
  // The engine's own guide travels with every request, whole, as the authority for engine calls.
  const guide = fs.readFileSync(path.join(wingDir, 'vendor', 'egret3d', 'llms.txt'), 'utf8').trim();
  assert.ok(given.specification.includes(`<egret_engine_guide>\n${guide}\n</egret_engine_guide>`));
  assert.equal(agent.calls().length, 1, 'a game the engine check finds nothing in is not sent back');
  const tuning = JSON.parse(fs.readFileSync(path.join(wing.gamesRoot, created.project.id, 'tuning.json'), 'utf8'));
  assert.deepEqual(tuning, { schemaVersion: 1, parameters: [], presets: [] });
});

for (const [id, name, notes] of [
  ['codex', 'OpenAI Codex CLI', ['开始编写', '思考：Designing fish tiers', '查看：ls docs']],
  ['claude', 'Claude Code CLI', ['开始编写', '思考：Laying out the harbour']]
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
    assert.deepEqual(activity.map(event => event.note).filter(Boolean), notes);
    // Codex sends its answer whole; Claude Code streams it, and the count grows as it writes.
    const written = activity.at(-1).chars;
    if (id === 'claude') assert.ok(written > 1000, `${written} characters`);
    else assert.equal(written, 0);
  });
}

// A 3D game whose look is written the way three.js writes fog: a colour with near, which hides the whole world.
const THREE_STYLE_LOOK = 'game.look({ fog: 0x233d56, fogNear: 28 });';
const threeStyleGame = () =>
  fs
    .readFileSync(path.join(wingDir, 'games', 'snow-shrine-3d', 'game.mjs'), 'utf8')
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

test('a local agent that fails makes no game, and the API says why', async t => {
  const agent = fakeAgent(t, 'fail');
  const wing = await startWing(t, { preferredBrain: 'auto', customCliPaths: { codex: agent.bin } });
  const before = wing.projects();
  const refused = await wing.call('/api/projects/spark-create', { brief: FISHING_BRIEF });
  assert.equal(refused.status, 502);
  assert.equal(refused.code, 'AI_GENERATION_FAILED');
  assert.match(refused.error, /Usage limit reached/);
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
    'ℹ️ Claude Code CLI：没有登录（它的回复：“Not logged in · Please run /login”）。请先用它登录，或在「AI 模型中心」改选其他 AI。这次由本机 OpenAI Codex CLI编写。'
  );
  assert.ok(created.bundle.chat.at(-1).text.startsWith(created.project.notice));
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

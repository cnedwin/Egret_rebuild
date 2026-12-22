// SPDX-License-Identifier: Apache-2.0
// What the workbench knows of a game beyond the stage: the builds Wing runs (their stages, steps, pace, agent, model and
// effort, kept across a reload and told as interrupted after a restart, and stopped on the creator's word with their
// agents), a deleted project waiting in the recycle bin, the project opened last, a game's health in one place and the
// overview of the AI and services Wing found.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  BuildBusy,
  BuildJobs,
  BuildStopped,
  currentBuild,
  plainLine,
  remainingMinutes,
  stageOf,
  throwIfStopped
} from '../server/build-jobs.mjs';
import { tryRunLocalAgentCli } from '../server/local-agents.mjs';
import { WorkspaceManager } from '../server/workspace-manager.mjs';
import { gameHealth, healthSummary, readHealthRecord, recordBuild } from '../server/game-health.mjs';
import { servicesOverview, writerMissing } from '../server/ai-services.mjs';
import { createWingServer } from '../server/index.mjs';

const wingDir = path.resolve(import.meta.dirname, '..');
// Early single-file Wing games, kept as fixtures of a project to work on and of a game an agent writes.
const fixtureGames = path.join(wingDir, 'tests', 'fixtures', 'games');

function tempDir(t, name) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `wing-${name}-`));
  t.after(() => {
    // A folder an ended agent let go of a moment ago may still be held on Windows; the temp folder is left then.
    try {
      fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    } catch {}
  });
  return dir;
}

/** Sets Wing's home for the test and puts the old one back after it. */
function withHome(t, home) {
  const previous = process.env.EGRET_WING_HOME;
  process.env.EGRET_WING_HOME = home;
  t.after(() => {
    if (previous === undefined) delete process.env.EGRET_WING_HOME;
    else process.env.EGRET_WING_HOME = previous;
  });
}

/** A local agent at a path of its own: the fake agent with the given environment. */
function fakeAgent(t, name, env) {
  const dir = tempDir(t, 'fake-agent');
  const script = path.join(wingDir, 'tests', 'fixtures', 'fake-agent.mjs');
  if (process.platform === 'win32') {
    const bin = path.join(dir, `${name}.cmd`);
    const sets = Object.entries(env).map(([key, value]) => `@set "${key}=${value}"\r\n`);
    fs.writeFileSync(bin, `${sets.join('')}@"${process.execPath}" "${script}" %*\r\n`);
    return bin;
  }
  const bin = path.join(dir, name);
  const exports = Object.entries(env).map(([key, value]) => `${key}='${value}'`);
  fs.writeFileSync(bin, `#!/bin/sh\nexport ${exports.join(' ')}\nexec "${process.execPath}" "${script}" "$@"\n`, {
    mode: 0o755
  });
  return bin;
}

/** Whether a process is still there. */
function alive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

test('each progress phase belongs to the stage the creator reads, and a fix to the stage that asked for it', () => {
  assert.equal(stageOf('plan'), 'plan');
  assert.equal(stageOf('milestone'), 'build');
  assert.equal(stageOf('review', { current: 'playtest' }), 'review');
  assert.equal(stageOf('cli', { turn: 'plan' }), 'plan');
  assert.equal(stageOf('cli', { turn: 'build', current: 'check' }), 'build');
  assert.equal(stageOf('cli', { turn: 'fix', current: 'playtest' }), 'playtest');
  assert.equal(stageOf('cli', { turn: 'fix', current: 'prepare' }), 'build');
  assert.equal(stageOf('cli-activity', { current: 'review' }), 'review');
  assert.equal(stageOf('check', { current: 'build' }), 'check');
  assert.equal(stageOf('mount', { current: 'review' }), 'finish');
  assert.equal(plainLine('🧱 第 2/5 步：潮汐…  '), '第 2/5 步：潮汐…');
  // Two steps in twenty minutes leave three, at ten a step, less the two minutes the third has taken.
  assert.equal(remainingMinutes({ index: 3, through: 5, firstAt: 0, currentAt: 20 * 60000 }, 22 * 60000), 28);
  assert.equal(remainingMinutes({ index: 1, through: 5, firstAt: 0, currentAt: 0 }, 60000), null);
});

test('a build records its stages, steps, pace, agent, model and effort, and stays known after Wing restarts', async t => {
  const dir = tempDir(t, 'builds');
  const file = path.join(dir, 'builds.json');
  let clock = 1_000_000;
  const told = [];
  const jobs = new BuildJobs({ file, onChange: snapshot => told.push(snapshot), now: () => clock });
  const job = jobs.start({ id: 'build-0001', kind: 'create', title: '🌊 海湾拾贝' });
  assert.equal(job.id, 'build-0001');
  assert.equal(job.title, '海湾拾贝');

  await jobs
    .run(job, async () => {
      assert.equal(currentBuild(), job);
      const tell = (phase, detail, extra = {}) => {
        clock += 60_000;
        jobs.progress({ phase, detail, projectId: null, ...extra });
      };
      tell('memory', '🧠 正在读取…');
      tell('cli', '正在定计划', { agent: 'OpenAI Codex CLI', turn: 'plan', model: 'gpt-6.2-astra', effort: 'xhigh' });
      tell('plan', '📋 AI 把游戏分成 3 步', { milestones: ['海湾', '潮汐', '结局'] });
      tell('milestone', '🧱 第 1/3 步：海湾…', { milestone: 1, milestones: ['海湾', '潮汐', '结局'], through: 3 });
      tell('cli', '🧱 第 1/3 步：海湾…', {
        agent: 'OpenAI Codex CLI',
        turn: 'build',
        model: 'gpt-6.2-astra',
        effort: 'high'
      });
      jobs.progress({ phase: 'cli-activity', projectId: null, note: '先搭建海湾', chars: 120 });
      tell('check', '🔧 引擎检查…');
      clock += 8 * 60_000;
      tell('milestone', '🧱 第 2/3 步：潮汐…', { milestone: 2, milestones: ['海湾', '潮汐', '结局'], through: 3 });
      const now = jobs.get(job.id);
      assert.equal(now.stage, 'build');
      // Each step is told with when it began, for how long it took, and what it added once built (none yet).
      assert.deepEqual(now.milestone, {
        index: 2,
        total: 3,
        through: 3,
        titles: ['海湾', '潮汐', '结局'],
        begun: { 1: 1_240_000, 2: 1_900_000 },
        said: {}
      });
      // The first step took eleven minutes: the two left take about twenty-two.
      assert.equal(now.remainingMinutes, 22);
      assert.equal(now.agent, 'OpenAI Codex CLI');
      assert.equal(now.model, 'gpt-6.2-astra');
      assert.equal(now.effort, 'high');
      assert.equal(now.notes.at(-1).text, '先搭建海湾');
      assert.equal(now.detail, '第 2/3 步：潮汐…');
      assert.ok(now.stages.plan && now.stages.check);
      tell('review', '正在评审', {
        agent: 'OpenAI Codex CLI',
        turn: 'review',
        model: 'gpt-6.2-astra',
        effort: 'medium'
      });
      assert.equal(jobs.get(job.id).stage, 'review');
      assert.equal(jobs.get(job.id).effort, 'medium');
      return { id: 'bay-game', title: '海湾拾贝' };
    })
    .then(made => assert.equal(made.id, 'bay-game'));
  const done = jobs.get(job.id);
  assert.equal(done.state, 'done');
  assert.equal(done.stage, 'finish');
  assert.ok(told.some(snapshot => snapshot.state === 'done'));
  assert.equal(jobs.typical('create').count, 1);

  // A build running when Wing closed is told as interrupted when it opens again.
  const running = jobs.start({ kind: 'edit', projectId: 'bay-game', title: '加潮汐' });
  assert.throws(() => jobs.start({ kind: 'edit', projectId: 'bay-game' }), BuildBusy);
  const reopened = new BuildJobs({ file, now: () => clock });
  const after = reopened.get(running.id);
  assert.equal(after.state, 'interrupted');
  assert.match(after.error, /被关闭/);
  assert.equal(reopened.get(job.id).state, 'done');
  assert.equal(reopened.list().running.length, 0);
});

test('a stopped build ends its agent and everything it started, and goes no further', async t => {
  const dir = tempDir(t, 'stop');
  const pids = path.join(dir, 'pids.txt');
  const bin = fakeAgent(t, 'codex', {
    FAKE_AGENT_STUDIO_PAUSE_MS: '60000',
    FAKE_AGENT_PID_FILE: pids,
    FAKE_AGENT_GAME: path.join(dir, 'none.json')
  });
  const jobs = new BuildJobs();
  const job = jobs.start({ kind: 'create', title: '停下来' });
  const began = Date.now();
  const answered = jobs.run(job, async () => {
    const answer = await tryRunLocalAgentCli(bin, 'codex', 'write the game', dir, { write: true });
    assert.equal(answer.stopped, true);
    throwIfStopped();
    return 'not reached';
  });
  // The agent starts, then the creator stops the build.
  while (!fs.existsSync(pids)) await new Promise(resolve => setTimeout(resolve, 50));
  const pid = Number(fs.readFileSync(pids, 'utf8').trim().split('\n')[0]);
  assert.ok(alive(pid));
  assert.equal(jobs.stop(job.id).state, 'stopping');
  await assert.rejects(answered, BuildStopped);
  assert.ok(Date.now() - began < 20_000, 'the agent did not keep the build waiting');
  assert.equal(jobs.get(job.id).state, 'stopped');
  // The agent itself, under its command shim on Windows, has ended.
  const deadline = Date.now() + 10_000;
  while (alive(pid) && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 100));
  assert.equal(alive(pid), false);
  // A stopped build starts no other agent.
  await jobs.run(jobs.start({ kind: 'edit' }), async () => {
    jobs.stop(currentBuild().id);
    const answer = await tryRunLocalAgentCli(bin, 'codex', 'again', dir, { write: true });
    assert.equal(answer.stopped, true);
  });
  assert.equal(fs.readFileSync(pids, 'utf8').trim().split('\n').length, 1);
});

test('a deleted project waits in the recycle bin with its snapshots and comes back whole', t => {
  const home = tempDir(t, 'trash-home');
  withHome(t, home);
  const games = tempDir(t, 'trash-games');
  const workspace = new WorkspaceManager({ templatesRoot: games });
  const root = workspace.getUserWorkspaceRoot();
  const dir = path.join(root, 'tide-game');
  fs.mkdirSync(path.join(dir, '.wing', 'backups'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'wing.project.json'), JSON.stringify({ id: 'tide-game', title: '潮汐' }));
  fs.writeFileSync(path.join(dir, '.wing', 'backups', 'snapshot-1.zip'), 'zip');

  workspace.noteOpened('tide-game');
  assert.equal(workspace.lastOpened(), 'tide-game');

  const { catalog, trashed } = workspace.deleteUserProject('tide-game');
  assert.equal(catalog.userProjects.length, 0);
  assert.equal(fs.existsSync(dir), false);
  assert.equal(trashed.title, '潮汐');
  const [entry] = workspace.listTrash();
  assert.equal(entry.entryId, trashed.entryId);
  assert.ok(fs.existsSync(path.join(home, 'trash', entry.entryId, 'project', '.wing', 'backups', 'snapshot-1.zip')));
  // A deleted project is not the one to open next.
  assert.equal(workspace.lastOpened(), null);

  const { restored } = workspace.restoreFromTrash(entry.entryId);
  assert.equal(restored.id, 'tide-game');
  assert.ok(fs.existsSync(path.join(dir, '.wing', 'backups', 'snapshot-1.zip')));
  assert.equal(workspace.listTrash().length, 0);
  assert.equal(workspace.lastOpened(), 'tide-game');

  // Restoring over a project of the same name is refused; emptying an entry removes it for good.
  const again = workspace.deleteUserProject('tide-game').trashed;
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'wing.project.json'), JSON.stringify({ id: 'tide-game', title: '另一个' }));
  assert.throws(() => workspace.restoreFromTrash(again.entryId), /已经有一个/);
  assert.deepEqual(workspace.purgeTrash(again.entryId), []);
  assert.throws(() => workspace.restoreFromTrash('../outside'), /回收站里没有/);

  // A project opened from elsewhere on disk is only taken off the list, and put back on it.
  const outside = tempDir(t, 'outside-project');
  fs.writeFileSync(path.join(outside, 'wing.project.json'), JSON.stringify({ id: 'far-game', title: '远方' }));
  const cfg = workspace.getConfig();
  cfg.externalProjects.push({ id: 'far-game', path: outside, addedAt: new Date().toISOString() });
  workspace.saveConfig(cfg);
  const far = workspace.deleteUserProject('far-game').trashed;
  assert.equal(far.external, true);
  assert.ok(fs.existsSync(path.join(outside, 'wing.project.json')));
  workspace.restoreFromTrash(far.entryId);
  assert.ok(workspace.listCatalog().userProjects.some(project => project.id === 'far-game'));
});

test("a game's health holds its readiness, steps, last playtest, review in both languages and what stores need", t => {
  const dir = path.join(tempDir(t, 'health'), 'five-copy');
  fs.cpSync(path.join(wingDir, 'games', 'five-lanterns'), dir, { recursive: true });
  const project = JSON.parse(fs.readFileSync(path.join(dir, 'wing.project.json'), 'utf8'));

  const fresh = gameHealth(dir, project);
  assert.equal(fresh.readiness.total, 18);
  assert.equal(fresh.lastBuild, null);
  // Without a playtest the items only a playtest judges wait for one.
  assert.deepEqual(
    fresh.readiness.items.filter(item => item.pending).map(item => item.id),
    ['feel', 'lowEnd', 'ui']
  );
  assert.ok(fresh.readiness.items.every(item => item.hint));
  assert.equal(fresh.milestones.total, project.plan.milestones.length);

  recordBuild(dir, {
    kind: 'edit',
    engineUsed: '本机 OpenAI Codex CLI',
    outcome: {
      worked: [{ phase: 'build', model: 'gpt-6.2-astra', effort: 'high', turns: 3 }],
      complete: true,
      engineProblems: [],
      tests: { files: ['tests/rules.test.ts'], passed: 4, failed: [], balance: [{ wins: 0.5 }] },
      playtests: [
        {
          round: 1,
          shell: { missingText: [] },
          systems: [{ name: '五色换珠', ok: true }],
          autoplay: {
            feel: { perMinute: { feedback: 3, sounds: 1 }, moved: 0.01, counts: { slotActors: 0, images: 2 } }
          },
          journey: {
            phone: { fps: 22, slowdown: 4, on: 'battle' },
            screens: [
              { id: 'title', ui: [] },
              { id: 'battle', ui: [{ kind: 'many-primaries', zh: '2 个主按钮互相争抢（施放、收手）' }] }
            ]
          }
        }
      ],
      review: {
        verdict: '能玩到结局，手机上偏卡',
        issues: [
          {
            severity: 'major',
            area: 'feel',
            issue: 'Spells land with no impact.',
            zh: '施法没有打击感',
            fix: 'Add a shake.'
          },
          { severity: 'minor', area: 'audio', issue: 'Quiet.', zh: '', fix: '' }
        ],
        polished: 1,
        recheck: {
          verdict: '还差一点',
          fixed: [],
          open: [{ severity: 'major', issue: 'Spells land with no impact.', zh: '施法没有打击感', why: 'Still flat.' }],
          fresh: [],
          unsure: []
        }
      }
    }
  });
  const health = gameHealth(dir, project);
  assert.equal(health.lastBuild.writer, '本机 OpenAI Codex CLI');
  assert.equal(health.playtest.phone.fps, 22);
  assert.equal(health.playtest.screens[1].findings[0].zh, '2 个主按钮互相争抢（施放、收手）');
  assert.equal(health.playtest.feel.thin, true);
  assert.equal(health.review.issues[0].zh, '施法没有打击感');
  assert.equal(health.review.recheck.open.length, 1);
  // The playtest now judges the items that waited for it: a slow phone and a screen of two primaries fail.
  const byId = Object.fromEntries(health.readiness.items.map(item => [item.id, item]));
  assert.equal(byId.lowEnd.pending, false);
  assert.equal(byId.lowEnd.ok, false);
  assert.equal(byId.ui.ok, false);
  assert.equal(byId.tests.ok, true);
  assert.ok(Array.isArray(health.release.problems));

  const summary = healthSummary(dir, project);
  assert.equal(summary.openIssues, 1);
  assert.equal(summary.readiness.total, 18);
  assert.ok(summary.lastBuildAt);

  // A change that ran no review keeps the review before it.
  recordBuild(dir, { kind: 'edit', outcome: { playtests: [], tests: null } });
  assert.equal(readHealthRecord(dir).review.issues.length, 2);
  assert.equal(readHealthRecord(dir).builds, 2);
  const current = gameHealth(dir, project);
  assert.ok(current.readiness.items.find(item => item.id === 'lowEnd').pending);
  assert.equal(current.playtest, null);
  assert.equal(current.tests, null);
  assert.equal(current.review, null);
  assert.equal(healthSummary(dir, project).openIssues, null);
  recordBuild(dir, {
    outcome: {
      playtests: [
        { shell: {}, journey: { phone: { fps: 60 } } },
        { skipped: 'offline', checkOnly: true }
      ]
    }
  });
  assert.equal(gameHealth(dir, project).playtest, null);
  assert.equal(readHealthRecord(dir).playtest.phone.fps, 60);
});

test('the overview says which AI writes games and what each missing service leaves the games without', () => {
  const byok = { imageProviderAvailable: () => false, voiceProvider: () => null, musicProviderAvailable: () => false };
  const local = servicesOverview(
    {
      gameWriters: [
        { kind: 'local-cli', id: 'claude', name: 'Claude Code CLI' },
        { kind: 'local-cli', id: 'codex', name: 'OpenAI Codex CLI' }
      ],
      mainModel: { configured: false, offline: false },
      studio: { on: true },
      modelService: null
    },
    byok
  );
  const row = id => local.find(entry => entry.id === id);
  assert.equal(row('writer').state, 'ok');
  assert.equal(row('writer').value, 'Claude Code、Codex');
  assert.equal(row('main').state, 'optional');
  assert.equal(row('models').state, 'missing');
  assert.match(row('models').effect, /几何体/);
  assert.match(row('voice').effect, /只显示文字/);
  assert.match(row('images').effect, /Codex/);
  assert.equal(writerMissing(local), false);

  const none = servicesOverview({ gameWriters: [], mainModel: { configured: false }, modelService: null }, byok);
  assert.equal(none.find(entry => entry.id === 'writer').state, 'missing');
  assert.equal(none.find(entry => entry.id === 'main').state, 'missing');
  assert.equal(writerMissing(none), true);

  const failing = servicesOverview(
    {
      gameWriters: [{ kind: 'llm', id: 'deepseek', name: 'DeepSeek' }],
      mainModel: { configured: true, name: 'DeepSeek', checked: { ok: false, message: '401' } },
      modelService: { id: 'tripo', name: 'Tripo 3D' }
    },
    { ...byok, voiceProvider: () => 'elevenlabs' }
  );
  assert.equal(failing.find(entry => entry.id === 'main').state, 'warn');
  assert.match(failing.find(entry => entry.id === 'main').effect, /401/);
  assert.equal(failing.find(entry => entry.id === 'models').state, 'ok');
  assert.match(failing.find(entry => entry.id === 'models').effect, /逐个点「生成 3D 模型」.*不会自动扣点/);
  assert.equal(failing.find(entry => entry.id === 'voice').state, 'ok');

  // A 3D service's command-line tool makes a model when the creator asks in the art panel; the agent's own models
  // cost nothing. Neither is a missing service.
  const models = status =>
    servicesOverview({ gameWriters: [], modelService: null, ...status }, byok).find(entry => entry.id === 'models');
  const unasked = models({ modelService: { id: 'tripo', name: 'Tripo 3D' }, autoFill3dModels: true });
  assert.equal(unasked.state, 'ok');
  assert.match(unasked.effect, /自动生成/);
  assert.doesNotMatch(unasked.effect, /不会自动扣点/);
  const tripoCli = models({ preferred3dProvider: 'tripo-cli', modelClis: { 'tripo-cli': true, 'meshy-cli': false } });
  assert.equal(tripoCli.state, 'ok');
  assert.equal(tripoCli.value, 'Tripo CLI');
  assert.match(tripoCli.effect, /生成 3D 模型/);
  const meshyCli = models({ preferred3dProvider: 'meshy-cli', modelClis: { 'tripo-cli': true, 'meshy-cli': false } });
  assert.equal(meshyCli.state, 'warn');
  assert.equal(meshyCli.value, 'Meshy CLI（未安装）');
  assert.match(meshyCli.effect, /npm install -g meshy-cli/);
  const agent = models({ preferred3dProvider: 'agent' });
  assert.equal(agent.state, 'ok');
  assert.match(agent.effect, /建模工具/);
});

test('the workbench routes: the bin, the project opened last, builds, health and the services overview', async t => {
  const home = tempDir(t, 'routes-home');
  withHome(t, home);
  fs.writeFileSync(path.join(home, 'providers.local.json'), JSON.stringify({ preferredBrain: 'builtin-synth' }));
  const gamesRoot = path.join(home, 'games');
  fs.cpSync(path.join(wingDir, 'games', 'five-lanterns'), path.join(gamesRoot, 'five-lanterns'), { recursive: true });
  // Templates are read-only, as in the games Wing ships.
  const app = await createWingServer({ gamesRoot, port: 0, protectTemplates: true });
  t.after(() => app.close());
  const call = async (route, body) => {
    const res = await fetch(app.url + route, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    return { status: res.status, ...(await res.json()) };
  };

  const boot = await call('/api/bootstrap');
  assert.equal(boot.lastProjectId, null);
  assert.deepEqual(boot.builds.running, []);
  assert.ok(Array.isArray(boot.byokStatus.services));

  const forked = await call('/api/projects/five-lanterns/fork', {});
  const id = forked.project.id;
  await call('/api/workspace/opened', { projectId: id });
  assert.equal((await call('/api/bootstrap')).lastProjectId, id);

  const health = await call(`/api/projects/${id}/health`);
  assert.equal(health.status, 200);
  assert.equal(health.health.readiness.total, 18);
  const template = await call('/api/projects/five-lanterns/health');
  assert.equal(template.isTemplate, true);
  const summaries = await call('/api/health-summary');
  assert.ok(summaries.summaries[id]);

  const deleted = await call(`/api/projects/${id}/delete`, {});
  assert.equal(deleted.status, 200);
  assert.equal(deleted.trashed.id, id);
  const bin = await call('/api/trash');
  assert.equal(bin.items.length, 1);
  const restored = await call(`/api/trash/${encodeURIComponent(bin.items[0].entryId)}/restore`, {});
  assert.equal(restored.status, 200);
  assert.ok(restored.projects.some(project => project.id === id));
  // A template cannot be deleted.
  assert.equal((await call('/api/projects/five-lanterns/delete', {})).status, 400);

  assert.equal((await call('/api/builds/not-a-build/stop', {})).status, 404);
  assert.deepEqual((await call('/api/builds')).running, []);
  // The template was never written to.
  assert.equal(fs.existsSync(path.join(gamesRoot, 'five-lanterns', '.wing', 'health.json')), false);
});

test('a new game stopped while its agent works makes no game and is remembered as stopped', async t => {
  const home = tempDir(t, 'stop-home');
  withHome(t, home);
  const agentDir = tempDir(t, 'stop-agent');
  const pids = path.join(agentDir, 'pids.txt');
  const game = path.join(agentDir, 'game.json');
  fs.writeFileSync(
    game,
    JSON.stringify({ gameMjs: fs.readFileSync(path.join(fixtureGames, 'catch-the-moon', 'game.mjs'), 'utf8') })
  );
  const codex = fakeAgent(t, 'codex', {
    FAKE_AGENT_MODE: 'game',
    FAKE_AGENT_GAME: game,
    FAKE_AGENT_STUDIO_PAUSE_MS: '60000',
    FAKE_AGENT_PID_FILE: pids
  });
  fs.writeFileSync(
    path.join(home, 'providers.local.json'),
    JSON.stringify({ preferredBrain: 'local-cli', preferredCli: 'codex', customCliPaths: { codex } })
  );
  const gamesRoot = path.join(home, 'games');
  fs.cpSync(path.join(fixtureGames, 'catch-the-moon'), path.join(gamesRoot, 'catch-the-moon'), { recursive: true });
  const app = await createWingServer({ gamesRoot, port: 0 });
  t.after(() => app.close());

  // Give each phase its own socket. A stopped worker can take longer than the server's idle timeout.
  async function request(route, options) {
    const start = Date.now();
    try {
      return await fetch(app.url + route, {
        ...options,
        headers: { ...options?.headers, Connection: 'close' }
      });
    } catch (cause) {
      throw new Error(route + ' failed after ' + (Date.now() - start) + ' ms', { cause });
    }
  }
  const making = request('/api/projects/spark-create', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ brief: '海湾拾贝', buildId: 'stop-test-build' })
  }).catch(error => ({ error }));
  const startLimit = Date.now() + 30_000;
  while (!fs.existsSync(pids) || !fs.readFileSync(pids, 'utf8').trim()) {
    assert.ok(Date.now() < startLimit, 'The game agent did not publish its PID');
    const early = await Promise.race([making, new Promise(resolve => setTimeout(resolve, 50))]);
    if (early?.error) throw early.error;
    if (early) assert.fail('Game creation ended before the agent was stopped: ' + early.status);
  }
  const running = await (await request('/api/builds')).json();
  assert.equal(running.running[0].id, 'stop-test-build');
  assert.equal(running.running[0].kind, 'create');
  assert.equal(running.running[0].stage, 'plan');
  assert.equal(running.running[0].agent, 'OpenAI Codex CLI');

  const stop = await request('/api/builds/stop-test-build/stop', { method: 'POST' });
  assert.equal(stop.status, 200);
  await stop.arrayBuffer();
  const answer = await making;
  if (answer.error) throw answer.error;
  assert.equal(answer.status, 409);
  assert.equal((await answer.json()).code, 'BUILD_STOPPED');
  const after = await (await request('/api/builds')).json();
  assert.equal(after.recent[0].state, 'stopped');
  // No game was made beside the one there was, and the working folder is gone.
  const catalog = await (await request('/api/workspace')).json();
  assert.deepEqual(
    catalog.userProjects.map(project => project.id),
    ['catch-the-moon']
  );
  const root = catalog.userWorkspaceRoot;
  assert.deepEqual(
    fs.readdirSync(root).filter(name => name.startsWith('studio-')),
    []
  );
  const pid = Number(fs.readFileSync(pids, 'utf8').trim().split('\n')[0]);
  const deadline = Date.now() + 10_000;
  while (alive(pid) && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 100));
  assert.equal(alive(pid), false);
});

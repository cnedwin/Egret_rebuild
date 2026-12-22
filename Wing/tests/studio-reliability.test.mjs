// SPDX-License-Identifier: Apache-2.0
// A studio build runs for hours unattended. These tests hold what keeps one from hanging, from counting a turn that did
// nothing as work done, from burning turns while the machine cannot work, and from being lost to a restart: the
// build's heartbeat and stall, an error no code caught, a turn judged by what it changed, environment failures with
// what to do, a pause the creator ends, a session too large left for a new one, the deadlines of Wing's own checks,
// the small pictures an agent is shown, Codex's sandbox mode and its check, and a build taken up again after Wing was
// closed. Every agent here is a stand-in: a function, or tests/fixtures/fake-agent.mjs.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { encodeRgbaToPng } from '../server/atlas-baker.mjs';
import {
  codexSandboxArgs,
  environmentCause,
  environmentMessage,
  NO_CHANGE,
  preflightCodexSandbox
} from '../server/agent-environment.mjs';
import {
  BuildEnded,
  BuildJobs,
  BuildStopped,
  failCurrentBuild,
  heartbeat,
  noteCheckpoint,
  onBuildStall,
  pauseBuild
} from '../server/build-jobs.mjs';
import { createDesktopRuntimeManager } from '../server/desktop-runtime.mjs';
import { tryRunLocalAgentCli } from '../server/local-agents.mjs';
import { JOURNAL_FILE, prepareStudioWorkspace, runStudio, STUDIO_DEADLINES } from '../server/game-studio.mjs';
import { createWingServer } from '../server/index.mjs';
import { encodeRgbaToJpeg } from '../server/jpeg-encoder.mjs';
import { pictureForAgent } from '../server/studio-pictures.mjs';

const wingDir = path.resolve(import.meta.dirname, '..');
const fixtureGames = path.join(wingDir, 'tests', 'fixtures', 'games');
const windows = process.platform === 'win32';
const BRIEF = '在海湾里拾贝壳，退潮时贝壳露出来，涨潮前要回到岸上，收集图鉴';
const skip = !process.env.WING_TEST_BROWSER_EXE && 'Set WING_TEST_BROWSER_EXE to run the built workbench in Chromium';

// Node runs after hooks in registration order and a failed hook can skip the rest.
// Close the browser and server before removing their home, even if a step fails.
const cleanups = new WeakMap();
function defer(t, action) {
  if (!cleanups.has(t)) {
    const stack = new AsyncDisposableStack();
    cleanups.set(t, stack);
    t.after(() => stack.disposeAsync());
  }
  cleanups.get(t).defer(action);
}

/** The built workbench of `wing` open in a headless browser. */
async function openPage(t, wing) {
  const { chromium } = await import('playwright-core');
  const browser = await chromium.launch({ executablePath: process.env.WING_TEST_BROWSER_EXE, headless: true });
  defer(t, () => browser.close());
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.goto(wing.app.url);
  return page;
}

/** Whether `check()` holds within `ms`, looked at every tenth of a second. */
async function eventually(check, ms = 30_000) {
  const deadline = Date.now() + ms;
  for (;;) {
    if (await check()) return true;
    if (Date.now() > deadline) return false;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
}

function tempDir(t, name) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `wing-${name}-`));
  defer(t, () => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));
  return dir;
}

/** The fake agent at a path of its own, as AI Center finds one, recording each call of a turn. */
function fakeAgent(t, name, env = {}) {
  const dir = tempDir(t, 'agent');
  const script = path.join(wingDir, 'tests', 'fixtures', 'fake-agent.mjs');
  const log = path.join(dir, 'log.jsonl');
  const sandboxLog = path.join(dir, 'sandbox.jsonl');
  const game = path.join(dir, 'game.json');
  fs.writeFileSync(
    game,
    JSON.stringify({ gameMjs: fs.readFileSync(path.join(fixtureGames, 'catch-the-moon', 'game.mjs'), 'utf8') })
  );
  const all = {
    FAKE_AGENT_MODE: 'game',
    FAKE_AGENT_LOG: log,
    FAKE_AGENT_SANDBOX_LOG: sandboxLog,
    FAKE_AGENT_GAME: game,
    ...env
  };
  let bin;
  if (windows) {
    bin = path.join(dir, name + '.cmd');
    const sets = Object.entries(all).map(([key, value]) => `@set "${key}=${value}"\r\n`);
    fs.writeFileSync(bin, `${sets.join('')}@"${process.execPath}" "${script}" %*\r\n`);
  } else {
    bin = path.join(dir, name);
    const exports = Object.entries(all).map(([key, value]) => `${key}='${value}'`);
    fs.writeFileSync(bin, `#!/bin/sh\nexport ${exports.join(' ')}\nexec "${process.execPath}" "${script}" "$@"\n`, {
      mode: 0o755
    });
  }
  const lines = file =>
    fs.existsSync(file)
      ? fs
          .readFileSync(file, 'utf8')
          .split('\n')
          .filter(Boolean)
          .map(line => JSON.parse(line))
      : [];
  return { bin, calls: () => lines(log), probes: () => lines(sandboxLog) };
}

/** A workbench with its own home and the given AI settings, and optionally a `builds.json` it starts with. */
async function startWing(t, providers, { home = tempDir(t, 'home'), options = {} } = {}) {
  const previousHome = process.env.EGRET_WING_HOME;
  defer(t, () => {
    if (previousHome === undefined) delete process.env.EGRET_WING_HOME;
    else process.env.EGRET_WING_HOME = previousHome;
  });
  process.env.EGRET_WING_HOME = home;
  if (providers) fs.writeFileSync(path.join(home, 'providers.local.json'), JSON.stringify(providers));
  const gamesRoot = path.join(home, 'games');
  fs.mkdirSync(gamesRoot, { recursive: true });
  const app = await createWingServer({ gamesRoot, port: 0, ...options });
  defer(t, () => app.close());
  defer(t, () => {
    // A build still at work, a paused one among them, is stopped, so that its request ends and the server can close.
    for (const build of app.jobs.list().running) app.jobs.stop(build.id);
  });
  const call = async (route, body) => {
    const res = await fetch(app.url + route, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    return { status: res.status, ...(await res.json()) };
  };
  return { app, call, gamesRoot, home };
}

/** The plan and the design the fake agent writes: two milestones, the design whole. */
const PLAN = {
  kind: 'collecting',
  scale: '一片海湾、8 种贝壳、3 次涨潮',
  systems: [
    { name: '拾贝', what: '退潮时在沙滩上拾起贝壳' },
    { name: '潮汐', what: '涨潮前要回到岸上' }
  ],
  milestones: [
    { title: '海湾与拾贝', build: 'the bay and picking up shells', systems: ['拾贝'] },
    { title: '潮汐与结局', build: 'the tide, the win and the loss', systems: ['潮汐'] }
  ]
};

/** A game whose plan is written and whose entry, description and style picture are there, for `runStudio`. */
function plannedGame(dir) {
  fs.writeFileSync(path.join(dir, 'plan.json'), JSON.stringify(PLAN));
  fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'src', 'main.ts'), 'wingPlay({ setup() {} });\n');
  fs.writeFileSync(path.join(dir, 'wing.game.json'), JSON.stringify({ title: '海湾', slots: [] }));
}

/**
 * A stand-in agent that keeps sessions as Codex does and changes the game at every turn, unless `answer(prompt, index,
 * session)` answers the turn otherwise.
 */
function sessionAgent(dir, answer = () => null) {
  const turns = [];
  let made = 0;
  const run = async (prompt, { resume = '', images = [] } = {}) => {
    const session = resume || `s${++made}`;
    const index = turns.length;
    turns.push({ prompt, resume, session, images });
    const custom = answer(prompt, index, session);
    if (custom) return custom;
    fs.appendFileSync(path.join(dir, 'src', 'main.ts'), `// turn ${index}\n`);
    return { ok: true, text: index ? '好了' : 'PLANNED', session };
  };
  return { run, turns };
}

/** The studio on a planned game, with checks that find nothing and no playtest. */
function studio(dir, run, options = {}) {
  return runStudio({
    dir,
    task: 'task',
    kind: 'codex',
    run,
    checkEngine: async () => ({ problems: [], checked: true }),
    playtest: async () => ({ skipped: 'none' }),
    previewId: 'reliable',
    rounds: 0,
    through: Infinity,
    ...options
  });
}

test('a failure is told by its cause, with what to do, and Codex is given its sandbox mode on Windows only', () => {
  const said = {
    sandbox: 'windows sandbox failed: orchestrator_helper_exit_nonzero: setup helper exited with status Some(1)',
    workspace: '本机工作区启动失败，无法打开工程',
    quota: "You've hit your usage limit. Try again later.",
    'rate-limit': '429 Too Many Requests',
    network: 'stream disconnected before completion: error sending request for url',
    disk: 'ENOSPC: no space left on device, write',
    'signed-out': 'Not logged in · Please run /login',
    'stack-overflow': "thread 'tokio-rt-worker' has overflowed its stack"
  };
  for (const [cause, text] of Object.entries(said)) assert.equal(environmentCause(text), cause, text);
  assert.equal(environmentCause('写好了海湾拾贝'), null);
  // Windows ends a process whose stack overflowed with STATUS_STACK_OVERFLOW.
  assert.equal(environmentCause('', 0xc00000fd), 'stack-overflow');

  const sandbox = environmentMessage('sandbox', { said: said.sandbox });
  if (windows) {
    assert.match(sandbox, /Codex 的沙箱没能启动/);
    assert.match(sandbox, /「Codex 沙箱模式」改成 unelevated/);
    assert.match(sandbox, /隔离较弱：不使用单独的沙箱账户，也不用防火墙阻断网络/);
    assert.match(sandbox, /\.codex\\\.sandbox/);
    assert.match(environmentMessage('sandbox', { mode: 'unelevated' }), /已经是 unelevated（不提权）仍然失败/);
  }
  assert.match(environmentMessage('stall', { minutes: 20 }), /AI 已经 20 分钟没有任何输出/);
  assert.match(environmentMessage('quota', { said: 'usage limit' }), /用量额度用完了/);
  assert.match(environmentMessage('network', { said: 'ECONNRESET' }), /连不上 AI 服务/);
  assert.match(environmentMessage('disk'), /磁盘空间不足/);
  assert.match(environmentMessage('stack-overflow', { code: 3221225725, agent: 'Codex' }), /栈溢出，退出码 3221225725/);

  assert.deepEqual(codexSandboxArgs('unelevated', 'win32'), ['-c', 'windows.sandbox="unelevated"']);
  assert.deepEqual(codexSandboxArgs('elevated', 'win32'), ['-c', 'windows.sandbox="elevated"']);
  assert.deepEqual(codexSandboxArgs('auto', 'win32'), []);
  assert.deepEqual(codexSandboxArgs('unelevated', 'linux'), []);
  assert.deepEqual(codexSandboxArgs('nonsense', 'win32'), []);
});

test("Codex's sandbox is checked without a model, and a run whose sandbox failed is told as the environment", async t => {
  const dir = tempDir(t, 'preflight');
  const working = fakeAgent(t, 'codex');
  assert.deepEqual(await preflightCodexSandbox({ cliPath: working.bin, dir }), { ok: true });
  const [probe] = working.probes();
  assert.deepEqual(probe.slice(0, 3), ['sandbox', '-P', ':workspace']);
  assert.deepEqual(probe.slice(-2), ['mkdir', 'wing-sandbox-ok']);
  // The probe's folder is gone again, and no turn of the agent ran.
  assert.equal(fs.existsSync(path.join(dir, '.wing', 'studio', 'sandbox-probe')), false);
  assert.equal(working.calls().length, 0);
  // In a mode of AI Center's, on Windows the probe is run in it.
  await preflightCodexSandbox({ cliPath: working.bin, dir, mode: 'unelevated' });
  assert.equal(working.probes()[1].includes('windows.sandbox="unelevated"'), windows);

  const broken = fakeAgent(t, 'codex', { FAKE_AGENT_SANDBOX: 'broken' });
  const refused = await preflightCodexSandbox({ cliPath: broken.bin, dir });
  assert.equal(refused.ok, false);
  assert.equal(refused.cause, 'sandbox');
  assert.match(refused.message, /Codex 的沙箱没能启动（windows sandbox failed: orchestrator_helper_exit_nonzero/);

  // A turn that fails as the broken sandbox did is no crash: it is the environment, with what to do.
  const failing = fakeAgent(t, 'codex', { FAKE_AGENT_MODE: 'sandbox-fail' });
  const answer = await tryRunLocalAgentCli(failing.bin, 'codex', 'build the bay', dir, {
    write: true,
    sandbox: 'unelevated'
  });
  assert.equal(answer.ok, false);
  assert.equal(answer.environment, 'sandbox');
  assert.equal(answer.crashed, undefined);
  assert.match(answer.error, /Codex 的沙箱没能启动/);
  // Every `codex exec` Wing starts is given the mode on Windows, and nothing elsewhere.
  const [exec] = failing.calls();
  assert.equal(exec.args[0], 'exec');
  assert.equal(exec.args.includes('windows.sandbox="unelevated"'), windows);
});

test('a build whose Codex sandbox cannot start fails at once with what to do, and runs no turn', async t => {
  const agent = fakeAgent(t, 'codex', { FAKE_AGENT_SANDBOX: 'broken' });
  const wing = await startWing(t, {
    preferredBrain: 'local-cli',
    preferredCli: 'codex',
    customCliPaths: { codex: agent.bin },
    studioReviewRounds: 0
  });
  const refused = await wing.call('/api/projects/spark-create', { brief: BRIEF });
  assert.equal(refused.status, 502);
  assert.match(refused.attempts[0].detail, /Codex 的沙箱没能启动/);
  assert.equal(agent.calls().length, 0);
  assert.equal(agent.probes().length, 1);
  // Its working folder is removed, as a build that made no game leaves none.
  assert.ok(!fs.readdirSync(wing.gamesRoot).some(name => name.startsWith('studio-')));
});

test('a milestone, build or fix turn that changed nothing is not work done', async t => {
  // With fresh sessions the next milestone is built; the one that changed nothing is left with why.
  const dir = tempDir(t, 'unchanged');
  plannedGame(dir);
  const agent = sessionAgent(dir, (prompt, index, session) =>
    prompt.includes('MILESTONE 1 of 2') ? { ok: true, text: '好了', session } : null
  );
  const outcome = await studio(dir, agent.run, { freshSessions: true });
  assert.equal(outcome.ok, true, outcome.error);
  assert.deepEqual(
    outcome.milestones.map(milestone => [milestone.done, milestone.error ?? '']),
    [
      [false, `${NO_CHANGE}（它的回复：“好了”）`],
      [true, '']
    ]
  );
  assert.match(
    fs.readFileSync(path.join(dir, JOURNAL_FILE), 'utf8'),
    /· Wing · milestone 1\/2 「海湾与拾贝」 · not finished: AI 没有改动任何文件/
  );

  // An answer that it could not open its folder is the environment, however the turn ended.
  const cut = tempDir(t, 'no-workspace');
  plannedGame(cut);
  const blind = sessionAgent(cut, (prompt, index, session) =>
    prompt.includes('MILESTONE') ? { ok: true, text: '本机工作区启动失败，无法打开工程', session } : null
  );
  const outside = await studio(cut, blind.run);
  // Outside a build nothing can pause: the milestone fails with what to do, after one more try.
  assert.equal(outside.milestones[0].done, false);
  assert.match(outside.milestones[0].error, /AI 回复说打不开游戏的文件夹/);
  assert.equal(blind.turns.filter(turn => turn.prompt.includes('MILESTONE 1 of 2')).length, 2);
});

test('two environment failures in a row pause the build until the creator resumes it, and the turn is tried again', async t => {
  const workspace = (prompt, index, session) => ({ ok: true, text: '本机工作区启动失败，无法打开工程', session });
  const built = async (dir, { failures, check, stop = false }) => {
    plannedGame(dir);
    let failed = 0;
    const agent = sessionAgent(dir, (prompt, index, session) =>
      prompt.includes('MILESTONE 2 of 2') && failed++ < failures ? workspace(prompt, index, session) : null
    );
    const jobs = new BuildJobs();
    const job = jobs.start({ kind: 'create', title: '海湾' });
    const paused = [];
    jobs.onChange = snapshot => {
      if (snapshot.state !== 'paused') return;
      paused.push(snapshot.pause);
      setImmediate(() => (stop ? jobs.stop(job.id) : jobs.resume(job.id)));
    };
    const run = jobs.run(job, () => studio(dir, agent.run, { checkEnvironment: check }));
    return { run, agent, paused, job: () => jobs.get(job.id) };
  };

  // The check finds nothing wrong: the turn is tried once more at once, then the build pauses.
  const twice = await built(tempDir(t, 'pause-twice'), { failures: 2, check: async () => ({ ok: true }) });
  const outcome = await twice.run;
  assert.equal(outcome.ok, true, outcome.error);
  assert.deepEqual(
    outcome.milestones.map(milestone => milestone.done),
    [true, true]
  );
  assert.equal(twice.agent.turns.filter(turn => turn.prompt.includes('MILESTONE 2 of 2')).length, 3);
  assert.equal(twice.paused.length, 1);
  assert.equal(twice.paused[0].cause, 'workspace');
  assert.match(twice.paused[0].message, /^连续两轮都因为运行环境出错没能完成，Wing 暂停了这次制作/);
  assert.match(twice.paused[0].message, /AI 回复说打不开游戏的文件夹/);
  assert.equal(twice.job().state, 'done');

  // The check finds the sandbox broken: the build pauses after the first failure, with the check's words, and burns no
  // second turn; once resumed, the check passes and the turn is tried again.
  let checks = 0;
  const broken = await built(tempDir(t, 'pause-check'), {
    failures: 1,
    check: async () => (++checks === 1 ? { ok: false, cause: 'sandbox', message: 'SANDBOX BROKEN' } : { ok: true })
  });
  assert.equal((await broken.run).ok, true);
  assert.equal(broken.agent.turns.filter(turn => turn.prompt.includes('MILESTONE 2 of 2')).length, 2);
  assert.match(broken.paused[0].message, /SANDBOX BROKEN/);

  // A build stopped while it is paused stops there.
  const stopped = await built(tempDir(t, 'pause-stop'), { failures: 2, check: null, stop: true });
  await assert.rejects(stopped.run, BuildStopped);
  assert.equal(stopped.job().state, 'stopped');
});

test('a session whose log passed 200 MB is left for a new one, handed on through the journal', async t => {
  const dir = tempDir(t, 'large-session');
  plannedGame(dir);
  const reports = [];
  const agent = sessionAgent(dir, (prompt, index, session) => {
    if (!prompt.includes('MILESTONE 1 of 2')) return null;
    fs.appendFileSync(path.join(dir, 'src', 'main.ts'), '// the bay\n');
    return { ok: true, text: '海湾搭好了', session, sessionBytes: 250 * 1024 * 1024 };
  });
  const outcome = await studio(dir, agent.run, {
    report: (phase, detail, extra) => reports.push({ phase, detail, extra })
  });
  assert.equal(outcome.ok, true, outcome.error);
  const at = agent.turns.findIndex(turn => turn.prompt.includes('MILESTONE 1 of 2'));
  const next = agent.turns[at + 1];
  // Without fresh sessions the next turn would have continued the milestone's session: it begins a new one.
  assert.equal(next.resume, '');
  assert.match(
    next.prompt,
    /^This is a new session: the one before it grew too large to continue\. Read AGENTS\.md, then \.wing\/journal\.md/
  );
  assert.equal(agent.turns[at + 2].resume, next.session);
  assert.ok(reports.some(report => report.phase === 'session' && /250 MB/.test(report.detail)));
  assert.ok(reports.some(report => report.extra?.sessionBytes === 250 * 1024 * 1024));
  assert.deepEqual(outcome.sessionLogs, [
    { step: 'milestone 1/2 「海湾与拾贝」', session: agent.turns[at].session, bytes: 250 * 1024 * 1024 }
  ]);
  const journal = fs.readFileSync(path.join(dir, JOURNAL_FILE), 'utf8');
  assert.match(journal, /· Wing · a new session\n\nThe session before this one grew to 250 MB of log/);
  assert.match(journal, /Milestones built so far: 海湾与拾贝\./);
});

test("Wing's own checks have deadlines: a playtest or an engine check that never ends is passed over", async t => {
  const dir = tempDir(t, 'deadlines');
  plannedGame(dir);
  const agent = sessionAgent(dir);
  const outcome = await studio(dir, agent.run, {
    rounds: 1,
    playtest: () => new Promise(() => {}),
    checkEngine: () => new Promise(() => {}),
    deadlines: { ...STUDIO_DEADLINES, playtest: 50, engine: 50 }
  });
  assert.equal(outcome.ok, true, outcome.error);
  assert.match(outcome.playtests[0].skipped, /^试玩 \d+ 分钟没有结束，这一轮跳过$/);
  assert.equal(outcome.engineChecked, false);
});

test('a build that stops moving has its agent ended, and is ended as stalled when it still does not move', async t => {
  let clock = 1_000_000;
  const jobs = new BuildJobs({ now: () => clock, stallMs: () => 20 * 60_000 });
  const job = jobs.start({ kind: 'create', title: '海湾' });
  const dir = path.join(tempDir(t, 'stall-root'), 'studio-stalled1');
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, 'plan.json'), JSON.stringify(PLAN));
  let told = null;
  const run = jobs.run(job, async () => {
    noteCheckpoint({ kind: 'create', dir });
    // An agent's turn, which the stall ends.
    await new Promise(resolve => {
      const leave = onBuildStall(stall => {
        told = stall;
        leave();
        resolve();
      });
    });
    // A heartbeat keeps the build alive.
    clock += 19 * 60_000;
    heartbeat();
    // Then Wing's own work waits for something that never comes.
    await new Promise(() => {});
  });
  clock += 21 * 60_000;
  assert.deepEqual(jobs.checkStalls(), [job.id]);
  assert.deepEqual(told, { minutes: 20 });
  assert.equal(jobs.get(job.id).state, 'running');
  await new Promise(resolve => setImmediate(resolve));
  clock += 10 * 60_000;
  assert.deepEqual(jobs.checkStalls(), [], 'the heartbeat came within the stall time');
  clock += 15 * 60_000;
  assert.deepEqual(jobs.checkStalls(), [job.id]);
  await assert.rejects(run, error => error instanceof BuildEnded && error.code === 'BUILD_STALLED');
  const ended = jobs.get(job.id);
  assert.equal(ended.state, 'stalled');
  assert.match(ended.error, /20 分钟没有任何进展/);
  // Its folder is kept, and the build can be taken up again.
  assert.equal(ended.resumable, true);
  assert.deepEqual([...jobs.keptFolders()], ['studio-stalled1']);
  assert.equal(job.keepWork, true);
});

test("a stalled build ends its agent's process, and the turn answers that it stalled", async t => {
  const dir = tempDir(t, 'stalled-agent');
  const beat = path.join(dir, 'agent.beat');
  // A stand-in for Codex that says nothing for a minute (tests/fixtures/lingering-agent.mjs).
  const script = path.join(wingDir, 'tests', 'fixtures', 'lingering-agent.mjs');
  let bin;
  if (windows) {
    bin = path.join(dir, 'codex.cmd');
    fs.writeFileSync(bin, `@set "LINGER_WAIT=${beat}"\r\n@"${process.execPath}" "${script}" %*\r\n`);
  } else {
    bin = path.join(dir, 'codex');
    fs.writeFileSync(bin, `#!/bin/sh\nexport LINGER_WAIT='${beat}'\nexec "${process.execPath}" "${script}" "$@"\n`, {
      mode: 0o755
    });
  }
  const alive = () => {
    try {
      return Date.now() - fs.statSync(beat).mtimeMs < 1500;
    } catch {
      return false;
    }
  };
  defer(t, () => {
    if (!alive()) return;
    try {
      process.kill(Number(fs.readFileSync(beat, 'utf8').trim()));
    } catch {}
  });
  const jobs = new BuildJobs({ stallMs: () => 20 * 60_000 });
  const job = jobs.start({ kind: 'create', title: '海湾' });
  const turn = jobs.run(job, () => tryRunLocalAgentCli(bin, 'codex', 'build the bay', dir, { write: true }));
  for (let waited = 0; !alive() && waited < 15_000; waited += 100)
    await new Promise(resolve => setTimeout(resolve, 100));
  assert.ok(alive(), 'the agent runs');
  assert.deepEqual(jobs.checkStalls(Date.now() + 21 * 60_000), [job.id]);
  const answer = await turn;
  assert.equal(answer.ok, false);
  assert.equal(answer.stalled, true);
  assert.equal(answer.environment, 'stall');
  assert.match(answer.error, /AI 已经 20 分钟没有任何输出/);
  let ended = false;
  for (let waited = 0; !ended && waited < 5000; waited += 100) {
    await new Promise(resolve => setTimeout(resolve, 100));
    ended = !alive();
  }
  assert.ok(ended, "the agent's process ended");
});

test('desktop discovery uses the shipped package version even if an update is staged', t => {
  const rootDir = tempDir(t, 'desktop-package');
  const homeDir = tempDir(t, 'desktop-home');
  const release = path.join(rootDir, 'release');
  fs.mkdirSync(release);
  const manifest = path.join(rootDir, 'package.json');
  fs.writeFileSync(manifest, JSON.stringify({ version: '0.10.0' }));
  fs.writeFileSync(path.join(homeDir, 'ota-state.json'), JSON.stringify({ installedVersion: '1.0.0' }));
  fs.writeFileSync(path.join(release, 'EgretWing-Setup-1.0.0-x64.exe'), 'other build');
  const desktop = createDesktopRuntimeManager({ rootDir, homeDir });
  assert.equal(desktop.getStatus().artifacts.windowsSetupExe, null);
  const installer = path.join(release, 'EgretWing-Setup-0.10.0-x64.exe');
  fs.writeFileSync(installer, 'current build');
  assert.equal(desktop.getStatus().artifacts.windowsSetupExe, installer);
  fs.writeFileSync(manifest, JSON.stringify({ version: '../outside' }));
  assert.equal(desktop.getStatus().artifacts.windowsSetupExe, null);
});

test('an error no code caught while a build works fails that build with the error, and leaves the others', async t => {
  const home = tempDir(t, 'crash-home');
  // The shield's process handlers are installed once per process: here they are not, and its record is called.
  const installed = globalThis.__EGRET_WING_CRASH_SHIELD__;
  globalThis.__EGRET_WING_CRASH_SHIELD__ = true;
  defer(t, () => {
    globalThis.__EGRET_WING_CRASH_SHIELD__ = installed;
  });
  const desktop = createDesktopRuntimeManager({ rootDir: wingDir, homeDir: home });
  const jobs = new BuildJobs();
  const quiet = jobs.start({ kind: 'edit', projectId: 'other', title: '另一个' });
  const job = jobs.start({ kind: 'create', title: '海湾' });
  const run = jobs.run(job, async () => {
    desktop.recordShieldedError(
      'uncaughtException',
      new Error("Cannot read properties of undefined (reading 'close')")
    );
    await new Promise(() => {});
  });
  await assert.rejects(run, error => error instanceof BuildEnded && error.code === 'BUILD_FAILED');
  const failed = jobs.get(job.id);
  assert.equal(failed.state, 'failed');
  assert.match(failed.error, /^Wing 内部出错（未捕获的异常），这次构建没能继续：Cannot read properties of undefined/);
  assert.equal(jobs.get(quiet.id).state, 'running');
  // Outside a build, an error is only recorded.
  desktop.recordShieldedError('unhandledRejection', new Error('elsewhere'));
  assert.equal(jobs.get(quiet.id).state, 'running');
  assert.equal(failCurrentBuild(new Error('outside')), null);
  assert.match(fs.readFileSync(path.join(home, 'crash-guardian.log'), 'utf8'), /elsewhere/);
});

test('a build paused outside a turn waits for resume, and a stop ends it', async () => {
  const jobs = new BuildJobs();
  const job = jobs.start({ kind: 'create', title: '海湾' });
  const steps = [];
  const run = jobs.run(job, async () => {
    await pauseBuild({ cause: 'network', message: '连不上' });
    steps.push('resumed');
    await pauseBuild({ cause: 'network', message: '又连不上' });
    steps.push('never');
  });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(jobs.get(job.id).state, 'paused');
  assert.deepEqual(
    jobs.list().running.map(build => build.id),
    [job.id]
  );
  assert.equal(jobs.resume(job.id).state, 'running');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(jobs.get(job.id).pause.message, '又连不上');
  // A paused build is not stalled, however long it waits.
  assert.deepEqual(jobs.checkStalls(Date.now() + 10 * 60 * 60_000), []);
  jobs.stop(job.id);
  await assert.rejects(run, BuildStopped);
  assert.deepEqual(steps, ['resumed']);
  assert.equal(jobs.get(job.id).state, 'stopped');
  assert.equal(pauseBuild(), null, 'outside a build nothing pauses');
});

test('a picture an agent is shown is a small JPEG; the creator keeps the picture as it was taken', async t => {
  const dir = tempDir(t, 'pictures');
  const [width, height] = [1600, 900];
  const rgba = Buffer.alloc(width * height * 4);
  let seed = 7;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      const noise = (seed % 9) - 4;
      const clamp = value => Math.max(0, Math.min(255, Math.round(value)));
      rgba.set(
        [clamp((x / width) * 255 + noise), clamp((y / height) * 255 + noise), clamp(128 + noise), 255],
        (y * width + x) * 4
      );
    }
  }
  const shot = path.join(dir, '.wing', 'studio', 'playtest', 'round-1', '1-opening.png');
  fs.mkdirSync(path.dirname(shot), { recursive: true });
  fs.writeFileSync(shot, encodeRgbaToPng(width, height, rgba));
  const before = fs.readFileSync(shot);

  const shown = pictureForAgent(shot, dir);
  assert.equal(shown, path.join(dir, '.wing', 'studio', 'agent-pictures', 'playtest', 'round-1', '1-opening.jpg'));
  const jpeg = fs.readFileSync(shown);
  assert.deepEqual([...jpeg.subarray(0, 2), ...jpeg.subarray(-2)], [0xff, 0xd8, 0xff, 0xd9]);
  // Its frame says 960 × 540: at most 960 on its longer side.
  const frame = jpeg.indexOf(Buffer.from([0xff, 0xc0]));
  assert.deepEqual([jpeg.readUInt16BE(frame + 7), jpeg.readUInt16BE(frame + 5)], [960, 540]);
  assert.ok(jpeg.length * 4 < before.length, `${jpeg.length} bytes from ${before.length}`);
  assert.deepEqual(fs.readFileSync(shot), before);
  // Made once: the second time, the same file.
  const made = fs.statSync(shown).mtimeMs;
  assert.equal(pictureForAgent(shot, dir), shown);
  assert.equal(fs.statSync(shown).mtimeMs, made);
  fs.writeFileSync(shown, 'outdated review copy');
  assert.equal(pictureForAgent(shot, dir, { refresh: true }), shown);
  assert.deepEqual(fs.readFileSync(shown), jpeg);
  // A small picture, or one that is not a PNG, is shown as it is.
  const small = path.join(dir, 'assets', 'style.png');
  fs.mkdirSync(path.dirname(small), { recursive: true });
  fs.writeFileSync(small, encodeRgbaToPng(8, 8, Buffer.alloc(256, 200)));
  assert.equal(pictureForAgent(small, dir), small);
  assert.equal(pictureForAgent(path.join(dir, 'missing.png'), dir), path.join(dir, 'missing.png'));
  assert.equal(pictureForAgent(path.join(dir, 'photo.jpg'), dir), path.join(dir, 'photo.jpg'));

  // A browser reads the JPEG as the picture it was made from.
  const browser = process.env.WING_TEST_BROWSER_EXE;
  if (!browser) {
    t.diagnostic('Set WING_TEST_BROWSER_EXE to decode the JPEG in a browser');
    return;
  }
  const { chromium } = await import('playwright-core');
  const launched = await chromium.launch({ executablePath: browser, headless: true });
  defer(t, () => launched.close());
  const page = await launched.newPage();
  const read = await page.evaluate(async url => {
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const context = canvas.getContext('2d');
    context.drawImage(image, 0, 0);
    // The average of a block of 16 × 16 pixels whose top left is at (x, y).
    const block = (x, y) => {
      const data = context.getImageData(x, y, 16, 16).data;
      const sum = [0, 0, 0];
      for (let at = 0; at < data.length; at += 4) for (let c = 0; c < 3; c++) sum[c] += data[at + c];
      return sum.map(value => value / 256);
    };
    return { width: image.naturalWidth, height: image.naturalHeight, near: block(100, 100), far: block(800, 400) };
  }, 'data:image/jpeg;base64,' + jpeg.toString('base64'));
  assert.deepEqual([read.width, read.height], [960, 540]);
  const expected = (x, y) => [((x + 8) / 960) * 255, ((y + 8) / 540) * 255, 128];
  for (const [seen, wanted] of [
    [read.near, expected(100, 100)],
    [read.far, expected(800, 400)]
  ]) {
    seen.forEach((value, channel) => assert.ok(Math.abs(value - wanted[channel]) < 8, `${seen} against ${wanted}`));
  }
  // A picture with transparency is laid over white.
  const clear = encodeRgbaToJpeg(16, 16, Buffer.alloc(16 * 16 * 4, 0), 80);
  const white = await page.evaluate(async url => {
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = 16;
    canvas.height = 16;
    canvas.getContext('2d').drawImage(image, 0, 0);
    return [...canvas.getContext('2d').getImageData(8, 8, 1, 1).data].slice(0, 3);
  }, 'data:image/jpeg;base64,' + clear.toString('base64'));
  white.forEach(value => assert.ok(value > 245, String(white)));
});

/** A studio folder as a build left it when Wing was closed after the first of two milestones. */
function interruptedStudio(gamesRoot) {
  const studioId = 'studio-interrupted1';
  const dir = path.join(gamesRoot, studioId);
  prepareStudioWorkspace({ dir, brief: BRIEF, journal: false });
  fs.writeFileSync(path.join(dir, 'plan.json'), JSON.stringify(PLAN));
  const gameMjs = fs.readFileSync(path.join(fixtureGames, 'catch-the-moon', 'game.mjs'), 'utf8');
  fs.writeFileSync(
    path.join(dir, 'src', 'main.ts'),
    gameMjs.replace("'/runtime/wing-sdk.mjs'", "'@egret/wing/runtime'") +
      "\nexport const art = (w: { asset(id: string): string | null }) => w.asset('hero-art');\n"
  );
  fs.mkdirSync(path.join(dir, 'assets'), { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'assets', 'hero.svg'),
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><circle cx="5" cy="5" r="4" fill="#f80"/></svg>'
  );
  fs.writeFileSync(
    path.join(dir, 'wing.game.json'),
    JSON.stringify({
      title: '海湾拾贝',
      subtitle: '退潮时拾起每一枚贝壳',
      controls: '方向键移动，空格拾取',
      summary: '在海湾里拾贝的首玩版本',
      genre: 'collecting',
      slots: [{ id: 'hero-art', label: '主角', kind: 'sprite2d', file: 'assets/hero.svg' }]
    })
  );
  fs.writeFileSync(
    path.join(dir, 'slots.json'),
    JSON.stringify({
      slots: [{ id: 'hero-art', label: '主角', kind: 'sprite2d', url: `/games-live/${studioId}/assets/hero.svg` }]
    })
  );
  fs.writeFileSync(
    path.join(dir, 'tables.json'),
    JSON.stringify({ shells: { label: '贝壳', rows: [{ id: 'conch', name: '海螺' }] } })
  );
  return { dir, studioId };
}

/**
 * A home Wing was closed in while it built a new game (its studio folder after the first of two milestones, left more
 * than six hours ago) and while it changed another game (the edit's copy): `builds.json` says both were running.
 */
function interruptedHome(t) {
  const home = tempDir(t, 'resume-home');
  const gamesRoot = path.join(home, 'games');
  fs.mkdirSync(gamesRoot, { recursive: true });
  const { dir, studioId } = interruptedStudio(gamesRoot);
  // Left more than six hours ago: Wing clears such folders, but not one a build may resume from.
  const old = new Date(Date.now() - 7 * 60 * 60_000);
  fs.utimesSync(dir, old, old);
  const copy = path.join(gamesRoot, 'studio-editcopy1');
  fs.mkdirSync(path.join(copy, 'src'), { recursive: true });
  // The page the game was begun from (`game-brief.mjs`).
  fs.mkdirSync(path.join(home, 'briefs', 'b-0123456789ab'), { recursive: true });
  const at = Date.now() - 60_000;
  fs.writeFileSync(
    path.join(home, 'builds.json'),
    JSON.stringify({
      builds: [
        {
          id: 'build-interrupted-create',
          kind: 'create',
          projectId: null,
          title: BRIEF,
          state: 'running',
          startedAt: at,
          updatedAt: at,
          stage: 'build',
          stages: { prepare: at },
          notes: [],
          turns: 3,
          checkpoint: {
            kind: 'create',
            dir,
            studioId,
            agent: 'codex',
            engineUsed: '本机 OpenAI Codex CLI',
            brief: BRIEF,
            choices: { build: 'whole' },
            mode: '2d',
            width: 960,
            height: 540,
            skeleton: null,
            milestones: PLAN.milestones.map(milestone => milestone.title),
            through: 2,
            built: ['海湾与拾贝'],
            briefId: 'b-0123456789ab'
          }
        },
        {
          id: 'build-interrupted-edit',
          kind: 'edit',
          projectId: 'some-game',
          title: '加一盏灯笼',
          state: 'running',
          startedAt: at,
          updatedAt: at,
          stage: 'build',
          stages: { prepare: at },
          notes: [],
          turns: 1,
          checkpoint: { kind: 'edit', dir: copy, studioId: 'studio-editcopy1', projectId: 'some-game' }
        }
      ]
    })
  );
  return { home, dir, copy };
}

const STUDIO_CODEX = agent => ({
  preferredBrain: 'local-cli',
  preferredCli: 'codex',
  customCliPaths: { codex: agent.bin },
  studioReviewRounds: 0
});

test('a new game Wing was closed while building is taken up from its folder and built on; an edit is cleaned up', async t => {
  const { home, dir, copy } = interruptedHome(t);
  const agent = fakeAgent(t, 'codex');
  const wing = await startWing(t, STUDIO_CODEX(agent), { home });

  const listed = await wing.call('/api/builds');
  const create = listed.recent.find(build => build.id === 'build-interrupted-create');
  const edit = listed.recent.find(build => build.id === 'build-interrupted-edit');
  assert.equal(create.state, 'interrupted');
  assert.equal(create.resumable, true);
  assert.ok(fs.existsSync(dir), 'the folder a build may resume from is kept');
  assert.equal(edit.state, 'interrupted');
  assert.equal(edit.resumable, false);
  assert.match(edit.error, /游戏保持修改前的样子；它的临时副本已清理/);
  assert.equal(fs.existsSync(copy), false);

  const resumed = await wing.call('/api/builds/build-interrupted-create/resume', {});
  assert.equal(resumed.status, 200, resumed.error);
  assert.ok(resumed.bundle && resumed.workspace && Array.isArray(resumed.projects));
  const id = resumed.project.id;
  // The page the game was begun from is gone with it, or the creator would be asked to look at it still.
  assert.deepEqual(fs.readdirSync(path.join(home, 'briefs')), []);
  // The folder became the project, and the milestone left was built as 继续搭建 builds it.
  assert.equal(fs.existsSync(dir), false);
  assert.ok(fs.existsSync(path.join(wing.gamesRoot, id, 'wing.project.json')));
  assert.deepEqual(
    resumed.project.plan.milestones.map(milestone => milestone.done),
    [true, true]
  );
  assert.ok(agent.calls().some(call => /Build milestone 2 of 2 of plan\.json/.test(call.specification)));
  assert.match(fs.readFileSync(path.join(wing.gamesRoot, id, 'src', 'main.ts'), 'utf8'), /milestone 2: the tide/);
  const meta = JSON.parse(fs.readFileSync(path.join(wing.gamesRoot, id, 'wing.project.json'), 'utf8'));
  assert.equal(meta.title, '海湾拾贝');
  assert.equal(meta.build, 'whole');
  // Its slots are served under the project's id now.
  const slots = JSON.parse(fs.readFileSync(path.join(wing.gamesRoot, id, 'slots.json'), 'utf8')).slots;
  assert.equal(slots.find(slot => slot.id === 'hero-art').url, `/games-live/${id}/assets/hero.svg`);
  for (const gone of ['AGENTS.md', 'CLAUDE.md', path.join('.wing', 'studio')]) {
    assert.ok(!fs.existsSync(path.join(wing.gamesRoot, id, gone)), gone);
  }
  const bundle = await wing.call(`/api/projects/${id}`);
  assert.match(
    bundle.chat.find(message => message.role === 'assistant').text,
    /制作中途中断了，Wing 接管了工作文件夹里已经做好的部分（计划的 2 步里完成了 1 步）/
  );

  const after = await wing.call('/api/builds');
  assert.equal(after.recent.find(build => build.id === 'build-interrupted-create').resumedBy, resumed.buildId);
  const done = after.recent.find(build => build.id === resumed.buildId);
  assert.equal(done.state, 'done');
  assert.equal(done.projectId, id);
  // Taken up once.
  const again = await wing.call('/api/builds/build-interrupted-create/resume', {});
  assert.equal(again.status, 409);
  assert.equal(again.code, 'BUILD_NOT_RESUMABLE');
});

test('a slow resume request cannot take a game a second request has already taken', async t => {
  const { home } = interruptedHome(t);
  const wing = await startWing(t, STUDIO_CODEX(fakeAgent(t, 'codex')), { home });
  const id = 'build-interrupted-create';
  const route = '/api/builds/' + id + '/resume';
  const earlier = wing.app.jobs.jobs.get(id);
  earlier.checkpoint.through = 1;
  const received = Promise.withResolvers();
  wing.app.server.once('request', req => req.once('data', received.resolve));
  const slow = http.request(wing.app.url + route, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' }
  });
  defer(t, () => slow.destroy());
  const result = Promise.withResolvers();
  slow.on('error', result.reject);
  slow.on('response', res => {
    const chunks = [];
    res.on('data', chunk => chunks.push(chunk));
    res.on('end', () => result.resolve({ status: res.statusCode, text: Buffer.concat(chunks).toString('utf8') }));
    res.on('error', result.reject);
  });
  slow.write('{"buildId":"delayed-resume"');
  await Promise.race([received.promise, result.promise]);
  // The first request is still being read when the second one claims the same interrupted build.
  const winner = await wing.call(route, { buildId: 'winning-resume' });
  slow.end('}');
  const late = await result.promise;
  assert.equal(winner.status, 200, winner.error);
  assert.equal(late.status, 409, late.text.slice(0, 150));
  assert.equal(JSON.parse(late.text).code, 'BUILD_NOT_RESUMABLE');
  assert.equal(earlier.resumedBy, 'winning-resume');
  assert.equal(wing.app.jobs.jobs.has('delayed-resume'), false);
});

test('a build cut off while it wrote is taken up with what can be read, and is a game whatever the next step comes to', async t => {
  const { home, dir } = interruptedHome(t);
  // Wing was killed while the second step wrote the table, with the plan taken away to be written anew.
  const half = '{ "shells": { "label": "贝壳", "rows": [{ "id": "conch" }, { "id":';
  fs.writeFileSync(path.join(dir, 'tables.json'), half);
  fs.rmSync(path.join(dir, 'plan.json'));
  fs.mkdirSync(path.join(dir, 'tests'));
  fs.writeFileSync(
    path.join(dir, 'tests', 'bay.test.ts'),
    "import test from 'node:test';\ntest('the bay is wide', () => {});\n"
  );
  const kept = JSON.parse(fs.readFileSync(path.join(home, 'builds.json'), 'utf8'));
  Object.assign(kept.builds[0].checkpoint, { plan: JSON.stringify(PLAN), building: '潮汐与结局' });
  fs.writeFileSync(path.join(home, 'builds.json'), JSON.stringify(kept));
  // Every turn from here on fails for the account's quota.
  const wing = await startWing(t, STUDIO_CODEX(fakeAgent(t, 'codex', { FAKE_AGENT_MODE: 'fail' })), { home });

  const resumed = await wing.call('/api/builds/build-interrupted-create/resume', {});
  assert.equal(resumed.status, 502);
  assert.match(resumed.error, /^游戏已经建好，做好了前 1 步。搭建第 2 步「潮汐与结局」没有完成，因为 AI 不可用/);
  assert.doesNotMatch(resumed.error, /继续这次制作/);
  const { recent } = await wing.call('/api/builds');
  const job = recent.find(build => build.kind === 'create' && build.id !== 'build-interrupted-create');
  assert.deepEqual([job.state, job.resumable], ['failed', false]);
  assert.equal(recent.find(build => build.id === 'build-interrupted-create').resumable, false);

  // The game is there, with its first step, and what of the table was written lies by for the step that puts it right.
  const game = path.join(wing.gamesRoot, job.projectId);
  const text = name => fs.readFileSync(path.join(game, name), 'utf8');
  assert.equal(text('.wing/unread/tables.json'), half);
  assert.deepEqual(JSON.parse(text('tables.json')), {});
  assert.match(text(JOURNAL_FILE), /tables\.json could not be read as JSON[^\n]*\.wing\/unread/);
  const opened = await wing.call(`/api/projects/${job.projectId}`);
  assert.deepEqual(
    opened.project.plan.milestones.map(step => [step.title, step.done, step.failed]),
    [
      ['海湾与拾贝', true, undefined],
      ['潮汐与结局', false, '做到一半中断了']
    ]
  );
  const told = opened.chat.find(message => message.role === 'assistant').text;
  assert.match(told, /这部分只查过引擎接口、跑过规则测试，没有试玩，也没有请评审看过/);
  assert.match(told, /tables\.json 中断时写坏了，读不出来，先空着/);
  assert.match(told, /规则测试\*\*：1 个全部通过/);
  const { health } = await wing.call(`/api/projects/${job.projectId}/health`);
  assert.deepEqual([health.tests.passed, health.playtest, health.review], [1, null, null]);
});

test('a build taken up by one that Wing was closed during can be taken up again, unless it was a game by then', t => {
  for (const projectId of [null, 'bay']) {
    const { home, dir } = interruptedHome(t);
    const file = path.join(home, 'builds.json');
    const { builds } = JSON.parse(fs.readFileSync(file, 'utf8'));
    const first = builds.find(({ id }) => id === 'build-interrupted-create');
    const again = { ...first, id: 'build-again', projectId, checkpoint: null };
    Object.assign(first, { state: 'interrupted', resumedBy: again.id });
    fs.writeFileSync(file, JSON.stringify({ builds: [first, again] }));
    const jobs = new BuildJobs({ file });
    assert.equal(jobs.resumable(jobs.jobs.get(first.id)), !projectId);
    // Its folder is no longer cleared away with every step built in it.
    assert.equal(jobs.keptFolders().has(path.basename(dir)), !projectId);
  }
});

test('stopping a build that goes on from an interrupted one stops the step, and leaves the game', async t => {
  const { home } = interruptedHome(t);
  const agent = fakeAgent(t, 'codex', { FAKE_AGENT_STUDIO_PAUSE_MS: '60000' });
  const wing = await startWing(t, STUDIO_CODEX(agent), { home });
  const resuming = wing.call('/api/builds/build-interrupted-create/resume', {});
  assert.ok(await eventually(() => agent.calls().length));
  const [running] = wing.app.jobs.list().running;
  assert.ok(running.projectId, 'the game is there while its next step is built');
  wing.app.jobs.stop(running.id);
  const stopped = await resuming;
  assert.deepEqual([stopped.status, stopped.code], [409, 'BUILD_STOPPED']);
  assert.match(stopped.error, /^已停止。游戏已经建好，做完的步骤都在/);
  const { project } = await wing.call(`/api/projects/${running.projectId}`);
  assert.deepEqual(
    project.plan.milestones.map(step => step.done),
    [true, false]
  );
});

test('the build panel shows a paused build with what to do, and 继续这次制作 takes it on', { skip }, async t => {
  // Codex answers its first two requests for a milestone as it did after its sandbox broke.
  const agent = fakeAgent(t, 'codex', { FAKE_AGENT_NO_WORKSPACE: '2' });
  const wing = await startWing(t, STUDIO_CODEX(agent));
  const page = await openPage(t, wing);
  const creating = wing.call('/api/projects/spark-create', { brief: BRIEF });
  await page.getByTestId('builds-chip').click({ timeout: 30_000 });
  const panel = page.getByTestId('builds-modal');
  const paused = panel.locator('[data-testid^="build-"][data-testid$="-paused"]');
  await paused.waitFor({ timeout: 30_000 });
  const told = await paused.innerText();
  assert.match(told, /已暂停/);
  assert.match(told, /连续两轮都因为运行环境出错没能完成/);
  assert.match(told, /AI 回复说打不开游戏的文件夹/);
  await panel.locator('[data-testid^="build-"][data-testid$="-resume"]').click();
  const created = await creating;
  assert.equal(created.status, 200, created.error);
  assert.equal(created.project.plan.milestones[0].done, true);
  // The milestone was asked three times: twice blocked, then again once resumed.
  assert.equal(agent.calls().filter(call => call.specification.startsWith('MILESTONE 1 of 2')).length, 3);
});

test('after a restart, a build that can be taken up again is offered in the topbar and resumed from the panel', {
  timeout: 90_000,
  skip
}, async t => {
  const { home } = interruptedHome(t);
  const agent = fakeAgent(t, 'codex');
  const wing = await startWing(t, STUDIO_CODEX(agent), { home });
  const page = await openPage(t, wing);
  await page.getByTestId('builds-chip-resumable').click({ timeout: 30_000 });
  // The job reaches done before its snapshot and HTTP response are complete.
  const id = 'build-interrupted-create';
  const [response] = await Promise.all([
    page.waitForResponse(
      res => res.request().method() === 'POST' && res.url() === wing.app.url + '/api/builds/' + id + '/resume',
      { timeout: 30_000 }
    ),
    // Wing runs in this process and starts the build at once, so the click is known to be done only after that.
    page.getByTestId('build-recent-' + id + '-resume').click({ timeout: 30_000 })
  ]);
  assert.equal(response.request().headers()['x-wing-projection'], 'receipt');
  assert.equal(response.status(), 200);
  assert.equal(response.headers()['x-wing-projection'], 'receipt');
  const resumed = await response.json();
  assert.deepEqual(Object.keys(resumed).sort(), ['buildId', 'projectId', 'resumedFrom']);
  assert.equal(resumed.resumedFrom, id);
  assert.ok(resumed.buildId && resumed.projectId);
  const { recent } = await wing.call('/api/builds');
  assert.equal(recent.find(build => build.id === id).resumedBy, resumed.buildId);
  const done = recent.find(build => build.id === resumed.buildId);
  assert.equal(done.kind, 'create');
  assert.equal(done.state, 'done');
  assert.equal(done.projectId, resumed.projectId);
  // Nothing is left to take up.
  assert.ok(await eventually(async () => (await page.getByTestId('builds-chip-resumable').count()) === 0, 10_000));
});

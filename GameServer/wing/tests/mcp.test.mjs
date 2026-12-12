// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, unlinkSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { WING_MCP_TOOLS } from '../../../Wing/server/mcp-server.mjs';
import { createGameClient } from '../../client/index.mjs';
import { binary } from '../../tests/support.mjs';
import { parseInvitations } from '../stage/invitations.mjs';

const entry = fileURLToPath(new URL('../../../Wing/bin/egret-wing-mcp.mjs', import.meta.url));
const testOptions = { timeout: 45000 };

function workspace(t) {
  const root = mkdtempSync(join(realpathSync(tmpdir()), 'wing-mcp-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}

// Use the shipped stdio entry and real host. No test bypass for the command or workspace boundary.
function start(t, root, env = {}) {
  const child = spawn(process.execPath, [entry], {
    env: {
      PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, HOME: root, USERPROFILE: root,
      EGRET_WING_HOME: join(root, 'home'), EGS_WORKSPACE: root, EGS_BIN: realpathSync(binary), ...env
    },
    stdio: ['pipe', 'pipe', 'pipe']
  });
  const done = once(child, 'close');
  const lines = createInterface({ input: child.stdout });
  let errors = '';
  child.stderr.on('data', bytes => { errors += bytes; });
  let id = 0;
  async function rpc(method, params) {
    const next = once(lines, 'line');
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params }) + '\n');
    const [line] = await Promise.race([next, done.then(() => { throw new Error('Wing exited before answering'); })]);
    assert.ok(!line.includes(root) && !line.includes(binary) && !/ticket=|Bearer |(?:p[12]|spectator)\.\d+\./.test(line));
    const response = JSON.parse(line);
    assert.equal(response.id, id);
    assert.ok(!response.error);
    return response.result;
  }
  async function close() {
    if (!child.stdin.writableEnded) child.stdin.end();
    assert.equal((await done)[0], 0);
    assert.ok(!/ticket=|Bearer |(?:p[12]|spectator)\.\d+\./.test(errors));
  }
  t.after(close);
  return {
    close,
    list: async () => (await rpc('tools/list')).tools,
    async call(action, args, expected = true) {
      const result = await rpc('tools/call', { name: 'wing_egs_' + action, arguments: args });
      assert.equal(Boolean(result.isError), !expected, action);
      assert.equal(result.structuredContent?.ok, expected, action);
      assert.deepEqual(JSON.parse(result.content[0].text), result.structuredContent);
      return result.structuredContent;
    }
  };
}

test('Wing keeps its original inventory when the optional adapter is unavailable', testOptions, async t => {
  const root = workspace(t);
  for (const env of [{ EGS_BIN: '' }, { EGS_WORKSPACE: '' }, { EGS_BIN: join(root, 'missing') }]) {
    const session = start(t, root, env);
    assert.deepEqual(await session.list(), WING_MCP_TOOLS);
    await session.close();
  }
});

test('stdio discovers complete bilingual tools and preserves trusted projects across explicit registrations', testOptions, async t => {
  const root = workspace(t);
  const session = start(t, root);
  const tools = await session.list();
  assert.deepEqual(tools.slice(0, WING_MCP_TOOLS.length), WING_MCP_TOOLS);
  const extra = tools.slice(WING_MCP_TOOLS.length);
  assert.equal(extra.length, 9);
  for (const tool of extra) {
    assert.match(tool.name, /^wing_egs_/);
    assert.match(tool.description, /^[A-Z].{59,}\. [㐀-鿿]/);
    assert.equal(tool.inputSchema.additionalProperties, false);
  }
  const game = { projectId: 'quiz' };
  assert.equal((await session.call('create', { ...game, description: '抢答 7 分' })).game, 'buzzer');
  const path = join(root, 'quiz/game.json');
  const initial = readFileSync(path);
  await session.call('create', game, false);
  await session.call('inspect', { projectId: 'outside' }, false);
  const inspect = await session.call('inspect', game);
  assert.equal(inspect.config.targetScore, 7);
  assert.equal(inspect.egret.services.nativeClient, 'createNativeGameCloud');
  assert.ok(inspect.egret.services.party.includes('createParty'));
  const unchanged = await session.call('plan', { ...game, patch: { targetScore: 7 } }, false);
  assert.equal(unchanged.error, 'EGS_PLAN_UNCHANGED');
  const timing = await session.call('plan', { ...game, patch: { questionMs: 500, botDelayMs: 500 } }, false);
  assert.equal(timing.error, 'EGS_INVALID_BOT_DELAY');
  const patch = { targetScore: 3, lockOnWrong: true };
  const plan = await session.call('plan', { ...game, patch });
  assert.equal(plan.sourceId, inspect.sourceId);
  assert.deepEqual(plan.writes, []);
  assert.equal(plan.after.config.targetScore, 3);
  const fork = { ...game, patch, newProjectId: 'locked' };
  await session.call('fork', { ...fork, sourceId: 'a'.repeat(64) }, false);
  assert.ok(!existsSync(join(root, 'locked')));
  const created = await session.call('fork', { ...fork, sourceId: plan.sourceId });
  assert.deepEqual(created.writes, ['game.json']);
  assert.deepEqual(readFileSync(path), initial);
  const check = await session.call('check', game);
  assert.equal(check.passed.length, 4);
  assert.ok((await session.call('compare', { ...game, recordingId: check.recordingId })).matched);
  const output = await session.call('export', { ...game, outputId: 'deployment' });
  assert.equal(output.buildHash, check.buildHash);
  await session.call('export', { ...game, outputId: 'deployment' }, false);
  await session.close();
  const resumed = start(t, root, { EGS_PROJECTS: 'locked' });
  await resumed.call('inspect', game, false);
  assert.equal((await resumed.call('inspect', { projectId: 'locked' })).config.lockOnWrong, true);
});

test('an agent creates a 12-seat party and forks a balanced team game for Wing', testOptions, async t => {
  const session = start(t, workspace(t));
  const game = { projectId: 'party' };
  const created = await session.call('create', { ...game, playerCount: 12, minPlayers: 10 });
  assert.deepEqual(created.room, { playerCount: 12, minPlayers: 10, teamCount: 0 });
  const original = await session.call('inspect', game);
  assert.equal(original.publicContract.players.at(-1), 'p12');
  assert.equal(original.parameters.playerCount.maximum, 16);
  assert.deepEqual(original.publicContract.bots, []);
  const check = await session.call('check', game);
  assert.deepEqual(check.sessions, { players: 12, spectators: 1, sameMatch: true, newConnection: true });
  await session.call('plan', { ...game, patch: { teamCount: 1 } }, false);
  const invalid = await session.call('plan', { ...game, patch: { playerCount: 11, teamCount: 2 } }, false);
  assert.equal(invalid.error, 'EGS_INVALID_ROOM');
  const patch = { playerCount: 10, teamCount: 2, targetScore: 2 };
  const plan = await session.call('plan', { ...game, patch });
  assert.deepEqual(plan.check.wins, { teamA: 1, teamB: 1 });
  await session.call('fork', { ...game, patch, sourceId: plan.sourceId, newProjectId: 'teams' });
  const teams = await session.call('inspect', { projectId: 'teams' });
  assert.deepEqual(teams.publicContract.room, { ...created.room, playerCount: 10, teamCount: 2 });
  assert.equal(teams.publicContract.players.length, 10);
  assert.equal((await session.call('inspect', game)).sourceId, original.sourceId);
});

test('quest creation keeps designs private through inspect, fork, live checks, replay and export', testOptions, async t => {
  const root = workspace(t);
  const session = start(t, root);
  const game = { projectId: 'island' };
  const design = {
    title: 'Island Post', energy: 2, turnLimit: 12, targetScore: 7, palette: 'ocean', strategy: 'greedy',
    scenes: [{ name: 'Port', moves: [
      { label: 'Sail', energy: -1, points: 2, next: 0 }, { label: 'Rest', energy: 1, points: 1, next: 0 }
    ] }]
  };
  const schema = (await session.list()).find(tool => tool.name === 'wing_egs_create').inputSchema.properties;
  assert.ok(schema.template.enum.includes('quest'));
  assert.equal(schema.design.properties.scenes.items.properties.moves.items.properties.next.maximum, 7);
  assert.equal(schema.brief.maxLength, 2048);
  for (const args of [
    { design, template: 'quest' }, { design, brief: 'trip' }, { brief: 'trip', description: 'quiz' },
    { brief: 'Bearer private' }, { brief: '航'.repeat(683) }, { brief: 'EGS_AUTHOR_KEY=value' },
    { brief: 'p12.12.' + 'a'.repeat(32) + '.' + 'f'.repeat(64) },
    { design: { ...design, title: 'token=private' } }, { design: { ...design, scenes: [] } },
    { design: { ...design, scenes: [{ ...design.scenes[0], script: 'run' }] } }
  ]) assert.equal((await session.call('create', { ...game, ...args }, false)).error, 'EGS_INVALID_ARGUMENT');
  const unconfigured = await session.call('create', { ...game, brief: 'Create an island mail route' }, false);
  assert.equal(unconfigured.error, 'EGS_OPERATION_FAILED');
  assert.ok(!existsSync(join(root, game.projectId)));
  const result = await session.call('create', { ...game, design, playerCount: 12, minPlayers: 2 });
  assert.equal(result.game, 'quest');
  assert.equal(result.design.scenes, 1);
  assert.doesNotMatch(JSON.stringify(result), /Island Post|Sail/);
  const before = await session.call('inspect', game);
  assert.equal(before.publicContract.actions.choose.payload.choice.maximum, 3);
  assert.equal(before.publicContract.players.at(-1), 'p12');
  assert.equal(before.parameters.turnLimit.maximum, 128);
  await session.call('plan', { ...game, patch: { turnLimit: 129 } }, false);
  const patch = { turnLimit: 4, targetScore: 9 };
  const plan = await session.call('plan', { ...game, patch });
  assert.equal(plan.sourceId, before.sourceId);
  const edited = { projectId: 'short' };
  await session.call('fork', { ...game, patch, sourceId: plan.sourceId, newProjectId: edited.projectId });
  assert.equal((await session.call('inspect', edited)).config.turnLimit, 4);
  assert.equal((await session.call('inspect', game)).config.turnLimit, 12);
  const check = await session.call('check', edited);
  assert.deepEqual(check.sessions, { players: 12, spectators: 1, sameMatch: true, newConnection: true });
  assert.equal((await session.call('compare', { ...edited, recordingId: check.recordingId })).matched, true);
  assert.equal((await session.call('export', { ...edited, outputId: 'deploy' })).buildHash, check.buildHash);
  assert.equal((await session.call('create', { projectId: 'builtin', template: 'quest' })).game, 'quest');
  const cli = fileURLToPath(new URL('../egs-wing.mjs', import.meta.url));
  const output = execFileSync(process.execPath, [cli, '--egs', binary, 'new', join(root, 'cli'),
    '--design', JSON.stringify(design), '--players', '4'], { stdio: 'pipe' });
  assert.equal(JSON.parse(output).room.playerCount, 4);
});

test('Firefly Relay keeps parameter edits scoped to a new project', testOptions, async t => {
  const session = start(t, workspace(t));
  const game = { projectId: 'relay' };
  const created = await session.call('create', { ...game, template: 'firefly' });
  assert.equal(created.game, 'firefly');
  assert.deepEqual(created.design, { palette: 'lagoon', strategy: 'highest' });
  assert.deepEqual(created.writes, [
    'game.json', 'play/board.mjs', 'rules/firefly.ts', 'rules/agents/firefly.ts', 'rules/tests/generated.test.mjs'
  ]);
  const original = await session.call('inspect', game);
  assert.deepEqual(original.config, { length: 7, maxStep: 3, noRepeat: false, misere: false });
  for (const patch of [{ length: 4 }, { length: 49 }, { maxStep: 1 }, { maxStep: 5 }, { noRepeat: 1 }, { misere: 'true' }]) {
    const refusal = await session.call('plan', { ...game, patch }, false);
    assert.equal(refusal.error, 'EGS_INVALID_ARGUMENT');
  }
  await session.call('plan', { ...game, patch: { targetScore: 2 } }, false);
  const patch = { length: 5, maxStep: 4, noRepeat: true, misere: true };
  const plan = await session.call('plan', { ...game, patch });
  assert.deepEqual(plan.after.config, patch);
  const newProjectId = 'reverse-relay';
  await session.call('fork', { ...game, patch, newProjectId, sourceId: plan.sourceId });
  assert.deepEqual((await session.call('inspect', { projectId: newProjectId })).config, patch);
  assert.deepEqual((await session.call('inspect', game)).config, original.config);
  const reverse = { projectId: newProjectId };
  const report = await session.call('check', reverse);
  assert.equal(report.files.length, 8);
  assert.equal(report.sessions.sameMatch, true);
  if (process.env.EGS_BROWSER) await playRelay(session, reverse);
});

async function playRelay(session, game) {
  const { chromium } = await import('../../../Wing/node_modules/playwright-core/index.mjs');
  const preview = await session.call('preview', game);
  const browser = await chromium.launch({ executablePath: process.env.EGS_BROWSER, headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 980 } });
    page.setDefaultTimeout(8000);
    await page.goto(preview.launchUrl);
    await page.locator('button').click();
    const [one, two, watcher] = await Promise.all(['p1', 'p2', 'spectator'].map(async seat => {
      const frame = page.frameLocator('iframe[data-seat="' + seat + '"]');
      await frame.locator('body[data-game="firefly"][data-state="ready"] #scene.egret canvas').waitFor();
      return frame;
    }));
    assert.ok(page.frames().every(frame => !new URL(frame.url()).hash));
    await one.locator('#start').click();
    await one.locator('[data-count="1"]').click();
    await two.locator('[data-count="4"]:enabled').waitFor();
    assert.ok(await two.locator('[data-count="1"]').isDisabled());
    await two.locator('[data-count="2"]').click();
    await one.locator('[data-count="1"]').click();
    await two.locator('[data-count="1"]:enabled').waitFor();
    assert.equal(await two.locator('[data-count]:enabled').count(), 1);
    assert.ok(await watcher.locator('#lights').isHidden());
    if (process.env.EGS_EVIDENCE) {
      await page.screenshot({ path: join(process.env.EGS_EVIDENCE, 'wing-firefly.png') });
    }
    await two.locator('[data-count="1"]').click();
    for (const frame of [one, two, watcher]) {
      await frame.locator('body[data-phase="finished"] [data-player="p1"].active').waitFor();
      assert.match(await frame.locator('#clock').textContent(), /5 \/ 5/);
    }
  } finally {
    await browser.close();
  }
  const { recordingId } = await session.call('stop', { sessionId: preview.sessionId });
  assert.ok((await session.call('compare', { ...game, recordingId })).matched);
}

test('no path, extra switch, unregistered file, renamed target or symlink can select a project', testOptions, async t => {
  const root = workspace(t);
  const session = start(t, root);
  for (const projectId of ['../escaped', './game', '/home', 'hidden/file', 'x\\y', '--version', 'con', 'x:y', '']) {
    await session.call('create', { projectId }, false);
  }
  const game = { projectId: 'ball' };
  await session.call('create', { ...game, template: 'dribble', command: 'ignored' }, false);
  await session.call('create', { ...game, description: '--output' }, false);
  await session.call('create', { ...game, template: 'dribble' });
  await session.call('create', { ...game, projectId: 'other', description: 'quiz #ticket=private' }, false);
  await session.call('plan', { ...game, patch: { script: 'run' } }, false);
  await session.call('plan', { ...game, patch: { questionMs: -1 } }, false);
  await session.call('export', { ...game, outputId: '../escape' }, false);
  await session.call('compare', { ...game, recordingId: '../private.egs' }, false);
  const target = join(root, 'unrelated');
  mkdirSync(target);
  const link = join(root, 'ball', '.wing');
  symlinkSync(target, link, process.platform === 'win32' ? 'junction' : 'dir');
  await session.call('check', game, false);
  assert.ok(!existsSync(join(target, 'health.json')));
  unlinkSync(link);
  const alias = join(root, 'alias');
  symlinkSync(join(root, 'ball'), alias, process.platform === 'win32' ? 'junction' : 'dir');
  await session.call('export', { ...game, outputId: 'alias' }, false);
  const another = start(t, root, { EGS_WORKSPACE: alias });
  assert.deepEqual(await another.list(), WING_MCP_TOOLS);
  renameSync(join(root, 'ball'), join(root, 'renamed'));
  mkdirSync(join(root, 'ball'));
  const stale = await session.call('inspect', game, false);
  assert.equal(stale.error, 'EGS_PROJECT_NOT_REGISTERED');
});

function activate(launchUrl) {
  const origin = new URL(launchUrl).origin;
  return new Promise((resolve, reject) => {
    const req = request(new URL('/open', origin), {
      method: 'POST', headers: { origin, 'Sec-Fetch-Mode': 'navigate', 'Sec-Fetch-User': '?1' }
    }, response => {
      response.resume();
      if (response.statusCode !== 303) reject(new Error('Local activation failed'));
      else resolve(parseInvitations(new URL(response.headers.location).hash));
    });
    req.on('error', reject);
    req.end();
  });
}

test('preview requires local activation, records one match and stops on request or stdio close', testOptions, async t => {
  const root = workspace(t);
  const session = start(t, root);
  const game = { projectId: 'quiz' };
  await session.call('create', game);
  const preview = await session.call('preview', game);
  const url = new URL(preview.launchUrl);
  assert.equal(url.hostname, '127.0.0.1');
  assert.equal(url.search + url.hash, '');
  const landing = await fetch(url);
  assert.equal(landing.status, 200);
  assert.equal(landing.headers.get('referrer-policy'), 'same-origin');
  assert.ok(!/ticket|p1\./.test(await landing.text()));
  assert.equal((await fetch(new URL('/open', url), { method: 'POST' })).status, 403);
  await session.call('stop', { sessionId: 'invalid' }, false);
  const links = await activate(url);
  const p1 = new URL(links.p1);
  const client = createGameClient({ url: 'ws://' + p1.host + '/v1/socket' });
  t.after(() => client.dispose());
  const [owner] = await Promise.all([links.p1, links.p2].map(link => {
    const play = new URL(link);
    return client.joinRoom({
      roomId: play.searchParams.get('roomId'), game: play.searchParams.get('game'),
      ticket: new URLSearchParams(play.hash.slice(1)).get('ticket')
    });
  }));
  assert.ok((await owner.sendCommand('start')).accepted);
  assert.ok((await owner.sendCommand('buzz')).accepted);
  const { question, choices } = owner.snapshot.view;
  const [a, b] = question.match(/\d+/g).map(Number);
  const choice = choices.findIndex(option => option !== a + b);
  assert.ok((await owner.sendCommand('answer', { choice })).accepted);
  const sequence = owner.snapshot.seq;
  client.dispose();
  const stopped = await session.call('stop', { sessionId: preview.sessionId });
  await assert.rejects(fetch(p1.origin));
  const patch = { lockOnWrong: true };
  const { sourceId } = await session.call('plan', { ...game, patch });
  await session.call('fork', { ...game, patch, newProjectId: 'locked', sourceId });
  const comparison = await session.call('compare', { projectId: 'locked', recordingId: stopped.recordingId });
  assert.equal(comparison.matched, false);
  assert.equal(comparison.difference.sequence, sequence);
  const next = await session.call('preview', game);
  await session.close();
  await assert.rejects(fetch(next.launchUrl));
});

test('an unavailable workspace cannot prevent a running preview from being stopped', testOptions, async t => {
  const root = workspace(t);
  const active = join(root, 'projects');
  mkdirSync(active);
  const session = start(t, root, { EGS_WORKSPACE: active });
  const project = { projectId: 'live' };
  await session.call('create', project);
  const preview = await session.call('preview', project);
  renameSync(active, join(root, 'renamed'));
  const result = await session.call('stop', { sessionId: preview.sessionId });
  assert.equal(result.recordingId, null);
  await assert.rejects(fetch(preview.launchUrl));
});

if (process.env.EGS_BROWSER) test('a user click in Chromium opens all three Wing canvases from the loopback page', testOptions, async t => {
  const { chromium } = await import('../../../Wing/node_modules/playwright-core/index.mjs');
  const session = start(t, workspace(t));
  const game = { projectId: 'live' };
  await session.call('create', game);
  const preview = await session.call('preview', game);
  const browser = await chromium.launch({ executablePath: process.env.EGS_BROWSER, headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 880 } });
    page.setDefaultTimeout(10000);
    await page.goto(preview.launchUrl);
    await page.locator('button').click();
    await Promise.all(['p1', 'p2', 'spectator'].map(seat => {
      const frame = page.frameLocator('iframe[data-seat="' + seat + '"]');
      return frame.locator('body[data-state="ready"] #scene.egret').waitFor();
    }));
    assert.ok(page.frames().every(frame => !new URL(frame.url()).hash));
    assert.ok(!/ticket=/.test(await page.content()));
  } finally {
    await browser.close();
  }
  const result = await session.call('stop', { sessionId: preview.sessionId });
  assert.ok(result.recordingId);
});

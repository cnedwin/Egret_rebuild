// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { execFile, execFileSync, spawn } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, unlinkSync } from 'node:fs';
import { createServer, request } from 'node:http';
import { promisify } from 'node:util';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import test from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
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
    if (env.EGS_ADMIN_KEY) assert.ok(!line.includes(env.EGS_ADMIN_KEY));
    const response = JSON.parse(line);
    assert.equal(response.id, id);
    assert.ok(!response.error);
    return response.result;
  }
  async function close() {
    if (!child.stdin.writableEnded) child.stdin.end();
    assert.equal((await done)[0], 0);
    if (env.EGS_ADMIN_KEY) assert.ok(!errors.includes(env.EGS_ADMIN_KEY));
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

test('capabilities needs no project, never contacts a model and keeps Wing play isolated', testOptions, async t => {
  const root = workspace(t);
  let requests = 0;
  const server = createServer((_req, res) => { requests++; res.writeHead(503).end(); });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { server.closeAllConnections(); server.close(); });
  const url = 'http://127.0.0.1:' + server.address().port + '/v1/chat/completions';
  const env = {
    EGS_AUTHOR_URL: url, EGS_AUTHOR_MODEL: 'private-author', EGS_AUTHOR_KEY: randomUUID(),
    EGS_BOT_URL: url, EGS_BOT_MODEL: 'private-bot', EGS_BOT_KEY: randomUUID(), EGS_BOT_SEAT: 'p3',
    EGS_ADMIN_KEY: randomUUID(), EGS_SECRET: randomUUID()
  };
  const session = start(t, root, env);
  const schema = (await session.list()).find(tool => tool.name === 'wing_egs_capabilities').inputSchema;
  assert.deepEqual(schema.required, []);
  assert.deepEqual(Object.keys(schema.properties), ['template']);
  assert.equal(schema.additionalProperties, false);
  const templates = ['buzzer', 'dribble', 'firefly', 'quest'];
  assert.deepEqual(schema.properties.template.enum, templates);
  for (const args of [
    { probe: 'bot' }, { template: 'quest', probe: 'author' }, { template: '--probe' }, { template: null },
    { projectId: 'quiz' }, { binary }, { url }, { description: 'private' }, { brief: 'private' }, { key: 'private' }
  ]) assert.deepEqual(await session.call('capabilities', args, false), { ok: false, error: 'EGS_INVALID_ARGUMENT' });

  const cli = fileURLToPath(new URL('../egs-wing.mjs', import.meta.url));
  const query = (...args) => promisify(execFile)(process.execPath, [cli, '--egs', binary, 'capabilities', ...args], {
    cwd: root, env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, ...env }
  });
  for (const template of [null, ...templates]) {
    const { stdout, stderr } = await query(...(template ? ['--template', template] : []));
    assert.equal(stderr, '');
    const { modelHttp } = JSON.parse(stdout);
    assert.equal(typeof modelHttp, 'boolean');
    const role = { configured: true, status: modelHttp ? 'ready' : 'featureMissing',
      next: modelHttp ? 'probeExplicitly' : 'buildModelHttp', supported: true };
    const report = { version: 1, modelHttp, template, description: modelHttp ? 'online' : 'blocked', author: role,
      bot: !template || template === 'buzzer' ? role : { ...role, supported: false, next: 'chooseSupportedTemplate' } };
    assert.deepEqual(JSON.parse(stdout), report);
    assert.deepEqual(await session.call('capabilities', template ? { template } : {}), { ok: true, ...report });
    if (!template) assert.deepEqual(await session.call('capabilities'), { ok: true, ...report });
  }
  for (const args of [['--probe', 'author'], ['--template', 'other'], ['--project', root], ['--description', 'private']]) {
    await assert.rejects(query(...args), error => error.stdout === '' && !error.stderr.includes(root));
  }
  await assert.rejects(query('--private-input'), error => !error.stderr.includes('private-input'));
  assert.ok(!existsSync(join(root, 'game.json')));
  // An empty role variable must see exactly the same policy at creation and at preflight.
  for (const key of ['EGS_AUTHOR_KEY', 'EGS_AUTHOR_URL']) {
    const missing = start(t, root, { ...env, [key]: '' });
    const report = await missing.call('capabilities');
    assert.equal(report.description, 'blocked');
    await missing.call('create', { projectId: 'blocked', description: 'dribble' }, false);
    assert.equal(existsSync(join(root, 'blocked')), false);
    assert.equal(requests, 0);
  }
  const invalid = start(t, root, { ...env, EGS_BOT_SEAT: 'p4' });
  const state = await invalid.call('capabilities', { template: 'buzzer' });
  assert.equal(state.bot.status, state.modelHttp ? 'invalid' : 'featureMissing');
  const game = { projectId: 'quiz' };
  await invalid.call('create', game);
  const { sessionId } = await invalid.call('preview', game);
  await invalid.call('stop', { sessionId });
  assert.equal(requests, 0);
});

test('capacity reads only the owner-configured loopback service and never forwards credentials', testOptions, async t => {
  const root = workspace(t);
  const key = 'private-wing-fleet-test-key-'.repeat(2);
  const node = {
    nodeId: 'worker-1', activeRooms: 3, roomLimit: 10, connections: 12, connectionLimit: 64,
    availableRooms: 7, availableConnections: 52, draining: false, queuedMessages: 1,
    ruleWorkers: 4, rulesBusy: 1, rulesQueued: 0
  };
  const report = {
    version: 1, game: 'buzzer', buildHash: 'a'.repeat(64), nodes: [node], activeRooms: 3,
    connections: 12, availableRooms: 7, availableConnections: 52, estimatedRooms: 4,
    recommendedNodes: 1, desiredNodes: 1, maxNodes: 4, reason: 'steady'
  };
  let reply = { ...report, internal: key, nodes: [{ ...node, internal: key }] };
  let requests = 0;
  const server = createServer((req, res) => {
    requests++;
    if (req.method !== 'GET' || req.url !== '/v1/admin/capacity' || req.headers.authorization !== 'Bearer ' + key) {
      return res.writeHead(403).end();
    }
    if (reply === 'redirect') return res.writeHead(302, { Location: '/elsewhere' }).end();
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify(reply));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => { server.closeAllConnections(); server.close(); });
  const port = String(server.address().port);
  const env = { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, EGS_FLEET_PORT: port, EGS_ADMIN_KEY: key };
  const cli = fileURLToPath(new URL('../egs-wing.mjs', import.meta.url));
  const run = promisify(execFile);
  const { stdout } = await run(process.execPath, [cli, 'capacity', '--json'], {
    env: { ...env, EGS_BIN: join(root, 'unused') }
  });
  assert.deepEqual(JSON.parse(stdout), report);
  for (const [args, overrides] of [
    [['--port', port], {}], [['--egs', binary], {}], [[], { EGS_ADMIN_KEY: '' }],
    [[], { EGS_FLEET_PORT: port + '/elsewhere' }]
  ]) {
    await assert.rejects(run(process.execPath, [cli, 'capacity', ...args], { env: { ...env, ...overrides } }),
      error => error.code === 1 && !error.stderr.includes(key));
  }
  const session = start(t, root, env);
  const tool = (await session.list()).find(tool => tool.name === 'wing_egs_inspect');
  assert.equal(tool.inputSchema.properties.includeCapacity.type, 'boolean');
  assert.deepEqual(tool.inputSchema.required, ['projectId']);
  const game = { projectId: 'party' };
  await session.call('create', game);
  assert.equal((await session.call('inspect', game)).capacity, undefined);
  const query = { ...game, includeCapacity: true };
  for (const extra of [{ port }, { adminKey: 'do-not-forward' }, { includeCapacity: 'true' }]) {
    await session.call('inspect', { ...query, ...extra }, false);
  }
  assert.equal(requests, 1);
  assert.deepEqual((await session.call('inspect', query)).capacity, report);
  const degraded = {
    ...report, auto: false, reservedRooms: 1, reason: 'unavailable', estimatedRooms: 0,
    availableRooms: 0, availableConnections: 0,
    nodes: [{ ...node, ready: false, reservedRooms: 1, availableRooms: 0, availableConnections: 0,
      rejected: 3, ruleCalls: 4, ruleFailures: 1, ruleLatencyUs: 50, ruleMaxLatencyUs: 96 }]
  };
  reply = degraded;
  assert.deepEqual((await session.call('inspect', query)).capacity, degraded);
  reply = { ...degraded, game: null, nodes: [] };
  assert.equal((await session.call('inspect', query, false)).error, 'EGS_CAPACITY_UNAVAILABLE');
  for (reply of [
    { ...report, auto: 1 }, { ...report, reservedRooms: -1 }, { ...report, maxNodes: 17 },
    { ...report, nodes: [{ ...node, ready: 'yes' }] }, { ...report, nodes: [{ ...node, reservedRooms: null }] },
    { ...report, nodes: [{ ...node, ruleFailures: key }] },
    { ...report, game: 'quest' }, { ...report, nodes: [node, node] },
    { ...report, buildHash: key }, { ...report, reason: key }, { ...report, desiredNodes: 0 },
    { ...report, nodes: [{ ...node, rulesQueued: -1 }] }, { ...report, extra: 'x'.repeat(70000) }
  ]) {
    assert.equal((await session.call('inspect', query, false)).error, 'EGS_CAPACITY_INVALID');
  }
  reply = 'redirect';
  const before = requests;
  assert.equal((await session.call('inspect', query, false)).error, 'EGS_CAPACITY_UNAVAILABLE');
  assert.equal(requests, before + 1);
  assert.equal(existsSync(join(root, 'party/.wing/health.json')), false);
});

test('Wing CLI and stdio inspect real 12-seat fleet reservations and automatic growth', testOptions, async t => {
  const root = workspace(t);
  const key = randomBytes(32).toString('hex');
  const env = { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, EGS_ADMIN_KEY: key };
  const child = spawn(binary, ['fleet', '--game', 'buzzer', '--players', '12', '--port', '0',
    '--rooms-per-node', '2', '--max-nodes', '2', '--auto'], {
    env: { ...env, EGS_SECRET: randomBytes(32).toString('hex') }, stdio: ['ignore', 'pipe', 'inherit']
  });
  const exit = once(child, 'exit');
  t.after(async () => {
    if (child.exitCode === null && !child.signalCode) child.kill();
    await exit;
  });
  const [line] = await Promise.race([once(createInterface({ input: child.stdout }), 'line'),
    exit.then(() => { throw new Error('Fleet exited before startup'); })]);
  const port = String(JSON.parse(line).port);
  env.EGS_FLEET_PORT = port;
  const session = start(t, root, env);
  const game = { projectId: 'quiz' };
  await session.call('create', { ...game, playerCount: 12 });
  const inspect = async () => (await session.call('inspect', { ...game, includeCapacity: true })).capacity;
  const reserve = async () => {
    const response = await fetch('http://127.0.0.1:' + port + '/v1/rooms', {
      method: 'POST', headers: { authorization: 'Bearer ' + key },
      body: JSON.stringify({ roomId: randomUUID(), room: { playerCount: 12, minPlayers: 12 } })
    });
    await response.body?.cancel();
    assert.equal(response.status, 200);
  };
  await reserve();
  const cli = fileURLToPath(new URL('../egs-wing.mjs', import.meta.url));
  const { stdout } = await promisify(execFile)(process.execPath, [cli, 'capacity', '--json'], { env });
  assert.ok(!stdout.includes(key));
  const snapshot = JSON.parse(stdout);
  assert.equal(snapshot.auto, true);
  assert.equal(snapshot.reservedRooms, 1);
  assert.equal(snapshot.nodes[0].ready, true);
  assert.equal(snapshot.nodes[0].reservedRooms, 1);
  assert.equal(snapshot.activeRooms, 0);
  assert.equal(snapshot.estimatedRooms, 1);
  assert.deepEqual(await inspect(), snapshot);
  await reserve();
  let full = await inspect();
  if (full.nodes.length === 1) {
    assert.equal(full.reason, 'capacity');
    assert.equal(full.recommendedNodes, 2);
  }
  for (let i = 0; i < 40 && full.nodes.length < 2; i++) {
    await wait(250);
    full = await inspect();
  }
  assert.equal(full.nodes.length, 2);
  assert.equal(full.desiredNodes, 2);
  assert.equal(full.reservedRooms, 2);
  assert.equal(full.availableRooms, 2);
  await reserve();
  await reserve();
  const limit = await inspect();
  assert.equal(limit.reason, 'limit');
  assert.equal(limit.recommendedNodes, limit.maxNodes);
  assert.equal(limit.estimatedRooms, 0);
});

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
  assert.equal(extra.length, 10);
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
  const tools = await session.list();
  const schema = tools.find(tool => tool.name === 'wing_egs_create').inputSchema.properties;
  assert.ok(schema.template.enum.includes('quest'));
  assert.equal(schema.design.properties.turnLimit.maximum, 128);
  for (const tool of tools.filter(tool => ['wing_egs_plan', 'wing_egs_fork'].includes(tool.name))) {
    assert.equal(tool.inputSchema.properties.patch.properties.turnLimit.maximum, 128);
  }
  assert.equal(schema.design.properties.fullRounds.type, 'boolean');
  assert.ok(!schema.design.required.includes('fullRounds'));
  assert.ok(!schema.design.required.includes('turnLimit'));
  assert.equal(schema.design.properties.scenes.items.properties.moves.items.properties.next.maximum, 7);
  assert.equal(schema.brief.maxLength, 2048);
  for (const args of [
    { design, template: 'quest' }, { design, brief: 'trip' }, { brief: 'trip', description: 'quiz' },
    { brief: 'Bearer private' }, { brief: '航'.repeat(683) }, { brief: 'EGS_AUTHOR_KEY=value' },
    { brief: 'p12.12.' + 'a'.repeat(32) + '.' + 'f'.repeat(64) },
    { design: { ...design, title: 'token=private' } }, { design: { ...design, scenes: [] } },
    { design: { ...design, turnLimit: null } }, { design: { ...design, fullRounds: null } },
    { design: { ...design, turnLimit: 129 } },
    { design: { ...design, fullRounds: 'false' } }, { template: 'quest', fullRounds: false },
    { design: { ...design, scenes: [{ ...design.scenes[0], script: 'run' }] } }
  ]) assert.equal((await session.call('create', { ...game, ...args }, false)).error, 'EGS_INVALID_ARGUMENT');
  const unconfigured = await session.call('create', { ...game, brief: 'Create an island mail route' }, false);
  assert.equal(unconfigured.error, 'EGS_OPERATION_FAILED');
  assert.ok(!existsSync(join(root, game.projectId)));
  const diagnostic = 'Quest full rounds require a turnLimit multiple of 12 in 2..128. Nearest legal total: 12';
  const invalid = await session.call('create', { ...game, design: { ...design, turnLimit: 4 }, playerCount: 12 }, false);
  assert.deepEqual(invalid, { ok: false, error: diagnostic });
  assert.ok(!existsSync(join(root, game.projectId)));
  const result = await session.call('create', { ...game, design, playerCount: 12, minPlayers: 2 });
  assert.deepEqual(result.turnBudget, { mode: 'explicit', turnLimit: 12, perSeat: Array(12).fill(1) });
  assert.equal(result.game, 'quest');
  assert.equal(result.design.scenes, 1);
  assert.doesNotMatch(JSON.stringify(result), /Island Post|Sail/);
  const before = await session.call('inspect', game);
  assert.equal(before.publicContract.actions.choose.payload.choice.maximum, 3);
  assert.equal(before.publicContract.players.at(-1), 'p12');
  assert.equal(before.parameters.turnLimit.maximum, 128);
  assert.deepEqual(before.turnBudget, result.turnBudget);
  assert.equal(before.config.fullRounds, true);
  for (const patch of [{ turnLimit: 129 }, { fullRounds: null }, { fullRounds: 0 }]) {
    assert.equal((await session.call('plan', { ...game, patch }, false)).error, 'EGS_INVALID_ARGUMENT');
  }
  const nearMax = await session.call('plan', { ...game, patch: { turnLimit: 128 } }, false);
  assert.equal(nearMax.error, 'Quest full rounds require a turnLimit multiple of 12 in 2..128. Nearest legal total: 120');
  const short = { ...game, patch: { turnLimit: 4 } };
  assert.equal((await session.call('plan', short, false)).error, diagnostic);
  assert.equal((await session.call('fork', { ...short, sourceId: before.sourceId, newProjectId: 'short' }, false)).error, diagnostic);
  assert.ok(!existsSync(join(root, 'short')));
  const patch = { fullRounds: false, turnLimit: 4, targetScore: 9 };
  const plan = await session.call('plan', { ...game, patch });
  assert.deepEqual(plan.turnBudget, { mode: 'fixed', turnLimit: 4, perSeat: [1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0] });
  assert.equal(plan.sourceId, before.sourceId);
  const edited = { projectId: 'short' };
  await session.call('fork', { ...game, patch, sourceId: plan.sourceId, newProjectId: edited.projectId });
  const copy = await session.call('inspect', edited);
  assert.equal(copy.config.turnLimit, 4);
  assert.equal(copy.config.fullRounds, false);
  assert.deepEqual(copy.turnBudget, plan.turnBudget);
  assert.equal((await session.call('inspect', game)).config.turnLimit, 12);
  const check = await session.call('check', edited);
  assert.deepEqual(check.turnBudget, plan.turnBudget);
  assert.deepEqual(check.sessions, { players: 12, spectators: 1, sameMatch: true, newConnection: true });
  assert.equal((await session.call('compare', { ...edited, recordingId: check.recordingId })).matched, true);
  assert.equal((await session.call('export', { ...edited, outputId: 'deploy' })).buildHash, check.buildHash);
  const builtin = { projectId: 'builtin' };
  const automatic = await session.call('create', { ...builtin, template: 'quest', playerCount: 5, minPlayers: 2 });
  assert.equal(automatic.game, 'quest');
  assert.deepEqual(automatic.turnBudget, { mode: 'automatic', turnLimit: 15, perSeat: [3, 3, 3, 3, 3] });
  const inspected = await session.call('inspect', builtin);
  assert.deepEqual(inspected.turnBudget, automatic.turnBudget);
  assert.ok(!Object.hasOwn(inspected.config, 'turnLimit'));
  const resized = await session.call('plan', { ...builtin, patch: { playerCount: 16 } });
  assert.deepEqual(resized.turnBudget, { mode: 'automatic', turnLimit: 16, perSeat: Array(16).fill(1) });
  const { turnLimit, ...implicit } = design;
  const custom = await session.call('create', { projectId: 'custom', design: implicit, playerCount: 5 });
  assert.deepEqual(custom.turnBudget, automatic.turnBudget);
  const fixed = await session.call('create', { projectId: 'fixed', playerCount: 5, design: { ...design, fullRounds: false } });
  assert.deepEqual(fixed.turnBudget, { mode: 'fixed', turnLimit, perSeat: [3, 3, 2, 2, 2] });
  const cli = fileURLToPath(new URL('../egs-wing.mjs', import.meta.url));
  const output = execFileSync(process.execPath, [cli, '--egs', binary, 'new', join(root, 'cli'),
    '--design', JSON.stringify(design), '--players', '4'], { stdio: 'pipe' });
  assert.equal(JSON.parse(output).room.playerCount, 4);
  assert.deepEqual(JSON.parse(output).turnBudget, { mode: 'explicit', turnLimit: 12, perSeat: [3, 3, 3, 3] });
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

test('Wing MCP preview can leave extra seats open without accepting remote commands', testOptions, async t => {
  const root = workspace(t);
  const maker = start(t, root);
  await maker.call('create', { projectId: 'base', template: 'quest', playerCount: 8 });
  await maker.close();
  const install = fileURLToPath(new URL('../../examples/tiles/install.mjs', import.meta.url));
  execFileSync(process.execPath, [install, join(root, 'base'), join(root, 'table')],
    { env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot }, stdio: 'pipe' });
  const session = start(t, root, { EGS_PROJECTS: 'table' });
  const game = { projectId: 'table' };
  const info = await session.call('inspect', game);
  assert.deepEqual(info.turnActionV1, { name: 'place', field: 'cell', minimum: 0, maximum: 15, counter: 'round', tickMs: 100 });
  assert.deepEqual(Object.keys(info.publicContract.actions).sort(), ['place', 'start']);
  const health = await session.call('check', game);
  assert.equal(health.simulation.steps, 18);
  assert.ok(!Object.hasOwn(health.simulation, 'seed'));
  const schema = (await session.list()).find(tool => tool.name === 'wing_egs_preview').inputSchema;
  assert.deepEqual(schema.required, ['projectId']);
  assert.equal(schema.properties.holdSeats.type, 'boolean');
  for (const args of [{ holdSeats: 'false' }, { holdSeats: null }, { seat: 'p8' }, { command: 'place' }]) {
    assert.equal((await session.call('preview', { ...game, ...args }, false)).error, 'EGS_INVALID_ARGUMENT');
  }
  const preview = await session.call('preview', { ...game, holdSeats: false });
  const links = await activate(preview.launchUrl);
  const origin = new URL(links.p1).origin;
  const client = createGameClient({ url: origin.replace('http:', 'ws:') + '/v1/socket' });
  t.after(() => client.dispose());
  const joinSeat = seat => {
    const play = new URL(links[seat]);
    return client.joinRoom({
      roomId: play.searchParams.get('roomId'), game: 'quest',
      ticket: new URLSearchParams(play.hash.slice(1)).get('ticket')
    });
  };
  const [owner] = await Promise.all(['p1', 'p2'].map(joinSeat));
  assert.equal((await owner.sendCommand('start')).error, 'NEED_PLAYERS');
  assert.equal((await joinSeat('p8')).snapshot.seat, 'p8');
  client.dispose();
  await session.call('stop', { sessionId: preview.sessionId });
  await assert.rejects(fetch(origin));
});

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

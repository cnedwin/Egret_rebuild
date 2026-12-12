// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test as nodeTest } from 'node:test';
import { promisify } from 'node:util';
import { binary, connect, request, server } from './support.mjs';

const execute = promisify(execFile);
async function cli(args, env = {}) {
  const result = await execute(binary, args, {
    env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, ...env }, timeout: 12_000,
  });
  return JSON.parse(result.stdout);
}

// Exercise the same binary as the rest of the suite. CI explicitly requires the HTTP build.
const httpEnabled = (await cli(['inspect'])).capabilities.modelHttp;
assert.equal(typeof httpEnabled, 'boolean');
if (process.env.EGS_TEST_MODEL_HTTP === '1') assert.equal(httpEnabled, true);
const test = httpEnabled ? nodeTest : nodeTest.skip;

async function directory(t) {
  const root = await mkdtemp(join(tmpdir(), 'egs-model-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  return root;
}

// Only this loopback endpoint is present in the EGS process environment.
async function model(t, onCall) {
  const calls = [];
  const failures = [];
  const endpoint = createServer(async (req, res) => {
    try {
      assert.equal(req.method, 'POST');
      assert.equal(req.url, '/v1/chat/completions');
      let source = '';
      for await (const part of req) source += part;
      const body = JSON.parse(source);
      calls.push({ body, authorization: req.headers.authorization });
      onCall(body, res, calls.length);
    } catch (error) {
      failures.push(error);
      res.destroy();
    }
  });
  endpoint.listen(0, '127.0.0.1');
  await once(endpoint, 'listening');
  t.after(async () => {
    const closed = once(endpoint, 'close');
    endpoint.close();
    endpoint.closeAllConnections();
    await closed;
    assert.deepEqual(failures, []);
  });
  const url = 'http://127.0.0.1:' + endpoint.address().port + '/v1/chat/completions';
  return {
    calls,
    env: {
      EGS_AUTHOR_URL: url, EGS_AUTHOR_MODEL: 'template', EGS_AUTHOR_KEY: 'local-creator',
      EGS_BOT_URL: url, EGS_BOT_MODEL: 'player', EGS_BOT_KEY: 'local-player',
    },
  };
}

function reply(res, value) {
  res.setHeader('content-type', 'application/json');
  res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(value) } }] }));
}

function answer(view) {
  const [a, b] = view.question.match(/\d+/g).map(Number);
  const choice = view.choices.indexOf(a + b);
  assert.notEqual(choice, -1);
  return choice;
}

async function play(t, root, description, env) {
  const project = join(root, 'game');
  const records = join(root, 'records');
  await cli(['new', project, '--description', description]);
  const run = await server(t, ['--project', project, '--record-dir', records], env);
  const player = await connect(t, run, 'p1');
  await connect(t, run, 'p2');
  const observer = await connect(t, run, 'spectator');
  assert.ok((await player.send(request(player, 'start'))).accepted);
  await player.until(row => row.view.phase === 'playing');
  return { player, observer, project, records };
}

async function replay(match, mock, expectedWinner) {
  const [file] = await readdir(match.records);
  const path = join(match.records, file);
  const trace = await readFile(path, 'utf8');
  assert.doesNotMatch(trace, /local-creator|local-player|chat\/completions|messages/);
  const actions = trace.trim().split('\n').slice(1).map(line => JSON.parse(line).input);
  const before = mock.calls.length;
  const args = ['--project', match.project, 'replay', path];
  const first = await cli(args, mock.env);
  assert.equal(first.winner, expectedWinner);
  assert.equal(first.steps, actions.length);
  assert.deepEqual(await cli(args, mock.env), first);
  assert.equal(mock.calls.length, before, 'replay must consume committed actions without inference');
  return actions;
}

test('creation uses the selected author model or the offline template and never installs model code',
  { timeout: 20_000 }, async t => {
    const root = await directory(t);
    const mock = await model(t, (_, res, count) => reply(res, count === 1
      ? { game: 'buzzer', targetScore: 3, questionSeconds: 7, lockOnWrong: true }
      : { game: 'dribble', code: 'unauthorized' }));
    const offline = join(root, 'offline');
    assert.equal((await cli(['new', offline, '--description', '双人协作运球'])).game, 'dribble');
    const project = join(root, 'created');
    await cli(['new', project, '--description', 'Create a short quiz'], mock.env);
    assert.equal(mock.calls.length, 1);
    assert.equal(mock.calls[0].authorization, 'Bearer local-creator');
    assert.equal(mock.calls[0].body.model, 'template');
    assert.equal(mock.calls[0].body.messages[1].content, 'Create a short quiz');
    assert.deepEqual(JSON.parse(await readFile(join(project, 'game.json'), 'utf8')), {
      version: 1, game: 'buzzer',
      config: { targetScore: 3, questionMs: 7000, botDelayMs: 2800, lockOnWrong: true },
    });
    assert.equal((await cli(['--project', project, 'test'])).wins.p1, 1);
    await assert.rejects(cli(['new', join(root, 'invalid'), '--description', 'Dribble'], mock.env), /schema/);
    assert.ok(!(await readdir(root)).includes('invalid'));
  });

test('only the p3 view reaches live inference and its accepted decisions replay without the model',
  { timeout: 20_000 }, async t => {
    const root = await directory(t);
    const mock = await model(t, (body, res) => {
      assert.equal(body.model, 'player');
      const view = JSON.parse(body.messages[1].content);
      assert.deepEqual(Object.keys(view).sort(), ['actions', 'choices', 'question', 'seat']);
      assert.equal(view.seat, 'p3');
      reply(res, view.actions[0] === 'buzz' ? { type: 'buzz' } : { type: 'answer', choice: answer(view) });
    });
    const match = await play(t, root, '抢答，每题 10 秒，先得 1 分', mock.env);
    const end = await match.observer.until(row => row.view.phase === 'finished');
    assert.equal(end.view.winner, 'p3');
    assert.equal(mock.calls.length, 2);
    assert.ok(mock.calls.every(call => call.authorization === 'Bearer local-player'));
    const actions = await replay(match, mock, 'p3');
    assert.deepEqual(actions.filter(input => input.seat === 'p3').map(input => input.type), ['buzz', 'answer']);
  });

test('a late buzz is discarded even when legal again and a dropped connection leaves the rule bot to finish',
  { timeout: 20_000 }, async t => {
    const root = await directory(t);
    const pending = Promise.withResolvers();
    const mock = await model(t, (_, res, count) => {
      if (count === 1) pending.resolve(res);
      else res.destroy();
    });
    const match = await play(t, root, '抢答，每题 3 秒，先得 1 分', mock.env);
    const first = await pending.promise;
    const { player, observer } = match;
    assert.ok((await player.send(request(player, 'buzz'))).accepted);
    const wrong = (answer(player.current.view) + 1) % 4;
    assert.ok((await player.send(request(player, 'answer', { choice: wrong }))).accepted);
    await player.until(row => row.view.lastChoice === wrong && row.view.holder === null);
    // The round has not changed. Checking just the turn number would accept the stale buzz.
    assert.equal(first.destroyed, false);
    reply(first, { type: 'buzz' });
    const end = await observer.until(row => row.view.phase === 'finished');
    assert.equal(end.view.winner, 'p4');
    assert.equal(mock.calls.length, 2);
    const actions = await replay(match, mock, 'p4');
    assert.ok(!actions.some(input => input.seat === 'p3'));
    assert.deepEqual(actions.slice(-2).map(input => input.type), ['tick', 'tick']);
  });

test('a model timeout cannot score after the fallback timer takes over', { timeout: 15_000 }, async t => {
  const root = await directory(t);
  const cancelled = Promise.withResolvers();
  const mock = await model(t, (_, res) => res.once('close', () => cancelled.resolve(res.writableEnded)));
  const match = await play(t, root, 'Buzzer quiz, 3 seconds, 1 point', mock.env);
  assert.equal(await cancelled.promise, false, 'the adapter must cancel a hanging request');
  const end = await match.observer.until(row => row.view.phase === 'finished');
  assert.equal(end.view.winner, 'p4');
  assert.equal(mock.calls.length, 1);
});

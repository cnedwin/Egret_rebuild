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
import { setTimeout as wait } from 'node:timers/promises';
import { binary, connect, request, server, startService } from './support.mjs';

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

test('a model cannot be assigned a spectator or unsupported seat', async t => {
  const mock = await model(t, (_, res) => res.destroy());
  for (const seat of ['spectator', 'p4', 'admin', '']) {
    await assert.rejects(cli(['dev', '--port', '0'], { ...mock.env, EGS_BOT_SEAT: seat }), /EGS_BOT_SEAT/);
  }
  assert.equal(mock.calls.length, 0);
});

test('serve rejects a late bot buzz after the human reclaims and replaces the same seat',
  { timeout: 15_000 }, async t => {
    const pending = Promise.withResolvers();
    const mock = await model(t, (body, res, index) => {
      if (index === 1) pending.resolve({ view: JSON.parse(body.messages[1].content), res });
      else res.destroy();
    });
    const run = await startService(t, 'buzzer', undefined, { ...mock.env, EGS_BOT_SEAT: 'p2' });
    const roomId = 'rejoin';
    async function issue(path, credential, body) {
      const response = await fetch(run.url + '/v1/' + path, {
        method: 'POST', headers: { authorization: 'Bearer ' + credential }, body: JSON.stringify(body)
      });
      assert.equal(response.status, 200);
      return response.json();
    }
    const login = async seat => (await issue('grants', run.admin, { roomId, seat })).grant;
    async function join(seat, grant) {
      const { ticket } = await issue('session', grant);
      return connect(t, { ...run, roomId, tickets: { [seat]: ticket } }, seat);
    }

    const host = await join('p1', await login('p1'));
    const grant = await login('p2');
    const first = await join('p2', grant);
    assert.ok((await host.send(request(host, 'start'))).accepted);
    const forged = request(host, 'bot', { seat: 'p2', type: 'buzz' });
    assert.equal((await host.send(forged)).error, 'FORBIDDEN');
    first.ws.close();
    await host.until(row => row.view.bots.includes('p2'));
    const { view, res } = await pending.promise;
    assert.deepEqual(view, { seat: 'p2', actions: ['buzz'], question: host.current.view.question,
      choices: host.current.view.choices });
    const returning = await join('p2', grant);
    assert.deepEqual(returning.current.view.bots, ['p3', 'p4']);
    const resumed = await join('p2', grant);
    await returning.until(frame => frame.error === 'SESSION_REPLACED');
    const seq = resumed.current.seq;
    assert.equal(res.destroyed, false, 'the model must still be thinking when control returns');
    reply(res, { type: 'buzz' });
    // Cross the one-second absence threshold again. The old socket's leave
    // must not hand this live player back to a bot or launch another request.
    await wait(1250);
    assert.equal(mock.calls.length, 1);
    assert.equal(host.current.seq, seq);
    assert.equal(resumed.current.seq, seq);
    assert.equal(resumed.current.view.holder, null);
    assert.ok((await resumed.send(request(resumed, 'buzz'))).accepted);
    assert.ok((await resumed.send(request(resumed, 'answer', { choice: answer(view) }))).accepted);
    await host.until(row => row.view.scores.p2 === 1);
    assert.equal(mock.calls.length, 1);
  });

test('a configured substitute may play only while delegated and its accepted inputs replay offline',
  { timeout: 15_000 }, async t => {
    const root = await directory(t);
    const mock = await model(t, (body, res) => {
      const view = JSON.parse(body.messages[1].content);
      reply(res, view.actions[0] === 'buzz' ? { type: 'buzz' } : { type: 'answer', choice: answer(view) });
    });
    const match = await play(t, root, 'Buzzer quiz, 10 seconds, 1 point', { ...mock.env, EGS_BOT_SEAT: 'p1' });
    match.player.ws.close();
    const end = await match.observer.until(row => row.view.phase === 'finished');
    assert.equal(end.view.winner, 'p1');
    assert.equal(mock.calls.length, 2);
    const views = mock.calls.map(call => JSON.parse(call.body.messages[1].content));
    for (const view of views) {
      assert.equal(view.seat, 'p1');
      assert.deepEqual(Object.keys(view).sort(), ['actions', 'choices', 'question', 'seat']);
    }
    const inputs = await replay(match, mock, 'p1');
    assert.deepEqual(inputs.slice(-3), [
      { seat: 'system', type: 'control', payload: { seat: 'p1', bot: true } },
      { seat: 'system', type: 'bot', payload: { seat: 'p1', type: 'buzz' } },
      { seat: 'system', type: 'bot', payload: { seat: 'p1', type: 'answer', choice: answer(views[1]) } }
    ]);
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

test('brief retries only bounded validation failures and never passes rejected content back', async t => {
  const dir = await directory(t);
  const graph = {
    title:'沙漠集市',energy:1,targetScore:6,turnLimit:16,strategy:'reserve',palette:'ember',
    scenes:[{name:'绿洲',moves:[{label:'买入',points:0,energy:1,next:0},{label:'出售',points:3,energy:-1,next:0}]}]
  };
  const { env,calls } = await model(t,(body,res,n)=>{
    assert.equal(body.messages[1].content,'Design a marketplace');
    assert.doesNotMatch(JSON.stringify(body),/rejected-private/);
    reply(res,n===1 ? {code:'rejected-private'} : n===2 ? {...graph,scenes:[]} : graph);
  });
  await assert.rejects(cli(['new',join(dir,'invalid'),'--brief','Design a marketplace','--teams','2'],env));
  assert.equal(calls.length,0);
  const made = await cli(['new',join(dir,'valid'),'--brief','Design a marketplace'],env);
  assert.equal(calls.length,3);
  assert.equal(made.game,'quest');
  assert.deepEqual(made.design,{scenes:1,strategy:'reserve',palette:'ember'});
  assert.match(await readFile(join(dir,'valid','rules','questDesign.ts'),'utf8'),/沙漠集市/);
  const regenerated = await model(t, (_, res, n) => reply(res, {
    ...graph, ...(n === 1 ? { fullRounds: false } : n === 2 ? {} : { turnLimit: 15 })
  }));
  const five = await cli(['new',join(dir,'five'),'--brief','Play with five','--players','5'],regenerated.env);
  assert.equal(regenerated.calls.length, 3);
  assert.deepEqual(five.turnBudget.perSeat, [3, 3, 3, 3, 3]);
  const bad = await model(t,(_,res)=>reply(res,{...graph,turnLimit:0}));
  await assert.rejects(cli(['new',join(dir,'bad'),'--brief','Try again'],bad.env),/Invalid quest/);
  assert.equal(bad.calls.length,3);
  assert.deepEqual((await readdir(dir)).sort(),['five','valid']);
});

nodeTest('capabilities works before project creation, does not call a provider and discloses no configuration', async t => {
  const { calls, env } = await model(t, (_, res) => res.end('unexpected'));
  const root = await directory(t);
  const status = (args = [], vars = {}) =>
    cli(['--project', join(root, 'not-created'), 'capabilities', ...args], vars);
  const empty = await status();
  assert.equal(empty.modelHttp, httpEnabled);
  assert.equal(empty.description, 'offline');
  assert.equal(empty.author.configured, false);
  assert.equal(empty.author.status, httpEnabled ? 'unconfigured' : 'featureMissing');
  for (const name of ['quest', 'firefly', 'dribble', 'buzzer']) {
    const report = await status(['--template', name], env);
    assert.equal(report.template, name);
    assert.equal(report.bot.supported, name === 'buzzer');
    assert.equal(report.author.configured, true);
    assert.equal(report.author.status, httpEnabled ? 'ready' : 'featureMissing');
    assert.equal(report.description, httpEnabled ? 'online' : 'blocked');
    assert.doesNotMatch(JSON.stringify(report), /127\.0\.0\.1|local-player|local-creator|chat\/completions/);
  }
  const broken = await status([], { ...env, EGS_AUTHOR_MODEL: 'invalid name', EGS_BOT_SEAT: 'p4' });
  assert.equal(broken.author.status, httpEnabled ? 'invalid' : 'featureMissing');
  assert.equal(broken.bot.status, httpEnabled ? 'invalid' : 'featureMissing');
  assert.equal(broken.description, 'blocked');
  await assert.rejects(status(['--probe', 'unknown'], env));
  assert.equal(calls.length, 0);
  assert.deepEqual(await readdir(root), []);
});

test('only an explicit probe sends a fixed request and a refused service never receives project text', async t => {
  const { env, calls } = await model(t, (_, res, i) => {
    if (i === 1) return reply(res, { ok: true });
    res.writeHead(503).end('private service detail');
  });
  const probe = (role, template) => cli(['capabilities', '--template', template, '--probe', role], env);
  const author = await probe('author', 'quest');
  assert.equal(author.author.status, 'available');
  assert.equal(author.bot.status, 'ready');
  assert.equal(calls[0].authorization, 'Bearer local-creator');
  await probe('bot', 'quest');
  assert.equal(calls.length, 1);
  const unavailable = await probe('bot', 'buzzer');
  assert.equal(unavailable.bot.status, 'unavailable');
  assert.equal(calls[1].authorization, 'Bearer local-player');
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[0].body.messages, calls[1].body.messages);
  const failedAuthor = await probe('author', 'quest');
  assert.equal(failedAuthor.author.status, 'unavailable');
  // A failed probe does not disable network use in a later CLI invocation.
  assert.equal(failedAuthor.description, 'online');
  const root = await directory(t);
  await assert.rejects(cli(['new', join(root, 'test'), '--description', 'dribble'], env));
  assert.equal(calls.length, 4);
  assert.equal(calls[3].body.messages.at(-1).content, 'dribble');
  assert.deepEqual(await readdir(root), []);
  assert.doesNotMatch(JSON.stringify(unavailable), /private service|local-player|local-creator|127\.0\.0\.1/);
});

nodeTest('a missing model role never writes a partial project or switches an online request to local selection', async t => {
  const root = await directory(t);
  const { calls, env } = await model(t, (_, res) => res.writeHead(503).end());
  await assert.rejects(cli(['new', join(root, 'brief'), '--brief', 'offline quest']));
  await assert.rejects(cli(['new', join(root, 'description'), '--description', 'dribble'], env));
  assert.equal(calls.length, httpEnabled ? 1 : 0);
  assert.deepEqual(await readdir(root), []);
  const game = await cli(['new', join(root, 'local'), '--description', 'dribble']);
  assert.equal(game.game, 'dribble');
  assert.equal(calls.length, httpEnabled ? 1 : 0);
});

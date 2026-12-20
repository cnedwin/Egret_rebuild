// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { deflateRawSync } from 'node:zlib';
import { once } from 'node:events';
import { appendFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import { binary, request } from './support.mjs';
import { authorize, capacity, fixture, inspect, openRoom, payload, pin, serve, verify } from './stateless-fixture.mjs';

test('standalone authorization checks the entire snapshot and official adapter before listening', t => {
  const { root, hash } = fixture(t);
  function reject(args, pattern, command = 'serve', env = {}) {
    const result = spawnSync(binary, [command, '--project', root, '--port', '0', ...args], {
      timeout: 6000, encoding: 'utf8',
      env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, TMP: root, TEMP: root, TMPDIR: root, ...env }
    });
    assert.ifError(result.error);
    assert.equal(result.status, 1, result.stderr);
    assert.equal(result.stdout, '');
    assert.match(result.stderr, pattern);
  }
  reject([pin, hash], /explicit --rule-workers/);
  for (const count of [0, 65]) reject(authorize(hash, count), /1 to 64/);
  for (const wrong of ['bad', '0'.repeat(64), hash.toUpperCase()]) reject(authorize(wrong), /complete rulesHash/);
  reject(authorize(hash), /standalone serve/, 'dev');
  reject([...authorize(hash), '--discover'], /standalone serve/);
  reject([...authorize(hash), '--peer', 'other=127.0.0.1:1'], /standalone serve/);
  reject(authorize(hash), /standalone serve/, 'serve', { EGS_DATABASE_URL: 'unused' });
  writeFileSync(join(root, 'rules/unused.ts'), 'export const change = 42;');
  assert.notEqual(inspect(root), hash);
  reject(authorize(hash), /complete rulesHash/);
  appendFileSync(join(root, 'worker.mjs'), '\n');
  reject(authorize(inspect(root)), /current official worker.mjs/);
});

test('stateless imports cannot open host APIs or leave rules/', t => {
  const { root } = fixture(t);
  for (const name of ['node:fs', '../worker.mjs']) {
    writeFileSync(join(root, 'rules/index.ts'), "import '" + name + "'; export function evaluate() { return {}; }");
    const result = spawnSync(binary, ['serve', '--project', root, '--port', '0', ...authorize(inspect(root))], {
      timeout: 6000, encoding: 'utf8', env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot,
        TMP: root, TEMP: root, TMPDIR: root }
    });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Rules threw an exception/);
  }
});

test('only explicit authorization shares custom rules and preserves the game identity', async t => {
  const { root, hash } = fixture(t);
  let buildHash;
  for (const [name, args, count] of [['default', [], 0], ['count alone', ['--rule-workers', '4'], 0],
    ['zero', ['--rule-workers', '0'], 0], ['authorized', authorize(hash, 4), 4]]) {
    await t.test(name, async child => {
      const host = await serve(child, root, args);
      const health = await (await fetch(host.url + '/healthz')).json();
      assert.equal(health.ruleWorkers, count);
      assert.equal((await capacity(host)).ruleWorkers, count);
      buildHash ??= health.buildHash;
      assert.equal(health.buildHash, buildHash);
    });
  }
});

async function play(room, round) {
  const player = room.clients[(round - 1) % 2];
  const move = { ...request(player, 'buzz', payload(room.index, round)), commandId: 'move-' + round };
  const receipt = await player.send(move);
  assert.equal(receipt.accepted, true);
  assert.deepEqual(await player.send(move), receipt);
  await Promise.all(room.clients.map(c => c.until(f => f.view.round === round)));
  verify(room, round);
}

test('one slot serves two private games and recovers after exceptions and deadlines', { timeout: 30000 }, async t => {
  const { root, hash } = fixture(t);
  await t.test('live rooms', async child => {
    // Keep the existing 30 s deadline. On a stalled runner report the last
    // checkpoint only, without dumping a credential or a player's view.
    let phase = 'start';
    const watchdog = setTimeout(() => console.error('Rule recovery stalled at ' + phase), 15000);
    t.after(() => clearTimeout(watchdog));
    const host = await serve(child, root, authorize(hash));
    phase = 'open two rooms';
    const [a, b] = await Promise.all([1, 2].map(i => openRoom(child, host, i)));
    assert.notEqual(a.clients[0].current.matchId, b.clients[0].current.matchId);
    phase = 'play and recover from exception';
    await Promise.all([play(a, 1), play(b, 1)]);
    const player = a.clients[0];
    const fault = request(player, 'buzz', { fault: true });
    const receipt = await player.send(fault);
    assert.equal(receipt.accepted, false);
    assert.equal(receipt.error, 'RULES_FAILED');
    assert.deepEqual(await player.send(fault), receipt);
    verify(a, 1);
    await Promise.all([play(a, 2), play(b, 2)]);
    phase = 'wait for busy worker';
    const closed = once(player.ws, 'close', { signal: AbortSignal.timeout(6000) });
    player.ws.send(JSON.stringify(request(player, 'buzz', { spin: true })));
    // Observe the slot once. A second request can land on the other
    // side of the two-second deadline and lose the overlap under test.
    const busy = async () => {
      const signal = AbortSignal.timeout(4000);
      for (let n = 0; n < 100; n++) {
        const report = await capacity(host, signal);
        if (report.rulesBusy === 1) return;
        await wait(10);
      }
      assert.fail('No occupied stateless slot before the rule deadline');
    };
    const live = busy().then(async () => {
      phase = 'serve waiting room';
      await play(b, 3);
      phase = 'receive timed out room close';
    });
    await Promise.all([closed, live]);
    phase = 'play after worker replacement';
    await play(b, 4);
    phase = 'verify final capacity';
    const report = await capacity(host);
    assert.equal(report.ruleFailures, 1);
    assert.equal(report.rulesBusy + report.rulesQueued, 0);
    assert.equal(report.activeRooms, 1);
    assert.ok(player.frames.every(f => f.type !== 'view' || f.view.round <= 2));
    phase = 'shut down fixture';
  });
});

test('the pooled inflater honors a smaller application budget and recovers', async t => {
  const { root, hash } = fixture(t);
  await t.test('bounded bytes', async child => {
    const host = await serve(child, root, authorize(hash));
    const room = await openRoom(child, host, 42);
    const player = room.clients[0];
    const data = deflateRawSync(Buffer.alloc(150001, 65)).toString('base64');
    const result = await player.send(request(player, 'buzz', { data, delta: 1 }));
    assert.equal(result.error, 'RULES_FAILED');
    await play(room, 1);
  });
});

test('a caught inflater limit has identical type, code and message on both execution paths', async t => {
  const { root } = fixture(t);
  writeFileSync(join(root, 'rules/unpack.ts'), `
import { inflateRawSync } from 'node:zlib';
export function unpack(data) {
  try { return inflateRawSync(Buffer.from(data, 'base64'), { maxOutputLength: 150000 }).toString(); }
  catch (error) { return JSON.stringify([error instanceof RangeError, error.name, error.code, error.message]); }
}
`);
  const hash = inspect(root);
  const data = deflateRawSync(Buffer.alloc(150001, 65)).toString('base64');
  let expected;
  for (const [name, args] of [['private', []], ['shared', authorize(hash)]]) {
    await t.test(name, async child => {
      const host = await serve(child, root, args);
      const { clients: [player] } = await openRoom(child, host, 8);
      const receipt = await player.send(request(player, 'buzz', { data, delta: 1 }));
      assert.equal(receipt.accepted, true);
      const { view } = await player.until(f => f.view.round === 1);
      assert.deepEqual(JSON.parse(view.mine).slice(0, 3), [true, 'RangeError', 'ERR_BUFFER_TOO_LARGE']);
      expected ??= view;
      assert.deepEqual(view, expected);
    });
  }
});

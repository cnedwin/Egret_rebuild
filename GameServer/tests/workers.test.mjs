// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { binary, connect, request, startService } from './support.mjs';

async function health(host) {
  const response = await fetch(host.url + '/healthz');
  assert.equal(response.status, 200);
  return response.json();
}

test('only the complete stock source set shares rule processes and scheduling does not change the build', async t => {
  const root = mkdtempSync(join(tmpdir(), 'egs-workers-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const game = join(root, 'copy');
  execFileSync(binary, ['new', game, '--template', 'buzzer'], { stdio: 'pipe' });
  const start = (...args) => startService(t, 'buzzer', undefined, {}, ['--project', game, ...args]);
  const baseline = await health(await start());
  assert.ok(baseline.ruleWorkers >= 1 && baseline.ruleWorkers <= 4);
  const isolated = await health(await start('--rule-workers', '0'));
  assert.equal(isolated.ruleWorkers, 0);
  assert.equal(isolated.buildHash, baseline.buildHash);
  assert.throws(() => execFileSync(binary, ['dev', '--rule-workers', '65', '--port', '0'],
    { timeout: 5000, stdio: 'pipe' }), { status: 1 });
  // A new module, even if not imported, invalidates the reviewed set.
  copyFileSync(join(game, 'rules', 'input.ts'), join(game, 'rules', 'custom.ts'));
  const edited = await health(await start('--rule-workers', '2'));
  assert.equal(edited.ruleWorkers, 0);
  assert.notEqual(edited.buildHash, baseline.buildHash);
});

test('one worker serves concurrent rooms with independent layouts, turns and receipts', { timeout: 20000 }, async t => {
  const host = await startService(t, 'buzzer', undefined, {}, ['--players', '16', '--rule-workers', '1']);
  assert.equal((await health(host)).ruleWorkers, 1);
  const rooms = await Promise.all([2, 3, 4, 6, 8, 10, 12, 16].map(async playerCount => {
    const roomId = 'pool-' + playerCount;
    const response = await fetch(host.url + '/v1/rooms', {
      method: 'POST', headers: { authorization: 'Bearer ' + host.admin },
      body: JSON.stringify({ roomId, room: { playerCount, minPlayers: 2 } })
    });
    assert.equal(response.status, 200);
    const room = { ...host, ...await response.json() };
    const [one, two] = await Promise.all(['p1', 'p2'].map(seat => connect(t, room, seat)));
    assert.equal(one.current.matchId, two.current.matchId);
    assert.equal(Object.keys(one.current.view.scores).length, playerCount);
    return { one, two, playerCount };
  }));
  assert.equal(new Set(rooms.map(({ one }) => one.current.matchId)).size, rooms.length);
  await Promise.all(rooms.map(async ({ one, two, playerCount }, index) => {
    if (index % 2) return;
    const command = { ...request(one, 'start'), commandId: 'same-id' };
    const receipt = await one.send(command);
    assert.equal(receipt.accepted, true);
    await two.until(frame => frame.view.phase === 'playing');
    assert.deepEqual(await one.send(command), receipt);
    assert.equal(one.current.view.bots.length, playerCount - 2);
  }));
  rooms.forEach(({ one, two }, index) => {
    assert.equal(one.current.view.phase, index % 2 ? 'waiting' : 'playing');
    assert.equal(two.current.view.phase, one.current.view.phase);
  });
});

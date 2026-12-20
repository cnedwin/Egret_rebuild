// SPDX-License-Identifier: Apache-2.0
// Explicit Windows benchmark. Run separately from the regular test suite.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import test from 'node:test';
import { request } from './support.mjs';
import { authorize, capacity, fixture, openRoom, payload, serve, verify } from './stateless-fixture.mjs';

const rooms = 64, warmup = 4, rounds = 64;
const mib = bytes => +(bytes / 1048576).toFixed(1);
function memory(pid, expected) {
  // Match only this service and its direct Node children. Exclude clients
  // and the sampling process. Working sets may double count shared pages.
  assert.ok(Number.isSafeInteger(pid) && pid > 0);
  const ps = `
    $ErrorActionPreference = 'Stop'
    $workers = @(Get-CimInstance Win32_Process -Filter "ParentProcessId = ${pid} AND Name = 'node.exe'")
    $all = Get-Process -Id (@(${pid}) + @($workers | ForEach-Object { $_.ProcessId }))
    [PSCustomObject]@{
      nodes = $workers.Count
      privateBytes = ($all | Measure-Object PrivateMemorySize64 -Sum).Sum
      workingSet = ($all | Measure-Object WorkingSet64 -Sum).Sum
    } | ConvertTo-Json -Compress`;
  const { nodes, privateBytes, workingSet } = JSON.parse(execFileSync('powershell.exe',
    ['-NoProfile', '-NonInteractive', '-Command', ps], { encoding: 'utf8', windowsHide: true, timeout: 15000 }));
  assert.equal(nodes, expected);
  assert.ok(privateBytes > 0 && workingSet > 0);
  return { nodes, privateMiB: mib(privateBytes), workingSetMiB: mib(workingSet) };
}

// Resolve on events, without the poll interval in the functional test helper.
// The sender receives its view then its receipt. Both other seats see a view.
function receive(client, count) {
  return new Promise((resolve, reject) => {
    function onClose() {
      reject(new Error('Connection closed before all views and receipts arrived'));
    }
    function onMessage() {
      if (--count) return;
      client.ws.removeEventListener('message', onMessage);
      client.ws.removeEventListener('close', onClose);
      resolve();
    }
    client.ws.addEventListener('close', onClose, { once: true });
    client.ws.addEventListener('message', onMessage);
  });
}

async function move(room, round) {
  const seat = (round - 1) % 2;
  const sender = room.clients[seat];
  const done = room.clients.map((c, i) => receive(c, i === seat ? 2 : 1));
  const commandId = 'same-' + round;
  sender.ws.send(JSON.stringify({ ...request(sender, 'buzz', room.moves[round]), commandId }));
  await Promise.all(done);
  const result = sender.frames.at(-1);
  assert.equal(result.type, 'receipt');
  assert.equal(result.commandId, commandId);
  assert.equal(result.accepted, true);
  verify(room, round);
}

async function measure(t, { root, hash }, workers) {
  const host = await serve(t, root, workers ? authorize(hash, workers) : []);
  const live = [];
  // Stage startup so OS process creation is outside both measurements.
  for (let i = 0; i < rooms; i += 4) {
    live.push(...await Promise.all(Array.from({ length: 4 }, (_, j) => openRoom(t, host, i + j))));
  }
  assert.equal(new Set(live.map(r => r.clients[0].current.matchId)).size, rooms);
  for (const room of live) {
    room.moves = Array.from({ length: warmup + rounds + 1 }, (_, r) => payload(room.index, r));
  }
  const wave = r => Promise.all(live.map(room => move(room, r)));
  for (let i = 1; i <= warmup; i++) await wave(i);
  const before = await capacity(host);
  assert.equal(before.ruleWorkers, workers);
  assert.equal(before.activeRooms, rooms);
  assert.equal(before.connections, rooms * 3);
  const warm = memory(host.child.pid, workers || rooms);
  const start = performance.now();
  for (let i = 1; i <= rounds; i++) await wave(warmup + i);
  const elapsedMs = performance.now() - start;
  const after = await capacity(host);
  const end = memory(host.child.pid, workers || rooms);
  assert.equal(after.activeRooms, rooms);
  assert.equal(after.connections, rooms * 3);
  assert.equal(after.ruleFailures + after.rulesQueued + after.rulesBusy, 0);
  assert.equal(after.ruleCalls - before.ruleCalls, rooms * rounds);
  const result = { workers, rooms, sockets: after.connections, warm, end,
    commands: rooms * rounds, elapsedMs: +elapsedMs.toFixed(1),
    commandsPerSecond: +(rooms * rounds * 1000 / elapsedMs).toFixed(1),
    failures: after.ruleFailures, buildHash: after.buildHash };
  console.log(JSON.stringify(result));
  return result;
}

test('64 live rooms, private versus four stateless workers', { timeout: 180000 }, async t => {
  assert.equal(process.platform, 'win32', 'Uses Windows process memory counters');
  const project = fixture(t);
  console.log(JSON.stringify({ node: process.version, rulesHash: project.hash, warmup, rounds }));
  const results = [];
  for (const n of [0, 4]) {
    await t.test(n ? 'shared' : 'private', { timeout: 85000 }, async child => {
      results.push(await measure(child, project, n));
    });
  }
  assert.equal(results.length, 2);
  assert.equal(results[0].buildHash, results[1].buildHash);
});

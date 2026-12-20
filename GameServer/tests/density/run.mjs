// SPDX-License-Identifier: Apache-2.0
// Saturation study A. Keep settlement, rejoin, and wall-clock pacing separate.
import assert from 'node:assert/strict';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { setTimeout as delay } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { createTable } from './client.mjs';
import { launch, prepare } from './host.mjs';
import { Measures, measureNode, requireCoverage } from './metrics.mjs';

export async function mapLimit(items, count, fn) {
  const queue = items.entries();
  const answers = [];
  let failed;
  await Promise.all(Array.from({ length: Math.min(items.length, count) }, async () => {
    while (!failed) {
      const { done, value } = queue.next();
      if (done) return;
      try { answers[value[0]] = await fn(value[1], value[0]); }
      catch (e) { failed ??= e; }
    }
  }));
  if (failed) throw failed;
  return answers;
}

export async function study({ rooms, workers, timings, faults = false, report = () => {} }) {
  const project = await prepare();
  try {
    const host = await launch(project, { workers, timings });
    const tables = [], durations = new Measures(), bytes = { sendBytes: 0, receiveBytes: 0 };
    const observe = (name, value) => {
      if (Object.hasOwn(bytes, name)) bytes[name] += value;
      else durations.add(name, value);
    };
    const loop = monitorEventLoopDelay({ resolution: 10 });
    let reader;
    try {
      const idle = await host.capacity();
      report({ hostPid: host.pid, idle });
      assert.ok(rooms <= idle.roomLimit && 4 * rooms <= idle.connectionLimit);
      if (timings) reader = await measureNode(host, observe);
      const start = performance.now();
      const names = Array.from({ length: rooms }, (_, i) => 'density-' + i);
      const live = await mapLimit(names, 8, async roomId => {
        const table = await createTable({ ...host, roomId, observe });
        tables.push(table);
        return table;
      });
      const seatedMs = performance.now() - start;
      const seated = await host.capacity();
      report({ hostPid: host.pid, seated });
      assert.equal(seated.activeRooms, rooms);
      assert.equal(seated.connections, rooms * 4);
      assert.equal(seated.ruleWorkers, workers);
      assert.equal(seated.ruleProcesses.private, workers ? 0 : rooms);
      if (workers) assert.ok(seated.ruleProcesses.shared >= 1 && seated.ruleProcesses.shared <= workers);
      loop.enable();
      const begin = performance.now();
      await mapLimit(live, rooms, async table => {
        for (let i = 0; i < 32; i++) {
          reader?.check();
          const { finished, hand } = await table.step({ duplicate: faults && (i === 3 || i === 28) });
          assert.equal(hand, (i >> 2) + 1);
          assert.equal(finished, i === 31);
          if (faults && i === 15) await table.rejoin('p2');
        }
      });
      const playMs = performance.now() - begin;
      loop.disable();
      const end = await host.capacity();
      const closing = performance.now();
      await mapLimit(live, 16, table => table.close());
      const closeMs = performance.now() - closing;
      let drained = await host.capacity();
      for (let i = 0; i < 100 && (drained.activeRooms || drained.connections || drained.ruleProcesses.private); i++) {
        await delay(10);
        drained = await host.capacity();
      }
      const operations = await reader?.finish();
      reader = null;
      const metrics = durations.report();
      const decisions = rooms * 32;
      requireCoverage(metrics, decisions, timings);
      assert.equal(metrics.rejoin?.n ?? 0, faults ? rooms : 0);
      if (timings) {
        assert.equal(operations.matched, decisions);
        assert.equal(operations.pending, 0);
        assert.equal(operations.outcomes.replayed ?? 0, faults ? rooms * 4 : 0);
        assert.equal(operations.outcomes.deliveryFailed ?? 0, 0);
        assert.equal(operations.outcomes.unanswered ?? 0, 0);
        assert.equal(operations.outcomes.refused ?? 0, 0);
        assert.equal(operations.wire.failures, 0);
      }
      for (const key of ['activeRooms', 'connections', 'ruleFailures', 'rulesQueued', 'rulesBusy', 'rejected'])
        assert.equal(drained[key], 0, key);
      assert.equal(drained.ruleProcesses.private, 0);
      return {
        mode: 'A', node: process.version, arch: process.arch, os: process.platform, rulesHash: project.rulesHash,
        rooms, workers, timings, faults, seed: 42, seats: rooms * 4, hands: rooms * 8, decisions,
        idle, seated, end, drained, seatedMs, playMs, closeMs,
        decisionsPerSecond: Math.round(decisions * 1000 / playMs), clientLoopP95ms: loop.percentile(95) / 1e6,
        bytes, metrics, operations
      };
    } finally {
      loop.disable();
      for (const table of tables) table.dispose();
      await reader?.finish().catch(() => {});
      await host.stop();
    }
  } finally { await project.cleanup(); }
}

if (import.meta.main) {
  const { values } = parseArgs({ options: {
    rooms: { type: 'string', default: '4' }, workers: { type: 'string', default: '0' },
    faults: { type: 'boolean' },
    'no-timings': { type: 'boolean' }
  } });
  const rooms = Number(values.rooms), workers = Number(values.workers);
  assert.ok(Number.isSafeInteger(rooms) && rooms >= 1 && rooms <= 64);
  assert.ok(Number.isSafeInteger(workers) && workers >= 0 && workers <= 64);
  console.log(JSON.stringify(await study({ rooms, workers, faults: values.faults ?? false, timings: !values['no-timings'],
    report: record => console.error(JSON.stringify(record)) })));
}

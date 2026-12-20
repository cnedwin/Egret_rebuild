// SPDX-License-Identifier: Apache-2.0
// Fixed offered load. No part of the arrival clock depends on room progress.
import assert from 'node:assert/strict';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { setTimeout as sleep } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { createTable } from './client.mjs';
import { launch, prepare } from './host.mjs';
import { Measures, measureNode, requireCoverage } from './metrics.mjs';
import { mapLimit } from './run.mjs';

const windowMs = 300_000;
const intervalMs = 3000;
const perMatch = 32;

async function waitUntil(at) {
  while (at > performance.now()) await sleep(Math.ceil(at - performance.now()));
}

export async function steady({ rooms, workers = 8, minutes = 30, report = () => {} }) {
  assert.ok(Number.isSafeInteger(rooms) && rooms > 0 && rooms <= 256);
  assert.ok(Number.isSafeInteger(minutes) && minutes >= 1 && minutes <= 1440);
  const scheduled = minutes * 60_000 / intervalMs;
  const rounds = Math.ceil(scheduled / perMatch) * perMatch;
  const target = scheduled * rooms;
  const project = await prepare();
  let host, observer, health, fault, clock;
  const loop = monitorEventLoopDelay({ resolution: 10 });
  const measured = new Measures(), tail = new Measures(), combined = new Measures();
  const slots = Array.from({ length: rooms }, (_, i) => ({
    roomId: 'turn-' + i, next: Promise.resolve(), pending: 0
  }));
  const histograms = Array.from({ length: Math.ceil(minutes / 5) }, () => new Measures());
  let started = 0, finished = 0, pending = 0, maxPending = 0, backlog = 0, rotations = 0;
  let changing = 0, maxChanging = 0, beganRotation = 0, rotationMs = 0;
  let minActive = rooms, minConnected = rooms * 4;
  let lastSent = 0, sendBytes = 0, receiveBytes = 0;
  function observe(name, value, atUs) {
    if (name === 'sendBytes') { sendBytes += value; return; }
    if (name === 'receiveBytes') { receiveBytes += value; return; }
    combined.add(name, value);
    if (clock == null) return;
    const offset = name === 'server' ? (atUs - clock.nodeUs) / 1000 : performance.now() - clock.start;
    const index = Math.floor(offset / windowMs);
    if (offset < 0 || offset >= minutes * 60_000) {
      tail.add(name, value);
      return;
    }
    measured.add(name, value);
    if (name === 'server') histograms[index].add(name, value);
  }
  function check() {
    if (fault) throw fault;
    observer.check();
  }
  function progress(event, details) {
    report({ event, hostPid: host.pid, driverPid: process.pid, tMs: clock ? Math.round(performance.now() - clock.start) : 0,
      started, finished, pending, maxPending, backlog, rotations, sendBytes, receiveBytes, ...details });
  }
  async function open(slot, previousGeneration) {
    slot.table = await createTable({ ...host, roomId: slot.roomId, previousGeneration, observe });
  }
  async function act(slot, turn, due) {
    check();
    const drift = performance.now() - due;
    observe('lag', Math.max(0, drift));
    if (drift >= intervalMs) throw new Error('Driver fell a whole turn behind');
    started++;
    lastSent = performance.now();
    const { finished: terminal, hand } = await slot.table.step();
    finished++;
    assert.equal(hand, Math.floor(turn % perMatch / 4) + 1);
    assert.equal(terminal, (turn + 1) % perMatch === 0);
    if (!terminal || turn + 1 === rounds) return;
    const old = slot.table.generation;
    const mark = performance.now();
    beganRotation++;
    maxChanging = Math.max(maxChanging, ++changing);
    await slot.table.close();
    const released = performance.now();
    observe('close', released - mark);
    await open(slot, old);
    changing--;
    rotations++;
    rotationMs += performance.now() - mark;
    observe('reuse', performance.now() - mark);
  }
  function offer(slot, turn, due) {
    if (slot.pending++) backlog++;
    maxPending = Math.max(maxPending, ++pending);
    slot.next = slot.next.then(() => act(slot, turn, due))
      .catch(e => { fault ??= e; })
      .finally(() => { pending--; slot.pending--; });
  }
  try {
    host = await launch(project, { workers, extra: ['--turn-tables', String(rooms)] });
    const empty = await host.capacity();
    progress('idle', { node: process.version, seed: 42, rulesHash: project.rulesHash, rooms, workers,
      minutes, intervalMs, target, rounds, capacity: empty });
    assert.equal(empty.roomLimit, rooms);
    assert.equal(empty.ruleWorkers, workers);
    assert.equal(empty.turnTables.seatsPerTable, 4);
    observer = await measureNode(host, observe);
    const seating = performance.now();
    await mapLimit(slots, 8, slot => open(slot));
    const seated = await host.capacity();
    progress('seated', { capacity: seated, seatingMs: performance.now() - seating });
    assert.equal(seated.activeRooms, rooms);
    assert.equal(seated.connections, rooms * 4);
    assert.equal(seated.ruleProcesses.private, 0);
    assert.ok(seated.ruleProcesses.shared >= 1 && seated.ruleProcesses.shared <= workers);

    // Only map the origin of the load period, never subtract unlike clocks
    // to calculate a latency. Report the bound on this window alignment.
    const before = performance.now();
    const anchor = await host.now();
    const after = performance.now();
    clock = { start: (before + after) / 2 + 500, nodeUs: anchor + 500_000, rttMs: after - before };
    loop.enable();
    let sampling = false;
    health = setInterval(async () => {
      if (sampling) return;
      sampling = true;
      try {
        const closedBefore = rotations;
        const capacity = await host.capacity();
        // Count every transition intersecting the sample, including a table
        // that finished re-seating while the capacity response was in flight.
        const overlap = beganRotation - closedBefore;
        minActive = Math.min(minActive, capacity.activeRooms);
        minConnected = Math.min(minConnected, capacity.connections);
        progress('sample', { capacity, overlap, loopP95ms: loop.percentile(95) / 1e6 });
        assert.ok(capacity.activeRooms >= rooms - overlap, 'Missing active table');
        assert.ok(capacity.connections >= (rooms - overlap) * 4, 'Missing player connection');
        assert.equal(capacity.ruleFailures, 0);
        assert.equal(capacity.rejected, 0);
      } catch (e) { fault ??= e; }
      finally { sampling = false; }
    }, 15_000);
    for (let i = 0; i < rounds * rooms; i++) {
      // Leave the end of each period clear of boundary jitter. Each seat
      // group still gets exactly one offer per 3000 ms, including rotation.
      const due = clock.start + Math.floor(i / rooms) * intervalMs + (i % rooms) * (intervalMs - 150) / rooms;
      await waitUntil(due);
      check();
      offer(slots[i % rooms], Math.floor(i / rooms), due);
    }
    await Promise.all(slots.map(slot => slot.next));
    check();
    await waitUntil(clock.start + rounds * intervalMs);
    clearInterval(health);
    while (sampling) await sleep(1);
    check();
    loop.disable();
    const live = await host.capacity();
    progress('complete', { capacity: live });
    assert.equal(live.connections, rooms * 4);
    assert.equal(live.activeRooms, rooms);
    assert.equal(live.turnTables.reservedMiB, 4 * rooms);
    const end = performance.now();
    await mapLimit(slots, 16, slot => slot.table.close());
    let drained = await host.capacity();
    for (let i = 0; i < 150 && (drained.activeRooms || drained.connections); i++) {
      await sleep(10);
      drained = await host.capacity();
    }
    const closeMs = performance.now() - end;
    const ops = await observer.finish();
    observer = null;
    const all = combined.report();
    requireCoverage(all, rounds * rooms);
    assert.equal(ops.pending, 0);
    assert.equal(ops.matched, rounds * rooms);
    assert.equal(ops.wire.failures, 0);
    for (const name of ['deliveryFailed', 'unanswered', 'refused', 'replayed'])
      assert.equal(ops.outcomes[name] ?? 0, 0, name);
    assert.equal(rotations, rooms * (rounds / perMatch - 1));
    for (const name of ['activeRooms', 'connections', 'rejected', 'rulesQueued', 'rulesBusy', 'ruleFailures'])
      assert.equal(drained[name], 0, name);
    assert.equal(drained.turnTables.reservedMiB, 0);
    const windows = histograms.map(bucket => bucket.report().server);
    const metrics = measured.report();
    const failed = [];
    if (metrics.lag.n !== target || metrics.server.n !== target || metrics.ack.n !== target ||
        metrics.all.n !== target || metrics.refereeAck.n !== target) failed.push('offeredLoad');
    if (windows.some((w, i) => w?.n !== rooms * (Math.min(5, minutes - 5 * i) * 60_000 / intervalMs)))
      failed.push('windowSampleCount');
    if (!windows.every(window => window && window.p95 < 50)) failed.push('window');
    if (metrics.server.p95 >= 50 || all.server.p95 >= 50) failed.push('server');
    if (all.reuse && all.reuse.max >= 2000) failed.push('reuse');
    if (backlog !== 0 || finished !== rooms * rounds || started !== finished) failed.push('backlog');
    const targetRate = rooms * 1000 / intervalMs;
    const measuredRate = metrics.lag.n / (minutes * 60);
    const result = { mode: 'B', rooms, minutes, workers, target, targetRate, measuredRate,
      minActive, minConnected, maxChanging, rotationMs, maxRotationMs: all.reuse?.max ?? 0,
      actualDecisions: metrics.server.n, hands: finished / 4, lastSendMs: lastSent - clock.start,
      anchorRttMs: clock.rttMs, clientLoopP95ms: loop.percentile(95) / 1e6,
      clockWindows: windows, closeMs, capacity: drained, metrics, tail: tail.report(), all, ops, failed };
    progress('drained', result);
    assert.deepEqual(failed, [], 'Keep the last stable tier');
    return result;
  } catch (error) {
    if (host) progress('failed', { code: error.code ?? error.name, measured: measured.report() });
    throw error;
  } finally {
    clearInterval(health);
    loop.disable();
    await Promise.allSettled(slots.map(slot => slot.next));
    for (const slot of slots) slot.table?.dispose();
    await observer?.finish().catch(() => {});
    try { await host?.stop(); } finally { await project.cleanup(); }
  }
}

if (import.meta.main) {
  const { values } = parseArgs({ options: {
    rooms: { type: 'string', default: '4' }, minutes: { type: 'string', default: '1' },
    workers: { type: 'string', default: '8' }
  } });
  await steady({ rooms: Number(values.rooms), minutes: Number(values.minutes), workers: Number(values.workers),
    report: record => console.log(JSON.stringify(record)) });
}

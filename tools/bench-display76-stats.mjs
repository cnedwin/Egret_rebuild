// SPDX-License-Identifier: Apache-2.0
// Nearest-rank tails from individual observations. Compare paired runs before aggregating.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const i = sorted.length >> 1;
  return sorted.length % 2 ? sorted[i] : (sorted[i - 1] + sorted[i]) / 2;
}
function measure(values, rank) {
  assert.ok(values.length && values.every(x => Number.isFinite(x) && x >= 0));
  if (rank === 50) return median(values);
  return [...values].sort((a, b) => a - b)[Math.ceil((values.length * rank) / 100) - 1];
}
const limits = { 50: [0.03, 0.05], 95: [0.05, 0.1], 99: [0.08, 0.2] };
function margin(key, rank, baseline, mode) {
  if (key === 'heapBytes20000') return Math.max(baseline * 0.02, 128 * 1024);
  if (key.startsWith('hit')) return Math.max(baseline * 0.1, 0.1);
  if (mode === 'bc' && key === 'orderQuery2000') return 0.5;
  if (mode === 'bc' && key.endsWith('mount1000')) return 1;
  const [factor, floor] = limits[rank];
  return Math.max(floor, baseline * factor);
}
function policy(key, rank, mode) {
  if (key === 'heapBytes20000') return rank === 50 ? 'delta' : 'report';
  if (key.startsWith('hit')) return rank === 95 ? 'delta' : 'report';
  if (key.startsWith('orderQuery') || key.startsWith('writeAndQuery'))
    return mode === 'bc' && key === 'orderQuery2000' && rank === 95 ? 'absolute' : 'report';
  if (mode === 'bc' && key.endsWith('mount1000')) return rank === 95 ? 'delta' : 'report';
  return rank === 99 && key !== 'moveAndCapture256' ? 'report' : 'delta';
}

export function compare(manifest, data, calibration) {
  const { mode, suite, pairs } = manifest;
  assert.equal(pairs, mode === 'aa' ? 5 : 7);
  assert.equal(data.length, pairs);
  const keys = Object.keys(data[0][0].traces);
  assert.ok(keys.length);
  for (const pair of data) {
    assert.equal(pair.length, 2);
    for (const [side, arm] of pair.entries()) {
      assert.equal(arm.suite, suite);
      assert.equal(arm.arm, mode[side]);
      assert.deepEqual(Object.keys(arm.traces), keys);
      for (const key of keys) {
        const expected = key.startsWith('hit') ? 10000 : key === 'heapBytes20000' ? 1 : 1800;
        assert.equal(arm.traces[key].length, expected, key);
      }
    }
    for (const [key, val] of Object.entries(pair[0].observations))
      assert.deepEqual(pair[1].observations[key], val, key);
  }
  if (calibration) {
    const reference = calibration.manifest;
    assert.equal(reference.mode, 'aa');
    for (const k of ['node', 'platform', 'cpu', 'worker'])
      assert.equal(manifest[k], reference[k], 'A/A mismatch: ' + k);
    if (mode === 'ab') assert.equal(manifest.build.a, reference.build.a);
  }
  const metrics = [];
  for (const key of keys) {
    for (const rank of key === 'heapBytes20000' ? [50] : [50, 95, 99]) {
      const gate = policy(key, rank, mode);
      const name = key + '.p' + rank;
      const rows = data.map(pair => {
        const [a, b] = pair.map(arm => measure(arm.traces[key], rank));
        const tolerance = margin(key, rank, a, mode);
        const observed = mode === 'aa' ? Math.abs(b - a) : gate === 'absolute' ? b : b - a;
        const allowed = mode === 'aa' ? tolerance / 2 : tolerance;
        return { a, b, observed, allowed };
      });
      const successes = rows.filter(r => r.observed <= r.allowed).length;
      const excess = median(rows.map(r => r.observed - r.allowed));
      const quiet = calibration?.metrics?.find(m => m.key === name)?.status === 'pass';
      let status = 'report';
      if (gate !== 'report') {
        if (mode === 'aa') status = excess <= 0 ? 'pass' : 'noisy';
        else if (gate === 'delta' && !quiet) status = 'uncalibrated';
        else status = excess <= 0 && successes >= 5 ? 'pass' : 'fail';
      }
      metrics.push({
        key: name,
        gate,
        status,
        successes,
        unit: key.startsWith('heap') ? 'bytes' : 'ms',
        left: median(rows.map(r => r.a)),
        right: median(rows.map(r => r.b)),
        medianPairedChange: median(rows.map(r => r.b - r.a)),
        medianAbsoluteDifference: median(rows.map(r => Math.abs(r.b - r.a))),
        rows
      });
    }
  }
  assert.ok(metrics.some(m => m.gate !== 'report'));
  const verdict = metrics.some(m => m.status === 'fail')
    ? 'fail'
    : metrics.every(m => m.status === 'pass' || m.status === 'report')
      ? 'pass'
      : 'incomplete';
  return { manifest, verdict, metrics };
}

// Desktop atlas only. Each entry identifies the first canvas (left=0, right=1)
// in a drained block. Both the CPU pass and the GPU replay start at block zero.
const blockSize = 60;
export function atlasSchedule(frames) {
  const odd = Array.from({ length: Math.ceil(frames / blockSize) }, (_, i) => i % 2);
  return { blockSize, odd, even: odd.map(side => 1 - side) };
}

export function checkAtlasProtocol(manifest, reference) {
  // Historical runs and the offline mobile collector lack both fields. Never
  // combine either with the desktop crossover protocol, even on the same build.
  if (manifest.driver !== undefined || manifest.schedule !== undefined) {
    assert.match(manifest.driver, /^[0-9a-f]{64}$/, 'Invalid atlas driver');
    assert.deepEqual(manifest.schedule, atlasSchedule(manifest.frames), 'Invalid atlas schedule');
  }
  if (reference) {
    assert.equal(reference.driver, manifest.driver, 'A/A mismatch: driver');
    assert.deepEqual(reference.schedule, manifest.schedule, 'A/A mismatch: schedule');
  }
}

function checkBackends(backends) {
  assert.ok(
    Array.isArray(backends) &&
      backends.length > 0 &&
      new Set(backends).size === backends.length &&
      backends.every(b => b === 'webgl2' || b === 'webgpu'),
    'Expected distinct, supported browser backends'
  );
}

const intervalAllowance = () => 0.5;
const atlasGates = [
  'cpu.p50',
  'cpu.p95',
  'cpu.p99',
  'gpu.p50',
  'gpu.p95',
  'gpu.p99',
  'intervalOver60HzPct',
  'intervalOver120HzPct'
];

function checkAtlasReference(manifest) {
  checkBackends(manifest.backends);
  assert.ok(!manifest.probe && manifest.frames === 1800 && manifest.warmup === 300);
  assert.equal(manifest.scene ?? 'atlas', 'atlas');
  assert.equal(manifest.mode, 'aa');
  assert.equal(manifest.pairs, 5);
  for (const identity of [manifest.worker, manifest.build?.a?.sha256])
    assert.match(identity, /^[0-9a-f]{64}$/, 'Invalid atlas calibration identity');
}

// A summary is an input, not proof of a pass. Reconstruct each allowed margin
// and absolute change from the two arms, using the original protocol's units.
function completeAtlasRecord(record, manifest) {
  const { device, issues, metrics } = record;
  if (!device || !Array.isArray(issues) || !Array.isArray(metrics)) return false;
  if (record.backend === 'webgl2' ? typeof device.renderer !== 'string' : typeof device.vendor !== 'string')
    return false;
  return atlasGates.every(key => {
    const matches = metrics.filter(m => m.key === key);
    if (matches.length !== 1) return false;
    const { rows, status, successes } = matches[0];
    if (!Array.isArray(rows) || rows.length !== manifest.pairs) return false;
    const intervals = key.startsWith('intervalOver');
    const excess = [];
    for (const { a, b, observed, allowed } of rows) {
      if (!Number.isFinite(a) || a < 0 || !Number.isFinite(b) || b < 0) return false;
      const tolerance = intervals ? intervalAllowance() : margin('total', Number(key.slice(-2)), a, 'aa');
      let delta = b - a;
      if (intervals) {
        const count = pct => Math.round((pct * manifest.frames) / 100);
        const pct = frames => (frames * 100) / manifest.frames;
        if (a > 100 || b > 100 || pct(count(a)) !== a || pct(count(b)) !== b) return false;
        // Crossover subtracts counts before conversion. Earlier reports subtract percentages.
        if (manifest.schedule) delta = pct(count(b) - count(a));
      }
      if (allowed !== tolerance / 2 || observed !== Math.abs(delta)) return false;
      excess.push(observed - allowed);
    }
    return (
      successes === excess.filter(value => value <= 0).length && status === (median(excess) <= 0 ? 'pass' : 'noisy')
    );
  });
}

// Validate the selected backends before opening a browser. A failed A/A is
// evidence about repeatability and cannot support a version comparison.
export function requireAtlasCalibration(protocol, reference, backends) {
  checkBackends(backends);
  checkAtlasReference(reference.manifest);
  checkAtlasProtocol(protocol, reference.manifest);
  for (const backend of backends) {
    const matches = reference.records.filter(r => r.backend === backend);
    const [result] = matches;
    assert.ok(
      reference.manifest.backends.includes(backend) &&
        matches.length === 1 &&
        !result.issues.length &&
        completeAtlasRecord(result, reference.manifest) &&
        result.metrics.every(m => (atlasGates.includes(m.key) ? m.status === 'pass' : m.status === 'report')),
      'Missing or unstable atlas calibration for ' + backend
    );
  }
}

function intervalBreakdown(data, schedule) {
  return data.map((arms, index) => {
    const pair = index + 1;
    const order = schedule?.[pair % 2 ? 'odd' : 'even'];
    const [left, right] = arms.map(({ samples }, side) => {
      const counts = {
        intervals: samples.length,
        over: 0,
        overNextWait: 0,
        overNoNextWait: 0,
        overBlockEnd: 0,
        near8330us: 0,
        near8330usNextWait: 0,
        near8335us: 0,
        near8335usNextWait: 0,
        firstIntervals: 0,
        firstOver: 0
      };
      for (const [i, { interval }] of samples.entries()) {
        // The last stamp in each block is a separate tick before the drain.
        // Other intervals include the following sample's wait, never their own.
        const end = (i + 1) % blockSize === 0;
        const nextWait = !end && samples[i + 1].skipped > 0;
        const first = (order?.[Math.floor(i / blockSize)] ?? index % 2) === side;
        if (first) counts.firstIntervals++;
        // Nearest-microsecond bins are descriptive and overlap the wait counts.
        // Only the original, unrounded milliseconds determine overruns.
        const us = Math.round(interval * 1000);
        if (us === 8330) {
          counts.near8330us++;
          if (nextWait) counts.near8330usNextWait++;
        }
        if (us === 8335) {
          counts.near8335us++;
          if (nextWait) counts.near8335usNextWait++;
        }
        if (interval > 1000 / 120) {
          counts.over++;
          if (first) counts.firstOver++;
          if (end) counts.overBlockEnd++;
          else if (nextWait) counts.overNextWait++;
          else counts.overNoNextWait++;
        }
      }
      return counts;
    });
    const first = left.firstOver + right.firstOver;
    return {
      pair,
      left,
      right,
      rightMinusLeft: Object.fromEntries(Object.keys(left).map(key => [key, right[key] - left[key]])),
      firstMinusSecondOver: first - (left.over + right.over - first)
    };
  });
}

/** GPU samples are from a second replay. Their percentiles are not added to script or submit times. */
export function compareBrowser(directory, calibration) {
  const read = (dir, name) => JSON.parse(readFileSync(path.join(dir, name + '.json'), 'utf8'));
  const manifest = read(directory, 'manifest');
  const reference = calibration && read(calibration, 'summary');
  const { mode, pairs, frames, backends, scene = 'atlas' } = manifest;
  checkBackends(backends);
  assert.ok(['atlas', 'shop', 'dynamic', 'target'].includes(scene));
  assert.ok(mode === 'aa' || mode === (scene === 'atlas' ? 'ab' : 'bc'));
  const target = scene === 'target';
  const shop = scene === 'shop';
  const atlas = scene === 'atlas';
  assert.ok(!manifest.probe && manifest.warmup === 300 && frames === 1800);
  if (atlas) checkAtlasProtocol(manifest, reference?.manifest);
  assert.equal(pairs, mode === 'aa' ? 5 : 7);
  if (reference) {
    const ref = reference.manifest;
    if (atlas) checkAtlasReference(ref);
    assert.equal(ref.mode, 'aa');
    assert.equal(ref.build.a.sha256, manifest.build[mode[0]].sha256);
    for (const key of ['worker', 'channel', 'browser', 'headless', 'bundler', 'scene', 'playwright', 'isolatedPairs'])
      assert.equal(ref[key], manifest[key], 'A/A mismatch: ' + key);
  }
  const records = [];
  for (const backend of backends) {
    const data = Array.from({ length: pairs }, (_, i) =>
      ['left', 'right'].map((side, index) => {
        const arm = read(directory, backend + '-' + (i + 1) + '-' + side);
        assert.equal(arm.arm, mode[index]);
        assert.equal(arm.backend, backend);
        assert.equal(arm.samples.length, target ? 300 : frames);
        const clocks = target
          ? ['issuedMs', 'elapsedMs']
          : ['total', 'step', 'interval', 'skipped', ...(atlas ? ['capture', 'submit'] : ['render'])];
        for (const sample of arm.samples)
          for (const key of clocks) assert.ok(Number.isFinite(sample[key]) && sample[key] >= 0);
        return arm;
      })
    );
    const first = data[0][0];
    const matched = reference?.records.filter(r => r.backend === backend);
    const calibrated = matched?.length === 1 && reference.manifest.backends.includes(backend) ? matched[0] : undefined;
    const complete = !atlas || (calibrated && completeAtlasRecord(calibrated, reference.manifest));
    if (calibrated) assert.deepEqual(calibrated.device, first.device);
    const issues = new Set();
    if (first.device.fallback || /swiftshader|llvmpipe|software/i.test(first.device.renderer)) issues.add('software');
    for (const [left, right] of data) {
      for (const row of [left, right]) {
        assert.deepEqual(row.device, first.device);
        if (row.errors.length || row.failure || row.diagnostics.length) issues.add('diagnostics');
        if (!row.visible || !row.crossOriginIsolated) issues.add('visibility or low resolution timer');
        if (!target && row.samples.some(sample => !sample.accepted)) issues.add('refused frame');
        if (row.counterFrames !== (atlas ? 16 : 300) || row.counters.draws < row.counterFrames || !row.counters.passes)
          issues.add('missing draws');
        if (target) {
          if (row.width !== 1024 || row.height !== 1024) issues.add('wrong target size');
          if (
            row.arm === 'c' &&
            (row.state !== 'ready' ||
              row.revision !== row.startRevision + 300 + frames ||
              row.samples.some((s, i) => s.revision !== row.startRevision + i + 1) ||
              row.composeMs.length !== 300)
          )
            issues.add('missing target samples');
        } else if (!atlas) {
          if (row.warmed.elements < 200 || (row.counters.draws < 20 * row.counterFrames && row.arm !== 'c'))
            issues.add('direct panel too small');
          if (
            row.arm === 'c' &&
            shop &&
            (row.initial.state !== 'ready' ||
              row.initial.rebuilds !== 1 ||
              row.final.rebuilds !== 1 ||
              row.warmed.hits - row.initial.hits !== 300 ||
              row.final.hits - row.warmed.hits !== frames * (row.timer ? 2 : 1))
          )
            issues.add('cache misses');
          if (row.arm === 'c' && !shop) {
            const steady = row.firstCache.steady;
            if (
              steady.length !== 600 ||
              steady.slice(3).some(p => p.rebuilds !== steady[2].rebuilds) ||
              row.final.rebuilds !== steady[2].rebuilds ||
              row.final.state !== 'direct'
            )
              issues.add('cache still rebuilding');
          }
        }
        if (
          row.counters.readbacks ||
          row.counters.readbackPeak ||
          row.counters.pageUpload ||
          row.counters.textureWrites
        )
          issues.add('readback or repeated texture upload');
      }
      for (const key of ['draws', 'passes', 'uploadBytes', 'readyBytes'])
        if (right.counters[key] > left.counters[key]) issues.add('more ' + key);
    }
    const timed = data
      .flat()
      .every(
        arm =>
          arm.timer &&
          arm.gpuMs.length === frames &&
          arm.gpuMs.some(v => v > 0) &&
          arm.gpuMs.every(v => Number.isFinite(v) && v >= 0)
      );
    if (!timed) issues.add('unmeasured GPU');
    const metrics = [];
    function add(key, evaluate, marginFor, requiredDelta, toUnit = value => value) {
      const changes = [];
      const rows = data.map(([left, right]) => {
        const x = evaluate(left),
          y = evaluate(right),
          a = toUnit(x),
          b = toUnit(y),
          delta = toUnit(y - x);
        changes.push(delta);
        const allowed =
          mode !== 'aa' && requiredDelta ? requiredDelta(a) : marginFor ? marginFor(a) / (mode === 'aa' ? 2 : 1) : null;
        return { a, b, allowed, observed: mode === 'aa' ? Math.abs(delta) : delta };
      });
      const successes = rows.filter(r => r.allowed !== null && r.observed <= r.allowed).length;
      const excess = marginFor ? median(rows.map(r => r.observed - r.allowed)) : null;
      const quiet = complete && calibrated?.metrics.find(m => m.key === key)?.status === 'pass';
      let status = 'report';
      if (marginFor) {
        if (mode === 'aa') status = excess <= 0 ? 'pass' : 'noisy';
        else if (!quiet || calibrated.issues.length) status = 'uncalibrated';
        else status = excess <= 0 && successes >= 5 ? 'pass' : 'fail';
      }
      metrics.push({
        key,
        status,
        successes,
        left: median(rows.map(r => r.a)),
        right: median(rows.map(r => r.b)),
        medianPairedChange: median(changes),
        medianAbsoluteDifference: median(changes.map(Math.abs)),
        rows
      });
    }
    for (const rank of [50, 95, 99]) {
      const bound = x => margin('total', rank, x, mode);
      if (target) {
        if (timed)
          add('gpu.p' + rank, arm => measure(arm.gpuMs, rank), rank === 95 ? a => Math.max(0.15 * a, 0.3) : undefined);
        for (const key of ['issuedMs', 'elapsedMs'])
          add(key + '.p' + rank, arm =>
            measure(
              arm.samples.map(s => s[key]),
              rank
            )
          );
        continue;
      }
      add(
        'cpu.p' + rank,
        arm =>
          measure(
            arm.samples.map(s => s.total),
            rank
          ),
        atlas || (!shop && rank === 95) ? bound : undefined
      );
      if (timed) add('gpu.p' + rank, arm => measure(arm.gpuMs, rank), atlas || rank === 95 ? bound : undefined);
      for (const key of ['step', 'skipped', 'interval', ...(atlas ? ['capture', 'submit'] : ['render'])])
        add(key + '.p' + rank, arm =>
          measure(
            arm.samples.map(s => s[key]),
            rank
          )
        );
    }
    if (shop) {
      add(
        'drawsPerFrame',
        arm => arm.counters.draws / arm.counterFrames,
        () => 0,
        a => -0.8 * a
      );
      add(
        'captureAndPrepare.p50',
        arm =>
          measure(
            arm.samples.map(s => s.render),
            50
          ),
        a => 0.2 * a,
        a => -0.2 * a
      );
      // First cost plus sixty warmed draws must consume no more CPU than direct display on the same clock.
      const first = arm => arm.firstCache.attach + arm.firstCache.draws.reduce((sum, d) => sum + d.cpuMs, 0);
      const warm = arm =>
        measure(
          arm.firstCache.steady.map(s => s.cpuMs),
          50
        );
      add('first.cpu', first);
      add('steady.cpu.p50', warm);
      add(
        'firstAnd60.cpu',
        arm => first(arm) + 60 * warm(arm),
        a => a,
        () => 0
      );
      add('first.wall', arm => arm.firstCache.elapsed);
      add('steady.wall.p50', arm =>
        measure(
          arm.firstCache.steady.map(s => s.wallMs),
          50
        )
      );
    }
    // Budget overruns at this monitor's actual cadence; no claim that its physical rate was changed.
    if (!target)
      for (const rate of [60, 120]) {
        const over = arm => arm.samples.filter(s => s.interval > 1000 / rate).length;
        const pct = count => (count * 100) / frames;
        const key = 'intervalOver' + rate + 'HzPct';
        // Desktop crossover runs subtract integer counts before conversion. No
        // epsilon or rounding of the frame interval. Preserve historical reports.
        if (atlas && manifest.schedule) add(key, over, intervalAllowance, undefined, pct);
        else add(key, arm => pct(over(arm)), atlas ? intervalAllowance : undefined);
        add('cpuOver' + rate + 'HzPct', arm => (arm.samples.filter(s => s.total > 1000 / rate).length * 100) / frames);
      }
    const composition =
      target && mode === 'bc' && data.every(pair => pair[1].composeMs.length === 300)
        ? data.map(pair => [50, 95, 99].map(q => measure(pair[1].composeMs, q)))
        : undefined;
    records.push({
      backend,
      device: first.device,
      counters: first.counters,
      issues: [...issues],
      metrics,
      ...(atlas && manifest.channel !== 'offline-html'
        ? { interval120Hz: intervalBreakdown(data, manifest.schedule) }
        : {}),
      composition
    });
  }
  let verdict = 'pass';
  if (records.some(r => r.issues.length || r.metrics.some(m => ['uncalibrated', 'noisy'].includes(m.status))))
    verdict = 'incomplete';
  if (records.some(r => r.metrics.some(m => m.status === 'fail'))) verdict = 'fail';
  return { manifest, verdict, records };
}

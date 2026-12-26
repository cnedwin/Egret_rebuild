// SPDX-License-Identifier: Apache-2.0
// Synthetic traces exercise the desktop protocol and the existing gates without a browser.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { atlasSchedule, compareBrowser, requireAtlasCalibration } from '../../tools/bench-display76-stats.mjs';

const frames = 1800;
const protocol = { driver: 'a'.repeat(64), schedule: atlasSchedule(frames) };
const frame = { total: 1, step: 0.1, interval: 4.165, skipped: 0, capture: 0.4, submit: 0.5, accepted: true };
const save = (dir, key, value) => writeFileSync(path.join(dir, key + '.json'), JSON.stringify(value));

function fixture(t, mode, rightSamples = Array(frames).fill(frame), leftSamples = Array(frames).fill(frame)) {
  const dir = mkdtempSync(path.join(tmpdir(), 'egret-atlas-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const manifest = {
    mode,
    scene: 'atlas',
    channel: 'msedge',
    isolatedPairs: true,
    headless: true,
    worker: 'worker',
    pairs: mode === 'aa' ? 5 : 7,
    frames,
    warmup: 300,
    backends: ['webgl2'],
    build: { a: { sha256: 'same-build' } },
    ...protocol
  };
  save(dir, 'manifest', manifest);
  for (let pair = 1; pair <= manifest.pairs; pair++) {
    for (const [index, side] of ['left', 'right'].entries()) {
      save(dir, 'webgl2-' + pair + '-' + side, {
        arm: mode[index],
        backend: 'webgl2',
        device: { renderer: 'fixture' },
        errors: [],
        diagnostics: [],
        visible: true,
        crossOriginIsolated: true,
        counterFrames: 16,
        counters: { draws: 16, passes: 16, uploadBytes: 0, readyBytes: 0 },
        samples: index ? rightSamples : leftSamples,
        timer: true,
        gpuMs: Array(frames).fill(1)
      });
    }
  }
  return { dir, manifest };
}

const budget = report => report.records[0].metrics.find(m => m.key === 'intervalOver120HzPct');
const misses = count => Array.from({ length: frames }, (_, i) => (i < count ? { ...frame, interval: 8.335 } : frame));

test('atlas keeps every interval and separates the following wait from the block drain and timer bins', t => {
  const { odd, even, blockSize } = protocol.schedule;
  assert.equal(blockSize, 60);
  assert.equal(odd.join(''), '01'.repeat(15));
  assert.equal(even.join(''), '10'.repeat(15));
  const samples = Array(frames).fill(frame);
  samples[0] = { ...frame, interval: 8.33 };
  samples[1] = { ...frame, interval: 1000 / 120, skipped: 1 };
  samples[2] = { ...frame, interval: 1000 / 120 + 1e-8 };
  samples[58] = { ...frame, interval: 8.335 };
  samples[59] = { ...frame, interval: 8.335, skipped: 1 };
  samples[60] = { ...frame, interval: 8.335, skipped: 3 };
  samples[1799] = { ...frame, interval: 20 };
  const { dir } = fixture(t, 'aa', samples);
  const report = compareBrowser(dir);
  const pairs = report.records[0].interval120Hz;
  assert.equal(pairs.length, 5);
  for (const [i, pair] of pairs.entries()) {
    assert.equal(pair.left.firstIntervals, 900);
    assert.equal(pair.left.over, 0);
    assert.deepEqual(pair.right, {
      intervals: 1800,
      over: 5,
      overNextWait: 1,
      overNoNextWait: 2,
      overBlockEnd: 2,
      near8330us: 1,
      near8330usNextWait: 1,
      near8335us: 3,
      near8335usNextWait: 1,
      firstIntervals: 900,
      firstOver: i % 2 ? 3 : 2
    });
    assert.equal(pair.rightMinusLeft.over, 5);
    assert.equal(pair.firstMinusSecondOver, i % 2 ? 1 : -1);
  }
  assert.equal(budget(report).medianAbsoluteDifference, 500 / 1800);
  assert.equal(budget(report).status, 'noisy');
  assert.equal(report.verdict, 'incomplete');
});

test('atlas keeps 0.25 pp A/A and 0.5 pp A/B limits and refuses a noisy calibration', t => {
  const aa = fixture(t, 'aa', misses(4));
  const report = compareBrowser(aa.dir);
  assert.equal(report.verdict, 'pass');
  requireAtlasCalibration(aa.manifest, report, ['webgl2']);
  assert.throws(() => requireAtlasCalibration(aa.manifest, report, ['webgpu']), /Missing or unstable/);
  save(aa.dir, 'summary', report);
  const ab = fixture(t, 'ab', misses(9));
  const result = compareBrowser(ab.dir, aa.dir);
  assert.equal(result.verdict, 'pass');
  assert.equal(budget(result).successes, 7);
  assert.equal(compareBrowser(fixture(t, 'ab', misses(10)).dir, aa.dir).verdict, 'fail');
  // Every nine-frame increase is exactly 0.5 percentage points, including
  // when subtracting the rounded floating-point percentages would exceed it.
  const edge = compareBrowser(fixture(t, 'ab', misses(21), misses(12)).dir, aa.dir);
  assert.equal(budget(edge).medianPairedChange, 0.5);
  assert.equal(budget(edge).successes, 7);
  assert.equal(budget(compareBrowser(fixture(t, 'ab', misses(22), misses(12)).dir, aa.dir)).successes, 0);
  const noisy = fixture(t, 'aa', misses(5));
  const failed = compareBrowser(noisy.dir);
  assert.throws(() => requireAtlasCalibration(aa.manifest, failed, ['webgl2']), /Missing or unstable/);
  save(noisy.dir, 'summary', failed);
  assert.equal(budget(compareBrowser(ab.dir, noisy.dir)).status, 'uncalibrated');
});

test('atlas binds the driver and block order in both directions while retaining historical and offline comparisons', t => {
  const aa = fixture(t, 'aa');
  const ab = fixture(t, 'ab');
  const reference = compareBrowser(aa.dir);
  function calibration(fields) {
    save(aa.dir, 'summary', { ...reference, manifest: { ...aa.manifest, ...fields } });
  }
  calibration({ driver: 'b'.repeat(64) });
  assert.throws(() => compareBrowser(ab.dir, aa.dir), /mismatch: driver/);
  const swapped = { ...protocol.schedule, even: protocol.schedule.odd };
  calibration({ schedule: swapped });
  assert.throws(() => compareBrowser(ab.dir, aa.dir), /mismatch: schedule/);
  save(ab.dir, 'manifest', { ...ab.manifest, schedule: swapped });
  assert.throws(() => compareBrowser(ab.dir, aa.dir), /Invalid atlas schedule/);
  save(ab.dir, 'manifest', { ...ab.manifest, schedule: undefined });
  assert.throws(() => compareBrowser(ab.dir), /Invalid atlas schedule/);
  save(ab.dir, 'manifest', { ...ab.manifest, driver: undefined });
  assert.throws(() => compareBrowser(ab.dir), /Invalid atlas driver/);
  save(ab.dir, 'manifest', ab.manifest);
  const historical = { driver: undefined, schedule: undefined };
  calibration(historical);
  assert.throws(() => compareBrowser(ab.dir, aa.dir), /mismatch: driver/);
  save(ab.dir, 'manifest', { ...ab.manifest, ...historical });
  calibration({});
  assert.throws(() => compareBrowser(ab.dir, aa.dir), /mismatch: driver/);
  calibration(historical);
  const legacy = compareBrowser(ab.dir, aa.dir);
  assert.equal(legacy.verdict, 'pass');
  assert.equal(legacy.records[0].interval120Hz[0].left.firstIntervals, 1800);
  assert.equal(legacy.records[0].interval120Hz[1].right.firstIntervals, 1800);
  const mobile = { ...historical, channel: 'offline-html', headless: false, isolatedPairs: false };
  calibration(mobile);
  save(ab.dir, 'manifest', { ...ab.manifest, ...mobile });
  const offline = compareBrowser(ab.dir, aa.dir);
  assert.equal(offline.verdict, 'pass');
  assert.deepEqual(offline.records[0].metrics, legacy.records[0].metrics);
  assert.ok(!('interval120Hz' in offline.records[0]));
});

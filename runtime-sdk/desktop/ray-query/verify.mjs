// SPDX-License-Identifier: Apache-2.0
// Uses the shipped CLI boundary. Default checks never select an adapter or create a D3D device.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const [, , program, output, mode] = process.argv;
if (!program || !output || (mode !== undefined && mode !== '--hardware') || process.argv.length > 5)
  throw new Error('Usage: node verify.mjs <executable> <results-directory> [--hardware]');
const executable = resolve(program);
const hardware = mode === '--hardware';
mkdirSync(resolve(output), { recursive: true });
const dir = mkdtempSync(join(resolve(output), hardware ? 'hardware-' : 'validation-'));
const sha = path => createHash('sha256').update(readFileSync(path)).digest('hex');
const checks = [];
const report = { directory: dir, hardware, sha256: sha(executable), checks };
const write = (name, data) => {
  const path = join(dir, name);
  writeFileSync(path, data, { flag: 'wx' });
  return path;
};
function invoke(label, ...args) {
  const result = spawnSync(executable, args, {
    encoding: 'utf8', windowsHide: true, cwd: dir, timeout: 35000
  });
  const record = { label, exit: result.status, stdout: result.stdout, stderr: result.stderr };
  checks.push(record);
  if (result.error) throw result.error;
  assert.equal(result.signal, null, label);
  assert.equal(result.stderr, '', label);
  const status = JSON.parse(result.stdout);
  assert.equal(status.status, ['ready', 'error', 'unavailable', 'invalid'][result.status], label);
  return status;
}

// Far triangle first so an implementation that stops at an arbitrary hit cannot count on input order.
const triangles = [
  [0, 0, 6, 4, 0, 6, 0, 4, 6],
  [0, 0, 2, 2, 0, 2, 0, 2, 2],
  [-3, -1, -3, -2, -1, -3, -3, 1, -3]
];
const miss = [0xffffffff, 0, 0, 0];
const examples = [
  [[0.25, 0.5, 0, 0, 0, 0, 1, 10], [1, 2, 0.125, 0.25]],
  [[0.25, 0.5, 0, 3, 0, 0, 1, 10], [0, 6, 0.0625, 0.125]],
  [[0.25, 0.5, 0, 0, 0, 0, 1, 1], miss],
  [[0.25, 0.5, 8, 0, 0, 0, -1, 10], [0, 2, 0.0625, 0.125]],
  [[-2.75, -0.5, 0, 0, 0, 0, -1, 10], [2, 3, 0.25, 0.25]],
  [[10, 4, 0, 0, 0, 0, 1, 12], miss],
  [[0, 0.25, 0, 0, 0.6, 0, 0.8, 10], [1, 2.5, 0.75, 0.125]],
  [[0.25, 0.5, 0, 0, 1, 0, 0, 10], miss]
];
// Vary the hits beyond the first 64 lanes so an implementation that wraps the source index cannot pass.
const rays = Array.from({ length: 131 }, (_, i) => {
  if (i < examples.length || i % 3 === 0) return examples[i % examples.length];
  const x = (i + 1) / 256;
  const y = ((i * 7) % 63 + 1) / 128;
  const far = i % 2 === 0;
  const size = far ? 4 : 2;
  return [[x, y, 0, far ? 3 : 0, 0, 0, 1, 10], [far ? 0 : 1, far ? 6 : 2, x / size, y / size]];
});
const batch = Buffer.alloc(16 + triangles.length * 36 + rays.length * 32);
batch.write('EGR1');
batch.writeUInt32LE(triangles.length, 4);
batch.writeUInt32LE(rays.length, 8);
let offset = 16;
for (const row of [...triangles, ...rays.map(([ray]) => ray)]) {
  for (const value of row) offset = batch.writeFloatLE(value, offset);
}
assert.equal(offset, batch.length);
const input = write('input.bin', batch);
const target = join(dir, 'hits.bin');
report.inputSha256 = sha(input);

function validate() {
  const ready = invoke('valid', '--validate', input);
  assert.deepEqual(ready, { status: 'ready', mode: 'validate', triangles: triangles.length, rays: rays.length });
  assert.equal(invoke('missing arguments').status, 'invalid');
  assert.equal(invoke('missing input', '--validate', join(dir, 'absent.bin')).status, 'invalid');
  assert.equal(invoke('collision', '--input', input, '--output', input).status, 'error');
  assert.equal(sha(input), report.inputSha256);
  function invalid(name, data) {
    const path = write(name + '.bin', data);
    assert.equal(invoke(name, '--input', path, '--output', target).status, 'invalid', name);
    assert.ok(!existsSync(target), name);
  }
  invalid('truncated-header', batch.subarray(0, 12));
  invalid('truncated-payload', batch.subarray(0, -1));
  invalid('trailing-byte', Buffer.concat([batch, Buffer.alloc(1)]));
  for (const [label, at, value] of [
    ['bad-tag', 0, 0], ['zero-triangles', 4, 0], ['zero-rays', 8, 0], ['reserved', 12, 1],
    ['oversized', 4, 1048577], ['overflow', 8, 0xffffffff]
  ]) {
    const changed = Buffer.from(batch);
    changed.writeUInt32LE(value, at);
    invalid(label, changed);
  }
  const ray = 16 + triangles.length * 36;
  for (const [label, at, value] of [
    ['nan-vertex', 16, NaN], ['outside-world', 20, 1e10], ['invalid-origin', ray, Infinity],
    ['nan-direction', ray + 16, NaN], ['zero-direction', ray + 24, 0], ['non-unit', ray + 24, 2],
    ['negative-min', ray + 12, -0.1], ['empty-range', ray + 28, 0], ['inverted', ray + 12, 12],
    ['infinite-max', ray + 28, Infinity], ['oversized-max', ray + 28, 1e10], ['last-ray', batch.length - 4, NaN]
  ]) {
    const changed = Buffer.from(batch);
    changed.writeFloatLE(value, at);
    invalid(label, changed);
  }
}

function trace() {
  const probe = invoke('probe', '--probe');
  if (probe.status === 'unavailable') {
    assert.equal(invoke('unavailable query', '--input', input, '--output', target).status, 'unavailable');
    assert.ok(!existsSync(target));
    report.unavailable = probe.reason;
    return;
  }
  assert.equal(probe.status, 'ready');
  assert.equal(probe.software, false);
  assert.equal(probe.dxrTier, '1.1');
  assert.equal(probe.shaderModel, '6.5');
  const query = invoke('query', '--input', input, '--output', target);
  assert.equal(query.status, 'ready');
  assert.equal(query.luid, probe.luid);
  assert.equal(query.triangles, triangles.length);
  assert.equal(query.rays, rays.length);
  assert.equal(query.hits, rays.filter(([, hit]) => hit !== miss).length);
  const result = readFileSync(target);
  report.outputSha256 = sha(target);
  assert.equal(result.length, 16 + rays.length * 16);
  assert.equal(result.toString('ascii', 0, 4), 'EGH1');
  assert.deepEqual(result.subarray(4, 16), batch.subarray(4, 16));
  let largestError = 0;
  for (let i = 0; i < rays.length; ++i) {
    const [, expected] = rays[i];
    const at = 16 + 16 * i;
    assert.equal(result.readUInt32LE(at), expected[0], 'primitive at ' + i);
    for (let k = 1; k < 4; ++k) {
      const error = Math.abs(result.readFloatLE(at + 4 * k) - expected[k]);
      assert.ok(error <= (expected === miss ? 0 : 1e-5), 'ray ' + i + ' component ' + k + ' error ' + error);
      largestError = Math.max(largestError, error);
    }
  }
  Object.assign(report, { largestError, query });
}

try {
  if (hardware) trace();
  else validate();
  report.status = report.unavailable ? 'unavailable' : 'passed';
  if (report.unavailable) process.exitCode = 2;
} catch (error) {
  report.status = 'failed';
  report.error = error.message;
  throw error;
} finally {
  const path = write('report.json', JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify({ path, sha256: sha(path), status: report.status, checks: checks.length, query: report.query }));
}

// SPDX-License-Identifier: Apache-2.0
// CPU-only, with two independently built working directories. Outputs never replace an earlier run.
// node tools/bench-display76.mjs --mode aa --baseline <7.5 root> --suite legacy --out <fresh directory>
// Repeat with --mode ab and with --suite core. Use --mode bc --suite features for the opt-in features.
// A/A runs five pairs, A/B and B/C seven. Keep the full per-arm traces, including failures.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { cpus, platform, release, totalmem } from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';

const { values } = parseArgs({
  options: {
    baseline: { type: 'string' },
    candidate: { type: 'string' },
    mode: { type: 'string' },
    suite: { type: 'string' },
    out: { type: 'string' },
    calibration: { type: 'string' }
  }
});
const { mode, suite } = values;
assert.ok(['aa', 'ab', 'bc'].includes(mode), 'Expected --mode aa, ab or bc');
assert.ok(['core', 'legacy', 'features', 'hit'].includes(suite), 'Expected --suite core, legacy, features or hit');
assert.ok(mode !== 'bc' || ['features', 'hit'].includes(suite));
assert.ok(mode !== 'ab' || ['core', 'legacy'].includes(suite));
assert.ok(mode !== 'aa' || ['core', 'legacy', 'hit'].includes(suite));
const baseline = mode === 'bc' ? undefined : path.resolve(values.baseline);
const candidate = path.resolve(values.candidate ?? path.join(import.meta.dirname, '..'));
const roots = { a: baseline, b: candidate, c: candidate };
const out = path.resolve(values.out);
mkdirSync(path.dirname(out), { recursive: true });
mkdirSync(out);
const save = (name, data) => writeFileSync(path.join(out, name), JSON.stringify(data, null, 2) + '\n', { flag: 'wx' });
const sha256 = data => createHash('sha256').update(data).digest('hex');
function fingerprint(root) {
  const files = [];
  for (const pkg of ['contracts', 'runtime', 'engine']) {
    const folder = path.join('packages', pkg);
    const dist = path.join(folder, 'dist');
    files.push(path.join(folder, 'package.json'));
    for (const file of readdirSync(path.join(root, dist), { recursive: true }).sort())
      if (file.endsWith('.js')) files.push(path.join(dist, file));
  }
  return sha256(
    JSON.stringify(files.map(file => [file.split(path.sep).join('/'), sha256(readFileSync(path.join(root, file)))]))
  );
}
const hashes = () => Object.fromEntries([...new Set(mode)].map(letter => [letter, fingerprint(roots[letter])]));
const script =
  suite === 'legacy'
    ? path.join(roots[mode[0]], 'tools', 'bench-2d.mjs')
    : path.join(import.meta.dirname, 'bench-display76-worker.mjs');
const build = hashes();
const timer = new Date();
const manifest = {
  scope: 'Node CPU only',
  mode,
  suite,
  pairs: mode === 'aa' ? 5 : 7,
  build,
  started: timer.toISOString(),
  node: process.version,
  platform: platform(),
  release: release(),
  cpu: cpus()[0]?.model,
  logicalCpus: cpus().length,
  ramBytes: totalmem(),
  driver: sha256(readFileSync(import.meta.filename)),
  worker: sha256(readFileSync(script))
};
save('manifest.json', manifest);
const data = [];
for (let pair = 0; pair < manifest.pairs; pair++) {
  const arms = [];
  for (const index of pair % 2 ? [1, 0] : [0, 1]) {
    const arm = mode[index],
      root = roots[arm];
    const name = 'pair-' + (pair + 1) + '-' + (index ? 'right' : 'left') + '-' + arm;
    const args =
      suite === 'legacy'
        ? [path.join(root, 'tools', 'bench-2d.mjs'), '--json', '--rounds', '1']
        : ['--expose-gc', script, suite, arm];
    const run = spawnSync(process.execPath, args, { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    if (run.status !== 0 || run.stderr)
      save(name + '-diagnostics.json', { status: run.status, stderr: run.stderr, message: run.error?.message });
    assert.equal(run.status, 0, name + ' failed: ' + (run.stderr || run.error?.message));
    const raw = JSON.parse(run.stdout);
    save(name + '.json', raw);
    if (suite === 'legacy') for (const row of raw) assert.equal(typeof row.value, 'number', JSON.stringify(row));
    arms[index] = raw;
    console.log(name, Math.round((Date.now() - timer.getTime()) / 1000) + 's');
  }
  data.push(arms);
}
assert.deepEqual(hashes(), build, 'The build changed during the run');
if (suite === 'legacy') {
  // These pre-existing workloads report medians or averages per process, never tail latencies.
  const rows = data[0][0].map((row, i) => ({
    group: row.group,
    name: row.name,
    unit: row.unit,
    pairs: data.map(pair =>
      pair.map(arm => {
        assert.equal(row.name, arm[i].name);
        return arm[i].value;
      })
    )
  }));
  save('legacy.json', { note: 'Single rounds only. Supplementary evidence, no percentile gate.', rows });
} else {
  const { compare } = await import('./bench-display76-stats.mjs');
  const calibration = values.calibration
    ? JSON.parse(readFileSync(path.join(values.calibration, 'summary.json')))
    : undefined;
  const result = compare(manifest, data, calibration);
  save('summary.json', result);
  console.log(
    result.verdict,
    result.metrics
      .filter(m => m.status !== 'pass' && m.status !== 'report')
      .map(m => m.key)
      .join(', ')
  );
  if (result.verdict !== 'pass') process.exitCode = 1;
}

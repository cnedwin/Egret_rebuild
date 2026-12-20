// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmod, link, mkdir, mkdtemp, readFile, readdir, rename, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { promisify } from 'node:util';
import { verifyKit } from '../deploy/linux-kit.mjs';

const execute = promisify(execFile);
const linux = process.platform === 'linux' && ['x64', 'arm64'].includes(process.arch);
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const root = resolve(import.meta.dirname, '..');

test('offline Linux kit binds the real build, runtime, scripts and complete tree', { skip: !linux }, async t => {
  const { binary } = await import('./support.mjs');
  const temp = await mkdtemp(join(tmpdir(), 'egs linux kit-'));
  t.after(() => rm(temp, { recursive: true, force: true }));
  const edit = join(temp, 'game');
  const project = join(temp, 'build');
  const out = join(temp, 'kit');
  const env = { PATH: process.env.PATH };
  const run = async (program, args, environment = env) =>
    JSON.parse((await execute(program, args, { cwd: temp, env: environment })).stdout);
  const pack = (dest = out, exe = binary) => run(process.execPath, [
    join(root, 'deploy/linux-kit.mjs'), 'pack', '--binary', resolve(exe), '--node', process.execPath,
    '--project', project, '--out', dest
  ], { ...env, EGS_SECRET: 'not-for-delivery', EGS_ADMIN_KEY: 'not-for-delivery' });

  await run(resolve(binary), ['--project', root, 'new', edit, '--template', 'buzzer']);
  // Exercise the Rust PathBuf vs string sort order with a common prefix.
  await mkdir(join(edit, 'rules/a'));
  for (const name of ['a.ts', 'a/nested.ts']) await writeFile(join(edit, 'rules', name), 'export {};\n');
  const build = await run(resolve(binary), ['--project', edit, 'build', '--output', project]);
  const manifest = join(project, 'manifest.json');
  const original = await readFile(manifest);
  const plan = JSON.parse(original);
  await writeFile(join(project, '.env'), 'not-for-delivery');
  await writeFile(join(project, 'public/unlisted.map'), 'not-for-delivery');
  const bad = join(temp, 'invalid');
  await writeFile(manifest, JSON.stringify({ ...plan, rulesHash: '0'.repeat(64) }, null, 2) + '\n');
  await assert.rejects(pack(bad), /manifest mismatch/i);
  for (const key of ['../escape.ts', 'rules/../escape.ts', 'rules/tests/hidden.ts', '.env']) {
    const files = { ...plan.files, [key]: '0'.repeat(64) };
    await writeFile(manifest, JSON.stringify({ ...plan, files }, null, 2) + '\n');
    await assert.rejects(pack(bad), /unexpected project path/i);
  }
  await writeFile(manifest, original);
  const extra = join(project, 'rules/unlisted.ts');
  await writeFile(extra, 'export {};');
  await assert.rejects(pack(bad), /unlisted TypeScript/i);
  await rm(extra);
  await assert.rejects(pack(bad, manifest), /ELF64/);

  const { digest } = await pack();
  const inventory = join(out, 'inventory.json');
  const bytes = await readFile(inventory);
  assert.equal(sha(bytes), digest);
  assert.equal(bytes.includes('not-for-delivery'), false);
  const result = await verifyKit(out, digest);
  assert.deepEqual(result, JSON.parse(bytes));
  assert.equal(result.arch, process.arch);
  assert.equal(result.node, '26.7.0');
  assert.equal(result.egs, plan.egs);
  assert.equal(result.buildHash, build.buildHash);
  assert.equal(result.rulesHash, build.rulesHash);
  assert.equal(result.files['project/worker.mjs'], plan.files['worker.mjs']);
  assert.deepEqual(Object.keys(result.files).sort(), [
    'bin/egs', 'bin/node', 'linux-host.mjs', 'linux-join.mjs', 'linux-kit.mjs', 'project/manifest.json',
    ...Object.keys(plan.files).map(name => 'project/' + name)
  ].sort());
  assert.deepEqual((await readdir(out)).sort(),
    ['bin', 'inventory.json', 'linux-host.mjs', 'linux-join.mjs', 'linux-kit.mjs', 'project']);
  await assert.rejects(pack(), /EEXIST/);
  assert.deepEqual(await readFile(inventory), bytes);

  // Run a single offline simulation with no system Node on PATH, never a server.
  const bin = join(out, 'bin');
  const report = await run(join(bin, 'egs'), ['--project', join(out, 'project'), 'test', '--games', '1'],
    { PATH: bin });
  assert.equal(report.wins.p1, 1);

  await assert.rejects(verifyKit(out, 'not-a-digest'), /SHA-256/);
  await writeFile(inventory, Buffer.concat([bytes, Buffer.from(' ')]));
  await assert.rejects(verifyKit(out, digest), /inventory digest/i);
  await writeFile(inventory, bytes);
  const unwanted = join(out, 'extra');
  await mkdir(unwanted);
  await assert.rejects(verifyKit(out, digest), /unexpected kit entry/i);
  await rm(unwanted, { recursive: true });
  const host = join(out, 'linux-host.mjs');
  const saved = join(temp, 'saved');
  await rename(host, saved);
  await assert.rejects(verifyKit(out, digest), /missing kit entry/i);
  await symlink(saved, host);
  await assert.rejects(verifyKit(out, digest), /link|permissions/i);
  await rm(host);
  await link(saved, host);
  await assert.rejects(verifyKit(out, digest), /link/i);
  await rm(host);
  await rename(saved, host);
  await chmod(join(bin, 'node'), 0o600);
  await assert.rejects(verifyKit(out, digest), /executable mode/i);
  await chmod(join(bin, 'node'), 0o700);
  await writeFile(host, 'throw new Error("must never be imported");\n');
  await assert.rejects(verifyKit(out, digest), /differ from trusted inventory/i);
});

// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { readFile, rm, writeFile, mkdtemp, stat } from 'node:fs/promises';
import { createServer } from 'node:net';
import { join, resolve } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import test from 'node:test';
import { binary } from './support.mjs';

const supported = process.platform === 'linux' && ['x64','arm64'].includes(process.arch) && process.getuid() !== 0;
const source = resolve(import.meta.dirname, '..');
const sha = value => createHash('sha256').update(value).digest('hex');

async function run(command, args, input = '', failure = false) {
  const child = spawn(command, args, { env: { PATH: process.env.PATH }, timeout: 30000 });
  const [status, output] = await Promise.all([once(child, 'exit'), collect(child, input)]);
  assert.equal(status[0] === 0, !failure, 'Unexpected result for ' + args[1]);
  return output;
}

async function collect(child, input) {
  child.stdin.on('error', () => {});
  child.stdin.end(input);
  child.stderr.resume();
  let text = '';
  for await (const bytes of child.stdout) text += bytes;
  return text;
}

async function port() {
  const server = createServer().listen(0, '127.0.0.1');
  await once(server, 'listening');
  const value = server.address().port;
  await new Promise(resolve => server.close(resolve));
  return value;
}

test('Linux service keeps credentials local and switches a complete release or restores the previous one',
  { skip: !supported, timeout: 90000 }, async t => {
    const tmp = await mkdtemp('/tmp/egs-host-');
    t.after(() => rm(tmp, { recursive: true, force: true }));
    const project = join(tmp, 'edit'), build = join(tmp, 'build'), kit = join(tmp, 'kit'), root = join(tmp, 'host');
    await run(binary, ['--project', source, 'new', project, '--template', 'buzzer']);
    await run(binary, ['--project', project, 'build', '--output', build]);
    const { digest } = JSON.parse(await run(process.execPath, [join(source, 'deploy/linux-kit.mjs'),
      'pack', '--binary', resolve(binary), '--node', process.execPath, '--project', build, '--out', kit]));
    const cli = (name, args = [], stdin = '', failure = false) =>
      run(join(kit, 'bin/node'), [join(kit, 'linux-host.mjs'), name, root, ...args], stdin, failure);
    const pg = process.env.EGS_TEST_DATABASE_URL;
    const databaseUrl = pg ?? 'postgresql://localhost/not-in-use';
    const localPort = await port();
    let peer = await port();
    while (peer === localPort) peer = await port();
    const settings = JSON.stringify({ databaseUrl, hostId: 'east', meshAddress: '127.0.0.1:' + peer,
      port: localPort, maxNodes: 1, mode: 'fixed' });
    await cli('init', ['0'.repeat(64)], settings, true);
    const info = await cli('init', [digest], settings);
    assert.equal(JSON.parse(info).digest, digest);
    assert.ok(!info.includes(databaseUrl));
    await cli('init', [digest], settings, true);
    const adminFile = join(root, 'host.json');
    const local = JSON.parse(await readFile(adminFile));
    assert.equal((await stat(adminFile)).mode & 0o777, 0o600);
    assert.equal((await stat(join(root,'cluster.json'))).mode & 0o777, 0o600);
    assert.equal(JSON.parse(await cli('doctor')).digest, digest);
    const unit = await cli('unit');
    assert.match(unit, /Restart=on-failure/);
    assert.ok(!unit.includes(databaseUrl) && !unit.includes(local.admin));
    const { token } = JSON.parse(await cli('invite', ['west', '10.0.0.2:9035']));
    const redeemed = JSON.parse(await cli('consume', [], token));
    assert.equal(redeemed.hostId, 'west');
    assert.ok(!JSON.stringify(redeemed).includes(local.admin));
    await cli('consume', [], token, true);
    await cli('locked-upgrade', [digest], '', true);
    await writeFile(join(root, 'current/bin/egs'), 'damaged');
    await cli('doctor', [], '', true);
    assert.equal(JSON.parse(await cli('upgrade', [digest])).digest, digest);
    assert.equal(JSON.parse(await cli('doctor')).digest, digest);

    if (pg) {
      assert.equal(new URL(pg).hostname, '127.0.0.1');
      const processHandle = spawn(join(root,'current/bin/node'), [join(root,'current/linux-host.mjs'), 'start', root],
        { stdio: 'ignore', env: { PATH: '/usr/bin:/bin' } });
      const exit = once(processHandle, 'exit');
      try {
        const deadline = Date.now() + 20000;
        let status;
        while (Date.now() < deadline && processHandle.exitCode === null) {
          try { status = JSON.parse(await cli('status')); break; } catch { await wait(200); }
        }
        assert.equal(status?.hostId, 'east');
        assert.equal(status.leases, 0);
        assert.equal(status.bookings, 0);
        assert.equal(status.truncated, false);
        assert.equal(JSON.parse(await cli('drain')).draining, true);
        await cli('rollback', [], '', true);
        assert.equal(JSON.parse(await cli('resume')).draining, false);
      } finally {
        processHandle.kill('SIGTERM');
        await exit;
      }
    } else t.diagnostic('EGS_TEST_DATABASE_URL absent. Live Fleet start and drain not checked.');

    // Produce another valid inventory. Corrupt its installed copy and recover
    // with the verified external script, without reading the damaged module.
    const script = join(kit, 'linux-host.mjs');
    const changed = await readFile(script, 'utf8') + '\n// Second delivery.\n';
    await writeFile(script, changed);
    const inventory = join(kit, 'inventory.json');
    const manifest = JSON.parse(await readFile(inventory));
    manifest.files['linux-host.mjs'] = sha(changed);
    const text = JSON.stringify(manifest, null, 2) + '\n';
    await writeFile(inventory, text);
    const next = sha(text);
    assert.equal(JSON.parse(await cli('upgrade', [next])).digest, next);
    assert.equal(JSON.parse(await cli('doctor')).digest, next);
    await writeFile(join(root, 'current/linux-host.mjs'), 'invalid');
    await cli('doctor', [], '', true);
    assert.equal(JSON.parse(await cli('rollback')).digest, digest);
    assert.equal(JSON.parse(await cli('doctor')).digest, digest);
    assert.deepEqual(JSON.parse(await readFile(adminFile)), local);
  });

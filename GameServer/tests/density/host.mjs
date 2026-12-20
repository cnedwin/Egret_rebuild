// SPDX-License-Identifier: Apache-2.0
// Build an isolated project from public sources. No installed game, imports
// from a business project, persistent accounts or remote endpoints are needed.
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { cp, copyFile, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { binary } from '../support.mjs';

export const config = { turnScheduleV1: 'events', playerCount: 4, minPlayers: 4, teamCount: 0, fullRounds: true, turnLimit: 32, lampMs: 8000 };

export async function prepare() {
  const root = await mkdtemp(join(tmpdir(), 'egs-density-'));
  async function cleanup() {
    await rm(root, { recursive: true, maxRetries: 6, retryDelay: 100, force: true });
  }
  try {
    for (const name of ['rules', 'worker.mjs', 'play', 'client'])
      await cp(new URL('../../' + name, import.meta.url), join(root, name), { recursive: true });
    await writeFile(join(root, 'LICENSE'), 'SPDX-License-Identifier: Apache-2.0\n');
    await writeFile(join(root, 'game.json'), JSON.stringify({ version: 1, game: 'quest', config }));
    await copyFile(new URL('table.ts', import.meta.url), join(root, 'rules/quest.ts'));
    const { rulesHash } = JSON.parse(execFileSync(binary, ['--project', root, 'inspect'], { encoding: 'utf8' }));
    return { root, rulesHash, cleanup };
  } catch (e) {
    await cleanup();
    throw e;
  }
}

export async function launch({ root, rulesHash }, { workers = 0, timings = true, extra = [] } = {}) {
  const admin = randomBytes(32).toString('hex');
  // Only the disposable benchmark project opts in. Deployments must get the
  // pin independently from their review process, never discover it at startup.
  const args = ['--project', root, 'serve', '--bind', '127.0.0.1', '--port', '0', '--game', 'quest',
    '--seed', '42', '--rule-workers', String(workers), ...extra];
  if (workers) {
    assert.equal(rulesHash, 'd2c723f66b74b5281e6ec32f15088d35a5169115c97b35d0ff86e4ed1dab44f2',
      'Review changes to the fixture before consenting to pooled execution');
    args.push('--stateless-rules-sha256', rulesHash);
  }
  if (timings) args.push('--match-timings');
  const child = spawn(binary, args, { windowsHide: true, stdio: ['pipe', 'pipe', 'inherit'], env: {
    PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, TMP: tmpdir(), TEMP: tmpdir(), TMPDIR: tmpdir(),
    EGS_MANAGED_CHILD: '1', EGS_ADMIN_KEY: admin, EGS_SECRET: randomBytes(32).toString('hex')
  } });
  const exit = once(child, 'exit');
  const lines = createInterface({ input: child.stdout });
  async function stop() {
    lines.close();
    child.stdin.end();
    const timer = setTimeout(() => child.kill(), 8000);
    try { assert.equal((await exit)[0], 0, 'Host termination'); }
    finally { clearTimeout(timer); }
  }
  try {
    const [line] = await Promise.race([once(lines, 'line', { signal: AbortSignal.timeout(12000) }),
      exit.then(() => { throw new Error('Density host exited before reporting readiness'); })]);
    const { port } = JSON.parse(line);
    assert.ok(Number.isInteger(port) && port > 0 && port <= 65535);
    const url = 'http://127.0.0.1:' + port;
    async function now() {
      const response = await fetch(url + '/v1/admin/timings', {
        method: 'POST', headers: { authorization: 'Bearer ' + admin },
        body: JSON.stringify({ after: Number.MAX_SAFE_INTEGER }), signal: AbortSignal.timeout(5000)
      });
      assert.equal(response.status, 200);
      const { nowUs } = await response.json();
      assert.ok(Number.isSafeInteger(nowUs));
      return nowUs;
    }
    async function capacity() {
      const r = await fetch(url + '/v1/admin/capacity', { headers: { authorization: 'Bearer ' + admin },
        signal: AbortSignal.timeout(5000) });
      assert.equal(r.status, 200);
      const { activeRooms, connections, ruleWorkers, ruleProcesses, ruleFailures, queuedMessages, turnTables, ruleCalls,
        rulesBusy, rulesQueued, roomLimit, connectionLimit, rejected } = await r.json();
      return { activeRooms, connections, ruleWorkers, ruleProcesses, ruleFailures, queuedMessages, turnTables, ruleCalls,
        rulesBusy, rulesQueued, roomLimit, connectionLimit, rejected };
    }
    return { url, admin, now, capacity, stop, pid: child.pid };
  } catch (e) {
    await stop().catch(() => {});
    throw e;
  }
}

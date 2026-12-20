// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { quest } from './quest.mjs';
import { Table } from './table.mjs';

const key = () => randomBytes(32).toString('hex');
const project = process.env.EGS_PROJECT || fileURLToPath(new URL('../../', import.meta.url));

export async function withHost(run, executable = process.env.EGS_BIN || 'egs') {
  const adminKey = key();
  const child = spawn(executable, [
    '--project', project, 'serve', '--port', '0', '--game', 'quest', '--players', '2', '--min-players', '2'
  ], { stdio: ['pipe', 'pipe', 'inherit'], env: {
    PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, EGS_MANAGED_CHILD: '1',
    EGS_SECRET: key(), EGS_ADMIN_KEY: adminKey
  } });
  const exited = new Promise(done => child.once('close', done));
  const lines = createInterface({ input: child.stdout });
  const signal = AbortSignal.timeout(15000);
  try {
    const [line] = await Promise.race([once(lines, 'line', { signal }), once(child, 'exit', { signal })
      .then(() => { throw new Error('EGS startup failed. Check EGS_PROJECT and Node on PATH.'); })]);
    const { port, game } = JSON.parse(line);
    assert.ok(game === 'quest' && Number.isInteger(port) && port > 0 && port <= 65535);
    const url = 'http://127.0.0.1:' + port;
    async function admin(action, body) {
      const res = await fetch(url + '/v1/admin/matches/' + action, {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(6000),
        headers: { authorization: 'Bearer ' + adminKey, 'content-type': 'application/json' },
        body: JSON.stringify(body)
      });
      if (!res.ok) {
        const hint = action === 'open' && [404, 405].includes(res.status)
          ? ' (EGS_BIN needs the generation-aware matches routes)' : '';
        throw Object.assign(new Error(action + ' HTTP ' + res.status + hint), { status: res.status });
      }
      const text = await res.text();
      return text ? JSON.parse(text) : {};
    }
    await run(admin, await quest(project, url));
  } finally {
    lines.close();
    child.stdin.end(); // Only our managed child watches this pipe.
    const timer = setTimeout(() => child.kill(), 5000);
    await exited;
    clearTimeout(timer);
  }
}

export async function rotate(admin, clients) {
  const roomId = randomUUID();
  const owner = 'host';
  const table = new Table({ roomId, owner, admin });
  const hold = table.request('member', { seat: 'p2', first: 1, last: 3 });
  table.approve(owner, hold.id);
  let previous;
  for (const number of [1, 2, 3]) {
    const start = performance.now();
    if (number === 2) {
      const cover = table.request('guest', { seat: 'p2', first: 2, substitute: true });
      table.approve(owner, cover.id);
    }
    const match = await table.open(owner, number);
    if (previous) {
      await clients.rejectReplay(previous.old);
      await assert.rejects(admin('grant', { roomId, generation: previous.generation, seat: 'p2' }),
        e => [400, 403, 404, 409, 410].includes(e.status));
    }
    const player = number === 2 ? 'guest' : 'member';
    await assert.rejects(table.grant(number === 2 ? 'member' : 'guest', match), /NOT_SEATED/);
    const first = await table.grant(owner, match);
    const second = await table.grant(player, match);
    const control = (online, view) => table.control(player, match, online, view);
    const { winner, seq, old } = await clients.play(first, second, number === 1 ? control : undefined);
    const status = await table.status(match);
    assert.equal(BigInt(status.seq), BigInt(seq));
    const { used, limit, remaining, warning } = status.commandBudget;
    assert.ok(used > 0 && remaining >= 0 && used + remaining === limit && warning !== undefined);
    await table.close(owner, match, 'settled', status.seq);
    previous = { generation: match.generation, old };
    console.log(JSON.stringify({ number, p2: player, winner, seq, used, limit, remaining, warning,
      elapsedMs: Math.round(performance.now() - start) }));
  }
}

if (import.meta.main) {
  withHost(rotate).catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}

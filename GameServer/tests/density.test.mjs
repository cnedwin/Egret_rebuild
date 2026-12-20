// SPDX-License-Identifier: Apache-2.0
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { launch, prepare } from './density/host.mjs';
import { createTable } from './density/client.mjs';
import { Decisions, Measures } from './density/metrics.mjs';
import { study } from './density/run.mjs';

test('server clock spans the matching generation and ruling, excluding replays', () => {
  const metrics = new Measures();
  const pairs = new Decisions((key, ms) => metrics.add(key, ms));
  const first = { operation: 'choose', seq: 2, outcome: 'committed', elapsedUs: 1000, views: 4 };
  const second = { operation: 'resolve', seq: 3, intentSeq: 2, outcome: 'committed', elapsedUs: 4000, views: 4 };
  pairs.record({ ...first, table: 1, atUs: 100 });
  pairs.record({ ...first, table: 2, atUs: 200 });
  pairs.record({ ...first, table: 1, atUs: 1200, outcome: 'replayed' });
  pairs.record({ ...second, table: 2, atUs: 2200 });
  pairs.record({ ...second, table: 1, atUs: 48100 });
  assert.deepEqual(metrics.report().server, { n: 2, mean: 29, p50: 6, p95: 52, p99: 52, max: 52 });
  assert.equal(pairs.summary().pending, 0);
  assert.throws(() => pairs.record({ ...second, table: 3 }), /correlated/);
});

test('timings require opt-in and admin credentials and expose no raw match data', async t => {
  const project = await prepare();
  t.after(project.cleanup);
  for (const timings of [false, true]) {
    const host = await launch(project, { timings });
    const read = (after, key = host.admin) => fetch(host.url + '/v1/admin/timings', {
      method: 'POST', headers: { authorization: 'Bearer ' + key }, body: JSON.stringify({ after })
    });
    let table;
    try {
      assert.equal((await read(0, 'wrong')).status, 401);
      assert.equal((await read(0)).status, timings ? 200 : 404);
      if (!timings) continue;
      assert.equal((await read(-1)).status, 400);
      const roomId = 'not-a-public-label';
      table = await createTable({ ...host, roomId, observe() {} });
      await table.step();
      const response = await read(0);
      assert.equal(response.headers.get('cache-control'), 'no-store');
      const page = await response.json();
      assert.equal(page.lost, 0);
      assert.equal(page.limit, 8192);
      assert.ok(page.samples.some(row => row.operation === 'resolve' && row.views === 4));
      assert.ok(page.samples.every(row => Number.isSafeInteger(row.table) && row.persistenceUs === null));
      for (const secret of [host.admin, roomId, table.generation, 'markers', 'ticket', 'payload'])
        assert.ok(!JSON.stringify(page).includes(secret));
      assert.equal((await (await read(page.after)).json()).samples.length, 0);
      await table.close('dissolved');
    } finally { table?.dispose(); await host.stop(); }
  }
});

test('two complete four-seat matches attribute all decisions and drain private children', async () => {
  const result = await study({ rooms: 2, workers: 0, timings: true, faults: true });
  assert.equal(result.metrics.server.n, 64);
  assert.equal(result.metrics.all.n, 64);
  assert.equal(result.operations.outcomes.replayed, 8);
  assert.equal(result.drained.ruleProcesses.private, 0);
});

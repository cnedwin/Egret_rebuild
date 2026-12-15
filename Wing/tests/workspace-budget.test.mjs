// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import { FileBudget } from '../server/workspace/budget.mjs';

test('small arrivals cannot continually take the next available bytes ahead of a large task', async () => {
  const queue = new FileBudget({ slots: 4, bytes: 4, queued: 12, bypass: 2 });
  const starts = [];
  const gates = [];
  const start = (id, cost) => {
    const gate = Promise.withResolvers();
    gates.push(gate);
    return queue.run(id, cost, async () => {
      starts.push(id);
      await gate.promise;
    });
  };
  const tasks = [start('a', 1), start('b', 1), start('c', 1), start('big', 3)];
  for (let i = 0; i < 6; i++) tasks.push(start(String(i), 1));
  await assert.rejects(
    queue.run('oversized', 5, () => {}),
    { code: 'WORKSPACE_CAPACITY' }
  );
  for (const i of [0, 1, 2, 4]) {
    gates[i].resolve();
    await tasks[i];
  }
  await new Promise(resolve => setImmediate(resolve));
  assert.ok(starts.indexOf('big') > 0 && starts.indexOf('big') <= 5);
  for (const gate of gates) gate.resolve();
  await Promise.all(tasks);
  assert.equal(queue.busy, false);
});

test('waiting tasks are individually cancellable and refused before they retain unlimited input', async () => {
  const queue = new FileBudget({ slots: 1, bytes: 3, queued: 1 });
  const held = Promise.withResolvers();
  const first = queue.run('a', 3, () => held.promise);
  const controller = new AbortController();
  const pending = queue.run('b', 1, () => assert.fail(), controller.signal);
  await assert.rejects(
    queue.run('b', 1, () => {}),
    { code: 'WORKSPACE_CAPACITY' }
  );
  controller.abort();
  await assert.rejects(pending, { name: 'AbortError' });
  assert.ok(queue.busy);
  held.resolve();
  await first;
  assert.equal(queue.busy, false);
});

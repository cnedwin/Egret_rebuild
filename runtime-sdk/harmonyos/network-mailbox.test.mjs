// SPDX-License-Identifier: Apache-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHarmonySession } from './session.mjs';
import { createPlayerNetwork } from '../project/network.mjs';

test('opt-in host carries binary replies, cancellation, and stale-result isolation', async () => {
  let service;
  const session = createHarmonySession(host => {
    service = createPlayerNetwork(host.host);
    return { width: 1, height: 1, pages: [], capture() {}, close() {} };
  }, {}, undefined, true);
  await session.ready;
  const signal = new AbortController();
  const pending = service.request('https://unit.example', { method: 'POST', bytes: Uint8Array.of(0, 255), signal:signal.signal });
  const [request] = session.networkRequests();
  assert.deepEqual(JSON.parse(request.json), { op: 'http', url: 'https://unit.example', method: 'POST', body: 'AP8=' });
  signal.abort();
  await assert.rejects(pending, { name: 'AbortError' });
  assert.deepEqual(session.networkRequests(), [{ id: request.id, cancel: true }]);
  session.networkResult(request.id, true, '{"status":200,"body":"AQ=="}');
  const next = service.request('https://unit.example');
  const [job] = session.networkRequests();
  assert.notEqual(job.id, request.id);
  session.networkResult(job.id, true, '{"status":200,"body":"AP8="}');
  assert.deepEqual(await next, { status:200, bytes:Uint8Array.of(0,255) });
  const closed = service.request('https://unit.example');
  const caught = assert.rejects(closed, { name:'AbortError' });
  await session.close();
  await caught;
});

test('an offline session has no network authority', async () => {
  let host;
  const session = createHarmonySession(value => {
    host = value;
    return { width: 1, height: 1, pages: [], capture() {}, close() {} };
  });
  await session.ready;
  await assert.rejects(createPlayerNetwork(host.host).request('https://unit.example'), {name:'NotSupportedError'});
  assert.deepEqual(session.networkRequests(), []);
  await session.close();
});

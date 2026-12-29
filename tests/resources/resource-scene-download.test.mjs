// SPDX-License-Identifier: Apache-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createEngine } from '@egret/engine';
import { deferred, flush, host } from '../helpers/engine.mjs';
import { createChapterDownload } from '../../examples/resource-scene/chapter-download.mjs';

const bytes = new Uint8Array([1, 2, 3, 4]);
const chapter = {
  url: '/chapter.gz?v=1',
  byteLength: bytes.length,
  sha256: createHash('sha256').update(bytes).digest('hex')
};

async function setup(t) {
  const engine = await createEngine({ host: host().adapter });
  t.after(() => engine.dispose());
  const requests = [];
  let time = 50;
  const download = createChapterDownload(engine, chapter, {
    idleMs: 100,
    now: () => time,
    createRequest() {
      return {
        open(method, url) {
          assert.equal(method, 'GET');
          assert.equal(url, chapter.url);
        },
        send() {
          assert.equal(this.responseType, 'blob');
          requests.push(this);
        },
        abort() {
          this.aborted = true;
          this.onabort?.();
        },
        finish(status = 200, blob = new Blob([bytes])) {
          this.status = status;
          this.response = blob;
          this.onload();
        }
      };
    }
  });
  return { engine, download, requests, advance: ms => (time += ms) };
}

test('chapter demand shares one transfer and only increasing bytes extend its idle deadline', async t => {
  const { engine, download, requests, advance } = await setup(t);
  const a = engine.createScope(),
    b = engine.createScope();
  const first = download.acquire(a),
    second = download.acquire(b);
  assert.equal(requests.length, 1);
  const [xhr] = requests;
  assert.equal(xhr.timeout, 100);
  for (const loaded of [1, 2, 3, 4]) {
    advance(80);
    xhr.onprogress({ loaded });
    assert.equal(xhr.timeout, 100 + 80 * loaded);
    assert.equal(download.status.received, loaded);
    assert.equal(download.status.phase, 'loading');
  }
  advance(50);
  for (const loaded of [4, 1, 0, NaN]) xhr.onprogress({ loaded });
  assert.equal(xhr.timeout, 420);
  xhr.finish();
  assert.equal(download.status.phase, 'checking');
  const [left, right] = await Promise.all([first, second]);
  assert.equal(download.status.phase, 'verified');
  assert.equal(left.value, right.value);
  a.dispose();
  assert.throws(() => left.value, { code: 'ASSET_LEASE_RELEASED' });
  assert.deepEqual(new Uint8Array(await right.value.arrayBuffer()), bytes);
  b.dispose();
  assert.throws(() => right.value, { code: 'ASSET_LEASE_RELEASED' });
  download.dispose();
});

test('chapter failure keeps the cause, offers a fresh attempt and ignores late events from older transfers', async t => {
  const { engine, download, requests } = await setup(t);
  const scope = engine.createScope();
  const attempts = [
    ['stalled', xhr => xhr.ontimeout()],
    ['network', xhr => xhr.onerror()],
    ['http', xhr => xhr.finish(503)],
    ['corrupt', xhr => xhr.finish(200, new Blob(['bad!']))],
    ['corrupt', xhr => xhr.finish(200, new Blob(['X']))],
    ['corrupt', xhr => xhr.onprogress({ loaded: 5 })]
  ];
  const late = [];
  for (const [phase, fail] of attempts) {
    const lease = download.acquire(scope);
    const xhr = requests.at(-1);
    late.push(xhr.onload, xhr.ontimeout, xhr.onerror);
    fail(xhr);
    await assert.rejects(lease, error => error.code === 'ASSET_LOAD_FAILED' && error.cause?.phase === phase);
    assert.equal(download.status.phase, phase);
    if (phase === 'http') assert.equal(download.status.status, 503);
  }
  assert.equal(requests.at(-1).aborted, true);
  const retry = download.acquire(scope);
  for (const stale of late) stale();
  assert.equal(download.status.phase, 'loading');
  requests.at(-1).finish();
  assert.equal((await retry).value.size, bytes.length);
  assert.equal(requests.length, attempts.length + 1);
  assert.equal(download.status.phase, 'verified');
  scope.dispose();
});

test('chapter cancellation affects only the last reader and out-of-order checks cannot publish stale bytes', async t => {
  const { engine, download, requests } = await setup(t);
  const a = engine.createScope(),
    b = engine.createScope(),
    c = engine.createScope();
  const first = download.acquire(a),
    other = download.acquire(b);
  a.dispose();
  await assert.rejects(first, { code: 'ASSET_ACQUIRE_CANCELLED' });
  assert.ok(!requests[0].aborted);
  b.dispose();
  await assert.rejects(other, { code: 'ASSET_ACQUIRE_CANCELLED' });
  assert.equal(requests[0].aborted, true);
  assert.equal(download.status.phase, 'cancelled');
  const old = download.acquire(c);
  const pending = deferred();
  const slow = new Blob([bytes]);
  slow.arrayBuffer = () => pending.promise;
  requests[1].finish(200, slow);
  assert.equal(download.status.phase, 'checking');
  c.dispose();
  await assert.rejects(old, { code: 'ASSET_ACQUIRE_CANCELLED' });
  const latest = engine.createScope();
  const result = download.acquire(latest);
  requests[2].finish();
  const { value } = await result;
  pending.reject(new Error('late read failure'));
  await flush();
  assert.notEqual(value, slow);
  assert.equal(download.status.phase, 'verified');
  latest.dispose();
});

test('a reader closed before scope.use releases its cached chapter lease without disturbing the first reader', async t => {
  const { engine, download, requests } = await setup(t);
  const a = engine.createScope(),
    b = engine.createScope();
  const first = download.acquire(a);
  requests[0].finish();
  const owner = await first;

  // The manager can deliver a cached lease before acquire resumes at scope.use.
  const cached = download.acquire(b);
  b.dispose();
  await assert.rejects(cached, { code: 'SCOPE_CLOSED' });
  assert.equal(requests.length, 1);
  assert.equal(download.status.phase, 'verified');
  assert.deepEqual(new Uint8Array(await owner.value.arrayBuffer()), bytes);
  a.dispose();

  // A leaked late lease would keep the old entry alive and prevent this fresh transfer.
  const c = engine.createScope();
  const fresh = download.acquire(c);
  assert.equal(requests.length, 2);
  requests[1].finish();
  assert.equal((await fresh).value, requests[1].response);
  c.dispose();
  download.dispose();
});

test('chapter error pages and stale progress are distinct from a corrupt archive', async t => {
  const { engine, download, requests } = await setup(t);
  const scope = engine.createScope();
  const failed = download.acquire(scope);
  requests[0].status = 503;
  requests[0].onprogress({ loaded: 500 });
  requests[0].onload?.();
  await assert.rejects(failed, error => error.cause?.phase === 'http' && error.cause.cause === 503);
  assert.equal(download.status.status, 503);
  const latest = download.acquire(scope);
  const lateTimeout = requests[1].ontimeout;
  requests[1].finish();
  lateTimeout();
  assert.equal((await latest).value.size, bytes.length);
  scope.dispose();
});

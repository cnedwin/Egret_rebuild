// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { setTimeout as wait } from 'node:timers/promises';
import test from 'node:test';
import { createGameCloud } from '../cloud.mjs';
import { createNativeGameCloud } from '../cloud-native.mjs';

const url = 'https://game.example.invalid/lobby';
const login = { session: 'a'.repeat(32), playerId: 'me', expiresAt: 100, rooms: [] };
const credential = 'f'.repeat(64);
const empty = { items: [], next: null };
const item = n => ({ kind: 'message', id: String(n), messageId: String(n), senderId: 'friend' });

async function until(test) {
  for (let i = 0; i < 200; i++) {
    if (test()) return;
    await wait(10);
  }
  assert.fail('Live SDK deadline');
}

function setup(t, inbox) {
  const sockets = [], requests = [];
  const cloud = createGameCloud({ url, async request(path, token, body, signal) {
    if (path.endsWith('/login')) return { status: 200, data: login };
    requests.push({ path, token, body, signal });
    return { status: 200, data: await inbox(body) };
  }, createSocket(address) {
    const ws = { address, sent: [], send(text) { this.sent.push(text); }, close() { this.closed = true; } };
    sockets.push(ws);
    queueMicrotask(() => ws.onopen?.());
    return ws;
  } });
  t.after(() => cloud.dispose());
  return { cloud, sockets, requests };
}

test('single watch validates the first frame, coalesces hints and aborts an outstanding inbox read', async t => {
  let complete;
  const { cloud, sockets, requests } = setup(t, () => new Promise(resolve => { complete = resolve; }));
  const pages = [];
  const watch = () => cloud.watchSocial({ onChange: p => pages.push(p) });
  assert.throws(watch, { code: 'CLOUD_UNAUTHORIZED' });
  await cloud.login(credential);
  assert.throws(() => cloud.watchSocial({ session: login.session, onChange() {} }), { code: 'INVALID_CLOUD_REQUEST' });
  const sub = watch();
  assert.throws(watch, { code: 'CLOUD_BUSY' });
  await until(() => sockets[0]?.sent.length);
  const socket = sockets[0];
  assert.equal(socket.address, 'wss://game.example.invalid/lobby/live');
  assert.deepEqual(socket.sent, [JSON.stringify({ session: login.session })]);
  socket.onmessage({ data: 'ready' });
  for (let i = 0; i < 100; i++) socket.onmessage({ data: 'changed' });
  await until(() => requests.length);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].token, login.session);
  assert.deepEqual(requests[0].body, { limit: 50 });
  complete(empty);
  await until(() => requests.length === 2);
  assert.equal(pages.length, 1);
  sub.dispose();
  sub.dispose();
  assert.ok(socket.closed && sub.isDisposed && requests[1].signal.aborted);
  complete({ items: [item(1)], next: null });
  await wait(10);
  assert.equal(pages.length, 1);
});

test('reconnect backfills older pages and session replacement fences late callbacks', async t => {
  let first = true;
  const { cloud, sockets } = setup(t, ({ before }) => {
    if (first) { first = false; return empty; }
    if (before === '2') return { items: [item(1)], next: null };
    return { items: Array.from({ length: 50 }, (_, i) => item(51 - i)), next: '2' };
  });
  await cloud.login(credential);
  const pages = [];
  const sub = cloud.watchSocial({ onChange: p => pages.push(p) });
  await until(() => sockets[0]?.sent.length);
  const stale = sockets[0].onmessage;
  stale({ data: 'ready' });
  await until(() => pages.length === 1);
  sockets[0].onclose();
  await until(() => sockets[1]?.sent.length);
  stale({ data: 'unauthorized' });
  sockets[1].onmessage({ data: 'ready' });
  await until(() => pages.length === 3);
  assert.deepEqual(pages.map(p => [p.reason, p.items.length]), [['ready', 0], ['resumed', 50], ['resumed', 1]]);
  assert.equal(pages[2].items[0].id, '1');
  await cloud.login(credential);
  assert.ok(sub.isDisposed && sockets[1].closed);
});

test('authorization loss retires the session without handing raw frames to the game', async t => {
  const { cloud, sockets } = setup(t, () => empty);
  await cloud.login(credential);
  const errors = [], pages = [];
  const sub = cloud.watchSocial({ onChange: p => pages.push(p), onError: error => errors.push(error.code) });
  await until(() => sockets[0]?.sent.length);
  sockets[0].onmessage({ data: 'unauthorized' });
  await assert.rejects(cloud.inbox({}), { code: 'CLOUD_UNAUTHORIZED' });
  assert.deepEqual(errors, ['CLOUD_UNAUTHORIZED']);
  assert.deepEqual(pages, []);
  assert.ok(sub.isDisposed && sockets[0].closed);
});

test('RSDK live sessions use the packaged WSS policy and the existing HTTP adapter', async t => {
  const calls = [], pages = [];
  let closed = false, sent = false;
  const network = {
    async request(path) {
      return { status: 200, bytes: Buffer.from(JSON.stringify(path.endsWith('/login') ? login : empty)) };
    },
    async capabilities() { return { webSocket: true, webSocketRedirects: 'reject' }; },
    async connect(address, { allowText, signal }) {
      calls.push([address, allowText]);
      return {
        async sendText(text) { calls.push(JSON.parse(text)); },
        async receiveText() {
          if (!sent) { sent = true; return { done: false, text: 'ready' }; }
          await new Promise(resolve => signal.addEventListener('abort', resolve, { once: true }));
          return { done: true };
        },
        async close() { closed = true; }
      };
    }
  };
  const cloud = createNativeGameCloud(network, { url });
  t.after(() => cloud.dispose());
  await cloud.login(credential);
  const sub = cloud.watchSocial({ onChange: p => pages.push(p) });
  await until(() => pages.length);
  assert.deepEqual(calls, [['wss://game.example.invalid/lobby/live', true], { session: login.session }]);
  sub.dispose();
  await until(() => closed);
  network.capabilities = async () => ({ webSocket: true, webSocketRedirects: 'follow' });
  const errors = [];
  const refused = cloud.watchSocial({ onChange() {}, onError: e => errors.push(e.code) });
  await until(() => errors.length);
  assert.deepEqual(errors, ['NATIVE_GAME_WSS_UNAVAILABLE']);
  assert.equal(calls.length, 2);
  assert.ok(refused.isDisposed);
});

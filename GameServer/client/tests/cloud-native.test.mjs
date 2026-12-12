// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import { createPlayerNetwork } from '../../../runtime-sdk/project/network.mjs';
import { createNativeGameCloud } from '../cloud-native.mjs';

const url = 'https://game.example.invalid/lobby';
const credential = 'a'.repeat(64);
const session = 'b'.repeat(32);
const login = { playerId: 'p', session, expiresAt: 100, rooms: [] };
const json = body => Buffer.from(JSON.stringify(body));

test('RSDK sends exact UTF-8 JSON and one bearer through the packaged player network', async t => {
  const sent = [];
  const network = createPlayerNetwork({
    async call(action, packet, signal) {
      sent.push({ action, packet, signal });
      const { data } = JSON.parse(Buffer.from(packet.body, 'base64'));
      const body = [login, { slot: 3, version: '1', data }, { ok: true }][sent.length - 1];
      return { status: 200, body: json(body).toString('base64') };
    }
  });
  const cloud = createNativeGameCloud(network, { url });
  t.after(() => cloud.dispose());
  const sample = 'A %25 %EF 雪 é 🪷 \u0000 \n"\\';
  const bytes = json({ slot: 3, version: '0', data: { sample } }).length;
  const data = { sample: sample + 'x'.repeat(16384 - bytes) };
  await cloud.login(credential);
  assert.deepEqual(await cloud.writeSave(3, '0', data), { slot: 3, version: '1', data });
  await assert.rejects(cloud.writeSave(3, '1', { sample: data.sample + 'x' }), { code: 'SAVE_TOO_LARGE' });
  await cloud.logout();
  assert.equal(sent.length, 3);
  for (const [i, { action, packet, signal }] of sent.entries()) {
    assert.equal(action, 'network.request');
    assert.equal(signal.aborted, false);
    assert.deepEqual(packet, {
      op: 'http', url: url + '/' + ['login', 'writeSave', 'logout'][i],
      method: 'POST', contentType: 'application/json',
      headers: { authorization: 'Bearer ' + (i === 0 ? credential : session) },
      body: json(i === 1 ? { slot: 3, version: '0', data } : {}).toString('base64')
    });
  }
});

test('native responses reject malformed UTF-8, invalid JSON, redirects and a byte beyond 64 KiB', async t => {
  let response;
  const cloud = createNativeGameCloud({ async request() { return response; } }, { url });
  t.after(() => cloud.dispose());
  const exact = Buffer.concat([json(login), Buffer.alloc(65536 - json(login).length, 32)]);
  for (const bytes of [Buffer.concat([exact, Buffer.of(32)]), [], Buffer.of(123), ...[
    [0x80], [0xc0, 0xaf], [0xe0, 0x80, 0x80], [0xed, 0xa0, 0x80], [0xf4, 0x90, 0x80, 0x80], [0xf0, 0x90]
  ].map(bad => Buffer.concat([Buffer.from('{"extra":"'), Buffer.from(bad), Buffer.from('",'), json(login).subarray(1)]))]) {
    response = { status: 200, bytes };
    await assert.rejects(cloud.login(credential), { code: 'INVALID_CLOUD_RESPONSE' });
  }
  response = { status: 302, bytes: exact };
  await assert.rejects(cloud.login(credential), { code: 'INVALID_CLOUD_RESPONSE' });
  response = { status: 200, bytes: exact };
  assert.equal((await cloud.login(credential)).playerId, login.playerId);
  response = { status: 409, bytes: Buffer.of(255) };
  await assert.rejects(cloud.deleteSave(0, '1'), { code: 'SAVE_CONFLICT' });
});

test('a native cloud requires an explicit player network and cancels its own pending call', async () => {
  assert.throws(() => createNativeGameCloud({}, { url }), { code: 'NATIVE_GAME_HTTP_UNAVAILABLE' });
  let signal;
  const network = {
    request(_, options) {
      signal = options.signal;
      return new Promise(resolve => signal.addEventListener('abort', () => resolve({ status: 200, bytes: json(login) })));
    }
  };
  assert.throws(() => createNativeGameCloud(network, { url: 'http://game.example.invalid/lobby' }),
    { code: 'INVALID_CLOUD_OPTIONS' });
  const cloud = createNativeGameCloud(network, { url });
  const pending = cloud.login(credential);
  cloud.dispose();
  await assert.rejects(pending, { code: 'CLOUD_DISPOSED' });
  assert.equal(signal.aborted, true);
});

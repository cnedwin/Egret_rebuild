// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import { EgretError } from '@egret/engine';
import { createGameCloud } from '../cloud.mjs';

const url = 'https://game.example.invalid:443/lobby';
const credential = 'a'.repeat(64);
const session = 'b'.repeat(32);
const account = { playerId: 'player_1', expiresAt: 100, rooms: [] };
const login = { ...account, session };
const ok = data => ({ status: 200, data });
const code = expected => error => error instanceof EgretError && error.code === expected && !error.cause
  && ![session, credential].some(secret => (String(error) + JSON.stringify(error)).includes(secret));

async function setup(t, request) {
  const cloud = createGameCloud({ url, request: (path, key, body, signal) =>
    path === url + '/login' ? Promise.resolve(ok(login)) : request(path, key, body, signal) });
  t.after(() => cloud.dispose());
  await cloud.login(credential);
  return cloud;
}

test('one private session reads, writes, deletes and signs out without exposing either bearer', async t => {
  const calls = [];
  const replies = [login, { slot: 7, version: '0', data: null },
    { slot: 7, version: '1', data: { team: ['白鹭', false, 0, null] } },
    { slot: 7, version: '2', data: null }, { ok: true }];
  const cloud = createGameCloud({ url, async request(path, key, body, signal) {
    calls.push([path, key, body, signal.aborted]);
    return ok(replies[calls.length - 1]);
  } });
  t.after(() => cloud.dispose());
  await assert.rejects(cloud.readSave(7), code('CLOUD_UNAUTHORIZED'));
  assert.deepEqual(await cloud.login(credential), account);
  assert.ok(!JSON.stringify(cloud).includes(session));
  assert.deepEqual(await cloud.readSave(7), replies[1]);
  const value = { team: ['白鹭', false, 0, null] };
  const saved = cloud.writeSave(7, '0', value);
  value.team[0] = 'changed';
  assert.deepEqual(await saved, replies[2]);
  assert.deepEqual(await cloud.deleteSave(7, '1'), replies[3]);
  await cloud.logout();
  await cloud.logout();
  await assert.rejects(cloud.readSave(7), code('CLOUD_UNAUTHORIZED'));
  assert.deepEqual(calls, [
    [url + '/login', credential, {}, false],
    [url + '/readSave', session, { slot: 7 }, false],
    [url + '/writeSave', session, { slot: 7, version: '0', data: replies[2].data }, false],
    [url + '/writeSave', session, { slot: 7, version: '1', data: null }, false],
    [url + '/logout', session, {}, false]
  ]);
});

test('require an exact HTTPS lobby, fixed login proof, slot and decimal revision before transport', async t => {
  for (const options of [
    ...['http://game.example.invalid/lobby', 'https://user@host/lobby', 'https://host:65536/lobby',
      'https://host:0/lobby', 'https://host../lobby', url + '?token', url + '/', url + '#foo'].map(url => ({ url })),
    { url, request: false }, { url, timeoutMs: 0 }, { url, timeoutMs: 60001 }
  ]) assert.throws(() => createGameCloud(options), code('INVALID_CLOUD_OPTIONS'));
  let called = false;
  const cloud = await setup(t, () => { called = true; });
  for (const invalid of [session, '', credential + '\r', 'x'.repeat(64), [credential]]) {
    await assert.rejects(cloud.login(invalid), code('INVALID_CREDENTIAL'));
  }
  for (const slot of [8, -1, 0.5, '0', null]) await assert.rejects(cloud.readSave(slot), code('INVALID_SAVE'));
  for (const version of [1, '01', '', '-1', '1e1', '9223372036854775808']) {
    await assert.rejects(cloud.writeSave(0, version, {}), code('INVALID_SAVE'));
    await assert.rejects(cloud.deleteSave(0, version), code('INVALID_SAVE'));
  }
  assert.equal(called, false);
});

test('only plain JSON objects are saved, with an exact 16 KiB UTF-8 request budget', async t => {
  let calls = 0;
  const cloud = await setup(t, async (_, key, body) => {
    calls++;
    return ok({ ...body, version: '1' });
  });
  const cycle = {};
  cycle.self = cycle;
  for (const data of [cycle, null, 3, [], new Date(), { value: NaN }, { deep: [undefined] }, { v: BigInt(1) },
    { get level() { throw Error(credential); } }, { toJSON() { return {}; } }]) {
    await assert.rejects(cloud.writeSave(0, '0', data), code('INVALID_SAVE'));
  }
  const n = Buffer.byteLength(JSON.stringify({ slot: 0, version: '0', data: { label: '白鹭🪷' } }));
  const label = '白鹭🪷' + 'a'.repeat(16384 - n);
  assert.equal((await cloud.writeSave(0, '0', { label })).data.label, label);
  await assert.rejects(cloud.writeSave(0, '0', { label: label + 'a' }), code('SAVE_TOO_LARGE'));
  assert.equal(calls, 1);
});

test('malformed replies, mismatched saves and provider errors never expose secrets', async t => {
  let reply;
  const cloud = createGameCloud({ url, async request() {
    if (reply instanceof Error) throw reply;
    return reply;
  } });
  t.after(() => cloud.dispose());
  for (const change of [{ playerId: '' }, { session: credential }, { expiresAt: 0 }, { rooms: null }]) {
    reply = ok({ ...login, ...change });
    await assert.rejects(cloud.login(credential), code('INVALID_CLOUD_RESPONSE'));
  }
  reply = ok(login);
  await cloud.login(credential);
  const save = { slot: 1, version: '1', data: {} };
  for (const change of [{ slot: 0 }, { version: 1 }, { version: '01' }, { version: '0' },
    { version: '9223372036854775808' }, { data: [] }, { token: credential }]) {
    reply = ok({ ...save, ...change });
    await assert.rejects(cloud.readSave(1), code('INVALID_CLOUD_RESPONSE'));
  }
  reply = ok(save);
  await assert.rejects(cloud.writeSave(1, '1', {}), code('INVALID_CLOUD_RESPONSE'));
  await assert.rejects(cloud.deleteSave(1, '0'), code('INVALID_CLOUD_RESPONSE'));
  reply = new Error(credential);
  await assert.rejects(cloud.readSave(1), code('CLOUD_UNAVAILABLE'));
  for (const [status, error] of [[409, 'SAVE_CONFLICT'], [413, 'SAVE_TOO_LARGE'], [503, 'CLOUD_UNAVAILABLE'],
    [403, 'CLOUD_FORBIDDEN'], [429, 'CLOUD_BUSY'], [401, 'CLOUD_UNAUTHORIZED']]) {
    reply = { status, data: { session } };
    await assert.rejects(cloud.writeSave(1, '0', {}), code(error));
  }
  reply = ok(save);
  await assert.rejects(cloud.readSave(1), code('CLOUD_UNAUTHORIZED'));
});

test('re-login and disposal cancel unresolved transports and cannot adopt late sessions', async t => {
  const delayed = Promise.withResolvers();
  const signals = [];
  let attempts = 0;
  const cloud = createGameCloud({ url, async request(path, key, body, signal) {
    signals.push(signal);
    if (path === url + '/login' && ++attempts > 1) return ok(login);
    if (body.slot === 0) return key === session ? ok({ slot: 0, version: '0', data: null }) : { status: 401 };
    return delayed.promise;
  } });
  t.after(() => cloud.dispose());
  const first = assert.rejects(cloud.login(credential), code('CLOUD_CANCELLED'));
  await cloud.login(credential);
  await first;
  assert.ok(signals[0].aborted);
  const old = assert.rejects(cloud.readSave(1), code('CLOUD_CANCELLED'));
  await cloud.login(credential);
  await old;
  delayed.resolve(ok({ ...login, session: 'f'.repeat(32) }));
  await cloud.readSave(0);
  const blocked = await setup(t, () => new Promise(() => {}));
  const pending = assert.rejects(blocked.readSave(7), code('CLOUD_DISPOSED'));
  blocked.dispose();
  blocked.dispose();
  assert.equal(blocked.isDisposed, true);
  await pending;
  await assert.rejects(blocked.login(credential), code('CLOUD_DISPOSED'));
});

test('logout clears local state on failure and a transport ignoring cancellation still times out', async t => {
  const cloud = await setup(t, async () => { throw Error(session); });
  await assert.rejects(cloud.logout(), code('CLOUD_UNAVAILABLE'));
  await assert.rejects(cloud.readSave(0), code('CLOUD_UNAUTHORIZED'));
  let observed;
  const timed = createGameCloud({ url, timeoutMs: 5, request(_, key, body, signal) {
    observed = signal;
    return new Promise(() => {});
  } });
  t.after(() => timed.dispose());
  await assert.rejects(timed.login(credential), code('CLOUD_TIMEOUT'));
  assert.equal(observed.aborted, true);
});

test('login projects seat summaries and one scoped grant without rotating the cloud session', async t => {
  const room = { roomId: 'table', seat: 'p1', status: 'waiting' };
  const grant = { roomId: 'table', seat: 'p1', game: 'buzzer', grant: 'table.seat.login', expiresAt: 123 };
  let result = grant;
  const calls = [];
  const cloud = createGameCloud({ url, async request(path, key, body) {
    calls.push([path, key, body]);
    if (path === url + '/login') return ok({ ...login, rooms: [{ ...room, watchCode: 'private', joinCode: 'private' }] });
    if (path === url + '/readSave') return ok({ slot: 0, version: '0', data: null });
    return ok(result);
  } });
  t.after(() => cloud.dispose());
  assert.deepEqual(await cloud.login(credential), { ...account, rooms: [room] });
  assert.deepEqual(await cloud.getRoomGrant(room.roomId), grant);
  await cloud.readSave(0);
  assert.deepEqual(calls.slice(1), [
    [url + '/grant', session, { roomId: room.roomId }],
    [url + '/readSave', session, { slot: 0 }]
  ]);
  await assert.rejects(cloud.getRoomGrant('../login'), code('INVALID_JOIN'));
  for (const change of [{ roomId: 'other' }, { seat: 'p3' }, { expiresAt: 0 }, { game: '' },
    { grant: 'invalid\n' }, { grant: session }, { tickets: [] }]) {
    result = { ...grant, ...change };
    await assert.rejects(cloud.getRoomGrant(room.roomId), code('INVALID_CLOUD_RESPONSE'));
  }
});

test('a retired session cannot return an in-flight save once any call observes 401', async t => {
  const held = Promise.withResolvers();
  let signal;
  const cloud = await setup(t, async (path, token, body, cancellation) => {
    if (body.slot === 1) return { status: 401 };
    signal = cancellation;
    return held.promise;
  });
  const stale = assert.rejects(cloud.readSave(0), code('CLOUD_CANCELLED'));
  await assert.rejects(cloud.readSave(1), code('CLOUD_UNAUTHORIZED'));
  held.resolve(ok({ slot: 0, version: '1', data: { obsolete: true } }));
  await stale;
  assert.ok(signal.aborted);
});

test('the per-client request limit applies before dispatch and disposal retires all active calls', async t => {
  let count = 0;
  const cloud = await setup(t, async () => { count++; return new Promise(() => {}); });
  const pending = Array.from({ length: 16 }, () => assert.rejects(cloud.readSave(0), code('CLOUD_DISPOSED')));
  await assert.rejects(cloud.readSave(0), code('CLOUD_BUSY'));
  assert.equal(count, 16);
  cloud.dispose();
  await Promise.all(pending);
});

test('reject symbol keys and hidden data at any level instead of silently omitting save properties', async t => {
  const cloud = await setup(t, async (_, key, body) => ok({ ...body, version: '1' }));
  const hidden = { value: 21, enumerable: false };
  for (const data of [
    { [Symbol('level')]: 2 },
    { items: Object.defineProperty(['x'], '0', hidden) },
    { nested: Object.defineProperty({ name: 'hero' }, 'hp', hidden) },
    { scores: Object.assign([1, 2], { [Symbol('bonus')]: 3 }) }
  ]) await assert.rejects(cloud.writeSave(0, '0', data), code('INVALID_SAVE'));
});

test('write receipts bind the original snapshot despite adapter edits and accept reordered object keys', async t => {
  const original = { score: 0, cards: [{ hp: 1, name: 'hero' }, '白鹭', null] };
  let respond = () => ({ cards: [{ name: 'hero', hp: 1 }, '白鹭', null], score: 0 });
  const cloud = await setup(t, async (_, key, body) => ok({ slot: 1, version: '1', data: respond(body.data) }));
  assert.deepEqual((await cloud.writeSave(1, '0', original)).data, original);
  for (respond of [
    data => ({ ...data, score: false }),
    data => ({ ...data, cards: [...data.cards].reverse() }),
    data => ({ ...data, cards: [{ hp: 1, title: 'hero' }, '白鹭', null] }),
    data => { data.cards[0].hp = 0; return data; },
    data => ({ ...data, newKey: 1 })
  ]) await assert.rejects(cloud.writeSave(1, '0', original), code('INVALID_CLOUD_RESPONSE'));
  assert.equal(original.cards[0].hp, 1);
});

const linkCode = 'c'.repeat(64);
const device = { deviceId: '1'.repeat(32), createdAt: 30 };
const linked = { credential: 'd'.repeat(64), deviceId: device.deviceId };

test('device enrollment uses a one-time bearer, explicit login and an ID-only revocation', async t => {
  const calls = [];
  const link = { linkCode, expiresAt: 120 };
  const replies = [login, link, linked, { devices: [device] }, { ok: true }, login];
  function client() {
    const cloud = createGameCloud({ url, async request(path, key, body) {
      calls.push([path, key, body]);
      return ok(replies[calls.length - 1]);
    } });
    t.after(() => cloud.dispose());
    return cloud;
  }
  const primary = client(), phone = client();
  await primary.login(credential);
  assert.deepEqual(await primary.linkDevice(), link);
  assert.deepEqual(await phone.claimDevice(linkCode), linked);
  await assert.rejects(phone.listDevices(), code('CLOUD_UNAUTHORIZED'));
  assert.deepEqual(await primary.listDevices(), [device]);
  assert.equal(await primary.revokeDevice(device.deviceId), undefined);
  await phone.login(linked.credential);
  assert.deepEqual(calls, [
    [url + '/login', credential, {}], [url + '/linkDevice', session, {}],
    [url + '/claimDevice', linkCode, {}], [url + '/devices', session, {}],
    [url + '/revokeDevice', session, { deviceId: device.deviceId }], [url + '/login', linked.credential, {}]
  ]);
});

test('device credentials and IDs have distinct, closed shapes and bounded listings', async t => {
  let reply;
  const cloud = await setup(t, async () => ok(reply));
  for (const invalid of [session, linkCode.toUpperCase(), [linkCode], '']) {
    await assert.rejects(cloud.claimDevice(invalid), code('INVALID_LINK_CODE'));
  }
  for (const invalid of [credential, 'G'.repeat(32), '', null]) {
    await assert.rejects(cloud.revokeDevice(invalid), code('INVALID_DEVICE_ID'));
  }
  for (reply of [{ linkCode, expiresAt: 0 }, { linkCode: session, expiresAt: 2 }, { linkCode, expiresAt: 2, session }]) {
    await assert.rejects(cloud.linkDevice(), code('INVALID_CLOUD_RESPONSE'));
  }
  for (reply of [{ ...linked, credential: linkCode }, { ...linked, deviceId: session }, { ...linked, session },
    { ...linked, credential: linked.credential.toUpperCase() }]) {
    await assert.rejects(cloud.claimDevice(linkCode), code('INVALID_CLOUD_RESPONSE'));
  }
  const seven = Array.from({ length: 7 }, (_, i) => ({ deviceId: String(i).repeat(32), createdAt: 1 }));
  reply = { devices: seven };
  assert.deepEqual(await cloud.listDevices(), seven);
  for (reply of [{ devices: [...seven, { deviceId: '7'.repeat(32), createdAt: 1 }] }, { devices: [device, device] },
    { devices: [{ ...device, credential }] }, { devices: [{ ...device, createdAt: 0 }] }, { devices: [], session }]) {
    await assert.rejects(cloud.listDevices(), code('INVALID_CLOUD_RESPONSE'));
  }
  for (reply of [{ ok: false }, { ok: true, session }]) {
    await assert.rejects(cloud.revokeDevice(device.deviceId), code('INVALID_CLOUD_RESPONSE'));
  }
});

test('only save routes report save errors and disabled services keep their 404 semantics', async t => {
  for (const [status, general, save] of [
    [400, 'INVALID_CLOUD_REQUEST', 'INVALID_SAVE'],
    [409, 'CLOUD_CONFLICT', 'SAVE_CONFLICT'],
    [413, 'INVALID_CLOUD_REQUEST', 'SAVE_TOO_LARGE'],
    [404, 'CLOUD_UNAVAILABLE', 'CLOUD_UNAVAILABLE']
  ]) {
    let signedIn = false;
    const cloud = createGameCloud({ url, async request(path) {
      if (!signedIn && path === url + '/login') {
        signedIn = true;
        return ok(login);
      }
      return { status };
    } });
    t.after(() => cloud.dispose());
    await cloud.login(credential);
    await assert.rejects(cloud.getRoomGrant('queued'), code(general));
    await assert.rejects(cloud.linkDevice(), code(general));
    await assert.rejects(cloud.claimDevice(linkCode), code(general));
    await assert.rejects(cloud.listDevices(), code(general));
    await assert.rejects(cloud.revokeDevice(device.deviceId), code(general));
    await assert.rejects(cloud.readSave(0), code(save));
    await assert.rejects(cloud.writeSave(0, '0', {}), code(save));
    await assert.rejects(cloud.logout(), code(general));
    await assert.rejects(cloud.login(credential), code(general));
    await assert.rejects(cloud.claimLogin(linkCode), code(status === 404 ? 'CLOUD_NOT_FOUND' : general));
  }
});

test('failed claims cannot invalidate an active login, expose proof or bypass cancellation', async t => {
  const held = Promise.withResolvers();
  let signal, status = 401;
  const cloud = await setup(t, async (path, key, body, cancellation) => {
    if (path === url + '/devices') return ok({ devices: [] });
    if (status === 401) return { status, data: linked };
    if (status === 500) throw Error(linkCode + linked.credential);
    signal = cancellation;
    return held.promise;
  });
  for (const [value, expected] of [[401, 'CLOUD_UNAUTHORIZED'], [500, 'CLOUD_UNAVAILABLE']]) {
    status = value;
    await assert.rejects(cloud.claimDevice(linkCode), error => code(expected)(error)
      && ![linkCode, linked.credential].some(secret => (String(error) + JSON.stringify(error)).includes(secret)));
    assert.deepEqual(await cloud.listDevices(), []);
  }
  status = 200;
  const delayed = assert.rejects(cloud.claimDevice(linkCode), code('CLOUD_CANCELLED'));
  await cloud.login(credential);
  await delayed;
  assert.ok(signal.aborted);
  held.resolve(ok(linked));
  assert.deepEqual(await cloud.listDevices(), []);
});

test('multi-player login and grants preserve numbered seats across device changes', async t => {
  let seat = 'p16', game = 'buzzer';
  const cloud = createGameCloud({ url, async request(path) {
    if (path === url + '/login') return ok({ ...login, rooms: [{ roomId: 'quiz', seat, status: 'matched' }] });
    return ok({ game, roomId: 'quiz', seat, grant: 'quiz.login', expiresAt: 200 });
  } });
  t.after(() => cloud.dispose());
  const current = await cloud.login(credential);
  assert.equal(current.rooms[0].seat, seat);
  current.rooms[0].seat = 'p1';
  assert.equal((await cloud.getRoomGrant('quiz')).seat, 'p16');
  seat = 'p1';
  await assert.rejects(cloud.getRoomGrant('quiz'), code('INVALID_CLOUD_RESPONSE'));
  seat = 'p10';
  await cloud.login(credential);
  assert.equal((await cloud.getRoomGrant('quiz')).seat, seat);
  game = 'dribble';
  await assert.rejects(cloud.getRoomGrant('quiz'), code('INVALID_CLOUD_RESPONSE'));
  for (seat of ['p0', 'p01', 'p17', 'P11', 'p10 ', 'teamA', 10, ['p12']]) {
    await assert.rejects(cloud.login(credential), code('INVALID_CLOUD_RESPONSE'));
  }
});

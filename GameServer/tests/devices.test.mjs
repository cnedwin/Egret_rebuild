// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test as nodeTest } from 'node:test';
import { fixture, url } from './cloud-fixture.mjs';

const test = process.env.EGS_TEST_LOBBY === '1' && process.env.EGS_TEST_DATABASE_URL ? nodeTest : nodeTest.skip;
const options = { timeout: 20000 };
const fields = (row, keys) => Object.keys(row).sort().join(',') === keys;
const secret = value => typeof value === 'string' && /^[0-9a-f]{64}$/i.test(value);

test('one primary link restores a save across devices and revocation retires a live session in another lobby',
  options, async t => {
    const { start, a } = await fixture(t);
    const first = await start();
    const primary = first.client(), device = first.client();
    await primary.login(a);
    const save = await primary.writeSave(2, '0', { chapter: 4 });
    const { linkCode, expiresAt } = await primary.linkDevice();
    assert.ok(secret(linkCode) && Number.isSafeInteger(expiresAt) && expiresAt > Date.now() / 1000);
    const { credential, deviceId } = await device.claimDevice(linkCode);
    assert.ok(secret(credential) && credential !== linkCode && credential !== a && /^[a-f0-9]{32}$/i.test(deviceId));
    assert.ok((await device.login(credential)).playerId === 'a');
    await assert.rejects(primary.readSave(2), { code: 'CLOUD_UNAUTHORIZED' });
    assert.deepEqual(await device.readSave(2), save);
    const updated = await device.writeSave(2, save.version, { chapter: 5 });
    for (const call of [() => device.linkDevice(), () => device.listDevices(), () => device.revokeDevice(deviceId)]) {
      await assert.rejects(call(), { code: 'CLOUD_FORBIDDEN' });
    }
    await first.stop();

    const restarted = await start();
    const { session } = await restarted.post(credential, 'login', {});
    const { roomId } = await restarted.post(session, 'create', { requestId: 'first' });
    await restarted.post(session, 'grant', { roomId });
    assert.deepEqual(await restarted.post(session, 'readSave', { slot: 2 }), updated);
    const writer = await start();
    const secondSession = (await writer.post(credential, 'login', {})).session;
    const owner = (await start()).client();
    await owner.login(a);
    const rows = await owner.listDevices();
    assert.ok(rows.length === 1 && fields(rows[0], 'createdAt,deviceId') && rows[0].deviceId === deviceId
      && Number.isSafeInteger(rows[0].createdAt) && rows[0].createdAt > 0);
    await restarted.post(session, 'friends', {});
    await restarted.post(session, 'seasons', { boardId: 'test' });
    await owner.revokeDevice(deviceId);
    await owner.revokeDevice(deviceId);
    await restarted.post(session, 'friendRequest', { playerId: 'b' }, 401);
    await restarted.post(session, 'seasons', { boardId: 'test' }, 401);
    assert.deepEqual(await owner.friends({}), { items: [], next: null });
    assert.equal((await owner.listDevices()).length, 0);
    // Check the old token directly, independent of the SDK's local 401 handling.
    await restarted.post(session, 'grant', { roomId }, 401);
    await restarted.post(session, 'readSave', { slot: 2 }, 401);
    // The writer has not received a rejection yet. Its first call must also fail.
    await writer.post(secondSession, 'writeSave', { ...updated, data: null }, 401);
    await restarted.post(credential, 'login', {}, 401);
    assert.deepEqual(await owner.readSave(2), updated);
  });

test('two processes can redeem one code only once and cannot use a different game or bearer type',
  options, async t => {
    const { start, a, phone, b } = await fixture(t);
    const left = await start(), right = await start(), other = await start(randomUUID());
    const { session } = await left.post(a, 'login', {});
    await left.post(session, 'linkDevice', { playerId: 'b' }, 400);
    await left.post(session, 'devices', { playerId: 'b' }, 400);
    await left.post(session, 'revokeDevice', { deviceId: 'bad' }, 400);
    const link = await left.post(session, 'linkDevice', {});
    assert.ok(fields(link, 'expiresAt,linkCode') && secret(link.linkCode));
    await other.post(link.linkCode, 'claimDevice', {}, 401);
    const removed = await start(undefined, 'a');
    await removed.post(link.linkCode, 'claimDevice', {}, 401);
    await left.post(link.linkCode, 'claimDevice', { playerId: 'b' }, 400);
    await left.post(link.linkCode, 'login', {}, 401);
    await left.post(a, 'claimDevice', {}, 401);

    const replies = await Promise.all([left, right].map(lobby => lobby.request(url + '/claimDevice', link.linkCode, {})));
    assert.deepEqual(replies.map(r => r.status).sort(), [200, 401]);
    const claimed = replies.find(r => r.status === 200).data;
    assert.ok(fields(claimed, 'credential,deviceId') && secret(claimed.credential));
    const { credential, deviceId } = claimed;
    await right.post(link.linkCode, 'claimDevice', {}, 401);
    await other.post(credential, 'login', {}, 401);
    await removed.post(credential, 'login', {}, 401);
    await left.post(credential, 'claimDevice', {}, 401);
    const second = (await left.post(b, 'login', {})).session;
    assert.equal((await left.post(second, 'devices', {})).devices.length, 0);
    await left.post(second, 'revokeDevice', { deviceId });
    const { devices } = await left.post(session, 'devices', {});
    assert.ok(devices.length === 1 && fields(devices[0], 'createdAt,deviceId') && devices[0].deviceId === deviceId);
    assert.ok((await right.post(credential, 'login', {})).playerId === 'a');
    const extra = (await right.post(phone, 'login', {})).session;
    await right.post(extra, 'devices', {}, 403);
    await right.post(extra, 'linkDevice', {}, 403);
    await right.post(extra, 'revokeDevice', { deviceId }, 403);
    await left.post(session, 'revokeDevice', { deviceId });
  });

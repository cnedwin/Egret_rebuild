// SPDX-License-Identifier: Apache-2.0
// Admission verifies a credential before it reads storage. A relay in front of
// PostgreSQL counts the bytes a node sends while forged credentials arrive.
import assert from 'node:assert/strict';
import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import net from 'node:net';
import test from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import { connect, startService } from './support.mjs';

const database = process.env.EGS_TEST_DATABASE_URL;
const key = () => randomBytes(32).toString('hex');
const game = 'buzzer';

async function relay(t, target) {
  const sockets = new Set();
  const counter = { bytes: 0 };
  const server = net.createServer(client => {
    const upstream = net.connect(Number(target.port || 5432), target.hostname);
    for (const socket of [client, upstream]) {
      sockets.add(socket);
      socket.on('error', () => {});
      socket.on('close', () => { sockets.delete(socket); client.destroy(); upstream.destroy(); });
    }
    client.on('data', chunk => { counter.bytes += chunk.length; });
    client.pipe(upstream);
    upstream.pipe(client);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => { for (const socket of sockets) socket.destroy(); server.close(); });
  const url = new URL(target.href);
  url.port = String(server.address().port);
  // A driver may close a finished statement after the reply that used it.
  const quiet = async () => {
    for (let last = -1; last !== counter.bytes; await wait(200)) last = counter.bytes;
    return counter.bytes;
  };
  return { counter, quiet, url: url.href };
}

async function post(host, action, data, expected = 200) {
  const res = await fetch(host.url + '/v1/' + action, {
    method: 'POST', headers: { authorization: 'Bearer ' + host.admin, 'content-type': 'application/json' },
    body: JSON.stringify(data)
  });
  assert.equal(res.status, expected, await res.clone().text());
  return res.json();
}

// The 0.4.3 construction: the layout bytes, then the claims, which end with the nonce.
function legacy(secret, domain, roomId, seat, expiry, layout) {
  const claims = [seat, expiry, randomBytes(16).toString('hex')].join('.');
  const mac = createHmac('sha256', secret);
  mac.update('egs-layout-v1/');
  mac.update(Buffer.from(layout));
  mac.update(`${domain}/${game}/${roomId}/${claims}`);
  return claims + '.' + mac.digest('hex');
}

test('forged credentials are refused before any storage read and 0.4.3 credentials stay valid',
  { timeout: 30000, skip: !database && 'requires EGS_TEST_DATABASE_URL' }, async t => {
    const proxy = await relay(t, new URL(database));
    const secret = key();
    const node = await startService(t, game, secret, { EGS_DATABASE_URL: proxy.url },
      ['--players', '4', '--min-players', '2', '--node-id', 'verify-first']);
    const roomId = randomUUID();
    const room = await post(node, 'rooms', { roomId });
    // New credentials name their layout before the signature.
    assert.match(room.tickets.p1, /^p1\.\d+\.[0-9a-f]{32}\.l4-2-0\.[0-9a-f]{64}$/);
    const grant = await post(node, 'grants', { roomId, seat: 'p2' });
    assert.match(grant.grant, /\.l4-2-0\.[0-9a-f]{64}$/);

    const now = Math.floor(Date.now() / 1000);
    const nonce = () => randomBytes(16).toString('hex');
    const forged = [
      `${randomUUID()}.x`,
      `${roomId}.p1.${now + 600}.${nonce()}.l4-2-0.${'0'.repeat(64)}`,
      `${randomUUID()}.p1.${now + 600}.${nonce()}.l4-2-0.${key()}`,
      `${roomId}.p1.${now + 600}.${nonce()}.l04-2-0.${key()}`,
      `${roomId}.p1.${now + 600}.${nonce()}.l99-2-0.${key()}`,
      `${roomId}.p1.${now - 1}.${nonce()}.${key()}`,
      `${roomId}.p1.${now + 7200}.${nonce()}.${key()}`,
      `${roomId}.p17.${now + 600}.${nonce()}.${key()}`,
      grant.grant.replace('.l4-2-0.', '.l3-2-0.'),
      grant.grant.slice(0, -1) + (grant.grant.endsWith('0') ? '1' : '0'),
    ];
    const before = await proxy.quiet();
    for (let round = 0; round < 40; round++) {
      const statuses = await Promise.all(forged.map(token => fetch(node.url + '/v1/session', {
        method: 'POST', headers: { authorization: 'Bearer ' + token }
      }).then(res => res.status)));
      assert.deepEqual(new Set(statuses), new Set([401]));
    }
    const ticket = room.tickets.p1.replace('.l4-2-0.', '.l2-2-0.');
    const rejected = await connect(t, { ...room, url: node.url, tickets: { p1: ticket } }, 'p1');
    assert.equal(rejected.current.error, 'INVALID_TICKET');
    assert.equal(await proxy.quiet(), before, 'a forged credential reached storage');

    // A 0.4.3 ticket for a room of the host's layout verifies without a lookup.
    const old = legacy(secret, 'egs-v1', roomId, 'p3', now + 600, [4, 2, 0]);
    const guest = await connect(t, { ...room, url: node.url, tickets: { p3: old } }, 'p3');
    assert.equal(guest.current.seat, 'p3');
    // A 0.4.3 grant for a smaller room takes one unqueued read of its layout.
    const small = randomUUID();
    await post(node, 'rooms', { roomId: small, room: { playerCount: 2, minPlayers: 2 } });
    const exchange = token => fetch(node.url + '/v1/session', {
      method: 'POST', headers: { authorization: 'Bearer ' + token }
    });
    const legacyGrant = small + '.' + legacy(secret, 'egs-login-v1', small, 'p2', now + 600, [2, 2, 0]);
    const renewed = await exchange(legacyGrant);
    assert.equal(renewed.status, 200);
    assert.match((await renewed.json()).ticket, /\.l2-2-0\.[0-9a-f]{64}$/);
    assert.equal((await exchange(legacyGrant.replace(/.$/, c => (c === '0' ? '1' : '0')))).status, 401);
    assert.equal((await exchange(grant.grant)).status, 200);
  });

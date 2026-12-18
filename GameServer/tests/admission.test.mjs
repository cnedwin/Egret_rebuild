// SPDX-License-Identifier: Apache-2.0
// Admission verifies a credential before it reads storage. A relay in front of
// PostgreSQL counts the bytes a node sends while forged credentials arrive.
import assert from 'node:assert/strict';
import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import net from 'node:net';
import test from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import { connect, server, startService } from './support.mjs';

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

// Opens a socket and sends a join for the seat, or sends nothing when seat is
// null. Resolves with the first frame, 'refused' when the upgrade failed, or
// 'closed' with the time the server took to close a silent socket.
function socket(game, seat) {
  return new Promise(resolve => {
    const ws = new WebSocket(game.url.replace('http', 'ws') + '/v1/socket');
    const start = performance.now();
    let opened = false;
    const timer = setTimeout(() => { ws.close(); resolve({ type: 'none' }); }, 8000);
    const end = frame => { clearTimeout(timer); ws.close(); resolve(frame); };
    ws.onopen = () => {
      opened = true;
      if (seat) ws.send(JSON.stringify({ version: 1, type: 'join', roomId: game.roomId, game: game.game, ticket: game.tickets[seat] }));
      else resolve({ type: 'open', ws, closed: new Promise(r => { ws.onclose = () => { clearTimeout(timer); r(performance.now() - start); }; }) });
    };
    ws.onmessage = event => { if (seat) end(JSON.parse(event.data)); };
    ws.onerror = () => { if (!opened) end({ type: 'refused' }); };
  });
}

test('sockets without a join frame hold no node connection and a joining player is admitted', { timeout: 60000 }, async t => {
  const game = await server(t);
  // More silent sockets than the node's 512 connections.
  const idle = await Promise.all(Array.from({ length: 520 }, () => socket(game, null)));
  t.after(() => { for (const row of idle) row.ws?.close(); });
  const player = await socket(game, 'p1');
  assert.equal(player.type, 'view', 'a player with a valid ticket was kept out: ' + JSON.stringify(player));
  for (const row of idle) row.ws?.close();
  // A silent socket on a quiet node is closed within the short join window.
  const quiet = await socket(game, null);
  assert.equal(quiet.type, 'open');
  const elapsed = await quiet.closed;
  assert.ok(elapsed < 3000, 'a silent socket stayed open for ' + Math.round(elapsed) + ' ms');
});

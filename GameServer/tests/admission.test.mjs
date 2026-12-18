// SPDX-License-Identifier: Apache-2.0
// Admission verifies a credential from the secret alone before it reads
// storage, except that a current credential in the 0.4.3 shape names no
// layout and may need one read of its room's layout to be verified. A relay in
// front of PostgreSQL follows what a node sends while forged credentials
// arrive, and can cut storage off.
import assert from 'node:assert/strict';
import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import net from 'node:net';
import test from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import { connect, request, server, startService } from './support.mjs';

const database = process.env.EGS_TEST_DATABASE_URL;
const key = () => randomBytes(32).toString('hex');
const game = 'buzzer';

async function relay(t, target) {
  const sockets = new Set();
  const counter = { bytes: 0, transactions: 0, layoutReads: 0 };
  const server = net.createServer(client => {
    const upstream = net.connect(Number(target.port || 5432), target.hostname);
    for (const socket of [client, upstream]) {
      sockets.add(socket);
      socket.on('error', () => {});
      socket.on('close', () => { sockets.delete(socket); client.destroy(); upstream.destroy(); });
    }
    const follow = frontend(counter);
    client.on('data', chunk => { counter.bytes += chunk.length; follow(chunk); });
    client.pipe(upstream);
    upstream.pipe(client);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  // Refuse new sessions and end open ones, as when storage goes down.
  const cut = () => { server.close(); for (const socket of sockets) socket.destroy(); };
  t.after(cut);
  const url = new URL(target.href);
  url.port = String(server.address().port);
  // A driver may close a finished statement after the reply that used it.
  const quiet = async () => {
    for (let last = -1; last !== counter.bytes; await wait(200)) last = counter.bytes;
    return counter.bytes;
  };
  return { counter, cut, quiet, url: url.href };
}

// Follow what one node session sends to PostgreSQL: a startup message without
// a type, possibly after an encryption request, then typed messages whose
// length counts itself. A transaction starts with a simple query, and a read of
// a room layout binds a prepared SELECT from egs_room_layouts.
function frontend(counter) {
  const statements = new Map();
  let pending = Buffer.alloc(0);
  let started = false;
  const strings = (body, count) => {
    const values = [];
    for (let at = 0; values.length < count; ) {
      const end = body.indexOf(0, at);
      values.push(body.toString('utf8', at, end));
      at = end + 1;
    }
    return values;
  };
  return chunk => {
    pending = Buffer.concat([pending, chunk]);
    for (;;) {
      const offset = started ? 1 : 0;
      if (pending.length < offset + 4) return;
      const end = offset + pending.readInt32BE(offset);
      if (pending.length < end) return;
      const type = started ? String.fromCharCode(pending[0]) : '';
      const body = pending.subarray(offset + 4, end);
      pending = pending.subarray(end);
      if (!started) {
        started = body.readInt32BE(0) === 196608;
      } else if (type === 'Q') {
        if (/^\s*(BEGIN|START TRANSACTION)\b/i.test(strings(body, 1)[0])) counter.transactions++;
      } else if (type === 'P') {
        const [name, text] = strings(body, 2);
        statements.set(name, text);
      } else if (type === 'B') {
        const text = statements.get(strings(body, 2)[1]) ?? '';
        if (/^\s*SELECT\b[^;]*\bFROM egs_room_layouts\b/i.test(text)) counter.layoutReads++;
      }
    }
  };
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

test('forged credentials are refused before any storage read, except a current one in the 0.4.3 shape: ' +
  '401 after one read, 503 without storage, and a flood of them leaves a live room playing; ' +
  '0.4.3 credentials stay valid',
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
    const exchange = token => fetch(node.url + '/v1/session', {
      method: 'POST', headers: { authorization: 'Bearer ' + token }
    });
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
      const statuses = await Promise.all(forged.map(token => exchange(token).then(res => res.status)));
      assert.deepEqual(new Set(statuses), new Set([401]));
    }
    const ticket = room.tickets.p1.replace('.l4-2-0.', '.l2-2-0.');
    const rejected = await connect(t, { ...room, url: node.url, tickets: { p1: ticket } }, 'p1');
    assert.equal(rejected.current.error, 'INVALID_TICKET');
    assert.equal(await proxy.quiet(), before, 'a forged credential reached storage');

    // A current forgery in the 0.4.3 shape names no layout and fails with the
    // host's, so it is refused only after one read of its room's layout: each
    // costs exactly one transaction and one read.
    const current = () => `p1.${now + 600}.${nonce()}.${key()}`;
    const cost = async refuse => {
      const { transactions, layoutReads } = proxy.counter;
      await refuse();
      return [proxy.counter.transactions - transactions, proxy.counter.layoutReads - layoutReads];
    };
    for (let round = 0; round < 3; round++) {
      const spent = await cost(async () => assert.equal((await exchange(`${roomId}.${current()}`)).status, 401));
      assert.deepEqual(spent, [1, 1]);
    }
    const socketSpent = await cost(async () => {
      const refused = await connect(t, { ...room, url: node.url, tickets: { p1: current() } }, 'p1');
      assert.equal(refused.current.error, 'INVALID_TICKET');
    });
    assert.deepEqual(socketSpent, [1, 1]);

    // A 0.4.3 ticket for a room of the host's layout verifies without a lookup.
    const old = legacy(secret, 'egs-v1', roomId, 'p3', now + 600, [4, 2, 0]);
    const guest = await connect(t, { ...room, url: node.url, tickets: { p3: old } }, 'p3');
    assert.equal(guest.current.seat, 'p3');
    // A 0.4.3 grant for a smaller room takes one unqueued read of its layout.
    const small = randomUUID();
    await post(node, 'rooms', { roomId: small, room: { playerCount: 2, minPlayers: 2 } });
    const legacyGrant = small + '.' + legacy(secret, 'egs-login-v1', small, 'p2', now + 600, [2, 2, 0]);
    const renewed = await exchange(legacyGrant);
    assert.equal(renewed.status, 200);
    assert.match((await renewed.json()).ticket, /\.l2-2-0\.[0-9a-f]{64}$/);
    assert.equal((await exchange(legacyGrant.replace(/.$/, c => (c === '0' ? '1' : '0')))).status, 401);
    assert.equal((await exchange(grant.grant)).status, 200);

    // A flood of current forgeries for the live room is answered 401 or 503
    // and costs at most one read each. The room is not suspended: it commits a
    // command sent during the flood, and both players keep their sockets
    // without an error.
    const host = await connect(t, { ...room, url: node.url }, 'p1');
    const readsBefore = proxy.counter.layoutReads;
    const flood = Array.from({ length: 64 }, () => exchange(`${roomId}.${current()}`).then(res => res.status));
    const started = await host.send(request(host, 'start'));
    const statuses = await Promise.all(flood);
    assert.equal(started.accepted, true, JSON.stringify(started));
    assert.ok(statuses.every(status => status === 401 || status === 503), statuses.join());
    const floodReads = proxy.counter.layoutReads - readsBefore;
    assert.ok(floodReads >= statuses.filter(status => status === 401).length, String(floodReads));
    assert.ok(floodReads <= flood.length, String(floodReads));
    await guest.until(frame => frame.view?.phase === 'playing');
    for (const player of [host, guest]) {
      assert.equal(player.ws.readyState, WebSocket.OPEN);
      assert.deepEqual(player.frames.filter(frame => frame.type === 'error'), []);
    }

    // Without storage the same forgery is answered 503, or ROOM_UNAVAILABLE on
    // a socket, while one refused from the secret alone still gets 401.
    proxy.cut();
    assert.equal((await exchange(`${roomId}.${current()}`)).status, 503);
    const unavailable = await connect(t, { ...room, url: node.url, tickets: { p1: current() } }, 'p1');
    assert.equal(unavailable.current.error, 'ROOM_UNAVAILABLE');
    assert.equal((await exchange(forged[1])).status, 401);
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

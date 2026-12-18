// SPDX-License-Identifier: Apache-2.0
// A session that sends faster than the room can apply its commands fills only
// its own credit. Other players keep their sockets, receipts and rejoins.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import net from 'node:net';
import { setTimeout as wait } from 'node:timers/promises';
import { connect, request, startService } from './support.mjs';

const database = process.env.EGS_TEST_DATABASE_URL;

// Relay PostgreSQL with a fixed delay each way, so commits take as long as
// they do over a network link.
async function delayed(t, link, ms) {
  const target = new URL(link), sockets = new Set();
  const server = net.createServer(client => {
    const upstream = net.connect(Number(target.port || 5432), target.hostname);
    sockets.add(client).add(upstream);
    const forward = (from, to) => from.on('data', chunk => setTimeout(() => to.write(chunk), ms));
    forward(client, upstream);
    forward(upstream, client);
    const close = () => { client.destroy(); upstream.destroy(); };
    client.on('error', close).on('close', close);
    upstream.on('error', close).on('close', close);
  });
  server.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  t.after(() => { for (const socket of sockets) socket.destroy(); server.close(); });
  const url = new URL(target.href);
  url.port = String(server.address().port);
  return url.href;
}

test('a flooding session cannot disconnect or lock out other players', { skip: !database, timeout: 60000 }, async t => {
  const node = await startService(t, 'dribble', undefined, { EGS_DATABASE_URL: await delayed(t, database, 2) });
  const roomId = 'inbox-' + randomUUID();
  const created = await fetch(node.url + '/v1/rooms', {
    method: 'POST', headers: { authorization: 'Bearer ' + node.admin }, body: JSON.stringify({ roomId })
  });
  assert.equal(created.status, 200);
  const room = { ...await created.json(), url: node.url };
  const p1 = await connect(t, room, 'p1'), p2 = await connect(t, room, 'p2');
  assert.ok((await p1.send(request(p1, 'start'))).accepted);
  await p1.until(view => view.view.phase === 'playing');

  // Four spectator sockets write commands as fast as the server reads them
  // and reconnect whenever the server closes them.
  let flooding = true;
  const flood = Promise.all([1, 2, 3, 4].map(async () => {
    while (flooding) {
      const spectator = await connect(t, room, 'spectator');
      const frame = spectator.current.type === 'view' && JSON.stringify(request(spectator, 'move', { x: 1, y: 0 }));
      while (frame && flooding && spectator.ws.readyState === WebSocket.OPEN) {
        if (spectator.ws.bufferedAmount < 1 << 20) for (let i = 0; i < 64; i++) spectator.ws.send(frame);
        await wait(1);
      }
      spectator.ws.close();
      await wait(10);
    }
  }));
  const lost = [];
  const began = Date.now();
  for (let x = 1; Date.now() - began < 4000; x = -x) {
    for (const [seat, player] of [['p1', p1], ['p2', p2]]) {
      try {
        await player.send(request(player, 'move', { x, y: 0 }));
      } catch {
        lost.push(seat + ' ' + JSON.stringify(player.current?.error ?? player.current?.type));
      }
    }
    await wait(100);
  }
  // A returning player is admitted while the flood continues.
  const again = await connect(t, room, 'p2');
  flooding = false;
  await flood;
  assert.deepEqual(lost, []);
  assert.equal(again.current.type, 'view', 'rejoin refused: ' + again.current.error);
  for (const player of [p1, again]) assert.equal(player.current.type, 'view', 'disconnected: ' + player.current.error);
});

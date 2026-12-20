// SPDX-License-Identifier: Apache-2.0
// Local JS clients. No administration credentials cross this boundary.
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { setTimeout as wait } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

async function loadClient(project) {
  // Use the same bundled Egret module as EGS preview, without an npm installation.
  const engine = pathToFileURL(resolve(project, '../Wing/vendor/egret2d/egret2d.mjs')).href;
  const hooks = registerHooks({ resolve(name, context, next) {
    return name === '@egret/engine' ? { url: engine, shortCircuit: true } : next(name, context);
  } });
  try { return await import(pathToFileURL(resolve(project, 'client/index.mjs'))); }
  finally { hooks.deregister(); }
}

async function until(predicate) {
  const deadline = performance.now() + 6000;
  while (!predicate()) {
    if (performance.now() >= deadline) throw new Error('Quest view deadline');
    await wait(10);
  }
}

async function send(room, action, payload) {
  const receipt = await room.sendCommand(action, payload);
  assert.ok(receipt.accepted, receipt.error);
}

export async function quest(project, url) {
  const { createGameClient, createGameTicketProvider } = await loadClient(project);
  const client = () => createGameClient({ url: url.replace('http:', 'ws:') + '/v1/socket' });
  const game = 'quest';

  // Test transport only. The provider still validates the returned session and its seat.
  async function request(_, grant, signal) {
    const res = await fetch(url + '/v1/session', { method: 'POST', signal, redirect: 'error',
      headers: { authorization: 'Bearer ' + grant } });
    return { status: res.status, data: res.ok ? await res.json() : undefined };
  }

  async function rejectReplay({ roomId, grant, ticket }) {
    const { status } = await request(null, grant, AbortSignal.timeout(5000));
    assert.ok([401, 403, 409, 410].includes(status), 'Old grant was not explicitly refused');
    const probe = client();
    try {
      await assert.rejects(probe.joinRoom({ roomId, game, ticket }),
        e => ['INVALID_TICKET', 'STALE_MATCH', 'STALE_GENERATION'].includes(e.code));
    } finally { probe.dispose(); }
  }

  async function play(first, second, control) {
    const sdk = client();
    const { roomId, generation } = first;
    const provider = seat => createGameTicketProvider({ ...seat, game, request,
      url: 'https://game.example.invalid/v1/session' });
    async function join(seat, getTicket) {
      const room = await sdk.joinRoom({ roomId, game, getTicket });
      assert.equal(room.snapshot.matchId, generation);
      assert.equal(room.snapshot.seat, seat);
      return room;
    }
    try {
      const p1 = await join('p1', provider(first));
      const getTicket = provider(second);
      const p2 = await join('p2', getTicket);
      const view = () => p1.snapshot.view;
      await send(p1, 'start');
      await until(() => p2.snapshot.view.phase === 'playing' && view().phase === 'playing');

      if (control) {
        // Short absence, then a second absence spanning a whole EGS bot turn.
        p2.pause();
        await wait(100);
        assert.equal(control(false, p1.snapshot), 'grace');
        await p2.resume();
        assert.equal(control(true, p2.snapshot), 'player');
        await send(p1, 'choose', { choice: view().choices[0].choice });
        await until(() => p2.snapshot.view.turn === 'p2');
        p2.pause();
        await until(() => control(false, p1.snapshot) === 'egs' && view().round === 3);
        await p2.resume();
        await until(() => control(true, p1.snapshot) === 'player');
        assert.equal(p2.snapshot.matchId, generation);
      }

      while (view().phase === 'playing') {
        const { round, turn } = view();
        const actor = turn === 'p1' ? p1 : p2;
        await until(() => actor.snapshot.view.round === round && actor.snapshot.view.choices.length);
        await send(actor, 'choose', { choice: actor.snapshot.view.choices[0].choice });
        await until(() => view().round > round || view().phase === 'finished');
      }
      assert.equal(view().phase, 'finished');
      assert.ok(view().winner);
      // Keep an unused ticket only for the next negative test. Never log either credential.
      const ticket = await getTicket(AbortSignal.timeout(5000));
      return { winner: view().winner, seq: p1.snapshot.seq, old: { roomId, grant: second.grant, ticket } };
    } finally { sdk.dispose(); }
  }

  return { play, rejectReplay };
}

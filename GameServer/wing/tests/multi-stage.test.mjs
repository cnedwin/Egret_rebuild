// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { binary } from '../../tests/support.mjs';
import { createGameClient } from '../../client/index.mjs';
import { runEgs } from '../health.mjs';
import { createWingPreview } from '../preview.mjs';
import { parseInvitations } from '../stage/invitations.mjs';

const project = fileURLToPath(new URL('../../', import.meta.url));
const link = (seat, game = 'buzzer', room = 'demo') =>
  'http://127.0.0.1:12345/?roomId=' + room + '&game=' + game + '#ticket=' + seat + '.local';
const invitations = (count, game) => [...Array.from({ length: count }, (_, i) => 'p' + (i + 1)), 'spectator']
  .map(seat => [seat, link(seat, game)]);
const parse = entries => parseInvitations('#' + new URLSearchParams(entries));

test('the stage accepts only one complete, numerically ordered roster from one local game', () => {
  for (const n of [3, 10, 12, 16]) {
    const quest = invitations(n, 'quest');
    assert.deepEqual(Object.entries(parse([...quest].reverse())), quest);
    const rows = invitations(n);
    assert.deepEqual(Object.entries(parse([...rows].sort())), rows);
    assert.deepEqual(Object.entries(parse([...rows].reverse())), rows);
  }
  const rows = invitations(12);
  for (const entries of [
    invitations(1), invitations(17), invitations(3, 'firefly'), invitations(4, 'dribble'),
    rows.slice(0, -1), rows.filter(([id]) => id !== 'p2'), [...rows, rows[0]],
    [...rows.slice(1), ['p01', link('p01')]], [...rows.slice(1), ['p1', link('p10')]],
    [...rows.slice(1), ['p1', link('p1', 'buzzer', 'elsewhere')]],
    [...rows.slice(1), ['p1', link('p1').replace('12345', '12346')]],
    [...rows.slice(1), ['p1', link('p1').replace('12345', '65536')]],
    [...rows.slice(1), ['p1', link('p1') + '&next=other']]
  ]) assert.throws(() => parse(entries), /Invalid local/);
});

async function preview(t, game, count, holdSeats) {
  const root = mkdtempSync(join(realpathSync(tmpdir()), 'egs-multi-stage-'));
  let manager;
  t.after(async () => {
    try { await manager?.dispose(); } finally { rmSync(root, { recursive: true, force: true }); }
  });
  const copy = join(root, 'party');
  await runEgs({ binary, project }, ['new', copy, '--template', game, '--players', String(count)]);
  manager = await createWingPreview({ binary, project: copy, holdSeats });
  return manager;
}

async function localSeats(manager) {
  const response = await fetch(new URL('/games-live/egs/boot.json', manager.url));
  const text = await response.text();
  assert.ok(!/ticket|#p1=|127\.0\.0\.1|roomId/i.test(text));
  const { minPlayers, heldSeats } = JSON.parse(text);
  return { minPlayers, heldSeats };
}

test('headless seats make a full Wing party startable and release control on selection', { timeout: 25000 }, async t => {
  const { manager, client, origin, take } = await seats(t, 'buzzer');
  const extra = Array.from({ length: 10 }, (_, i) => 'p' + (i + 3));
  assert.deepEqual(await localSeats(manager), { minPlayers: 12, heldSeats: extra });
  const host = await take('p1');
  await take('p2');
  assert.equal((await host.sendCommand('start')).accepted, true);
  assert.deepEqual(host.snapshot.view.bots, []);
  const last = await take('p12');
  assert.equal(last.snapshot.matchId, host.snapshot.matchId);
  assert.equal((await last.sendCommand('buzz')).accepted, true);
  assert.deepEqual((await localSeats(manager)).heldSeats, extra.slice(0, -1));
  assert.equal(last.snapshot.view.holder, 'p12');
  client.dispose();
  await manager.dispose();
  await assert.rejects(fetch(origin));
});

test('quest gives only the current player choices on a twelve-seat Wing stage', { timeout: 25000 }, async t => {
  const { take } = await seats(t, 'quest');
  const host = await take('p1');
  await take('p2');
  assert.equal((await host.sendCommand('start')).accepted, true);
  const last = await take('p12');
  const observer = await take('spectator');
  assert.deepEqual(last.snapshot.view.choices, []);
  assert.equal(observer.snapshot.view.energy, null);
  assert.deepEqual(observer.snapshot.view.choices, []);
  assert.equal((await host.sendCommand('choose', { choice: host.snapshot.view.choices[0].choice })).accepted, true);
  assert.equal(host.snapshot.view.turn, 'p2');
  assert.deepEqual(host.snapshot.view.choices, []);
});

test('eight-seat Quest without holders waits for players and p8 can join on demand', { timeout: 25000 }, async t => {
  const { manager, take, origin } = await seats(t, 'quest', 8, false);
  assert.deepEqual(await localSeats(manager), { minPlayers: 8, heldSeats: [] });
  const host = await take('p1');
  await take('p2');
  const observer = await take('spectator');
  const denied = await host.sendCommand('start');
  assert.equal(denied.accepted, false);
  assert.equal(denied.error, 'NEED_PLAYERS');
  assert.equal(observer.snapshot.view.phase, 'waiting');
  const last = await take('p8');
  assert.equal(last.snapshot.seat, 'p8');
  assert.equal(last.snapshot.matchId, host.snapshot.matchId);
  assert.equal((await host.sendCommand('start')).error, 'NEED_PLAYERS');
  for (let i = 3; i <= 7; i++) await take('p' + i);
  assert.equal((await host.sendCommand('start')).accepted, true);
  await manager.dispose();
  await assert.rejects(fetch(origin));
});

async function seats(t, game, count = 12, holdSeats) {
  const manager = await preview(t, game, count, holdSeats);
  const links = parseInvitations(new URL(manager.url).hash);
  assert.equal(Object.keys(links).length, count + 1);
  const origin = new URL(links.p1).origin;
  const client = createGameClient({ url: origin.replace('http:', 'ws:') + '/v1/socket' });
  t.after(() => client.dispose());
  async function take(seat) {
    const link = new URL(links[seat]);
    return client.joinRoom({
      roomId: link.searchParams.get('roomId'), game: link.searchParams.get('game'),
      ticket: new URLSearchParams(link.hash.slice(1)).get('ticket')
    });
  }
  return { manager, client, origin, take };
}

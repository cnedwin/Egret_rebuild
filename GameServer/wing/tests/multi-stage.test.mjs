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

async function preview(t, game = 'buzzer') {
  const root = mkdtempSync(join(realpathSync(tmpdir()), 'egs-multi-stage-'));
  let manager;
  t.after(async () => {
    try { await manager?.dispose(); } finally { rmSync(root, { recursive: true, force: true }); }
  });
  const copy = join(root, 'party');
  await runEgs({ binary, project }, ['new', copy, '--template', game, '--players', '12']);
  manager = await createWingPreview({ binary, project: copy });
  return manager;
}

test('headless seats make a full Wing party startable and release control on selection', { timeout: 25000 }, async t => {
  const { manager, client, origin, take } = await seats(t, 'buzzer');
  const host = await take('p1');
  await take('p2');
  assert.equal((await host.sendCommand('start')).accepted, true);
  assert.deepEqual(host.snapshot.view.bots, []);
  const last = await take('p12');
  assert.equal(last.snapshot.matchId, host.snapshot.matchId);
  assert.equal((await last.sendCommand('buzz')).accepted, true);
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

async function seats(t, game) {
  const manager = await preview(t, game);
  const links = parseInvitations(new URL(manager.url).hash);
  assert.equal(Object.keys(links).length, 13);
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

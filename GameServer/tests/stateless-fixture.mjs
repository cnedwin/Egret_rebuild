// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { get } from 'node:http';
import { tmpdir } from 'node:os';
import { json } from 'node:stream/consumers';
import { join } from 'node:path';
import { deflateRawSync } from 'node:zlib';
import { binary, connect, startService } from './support.mjs';

export const pin = '--stateless-rules-sha256';
export const authorize = (hash, count = 1) => [pin, hash, '--rule-workers', String(count)];
export function inspect(root) {
  return JSON.parse(execFileSync(binary, ['--project', root, 'inspect'], { encoding: 'utf8' })).rulesHash;
}

export function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'egs-stateless-'));
  // Windows releases a child's working directory shortly after stdin EOF.
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 8, retryDelay: 100 }));
  // A self-contained server fixture. No browser bundle or sibling checkout needed.
  for (const dir of ['rules', 'play', 'client']) mkdirSync(join(root, dir));
  for (const file of ['worker.mjs', 'play/index.html', 'play/main.mjs', 'play/style.css', 'play/board.mjs',
    'client/index.mjs', 'client/GameClient.mjs', 'client/scene.mjs', 'client/engine.mjs']) {
    copyFileSync(join(import.meta.dirname, '..', file), join(root, file));
  }
  writeFileSync(join(root, 'LICENSE'), 'SPDX-License-Identifier: Apache-2.0\n');
  writeFileSync(join(root, 'game.json'), JSON.stringify({
    version: 1, game: 'buzzer', config: { playerCount: 2 }
  }));
  writeFileSync(join(root, 'rules/unpack.ts'), `
import { inflateRawSync } from 'node:zlib';
export function unpack(data: string): string {
  const bytes = inflateRawSync(Buffer.from(data, 'base64'), { maxOutputLength: 150000 });
  const text = bytes.toString('utf8');
  if (Buffer.byteLength(text) !== bytes.length) throw new Error('Invalid UTF-8 size');
  return text;
}
`);
  // Use command-driven rounds with a non-ticking phase. Only the authenticated
  // owner receives their secret, even when every room uses the same command IDs.
  writeFileSync(join(root, 'rules/index.ts'), `
import { unpack } from './unpack.ts';
export function evaluate({ game, input, state }) {
  if (input.type === 'init') state = { round: 0, total: 0, secrets: {} };
  else if (input.type === 'buzz') {
    if (input.payload.fault) throw new Error('injected');
    if (input.payload.spin) for (;;) {}
    state = { round: state.round + 1, total: state.total + input.payload.delta,
      secrets: { ...state.secrets, [input.seat]: unpack(input.payload.data) } };
  } else return { error: 'BAD_ACTION' };
  const project = (seat: string) => ({
    game, seat, phase: 'waiting', round: state.round, total: state.total,
    actions: seat === 'spectator' ? [] : ['buzz'],
    ...(state.secrets[seat] ? { mine: state.secrets[seat] } : {})
  });
  return { state, events: [], views: { p1: project('p1'), p2: project('p2'), spectator: project('spectator') } };
}
`);
  return { root, hash: inspect(root) };
}

export function serve(t, root, args = []) {
  return startService(t, 'buzzer', undefined, { TMP: root, TEMP: root, TMPDIR: root },
    ['--project', root, ...args]);
}
export async function capacity(host, signal = AbortSignal.timeout(4000)) {
  // Measure the live slot, not the queue behind the players' WebSocket
  // upgrades. A one-shot operator socket keeps the original probe deadline.
  const response = await new Promise((resolve, reject) => {
    get(host.url + '/v1/admin/capacity', {
      agent: false, signal,
      headers: { authorization: 'Bearer ' + host.admin }
    }, resolve).once('error', reject);
  });
  assert.equal(response.statusCode, 200);
  return json(response);
}
export async function openRoom(t, host, index) {
  const roomId = 'probe-' + index;
  const response = await fetch(host.url + '/v1/rooms', {
    method: 'POST', headers: { authorization: 'Bearer ' + host.admin },
    body: JSON.stringify({ roomId })
  });
  assert.equal(response.status, 200);
  const room = { ...host, ...await response.json() };
  const clients = await Promise.all(['p1', 'p2', 'spectator'].map(seat => connect(t, room, seat)));
  for (const client of clients) {
    assert.equal(client.current.roomId, roomId);
    assert.equal(client.current.matchId, clients[0].current.matchId);
    assert.equal(client.current.view.round, 0);
  }
  return { roomId, matchId: clients[0].current.matchId, clients, index };
}

export function payload(index, round) {
  const secret = '牌-' + index + '-' + round;
  return { delta: index + 1, data: deflateRawSync(secret).toString('base64') };
}

export function verify(room, round) {
  const { roomId, clients, index } = room;
  for (const [i, seat] of ['p1', 'p2', 'spectator'].entries()) {
    const frame = clients[i].current;
    assert.equal(frame.roomId, roomId);
    assert.equal(frame.matchId, room.matchId);
    assert.equal(frame.seat, seat);
    assert.equal(frame.seq, String(round + 1));
    const last = round % 2 === i ? round - 1 : round;
    assert.deepEqual(frame.view, {
      seat, game: 'buzzer', phase: 'waiting', actions: i === 2 ? [] : ['buzz'],
      round, total: (index + 1) * round,
      ...(i !== 2 && last > 0 ? { mine: '牌-' + index + '-' + last } : {})
    });
  }
}

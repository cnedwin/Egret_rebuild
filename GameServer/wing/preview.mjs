// SPDX-License-Identifier: Apache-2.0
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { createWingStage } from './stage.mjs';
import { createGameClient, RoomEvent } from '../client/index.mjs';

// A preview never inherits deployment credentials or a production database.
export function localEnvironment() {
  const env = {};
  for (const name of ['PATH', 'SystemRoot', 'TEMP', 'TMP', 'TMPDIR']) {
    if (process.env[name]) env[name] = process.env[name];
  }
  return env;
}

export async function startLocalGame({ binary, project, origin, recordDir }) {
  const args = ['--project', project, 'dev', '--port', '0'];
  if (origin) args.push('--wing-origin', origin);
  if (recordDir) args.push('--record-dir', recordDir);
  const host = spawn(binary, args, { stdio: ['ignore', 'pipe', 'inherit'], env: localEnvironment() });
  const lines = createInterface({ input: host.stdout });
  const ready = Promise.withResolvers();
  const closed = new Promise(resolve => host.once('close', (code, signal) => {
    ready.reject(new Error('EGS exited before issuing local invitations'));
    resolve({ code, signal });
  }));
  host.once('error', ready.reject);
  lines.once('line', line => {
    try {
      const data = JSON.parse(line);
      if (!data.links || !data.tickets || !Number.isInteger(data.port)) throw new Error();
      ready.resolve(data);
    } catch { ready.reject(new Error('Invalid EGS startup message')); }
  });
  const deadline = setTimeout(() => ready.reject(new Error('EGS startup timed out')), 15000);
  const dispose = async () => {
    if (host.exitCode === null && !host.signalCode && !host.killed) host.kill();
    const force = setTimeout(() => host.kill('SIGKILL'), 2000);
    try { await closed; } finally { clearTimeout(force); }
  };
  try {
    const room = await ready.promise;
    return { room, closed, dispose };
  } catch (error) {
    await dispose();
    throw error;
  } finally {
    clearTimeout(deadline);
    lines.close();
    host.stdout.resume();
  }
}

// Keep unselected seats connected without loading a browser renderer for every player.
// The first visit from Wing takes the seat through the ordinary, authenticated replacement path.
async function holdSeats({ links, port, roomId, game, tickets }) {
  const seats = Object.keys(links).filter(seat => !['p1', 'p2', 'spectator'].includes(seat));
  if (!seats.length) return;
  const client = createGameClient({ url: 'ws://127.0.0.1:' + port + '/v1/socket' });
  try {
    await Promise.all(seats.map(async seat => {
      const room = await client.joinRoom({ roomId, game, ticket: tickets[seat] });
      if (room.snapshot.seat !== seat) throw new Error('Unexpected preview seat');
      room.on(RoomEvent.ERROR, event => {
        if (event.payload.code === 'SESSION_REPLACED') room.dispose();
      });
    }));
    return client;
  } catch (error) {
    client.dispose();
    throw error;
  }
}

/** Two independent loopback servers. Only this stage origin can frame the host for the lifetime of the preview. */
export async function createWingPreview(options) {
  const stage = await createWingStage(options.onlineChecks);
  let game, holders;
  try {
    game = await startLocalGame({ ...options, origin: stage.origin });
    const url = stage.invite(game.room.links);
    holders = await holdSeats(game.room);
    const closed = game.closed.finally(async () => {
      try { holders?.dispose(); } finally { await stage.dispose(); }
    });
    return {
      url, closed,
      async dispose() { await game.dispose(); await closed; }
    };
  } catch (error) {
    try { await game?.dispose(); } finally { await stage.dispose(); }
    throw error;
  }
}

// SPDX-License-Identifier: Apache-2.0
import { createServer } from 'node:http';
import { once } from 'node:events';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { createWingStage } from './stage.mjs';
import { createGameClient, RoomEvent } from '../client/index.mjs';

// Only the complete host diagnostic may cross the CLI and MCP boundaries.
export class QuestBudgetError extends Error {
  static fromStderr(stderr) {
    const message = stderr?.trim().replace(/^Error: /, '');
    const match = /^Quest full rounds require a turnLimit multiple of ([1-9]\d?) in 2\.\.128\. Nearest legal total: ([1-9]\d{0,2})$/.exec(message);
    if (!match) return;
    const players = Number(match[1]), nearest = Number(match[2]);
    if (players >= 2 && players <= 16 && nearest >= 2 && nearest <= 128) return new QuestBudgetError(message);
  }
}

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
  const host = spawn(binary, args, { stdio: ['ignore', 'pipe', 'pipe'], env: localEnvironment() });
  let diagnostic = '';
  host.stderr.setEncoding('utf8').on('data', text => {
    // Discard oversized output in full, even if its prefix looks like a known error.
    if (diagnostic !== undefined) diagnostic = diagnostic.length + text.length <= 256 ? diagnostic + text : undefined;
  });
  const lines = createInterface({ input: host.stdout });
  const ready = Promise.withResolvers();
  const closed = new Promise(resolve => host.once('close', (code, signal) => {
    ready.reject(QuestBudgetError.fromStderr(diagnostic) ?? new Error('EGS exited before issuing local invitations'));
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
    diagnostic = undefined;
    lines.close();
    host.stdout.resume();
  }
}

const landing = recorded => `<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Egret Wing · 联机试玩</title>
<style>
  body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: #eff6f7;
    color: #142e59; font: 16px/1.6 system-ui, sans-serif; }
  main { max-width: 26rem; padding: clamp(20px, 6vw, 42px); margin: 18px; background: white;
    border-radius: 24px; box-shadow: 0 10px 30px #142e5914; }
  strong { color: #006f65; } h1 { font-size: 1.6rem; } p { color: #516580; }
  button { background: #142e59; color: white; border: 0; border-radius: 14px; cursor: pointer;
    font: inherit; font-weight: bold; padding: 14px; width: 100%; margin-top: 12px; }
  button:hover { background: #234b89; }
</style>
<main>
  <strong>Egret Wing</strong>
  <h1>两名玩家，一个观众视角</h1>
  <p>点击后，三个视角将在同一舞台上打开。${recorded ? '对局操作会在本机录制，' : ''}请勿分享试玩地址。</p>
  <p lang="en">Open three views on one stage. ${recorded ? 'This local session records game actions. ' : ''}Keep the invitation private.</p>
  <form method="post" action="/open"><button>打开联机舞台 · Open preview</button></form>
</main></html>`;

// Neither the tool response nor the landing page contains a ticket. Only a same-origin local
// navigation made by a user gesture can consume the one-shot redirect to the private stage.
export async function launchPage(target, recorded = true) {
  let origin;
  let used = false;
  const server = createServer((request, response) => {
    response.setHeader('Cache-Control', 'no-store');
    // A no-referrer form sends Origin: null in Chromium. Keep the local POST origin and omit cross-origin referrers.
    response.setHeader('Referrer-Policy', 'same-origin');
    response.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'");
    const headers = request.headers;
    if (used || request.headersDistinct.host?.length !== 1 || 'http://' + headers.host !== origin) {
      return response.writeHead(403).end();
    }
    if (request.method === 'GET' && request.url === '/') {
      response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      return response.end(landing(recorded));
    }
    if (request.method !== 'POST' || request.url !== '/open' || headers.origin !== origin ||
        headers['sec-fetch-mode'] !== 'navigate' || headers['sec-fetch-user'] !== '?1') {
      return response.writeHead(403).end();
    }
    used = true;
    response.writeHead(303, { Location: target, Connection: 'close' }).end();
    server.close();
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  origin = 'http://127.0.0.1:' + server.address().port;
  const close = () => {
    used = true;
    server.close();
    server.closeAllConnections();
  };
  const timer = setTimeout(close, 120000);
  timer.unref();
  return { url: origin + '/', dispose() { clearTimeout(timer); close(); } };
}

// Keep unselected seats connected without loading a browser renderer for every player.
// The first visit from Wing takes the seat through the ordinary, authenticated replacement path.
async function holdSeats({ links, port, roomId, game, tickets }, held) {
  const seats = Object.keys(links).filter(seat => !['p1', 'p2', 'spectator'].includes(seat));
  if (!seats.length) return;
  const client = createGameClient({ url: 'ws://127.0.0.1:' + port + '/v1/socket' });
  try {
    await Promise.all(seats.map(async seat => {
      const room = await client.joinRoom({ roomId, game, ticket: tickets[seat] });
      if (room.snapshot.seat !== seat) throw new Error('Unexpected preview seat');
      held.add(seat);
      room.on(RoomEvent.STATE_CHANGE, event => {
        if (event.payload === 'ready') held.add(seat);
        else held.delete(seat);
      });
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
    const held = new Set();
    const url = stage.invite(game.room.links, { minPlayers: game.room.room?.minPlayers, held });
    if (options.holdSeats !== false) holders = await holdSeats(game.room, held);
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

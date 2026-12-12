// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { binary, startService } from './support.mjs';

const lobby = join(dirname(binary), 'examples', process.platform === 'win32' ? 'lobby.exe' : 'lobby');
const proof = () => randomBytes(32).toString('hex');

async function launch(t, env, refuse = false) {
  const child = spawn(lobby, [], { stdio: ['ignore', 'pipe', refuse ? 'ignore' : 'inherit'],
    env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, ...env } });
  const exit = once(child, 'exit');
  t.after(async () => {
    if (child.exitCode === null && !child.signalCode) child.kill();
    await exit;
  });
  const ready = once(createInterface({ input: child.stdout }), 'line');
  if (refuse) {
    const [code] = await Promise.race([exit, ready]);
    assert.equal(code, 1, 'Invalid gateway advertised a multiplayer lobby');
    return;
  }
  const [line] = await Promise.race([ready,
    exit.then(() => { throw Error('Unexpected process exit'); })]);
  return JSON.parse(line).port;
}

export async function openLobby(t, count, port, { admin = proof(), refuse = false } = {}) {
  const ids = Array.from({ length: count + 3 }, (_, i) => ({ playerId: 'user' + i, credential: proof() }));
  const env = { EGS_PORT: String(port), EGS_ADMIN_KEY: admin,
    EGS_LOBBY_IDENTITIES: JSON.stringify(ids), EGS_LOBBY_PLAYERS: String(count) };
  if (count === 12) await launch(t, { ...env, EGS_LOBBY_PLAYERS: '10' }, true);
  if (refuse) return launch(t, env, true);
  const lobbyPort = await launch(t, env);
  const url = 'http://127.0.0.1:' + lobbyPort + '/lobby/';
  async function post(token, route, body, expected = 200) {
    const res = await fetch(url + route, { method: 'POST',
      headers: { authorization: 'Bearer ' + token }, body: JSON.stringify(body) });
    assert.ok([expected].flat().includes(res.status), route + ' ' + res.status);
    const text = await res.text();
    if (res.status !== 200) return assert.equal(text, '');
    assert.ok(!text.includes(admin) && !ids.some(id => text.includes(id.credential)));
    return JSON.parse(text);
  }
  const login = i => post(ids[i].credential, 'login', {});
  const sessions = await Promise.all(ids.map(async (_, i) => (await login(i)).session));
  return { url, ids, post, login, sessions };
}

export async function setup(t, count, teams = false, game = 'buzzer') {
  // Run with the generated client so the standalone kit requires no workspace packages.
  const tmp = mkdtempSync(join(realpathSync(tmpdir()), 'egs-team-'));
  t.after(() => rmSync(tmp, { recursive: true, force: true }));
  const project = join(tmp, game);
  execFileSync(binary, ['new', project, '--template', game, '--players', String(count)], { stdio: 'pipe' });
  const entry = name => pathToFileURL(join(project, 'client', name)).href;
  const { createGameClient, createGameTicketProvider } = await import(entry('index.mjs'));
  const { createGameCloud } = await import(entry('cloud.mjs'));
  const { admin, url: gateway } = await startService(t, game, proof(), {}, [
    '--players', String(count), ...(teams ? ['--teams', '2'] : [])
  ]);
  const port = new URL(gateway).port;
  const { url, ids, post, login, sessions } = await openLobby(t, count, port, { admin });
  async function enter(token, roomId, expected) {
    return enterWithGrant(await post(token, 'grant', { roomId }), roomId, expected);
  }
  async function enterWithGrant(grant, roomId, expected) {
    assert.equal(grant.roomId, roomId);
    assert.equal(grant.seat, expected);
    assert.equal(grant.game, game);
    const getTicket = createGameTicketProvider({ ...grant, url: 'https://game.example.invalid/v1/session',
      async request(_, key, signal) {
        const r = await fetch('http://127.0.0.1:' + port + '/v1/session', {
          method: 'POST', headers: { authorization: 'Bearer ' + key }, signal
        });
        return { status: r.status, data: await r.json() };
      } });
    const client = createGameClient({ url: 'ws://127.0.0.1:' + port + '/v1/socket' });
    t.after(() => client.dispose());
    return client.joinRoom({ roomId, game: grant.game, getTicket });
  }
  async function recover(i) {
    const cloud = createGameCloud({ url: 'https://game.example.invalid/lobby', async request(endpoint, token, body, signal) {
      const action = new URL(endpoint).pathname.split('/').at(-1);
      const response = await fetch(url + action, { method: 'POST',
        headers: { authorization: 'Bearer ' + token }, body: JSON.stringify(body), signal });
      return { status: response.status, data: response.ok ? await response.json() : undefined };
    } });
    t.after(() => cloud.dispose());
    const { rooms } = await cloud.login(ids[i].credential);
    return { cloud, rooms };
  }
  return { post, sessions, login, enter, enterWithGrant, recover };
}

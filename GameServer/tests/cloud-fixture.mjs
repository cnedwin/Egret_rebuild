// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { binary, startService } from './support.mjs';

const database = process.env.EGS_TEST_DATABASE_URL;
const lobby = join(dirname(binary), 'examples', process.platform === 'win32' ? 'lobby.exe' : 'lobby');
const proof = () => randomBytes(32).toString('hex');
export const url = 'https://game.example.invalid/lobby';

// Reuse the same disposable accounts across lobby restarts. Never forward a production environment.
export async function fixture(t, shared = false) {
  const pg = new URL(database);
  assert.ok(pg.hostname === '127.0.0.1' && !['host', 'hostaddr', 'port'].some(k => pg.searchParams.has(k)));
  // Use the actual editable project so a clean CLI kit needs no workspace SDK installation.
  const tmp = mkdtempSync(join(realpathSync(tmpdir()), 'egs-cloud-'));
  t.after(() => rmSync(tmp, { recursive: true, force: true }));
  const project = join(tmp, 'game');
  execFileSync(binary, ['new', project, '--template', 'firefly'], { stdio: 'pipe' });
  const { createGameCloud } = await import(pathToFileURL(join(project, 'client', 'cloud.mjs')).href);
  const egs = await startService(t);
  const a = proof(), phone = proof(), b = proof();
  const identities = [{ playerId: 'a', credential: a, deviceCredentials: [phone] }, { playerId: 'b', credential: b }];
  const namespace = randomUUID();
  async function start(game = namespace, excludedPlayer, providers, live = {}) {
    const child = spawn(lobby, [], { stdio: ['ignore', 'pipe', 'inherit'], env: {
      PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, EGS_ADMIN_KEY: egs.admin,
      EGS_PORT: new URL(egs.url).port, EGS_LOBBY_IDENTITIES: JSON.stringify(identities.filter(row => row.playerId !== excludedPlayer)),
      ...(live.origin ? { EGS_LOBBY_LIVE_ORIGIN: live.origin } : {}),
      ...(live.limit ? { EGS_LOBBY_MAX_STREAMS: String(live.limit) } : {}),
      ...(providers ? { EGS_LOBBY_PROVIDERS: JSON.stringify(providers) } : {}),
      EGS_LOBBY_SHARED: shared ? '1' : '0', EGS_LOBBY_DATABASE_URL: database, EGS_LOBBY_NAMESPACE: game
    } });
    const exit = once(child, 'exit');
    async function stop() {
      if (child.exitCode === null && !child.signalCode) child.kill();
      await exit;
    }
    t.after(stop);
    const [line] = await Promise.race([once(createInterface({ input: child.stdout }), 'line'),
      exit.then(() => { throw Error('Cloud lobby failed to start'); })]);
    const { port } = JSON.parse(line);
    assert.ok(Number.isInteger(port) && port > 0 && port <= 65535);
    const base = 'http://127.0.0.1:' + port + '/lobby/';
    async function request(endpoint, token, body, signal) {
      assert.ok(endpoint.startsWith(url + '/'));
      const route = endpoint.slice(url.length + 1);
      const response = await fetch(base + route, {
        method: 'POST', headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
        body: JSON.stringify(body), redirect: 'error', signal
      });
      assert.equal(response.headers.get('cache-control'), 'no-store');
      const text = await response.text();
      assert.ok(![a, phone, b, token, egs.admin, database].some(secret => text.includes(secret)));
      if (response.status !== 200) assert.ok(!text);
      return { status: response.status, data: text ? JSON.parse(text) : undefined };
    }
    async function post(token, route, body, expected = 200) {
      const { status, data } = await request(url + '/' + route, token, body);
      assert.equal(status, expected, route);
      return data;
    }
    function client() {
      const cloud = createGameCloud({ url, request });
      t.after(() => cloud.dispose());
      return cloud;
    }
    return { stop, post, request, client, liveURL: base.replace('http:', 'ws:') + 'live' };
  }
  return { start, a, phone, b, egs, project };
}

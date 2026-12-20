// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { randomBytes } from 'node:crypto';
import { binary } from './support.mjs';
import { openChat, openWorld } from '../extensions/worldClient.mjs';

export async function realmServer(t, realm, global = false, options = [], service = 'world', positionKey, databaseUrl = process.env.EGS_TEST_DATABASE_URL) {
  const key = randomBytes(32).toString('hex');
  const child = spawn(binary, [service, '--realm', realm, '--port', '0', ...(global ? ['--global'] : []), ...options], {
    env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, [service === 'world' ? 'EGS_WORLD_ADMIN_KEY' : 'EGS_CHAT_ADMIN_KEY']: key,
      ...(options.includes('--durable') && { EGS_WORLD_DATABASE_URL: databaseUrl }),
      ...(positionKey && { EGS_POSITION_KEY: positionKey }) },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  const exit = once(child, 'exit');
  const clients = [];
  t.after(async () => {
    for (const client of clients) client.close();
    if (child.exitCode === null) child.kill();
    await exit;
  });
  const [line] = await Promise.race([once(createInterface({ input: child.stdout }), 'line'),
    exit.then(() => { throw new Error('World process exited'); })]);
  const { port } = JSON.parse(line);
  const base = 'http://127.0.0.1:' + port + '/' + service + '/v1/';
  const endpoint = base.replace('http:', 'ws:') + 'socket';
  const post = (route, body, token = key) => fetch(base + route, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  async function invite(player, options = {}) {
    const res = await post('tickets', { player, realm, ...options });
    assert.equal(res.status, 200);
    return (await res.json()).ticket;
  }
  async function connect(ticket, onEvent) {
    const client = await (service === 'world' ? openWorld : openChat)({ endpoint, realm, ticket, onEvent, compact: process.env.EGS_WORLD_JSON_ONLY !== '1' });
    clients.push(client);
    return client;
  }
  return { exit, shutdown: async () => { child.kill(); await exit; }, endpoint, post, invite, connect, clients, backend: { port, realm, adminKey: key }, status: () => fetch(base + 'status').then(r => r.json()) };
}

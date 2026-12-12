// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { test } from 'node:test';
import { binary } from './support.mjs';

const origin = 'https://game.example.invalid';
const provider = 'https://provider.invalid';
const prefix = '/lobby/github/';
const random = () => randomBytes(32).toString('hex');

test('browser OAuth sends its protected cookie on a cross-site denial and can start over',
  { skip: process.env.EGS_TEST_LOBBY !== '1' || !process.env.EGS_BROWSER, timeout: 30000 }, async () => {
    const { chromium } = await import('../../Wing/node_modules/playwright-core/index.mjs');
    const clientId = random();
    const binaryPath = join(dirname(binary), 'examples', process.platform === 'win32' ? 'lobby.exe' : 'lobby');
    const child = spawn(binaryPath, [], { stdio: ['ignore', 'pipe', 'inherit'], env: {
      PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, EGS_PORT: '1', EGS_ADMIN_KEY: random(),
      EGS_LOBBY_IDENTITIES: JSON.stringify([{ playerId: 'player', credential: random() }]),
      EGS_LOBBY_PROVIDERS: JSON.stringify([{ provider: 'github', subject: '42', playerId: 'player' }]),
      EGS_LOBBY_GITHUB_CLIENT_ID: clientId, EGS_LOBBY_GITHUB_CLIENT_SECRET: random(), EGS_LOBBY_GITHUB_ORIGIN: origin
    } });
    const exit = once(child, 'exit');
    let browser;
    try {
      const [line] = await Promise.race([once(createInterface({ input: child.stdout }), 'line'),
        exit.then(() => { throw Error('Lobby failed to start'); })]);
      const base = 'http://127.0.0.1:' + JSON.parse(line).port;
      browser = await chromium.launch({ executablePath: process.env.EGS_BROWSER, headless: true, timeout: 10000 });
      const context = await browser.newContext({ offline: true, serviceWorkers: 'block' });
      const game = await context.newPage();
      const tab = await context.newPage();
      context.setDefaultTimeout(5000);
      let callback;
      const visited = [];
      // Never visit the authorization URL. Only the exact denial callback may reach
      // the local Rust service. It cannot trigger a provider token exchange.
      await context.route('**/*', async route => {
        const request = route.request();
        const url = new URL(request.url());
        if (url.href === origin + '/') return route.fulfill({ contentType: 'text/html', body: '<title>Game</title>' });
        if (url.href === provider + '/' && callback) {
          const target = callback.replace('&', '&amp;');
          return route.fulfill({ contentType: 'text/html',
            body: '<iframe src="' + target + '"></iframe><a href="' + target + '">Deny</a>' });
        }
        const post = request.method() === 'POST' && ['start', 'finish'].some(name => url.href === origin + prefix + name);
        const get = request.method() === 'GET' && (url.href === callback || url.href === origin + prefix + 'complete');
        if (!post && !get) return route.abort();
        const headers = await request.allHeaders();
        const reply = await fetch(base + url.pathname + url.search, {
          method: request.method(), redirect: 'manual', body: request.postDataBuffer(),
          headers: Object.fromEntries(['origin', 'cookie', 'authorization', 'content-type']
            .filter(name => headers[name]).map(name => [name, headers[name]]))
        });
        visited.push([url.pathname.slice(prefix.length), reply.status]);
        return route.fulfill({ status: reply.status, headers: Object.fromEntries(reply.headers),
          body: Buffer.from(await reply.arrayBuffer()) });
      });
      await game.goto(origin);
      async function start() {
        const result = await game.evaluate(async () => {
          const response = await fetch('/lobby/github/start', { method: 'POST', body: '{}', redirect: 'error' });
          return response.json();
        });
        const authorize = new URL(result.authorizeUrl);
        assert.equal(authorize.origin + authorize.pathname, 'https://github.com/login/oauth/authorize');
        const query = authorize.searchParams;
        assert.equal(query.get('client_id'), clientId);
        assert.equal(query.get('redirect_uri'), origin + prefix + 'callback');
        assert.equal(query.get('code_challenge_method'), 'S256');
        assert.match(query.get('code_challenge'), /^[\w-]{43}$/);
        const state = query.get('state');
        assert.match(state, /^[a-f0-9]{64}$/);
        assert.match(result.flowId, /^[a-f0-9]{64}$/);
        assert.ok(!result.authorizeUrl.includes(result.flowId));
        const [cookie] = await context.cookies(origin);
        assert.equal(cookie.name, '__Host-egs-github');
        assert.equal(cookie.domain, new URL(origin).hostname);
        assert.equal(cookie.path, '/');
        assert.equal(cookie.httpOnly, true);
        assert.equal(cookie.secure, true);
        assert.equal(cookie.sameSite, 'Lax');
        assert.ok(cookie.value.startsWith(state + '.'));
        assert.equal(await game.evaluate(() => document.cookie), '');
        assert.deepEqual(await context.cookies(provider), []);
        return { state, key: result.flowId };
      }
      const finish = key => game.evaluate(async key => {
        const reply = await fetch('/lobby/github/finish', { method: 'POST', body: '{}', redirect: 'error',
          headers: { authorization: 'Bearer ' + key } });
        return [reply.status, (await reply.text()).length];
      }, key);
      const first = await start();
      assert.deepEqual(await finish(first.key), [202, 0]);
      callback = origin + prefix + 'callback?error=access_denied&state=' + first.state;
      // A cross-site subframe gets no Lax cookie, leaving the flow pending.
      // The identical top-level GET should carry it and complete the denial.
      await tab.goto(provider);
      assert.deepEqual(visited.at(-1), ['callback', 403]);
      assert.deepEqual(await finish(first.key), [202, 0]);
      await tab.getByRole('link', { name: 'Deny' }).click();
      await tab.waitForURL(origin + prefix + 'complete');
      assert.match(await tab.locator('body').innerText(), /Return to the game/);
      assert.deepEqual(visited, [['start', 200], ['finish', 202], ['callback', 403],
        ['finish', 202], ['callback', 303], ['complete', 200]]);
      assert.deepEqual(await finish(first.key), [403, 0]);
      const next = await start();
      assert.notEqual(next.state, first.state);
      assert.notEqual(next.key, first.key);
      assert.deepEqual(await finish(first.key), [403, 0]);
      assert.deepEqual(await finish(next.key), [202, 0]);
    } finally {
      if (child.exitCode === null && !child.signalCode) child.kill();
      await Promise.all([exit, browser?.close()]);
    }
  });

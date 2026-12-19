// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { createServer, request } from 'node:http';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { setTimeout as wait } from 'node:timers/promises';
import test from 'node:test';
import { fixture, url } from './cloud-fixture.mjs';

const options = {
  timeout: 25000,
  skip: (process.env.EGS_TEST_LOBBY !== '1' || !process.env.EGS_TEST_DATABASE_URL)
    && 'requires the lobby and a disposable local PostgreSQL database'
};

async function until(condition) {
  for (let n = 0; n < 500; ++n) {
    if (condition()) return;
    await wait(15);
  }
  assert.fail('Timed out waiting for the live subscription');
}

function socket(t, address) {
  const ws = new WebSocket(address);
  t.after(() => ws.close());
  return ws;
}

async function subscribe(t, lobby, session) {
  const ws = socket(t, lobby.liveURL);
  const frames = [];
  ws.addEventListener('message', e => frames.push(e.data));
  await Promise.race([once(ws, 'open'), once(ws, 'error').then(() => assert.fail('Upgrade refused'))]);
  ws.send(JSON.stringify({ session }));
  await until(() => frames.length);
  return { ws, frames };
}

// No credential is sent during an upgrade. Only the first frame can prove identity.
function upgrade(address, origin) {
  return new Promise((resolve, reject) => {
    const req = request(address.replace('ws:', 'http:'), { headers: {
      Connection: 'Upgrade', Upgrade: 'websocket', 'Sec-WebSocket-Version': '13',
      'Sec-WebSocket-Key': 'dGhlIHNhbXBsZSBub25jZQ==', Origin: origin,
    } });
    req.once('response', res => { res.resume(); resolve(res.statusCode); });
    req.once('upgrade', (res, peer) => { peer.destroy(); resolve(res.statusCode); });
    req.once('error', reject);
    req.end();
  });
}

test('live admission separates pending handshakes from signed-in players', options, async t => {
  const { start, a, b } = await fixture(t);
  const lobby = await start(undefined, undefined, undefined, { limit: 4, origin: 'https://game.example:8443' });
  const alice = (await lobby.post(a, 'login', {})).session;
  const bob = (await lobby.post(b, 'login', {})).session;
  const existing = await subscribe(t, lobby, bob);
  assert.deepEqual(existing.frames, ['ready']);
  const waiting = socket(t, lobby.liveURL);
  await once(waiting, 'open');
  const closed = once(waiting, 'close');
  // Reject the wrong origin even when the pending quota is already full.
  assert.equal(await upgrade(lobby.liveURL, 'https://game.example'), 403);
  assert.equal(await upgrade(lobby.liveURL, 'https://game.example:8443'), 429);
  await lobby.post(alice, 'friendRequest', { playerId: 'b' });
  await until(() => existing.frames.includes('changed'));
  await closed;
  const next = await subscribe(t, lobby, alice);
  assert.deepEqual(next.frames, ['ready']);
  const full = [existing, next, await subscribe(t, lobby, alice), await subscribe(t, lobby, bob)];
  assert.equal(await upgrade(lobby.liveURL, 'https://game.example:8443'), 429);
  await Promise.all(full.map(({ ws }) => {
    const done = once(ws, 'close');
    ws.close();
    return done;
  }));
  // All four authenticated slots and the pending slot must be usable again.
  for (const session of [alice, bob, alice, bob]) {
    assert.deepEqual((await subscribe(t, lobby, session)).frames, ['ready']);
  }
});

test('a delayed authentication frame closes the transport without revoking a valid login',options,async t=>{
  const {start,a} = await fixture(t);
  const lobby = await start();
  const {session} = await lobby.post(a,'login',{});
  const ws = socket(t,lobby.liveURL), frames = [];
  ws.addEventListener('message',event=>frames.push(event.data));
  await once(ws,'open');
  await once(ws,'close');
  assert.deepEqual(frames,[]);
  await lobby.post(session,'inbox',{});
});

test('a shared subscription on another replica is revoked after login rotation', options, async t => {
  const { start, a, b } = await fixture(t,true);
  const left = await start(), right = await start();
  const alice = (await left.post(a,'login',{})).session;
  const bob = (await left.post(b,'login',{})).session;
  const { ws, frames } = await subscribe(t,right,bob);
  await until(()=>frames.includes('ready'));
  await left.post(alice,'friendRequest',{playerId:'b'});
  await until(()=>frames.includes('changed'));
  assert.ok((await right.post(bob,'inbox',{})).items.length);
  await left.post(b,'login',{});
  await until(()=>ws.readyState===WebSocket.CLOSED);
  assert.equal(frames.at(-1),'unauthorized');
  await right.post(bob,'inbox',{},401);
});

test('live scopes notifications to authorized accounts and suppresses blocked or removed guild traffic', options, async t => {
  const { start, a, b } = await fixture(t);
  const left = await start(), right = await start(), other = await start(randomUUID());
  const alice = (await left.post(a, 'login', {})).session;
  const bob = (await right.post(b, 'login', {})).session;
  const outsider = (await other.post(b, 'login', {})).session;
  const foreign = await subscribe(t, other, outsider);
  const { ws, frames } = await subscribe(t, right, bob);
  const peer = await subscribe(t, left, alice);
  assert.deepEqual(frames, ['ready']);
  const guild = await left.post(alice, 'createGuild', { name: '天山', requestId: 'new' });
  await right.post(bob, 'joinGuild', guild);
  await until(() => frames.includes('changed'));
  const count = () => frames.filter(m => m === 'changed').length;
  const startCount = count();
  const post = requestId => left.post(alice, 'sendMessage', { ...guild, requestId, text: 'hidden text' });
  const sent = await post('m1');
  await until(() => count() > startCount);
  assert.equal((await right.post(bob, 'inbox', {})).items[0].messageId, sent.id);
  await wait(250);
  const peerCount = () => peer.frames.filter(m => m === 'changed').length;
  const previous = peerCount();
  const before = count();
  await right.post(bob, 'blockPlayer', { playerId: 'a' });
  await until(() => count() > before);
  await until(() => peerCount() > previous);
  const blocked = count();
  await post('m2');
  await wait(350);
  assert.equal(count(), blocked);
  assert.equal((await right.post(bob, 'messages', guild)).items.length, 0);
  await right.post(bob, 'leaveGuild', guild);
  await until(() => count() > blocked);
  const leftCount = count();
  await post('m3');
  await wait(350);
  assert.equal(count(), leftCount);
  await right.post(bob, 'messages', guild, 403);
  assert.ok(foreign.frames.every(frame => ['ready', 'ping'].includes(frame)));
  assert.ok(frames.every(frame => ['ready', 'changed', 'ping'].includes(frame)));
  await right.post(bob, 'logout', {});
  await until(() => ws.readyState === WebSocket.CLOSED);
  assert.equal(frames.at(-1), 'unauthorized');
});

test('the generated client reconnects and pulls committed notifications missed while offline', options, async t => {
  const { start, a, b, project } = await fixture(t);
  const left = await start(), right = await start();
  const { createGameCloud } = await import(pathToFileURL(join(project, 'client', 'cloud.mjs')).href);
  const alice = (await left.post(a, 'login', {})).session;
  const pages = [], sockets = [], paths = [];
  const cloud = createGameCloud({ url, request: right.request, createSocket(path) {
    paths.push(path);
    const ws = socket(t, right.liveURL);
    sockets.push(ws);
    return ws;
  } });
  t.after(() => cloud.dispose());
  await cloud.login(b);
  const sub = cloud.watchSocial({ onChange: page => pages.push(page) });
  await until(() => pages.length);
  assert.equal(pages[0].reason, 'ready');
  await left.post(alice, 'friendRequest', { playerId: 'b' });
  await until(() => pages.some(p => p.items[0]?.kind === 'friendRequest'));
  await cloud.friendAccept({ playerId: 'a' });
  await until(() => !pages.at(-1).items.length);
  sockets[0].close();
  await until(() => sockets[0].readyState === WebSocket.CLOSED);
  const sent = await left.post(alice, 'sendMessage', { playerId: 'b', requestId: 'retry', text: '雪山' });
  await until(() => pages.some(p => p.reason === 'resumed' && p.items[0]?.messageId === sent.id));
  assert.equal((await cloud.messages({ playerId: 'a' })).items[0].text, '雪山');
  assert.ok(paths.length >= 2 && paths.every(path => path === 'wss://game.example.invalid/lobby/live'));
  await cloud.logout();
  assert.ok(sub.isDisposed);
  await until(() => sockets.every(ws => ws.readyState === WebSocket.CLOSED));
});

test('live rejects replayed credentials, query strings and a revoked linked device', options, async t => {
  const { start, a } = await fixture(t);
  const left = await start(), right = await start();
  const session = (await left.post(a, 'login', {})).session;
  const bad = socket(t, right.liveURL + '?debug=1');
  await once(bad, 'error');
  const refused = await subscribe(t, right, a);
  assert.deepEqual(refused.frames, ['unauthorized']);
  const { linkCode } = await left.post(session, 'linkDevice', {});
  const { credential, deviceId } = await right.post(linkCode, 'claimDevice', {});
  const device = (await right.post(credential, 'login', {})).session;
  const { ws, frames } = await subscribe(t, right, device);
  assert.equal(frames[0], 'ready');
  await left.post(session, 'revokeDevice', { deviceId });
  await until(() => ws.readyState === WebSocket.CLOSED);
  assert.equal(frames.at(-1), 'unauthorized');
  await right.post(device, 'inbox', {}, 401);
});

test('each account has a bounded number of subscribers and login rotation retires both', options, async t => {
  const { start, a } = await fixture(t);
  const lobby = await start();
  const { session } = await lobby.post(a, 'login', {});
  const first = await subscribe(t, lobby, session);
  const second = await subscribe(t, lobby, session);
  assert.deepEqual(first.frames, ['ready']);
  assert.deepEqual(second.frames, ['ready']);
  const extra = socket(t, lobby.liveURL);
  const data = [];
  extra.addEventListener('message', message => data.push(message.data));
  await once(extra, 'open');
  extra.send(JSON.stringify({ session }));
  await until(() => extra.readyState === WebSocket.CLOSED);
  assert.deepEqual(data, []);
  await lobby.post(a, 'login', {});
  await until(() => [first, second].every(stream => stream.ws.readyState === WebSocket.CLOSED));
  for (const { frames } of [first, second]) assert.equal(frames.at(-1), 'unauthorized');
});

// Only the static modules are served by the fixture. The browser connects to a real loopback
// lobby over HTTP and WS. A different process commits the change and rotates the session.
test('browser watches a shared inbox and loses its subscription on remote session rotation',
  { timeout:30000, skip:options.skip || !process.env.EGS_BROWSER }, async t => {
    const { chromium } = await import('../../Wing/node_modules/playwright-core/index.mjs');
    const { start, a, b, project } = await fixture(t,true);
    const left = await start();
    const { session } = await left.post(a,'login',{});
    const browser = await chromium.launch({ executablePath:process.env.EGS_BROWSER, headless:true });
    try {
      const page = await browser.newPage();
      // A real loopback document keeps browser local-network policy in effect.
      const modules = new Map();
      for (const name of ['cloud.mjs','engine.mjs']) {
        modules.set('/'+name,await readFile(join(project,'client',name)));
      }
      const site = createServer(async (req,res)=>{
        if (req.url === '/') return res.writeHead(200,{'content-type':'text/html'}).end('<title>EGS live test</title>');
        if (modules.has(req.url)) return res.writeHead(200,{'content-type':'text/javascript'}).end(modules.get(req.url));
        if (!['/lobby/login','/lobby/inbox'].includes(req.url) || req.method!=='POST') return res.writeHead(404).end();
        try {
          let text = '';
          for await (const part of req) text += part;
          const result = await right.request(new URL(req.url,url).href,req.headers.authorization.slice(7),JSON.parse(text));
          res.writeHead(result.status,{'content-type':'application/json'}).end(JSON.stringify(result.data));
        } catch { res.writeHead(502).end(); }
      });
      site.listen(0,'127.0.0.1');
      await once(site,'listening');
      t.after(()=>{site.close(); site.closeAllConnections();});
      const origin = 'http://127.0.0.1:' + site.address().port;
      const right = await start(undefined, undefined, undefined, { origin });
      await page.goto(origin);
      await page.evaluate(async ({ url, b, liveURL })=>{
        const { createGameCloud } = await import('/cloud.mjs');
        const cloud = createGameCloud({url,
          createSocket(address) {
            if (address !== url.replace('https:', 'wss:') + '/live') throw Error('Unexpected socket address');
            return new WebSocket(liveURL);
          },
          async request(target,token,data,signal) {
            if (!target.startsWith(url + '/')) throw Error('Unexpected lobby URL');
            const response = await fetch(target.slice(new URL(url).origin.length), {
              method:'POST',headers:{authorization:'Bearer '+token,'content-type':'application/json'},
              body:JSON.stringify(data),credentials:'omit',redirect:'error',signal
            });
            return { status:response.status, data: response.ok ? await response.json() : undefined };
          }
        });
        await cloud.login(b);
        window.changes = [];
        window.live = cloud.watchSocial({
          onChange:({reason,items})=>window.changes.push([reason,items.map(item=>item.kind)]),
          onError:error=>window.failure=error.code
        });
        window.addEventListener('pagehide',()=>cloud.dispose(),{once:true});
      }, { url, b, liveURL:right.liveURL });
      await page.waitForFunction(()=>window.changes.length>0||window.failure,null,{timeout:6000});
      assert.equal(await page.evaluate(()=>window.failure),undefined);
      assert.deepEqual(await page.evaluate(()=>window.changes[0]),['ready',[]]);
      await left.post(session,'friendRequest',{playerId:'b'});
      await page.waitForFunction(()=>window.changes.some(([why,items])=>why==='changed' && items.includes('friendRequest')),
        null,{timeout:6000});
      await left.post(b,'login',{});
      await page.waitForFunction(()=>window.live.isDisposed,null,{timeout:9000});
      assert.equal(await page.evaluate(()=>window.failure),'CLOUD_UNAUTHORIZED');
    } finally {
      await browser.close();
    }
  });

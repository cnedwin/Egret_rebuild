// SPDX-License-Identifier: Apache-2.0
// Run separately with the same Playwright and EGS_BROWSER as tests/browser.mjs.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { chromium } from '../../Wing/node_modules/playwright-core/index.mjs';
import { realmServer } from './world-fixture.mjs';

test('two real browser pages pursue across the boundary, strike, chat and reconnect', { timeout: 45000 }, async t => {
  const world = await realmServer(t, 'bridge', false, ['--chat', 'nearby,party']);
  const module = readFileSync(new URL('../extensions/worldClient.mjs', import.meta.url));
  const host = createServer((req, res) => {
    if (req.url === '/client.mjs') {
      res.writeHead(200, { 'content-type': 'text/javascript' }).end(module);
    } else {
      res.writeHead(200, { 'content-type': 'text/html' }).end('<!doctype html><title>World transport</title>');
    }
  });
  host.listen(0, '127.0.0.1');
  await once(host, 'listening');
  t.after(() => host.close());
  const browser = await chromium.launch({ executablePath: process.env.EGS_BROWSER, headless: true });
  t.after(() => browser.close());
  const [a, b] = await Promise.all([browser.newPage(), browser.newPage()]);
  const errors = [];
  for (const page of [a, b]) {
    page.on('pageerror', e => errors.push(e.message));
    await page.goto('http://127.0.0.1:' + host.address().port);
  }
  async function join(page, id, grant) {
    const ticket = await world.invite(id, grant);
    await page.evaluate(async options => {
      const { openWorld } = await import('/client.mjs');
      window.events = [];
      window.session = await openWorld({ ...options, onEvent: msg => events.push(msg) });
    }, { ticket, endpoint: world.endpoint, realm: 'bridge' });
  }
  await join(a, 1, { mounted: true, entry: [6100, 6000] });
  await join(b, 2, { entry: [6370, 6000] });
  await a.waitForFunction(() => session.actors.has(2));
  assert.deepEqual(await a.evaluate(() => session.chat.channels), ['nearby']);
  await a.evaluate(() => session.send({ op: 'say', channel: 'world', text: 'disabled' }));
  await a.waitForFunction(() => events.some(e => e.code === 'FORBIDDEN'));
  await b.evaluate(() => {
    session.send({ op: 'say', channel: 'nearby', text: '桥头见' });
    session.send({ op: 'move', x: 1, y: 0 });
  });
  await a.evaluate(() => session.send({ op: 'pursue', target: 2 }));
  await a.waitForFunction(() => session.actors.get(1).pos.x >= 6400);
  await a.evaluate(() => session.send({ op: 'attack', target: 2, side: 'left' }));
  await b.waitForFunction(() => session.actors.get(2).hp === 75);
  await a.waitForFunction(() => events.some(e => e.type === 'combat') && events.some(e => e.text === '桥头见'));
  await b.evaluate(() => session.close());
  await untilReserved();
  await join(b, 2);
  const state = await b.evaluate(() => session.actors.get(2));
  assert.equal(state.hp, 75);
  assert.ok(state.pos.x >= 6400);
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ browser: browser.version(), x: state.pos.x, hp: state.hp, errors }));
  async function untilReserved() {
    for (let i = 0; i < 100; i++) {
      if ((await world.status()).reserved === 1) return;
      await new Promise(resolve => setTimeout(resolve, 30));
    }
    assert.fail('Old browser session still present');
  }
});

if (process.env.EGS_AGORA_WEB) test('real Web SDK surface and synthetic game track without network access', async t => {
  const browser = await chromium.launch({ executablePath: process.env.EGS_BROWSER, headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage();
  // Do not join a channel, use credentials or enable microphone/camera access.
  await page.route('**/*', route => {
    if (route.request().url() === 'http://127.0.0.1/') {
      return route.fulfill({ contentType: 'text/html', body: '<canvas width="64" height="64"></canvas>' });
    }
    return route.abort();
  });
  await page.goto('http://127.0.0.1/');
  await page.context().setOffline(true);
  await page.addScriptTag({ path: process.env.EGS_AGORA_WEB });
  const version = await page.evaluate(async () => {
    const sdk = window.AgoraRTC;
    const client = sdk.createClient({ mode: 'live', codec: 'vp8' });
    for (const method of ['join', 'leave', 'renewToken', 'on', 'off', 'subscribe', 'publish', 'setClientRole']) {
      if (typeof client[method] !== 'function') throw new Error(method);
    }
    if (typeof sdk.createMicrophoneAudioTrack !== 'function') throw new Error('No audio support');
    const canvas = document.querySelector('canvas');
    const [source] = canvas.captureStream(10).getVideoTracks();
    const track = sdk.createCustomVideoTrack({ mediaStreamTrack: source });
    canvas.getContext('2d').fillRect(1, 1, 20, 20);
    if (track.getMediaStreamTrack().kind !== 'video') throw new Error('No video track');
    track.close();
    source.stop();
    await client.leave();
    return sdk.VERSION;
  });
  console.log(JSON.stringify({ agoraWeb: version, syntheticTrack: true, channelJoined: false }));
});

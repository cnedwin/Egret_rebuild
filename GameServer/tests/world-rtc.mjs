// SPDX-License-Identifier: Apache-2.0
// Explicit, potentially billable smoke test. Two clients with synthetic media.
// No camera, microphone, server key or application certificate in either page.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { chromium } from '../../Wing/node_modules/playwright-core/index.mjs';
import { createWorldMediaIssuer } from '../extensions/agoraIssuer.mjs';
import { realmServer } from './world-fixture.mjs';

const online = process.env.EGS_REAL_RTC === '1';
for (const kind of ['voice', 'live']) {
  test('Agora two-page ' + kind + ' subscription', { skip: !online, timeout: 60000 }, async t => {
    const realm = randomBytes(10).toString('hex');
    const world = await realmServer(t, realm);
    const issue = createWorldMediaIssuer({
      ...world.backend, rtc: createRequire(import.meta.url)(process.env.EGS_AGORA_BUILDER),
      appId: process.env.EGS_AGORA_APP_ID, certificate: process.env.EGS_AGORA_CERTIFICATE,
      cohostEnabled: process.env.EGS_AGORA_COHOST === '1',
    });
    const browser = await chromium.launch({
      executablePath: process.env.EGS_BROWSER, headless: true, args: ['--autoplay-policy=no-user-gesture-required'],
    });
    t.after(() => browser.close());
    const pages = [];
    for (const uid of [1, 2]) {
      const session = await world.connect(await world.invite(uid, { party: 1, muted: uid === 2, broadcaster: uid === 1 }));
      const page = await browser.newPage({ permissions: [] });
      pages.push(page);
      await page.route('http://127.0.0.1/', route => route.fulfill({
        contentType: 'text/html', body: '<canvas width="320" height="180"></canvas>',
      }));
      await page.route('http://127.0.0.1/media.mjs', route => route.fulfill({
        contentType: 'text/javascript', body: readFileSync(new URL('../extensions/agoraClient.mjs', import.meta.url)),
      }));
      await page.goto('http://127.0.0.1/');
      await page.addScriptTag({ path: process.env.EGS_AGORA_WEB });
      await page.exposeFunction('authorizeTrack', () => issue(uid, session.mediaRequest(kind)));
      await page.evaluate(async kind => {
        const { joinWorldMedia } = await import('/media.mjs');
        const sdk = window.AgoraRTC;
        sdk.setLogLevel(4);
        const client = sdk.createClient({ mode: 'live', codec: 'vp8' });
        window.fault = false;
        window.bytes = () => (kind === 'voice' ? client.getRemoteAudioStats() : client.getRemoteVideoStats())[1]?.receiveBytes ?? 0;
        window.room = await joinWorldMedia({
          sdk: {
            createClient: () => client,
            createCustomVideoTrack: options => sdk.createCustomVideoTrack(options),
            createMicrophoneAudioTrack: async () => {
              const context = new AudioContext();
              const oscillator = context.createOscillator();
              const out = context.createMediaStreamDestination();
              oscillator.connect(out);
              oscillator.start();
              await context.resume();
              window.cleanup = () => context.close();
              return sdk.createCustomAudioTrack({ mediaStreamTrack: out.stream.getAudioTracks()[0] });
            },
          },
          kind, authorize: window.authorizeTrack,
          onTrack: (track, from, type) => {
            if (from === 1 && type === (kind === 'voice' ? 'audio' : 'video')) window.received = true;
          },
          onError: () => { window.fault = true; },
        });
      }, kind);
    }
    const [publisher, viewer] = pages;
    await publisher.evaluate(async kind => {
      if (kind === 'voice') return window.room.microphone();
      const canvas = document.querySelector('canvas');
      const [track] = canvas.captureStream(10).getVideoTracks();
      const interval = setInterval(() => {
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = performance.now() % 1000 < 500 ? 'teal' : 'white';
        ctx.fillRect(0, 0, 320, 180);
      }, 100);
      window.cleanup = () => { clearInterval(interval); track.stop(); };
      await window.room.broadcast(track);
    }, kind);
    await viewer.waitForFunction(() => window.received && window.bytes() > 0);
    const bytes = await viewer.evaluate(() => window.bytes());
    for (const page of pages) {
      assert.equal(await page.evaluate(() => window.fault), false);
      await page.evaluate(async () => { await window.room.leave(); await window.cleanup?.(); });
    }
    console.log(JSON.stringify({ kind, receiveBytes: bytes, synthetic: true }));
  });
}

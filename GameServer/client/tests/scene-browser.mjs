// SPDX-License-Identifier: Apache-2.0
// Run explicitly with a local Chromium-based browser. The EGS preview supplies all three SDK imports.
import assert from 'node:assert/strict';
import { join } from 'node:path';
import test from 'node:test';
import { chromium } from '../../../Wing/node_modules/playwright-core/index.mjs';
import { connect, request, server, startService } from '../../tests/support.mjs';

test('Play scenes render two seats on demand and release their own connections', { timeout: 45000 }, async t => {
  const run = await server(t, ['--game', 'buzzer']);
  const browser = await chromium.launch({ executablePath: process.env.EGS_BROWSER, headless: true });
  let scenes;
  try {
    const page = await browser.newPage({ viewport: { width: 800, height: 260 } });
    page.setDefaultTimeout(10000);
    const errors = [];
    const sockets = [];
    page.on('pageerror', error => errors.push(error.name));
    page.on('websocket', socket => sockets.push(socket));
    // A same-origin document with no template client or invitation in its URL.
    await page.goto(run.url + '/healthz');
    await page.setContent('<style>body{display:flex;margin:0}section{width:400px;height:260px}</style>');
    scenes = await page.evaluateHandle(async ({ roomId, tickets }) => {
      const { play } = await import('/client/engine.mjs');
      const { joinGameRoom } = await import('/client/scene.mjs');
      const states = [];
      try {
        for (const seat of ['p1', 'p2']) {
          const state = { frames: [], submitted: 0, errors: [] };
          states.push(state);
          const parent = document.body.appendChild(document.createElement('section'));
          let label, marker;
          state.game = await play({
            parent, width: 400, height: 260, renderMode: 'on-demand', audio: false,
            background: seat === 'p1' ? 0x102954 : 0x163568,
            onError(error) { state.errors.push(error.code || error.name); },
            onFrameTiming(sample) {
              if (sample.outcome === 'submitted') state.submitted = state.frames.length;
            },
            setup(game) {
              game.text(seat.toUpperCase(), { x: 200, y: 26, size: 20, color: 0x91efe0, align: 'center' });
              marker = game.circle(200, 110, 36, 0xffcf51);
              label = game.text('', { x: 200, y: 166, size: 25, color: 0xffffff, align: 'center' });
            }
          });
          state.room = await joinGameRoom(state.game, {
            url: 'ws://' + location.host + '/v1/socket', game: 'buzzer', roomId, ticket: tickets[seat],
            draw(view, room) {
              if (view !== room.snapshot.view || room.snapshot.seat !== seat) throw Error('Wrong seat projection');
              state.frames.push({ phase: view.phase, holder: view.holder, answer: view.actions.includes('answer') });
              marker.visible = view.holder === seat;
              label.text = view.holder ? (marker.visible ? 'Your answer' : 'Waiting for answer') : view.phase;
            }
          });
        }
        return states;
      } catch (error) {
        await Promise.allSettled(states.map(state => state.game?.dispose()));
        throw error;
      }
    }, { roomId: run.roomId, tickets: { p1: run.tickets.p1, p2: run.tickets.p2 } });

    await page.waitForFunction(states => states.every(state => state.submitted === 1), scenes);
    assert.deepEqual(await scenes.evaluate(states => states.map(state => state.frames[0].phase)), ['waiting', 'waiting']);
    assert.equal(sockets.length, 2);
    assert.ok(await scenes.evaluate(async ([one]) => (await one.room.sendCommand('start')).accepted));
    await page.waitForFunction(states => states.every(state => state.frames.at(-1).phase === 'playing'), scenes);
    assert.ok(await scenes.evaluate(async ([, two]) => (await two.room.sendCommand('buzz')).accepted));
    await page.waitForFunction(states => states.every(state =>
      state.submitted === state.frames.length && state.frames.at(-1).holder === 'p2'), scenes);
    assert.deepEqual(await scenes.evaluate(states => states.map(s => s.frames.at(-1).answer)), [false, true]);
    if (process.env.EGS_EVIDENCE) await page.screenshot({ path: join(process.env.EGS_EVIDENCE, 'play-scene.png') });

    const firstClosed = sockets[0].waitForEvent('close');
    const count = await scenes.evaluate(async ([one]) => {
      await one.game.dispose();
      return one.frames.length;
    });
    await firstClosed;
    assert.equal(sockets[1].isClosed(), false);
    assert.ok(await scenes.evaluate(async ([, two]) => {
      const { question, choices } = two.room.snapshot.view;
      const sum = question.match(/\d+/g).reduce((a, b) => a + Number(b), 0);
      return (await two.room.sendCommand('answer', { choice: choices.indexOf(sum) })).accepted;
    }));
    await page.waitForFunction(([, two]) => two.room.snapshot.view.scores.p2 === 1 &&
      two.submitted === two.frames.length, scenes);
    assert.equal(await scenes.evaluate(([one]) => one.frames.length), count);
    const secondClosed = sockets[1].waitForEvent('close');
    assert.equal(await scenes.evaluate(([, two]) => {
      const before = two.game.scope.size;
      two.room.dispose();
      return before - two.game.scope.size;
    }), 1);
    await scenes.evaluate(([, two]) => two.game.dispose());
    await secondClosed;
    assert.deepEqual(await scenes.evaluate(states => states.map(s => [s.game.scope.state, s.room.state, ...s.errors])),
      [['closed', 'disposed'], ['closed', 'disposed']]);
    assert.equal(sockets.length, 2);
    assert.deepEqual(errors, []);
    t.diagnostic('Headless Chromium ' + browser.version() + ', two Play games, both WebSockets closed');
  } finally {
    try {
      await scenes?.evaluate(states => Promise.allSettled(states.map(s => s.game.dispose())));
    } finally {
      await browser.close();
    }
  }
});

test('browser fetch renews a single seat after a foreground transition', { timeout: 30000 }, async t => {
  const run = await startService(t);
  const roomId = 'foreground';
  const login = await fetch(run.url + '/v1/grants', {
    method: 'POST', headers: { authorization: 'Bearer ' + run.admin },
    body: JSON.stringify({ roomId, seat: 'p1' })
  });
  assert.equal(login.status, 200);
  const { grant } = await login.json();
  const browser = await chromium.launch({ executablePath: process.env.EGS_BROWSER, headless: true });
  try {
    const url = 'https://game.example.invalid/v1/session';
    const page = await browser.newPage();
    const seen = new Set();
    const sockets = [];
    page.on('websocket', socket => sockets.push(socket));
    // The controlled HTTPS route forwards just this exchange to the real local host.
    await page.route(url, async route => {
      const request = route.request();
      const headers = { 'access-control-allow-origin': run.url, 'access-control-allow-headers': 'authorization' };
      if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
      const auth = request.headers().authorization;
      if (request.method() !== 'POST' || request.postData() || auth !== 'Bearer ' + grant
          || request.headers().cookie || request.headers().referer) return route.abort();
      const response = await fetch(run.url + '/v1/session', { method: 'POST', headers: { authorization: auth } });
      const data = await response.json();
      seen.add(data.ticket);
      await route.fulfill({ status: response.status, headers, json: data });
    });
    await page.goto(run.url + '/healthz');
    const result = await page.evaluate(async ({ url, game, roomId, grant }) => {
      const { createGameClient, createGameTicketProvider } = await import('/client/index.mjs');
      const client = createGameClient({ url: 'ws://' + location.host + '/v1/socket' });
      try {
        const getTicket = createGameTicketProvider({ url, game, roomId, seat: 'p1', grant });
        const room = await client.joinRoom({ roomId, game, getTicket });
        const first = room.snapshot;
        room.pause();
        await room.resume();
        return [room.state, room.snapshot.seat, first.matchId === room.snapshot.matchId,
          first.connectionId !== room.snapshot.connectionId];
      } finally { client.dispose(); }
    }, { url, game: run.game, roomId, grant });
    assert.deepEqual(result, ['ready', 'p1', true, true]);
    assert.equal(seen.size, 2);
    assert.equal(sockets.length, 2);
    await Promise.all(sockets.filter(socket => !socket.isClosed()).map(socket => socket.waitForEvent('close')));
  } finally { await browser.close(); }
});

for (const count of [10, 16]) {
  const teams = count === 10;
  test('Play scores and settles a quiz from p' + count + (teams ? ' in 5v5' : ''), { timeout: 45000 }, async t => {
    const run = await server(t, ['--game', 'buzzer', '--players', String(count), '--teams', teams ? '2' : '0']);
    const browser = await chromium.launch({ executablePath: process.env.EGS_BROWSER, headless: true });
    const errors = [];
    try {
      const seats = Array.from({ length: count }, (_, i) => 'p' + (i + 1));
      const peers = await Promise.all(seats.slice(0, -1).map(seat => connect(t, run, seat)));
      const [player, observer] = await Promise.all([seats.at(-1), 'spectator'].map(async seat => {
        const touch = seat !== 'spectator';
        const page = await browser.newPage({ hasTouch: touch, viewport: touch
          ? { width: 375, height: 812 } : { width: 1240, height: 850 } });
        page.setDefaultTimeout(8000);
        page.on('pageerror', error => errors.push(error.name));
        try { await page.goto(run.links[seat]); } catch { throw Error('Cannot open ' + seat + ' preview'); }
        await page.waitForSelector('body[data-state="ready"] #scene.egret canvas');
        assert.equal(new URL(page.url()).hash, '');
        assert.equal(await page.locator('#teams').isVisible(), teams);
        assert.deepEqual(await page.locator('#players li').evaluateAll(rows => rows.map(row => row.dataset.player)), seats);
        return page;
      }));
      assert.equal(await player.getAttribute('#players .current', 'data-player'), seats.at(-1));
      assert.ok((await peers[0].send(request(peers[0], 'start'))).accepted);
      for (let n = 1; n <= 5; n++) {
        await player.tap('#buzz');
        await player.waitForSelector('[data-choice]:enabled');
        const sum = (await player.textContent('#question')).match(/\d+/g).map(Number).reduce((a, b) => a + b);
        const options = await player.locator('[data-choice] span').allTextContents();
        const choice = options.indexOf(String(sum));
        assert.ok(choice >= 0);
        await player.tap('[data-choice="' + choice + '"]');
        await observer.waitForFunction(n => document.querySelector('#players li:last-child b').textContent === String(n), n);
      }
      for (const [index, page] of [player, observer].entries()) {
        await page.waitForSelector('body[data-phase="finished"]');
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        assert.equal(await page.locator('#players li.active').count(), teams ? 5 : 1);
        if (teams) {
          assert.equal(await page.textContent('#teamA'), '0');
          assert.equal(await page.textContent('#teamB'), '5');
          assert.match(await page.textContent('#hint'), /B 队赢下本局/);
        } else if (index) assert.match(await page.textContent('#hint'), /16 号玩家赢/);
        if (process.env.EGS_EVIDENCE) {
          await page.screenshot({ path: join(process.env.EGS_EVIDENCE, 'quiz-' + count + (index ? '-observer' : '-player') + '.png'), fullPage: true });
        }
      }
      assert.ok(await observer.isHidden('#buzz'));
      assert.deepEqual(errors, []);
    } finally { await browser.close(); }
  });
}

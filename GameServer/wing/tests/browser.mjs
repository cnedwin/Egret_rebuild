// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { chromium } from '../../../Wing/node_modules/playwright-core/index.mjs';
import { binary } from '../../tests/support.mjs';
import { createWingPreview } from '../preview.mjs';
import { runEgs } from '../health.mjs';

// Observe the actual browser sockets without changing the guest SDK or saving join credentials.
function observe(page) {
  const sessions = [];
  page.on('websocket', socket => {
    const session = { views: [], sent: [], accepted: [], closed: false };
    sessions.push(session);
    socket.on('framesent', ({ payload }) => session.sent.push(JSON.parse(payload).type));
    socket.on('framereceived', ({ payload }) => {
      const frame = JSON.parse(payload);
      if (frame.type === 'view') session.views.push(frame);
      if (frame.type === 'receipt') session.accepted.push(frame.accepted);
    });
    socket.on('close', () => { session.closed = true; });
  });
  return sessions;
}

function verifySessions(sessions, wrong) {
  const seats = sessions.map(s => s.views[0]?.seat);
  assert.deepEqual([...seats].sort(), ['p1', 'p2', 'p2', 'spectator']);
  const [before, after] = sessions.filter((_, i) => seats[i] === 'p2');
  const audience = sessions[seats.indexOf('spectator')];
  assert.deepEqual(audience.views[0].view.bots, ['p3', 'p4']);
  const takeover = audience.views.find(row => row.view.bots.includes('p2'));
  assert.ok(takeover && BigInt(takeover.seq) > BigInt(before.views.at(-1).seq));
  assert.ok(BigInt(after.views[0].seq) > BigInt(takeover.seq));
  assert.ok(!after.views[0].view.bots.includes('p2'));
  assert.equal(after.views[0].view.lastChoice, wrong);
  assert.equal(after.views[0].view.holder, 'p1');
  assert.equal(new Set(sessions.map(s => s.views[0].connectionId)).size, 4);
  const { roomId, matchId } = audience.views[0];
  assert.ok(roomId && matchId);
  const secrets = ['seed', 'answer', 'lastChoices', 'botReadyMs', 'state', 'ticket', 'grant'];
  const commands = { p1: ['join', 'start', 'buzz', 'answer'], p2: ['join', 'buzz', 'answer'], spectator: ['join'] };
  for (const session of sessions) {
    const { views, sent, accepted, closed } = session;
    assert.equal(closed, session === before);
    const { seat, connectionId } = views[0];
    assert.ok(connectionId);
    for (const row of views) {
      assert.ok(row.matchId === matchId && row.roomId === roomId && row.connectionId === connectionId);
      assert.ok(row.seat === seat && row.view.seat === seat);
      assert.ok(!secrets.some(key => key in row || key in row.view));
      if (seat === 'spectator') {
        assert.deepEqual(row.view.actions, []);
        assert.ok(!('lastChoice' in row.view));
      }
      if (seat === 'p1') assert.equal(row.view.lastChoice, null);
    }
    assert.deepEqual(sent, commands[seat]);
    assert.deepEqual(accepted, sent.slice(1).map(() => true));
    if (!closed) {
      assert.equal(views.at(-1).seq, audience.views.at(-1).seq);
      const { scores } = views.at(-1).view;
      assert.equal(scores.p1, 1);
      assert.equal(scores.p2, 1);
    }
  }
  return [takeover.seq, after.views[0].seq, audience.views.at(-1).seq];
}

async function buzz(player) {
  await player.locator('#buzz').click();
  await player.locator('[data-choice="0"]:enabled').waitFor();
  const question = await player.locator('#question').textContent();
  const sum = question.match(/\d+/g).reduce((total, n) => total + Number(n), 0);
  const choices = await player.locator('[data-choice] span').allTextContents();
  const correct = choices.indexOf(String(sum));
  assert.ok(correct >= 0);
  return correct;
}

test('Wing keeps one match and private views through bot takeover and a player return', { timeout: 40000 }, async t => {
  const project = fileURLToPath(new URL('../../', import.meta.url));
  const preview = await createWingPreview({ binary, project });
  let browser;
  t.after(async () => {
    try { await browser?.close(); } finally { await preview.dispose(); }
  });
  browser = await chromium.launch({ executablePath: process.env.EGS_BROWSER, headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 980 } });
  page.setDefaultTimeout(10000);
  const sessions = observe(page);
  const capture = async file => {
    if (process.env.EGS_EVIDENCE) await page.screenshot({ path: join(process.env.EGS_EVIDENCE, file) });
  };
  const errors = [];
  page.on('pageerror', error => errors.push(error.name));
  page.on('console', msg => { if (msg.type() === 'error') errors.push('console error'); });
  // Do not include the invitation in an assertion failure or a diagnostic.
  try { await page.goto(preview.url); } catch { throw new Error('Wing navigation failed'); }
  const [one, two, viewer] = await Promise.all(['p1', 'p2', 'spectator'].map(async seat => {
    const frame = page.frameLocator('iframe[data-seat="' + seat + '"]');
    await frame.locator('body[data-state="ready"][data-seat="' + seat + '"] #scene.egret canvas').waitFor();
    return frame;
  }));
  assert.ok(page.frames().every(frame => !new URL(frame.url()).hash));
  assert.ok(!/ticket=/.test(await page.content()));
  await one.locator('#start').click();
  await viewer.locator('body[data-phase="playing"]').waitFor();
  assert.ok(await viewer.locator('#buzz').isHidden());
  assert.ok(await viewer.locator('#start').isHidden());
  assert.equal(await viewer.locator('[data-choice]:disabled').count(), 4);
  await viewer.locator('#scene').click();
  await page.keyboard.press('Space');

  // Keep p2's wrong answer private across takeover. Holding the question as p1
  // prevents the bots from answering while the second player is offline.
  const wrong = (await buzz(two) + 1) % 4;
  const marker = '[data-choice="' + wrong + '"].wrong';
  await two.locator('[data-choice="' + wrong + '"]').click();
  await two.locator(marker).waitFor();
  const first = await buzz(one);
  await page.getByRole('button', { name: '2 号玩家' }).click();
  await two.locator('#connection').click();
  await two.locator('body[data-state="disconnected"]').waitFor();
  await page.getByRole('button', { name: '全部视角' }).click();
  await viewer.locator('[data-player="p2"] use[href="#bot"]').waitFor({ state: 'attached' });
  await capture('wing-bot.png');

  await two.locator('#connection').click();
  await two.locator('body[data-state="ready"] ' + marker).waitFor();
  await viewer.locator('[data-player="p2"] use[href="#player"]').waitFor({ state: 'attached' });
  for (const frame of [one, viewer]) assert.equal(await frame.locator('[data-choice].wrong').count(), 0);
  await capture('wing.png');

  await one.locator('[data-choice="' + first + '"]').click();
  await two.locator('[data-player="p1"] b').filter({ hasText: /^1$/ }).waitFor();
  const second = await buzz(two);
  await two.locator('[data-choice="' + second + '"]').click();
  for (const frame of [one, two, viewer]) {
    await frame.locator('[data-player="p2"] b').filter({ hasText: /^1$/ }).waitFor();
    await frame.locator('#scene.egret canvas').waitFor();
  }
  await two.locator('#buzz:enabled').waitFor();
  await capture('wing-scores.png');

  assert.deepEqual(errors, []);
  const [bot, human, scores] = verifySessions(sessions, wrong);
  t.diagnostic(`Browser ${browser.version()}, one match, four connections, spectator read-only`);
  t.diagnostic(`p2 bot takeover at seq ${bot}, human return at seq ${human}, score 1–1 at seq ${scores}`);
});

async function openParty(t, game, holdSeats) {
  const root = mkdtempSync(join(realpathSync(tmpdir()), 'egs-party-browser-'));
  let manager, browser;
  t.after(async () => {
    try { await browser?.close(); } finally {
      try { await manager?.dispose(); } finally { rmSync(root, { recursive: true, force: true }); }
    }
  });
  const project = join(root, 'party');
  const template = fileURLToPath(new URL('../../', import.meta.url));
  await runEgs({ binary, project: template }, ['new', project, ...game]);
  manager = await createWingPreview({ binary, project, holdSeats });
  browser = await chromium.launch({ executablePath: process.env.EGS_BROWSER, headless: true });
  const page = await browser.newPage({ viewport: { width: 1400, height: 940 } });
  page.setDefaultTimeout(9000);
  const errors = [], sessions = observe(page);
  page.on('pageerror', error => errors.push(error.name));
  try { await page.goto(manager.url); } catch { throw new Error('Wing navigation failed'); }
  const screen = id => page.frameLocator('iframe[data-seat="' + id + '"]');
  const ready = id => screen(id).locator('body[data-state="ready"][data-seat="' + id + '"]').waitFor();
  await Promise.all(['p1', 'p2', 'spectator'].map(ready));
  assert.equal(await page.locator('iframe').count(), 3);
  const choice = page.getByRole('combobox', { name: '切换其他玩家视角' });
  return { browser, page, sessions, errors, screen, ready, choice };
}

for (const holdSeats of [undefined, false]) {
  test('Wing shows eight Quest seats ' + (holdSeats === false ? 'without holders' : 'with default holders'),
    { timeout: 40000 }, async t => {
      const { page, screen, ready, choice, errors } = await openParty(t, [
        '--template', 'quest', '--players', '8', '--min-players', '8'
      ], holdSeats);
      const roster = page.getByRole('status', { name: '额外玩家席位' });
      const held = holdSeats !== false;
      assert.equal(await roster.locator(held ? '[data-state="held"]' : '[data-state="unheld"]').count(), 6);
      assert.ok((await roster.innerText()).includes(held ? '本地代持' : '还缺 6 席'));
      await screen('p1').locator('#start').click();
      if (held) {
        await screen('spectator').locator('body[data-phase="playing"]').waitFor();
      } else {
        await screen('p1').locator('#error').filter({ hasText: '开局人数不足' }).waitFor();
        await screen('spectator').locator('body[data-phase="waiting"]').waitFor();
      }
      await choice.selectOption('p8');
      await ready('p8');
      await page.locator('button[data-seat="all"]').click();
      await roster.locator('[data-seat="p8"][data-state="stage"]').waitFor();
      if (!held) assert.ok((await roster.innerText()).includes('还缺 5 席'));
      assert.equal(await page.locator('iframe:visible').count(), 3);
      assert.ok(page.frames().every(frame => !new URL(frame.url()).hash));
      assert.ok(!/ticket=/.test(await page.content()));
      assert.deepEqual(errors, []);
    });
}

test('Wing quest routes a sparse choice to three successive seats without showing it to spectators',
  { timeout: 40000 }, async t => {
    const design = {
      title: 'Island', palette: 'ember', strategy: 'reserve', turnLimit: 3, energy: 0, targetScore: 5,
      scenes: [{ name: 'Pier', moves: [
        { label: 'Sail', energy: -1, points: 2, next: 0 }, { label: 'Rest', energy: 1, points: 1, next: 0 }
      ] }]
    };
    const { page, sessions, errors, screen, ready, choice } = await openParty(t, [
      '--design', JSON.stringify(design), '--players', '3'
    ]);
    await screen('p1').locator('#start').click();
    for (const seat of ['p1', 'p2', 'p3']) {
      if (seat === 'p3') {
        await choice.selectOption(seat);
        await ready(seat);
      }
      const frame = screen(seat);
      const option = frame.locator('[data-choice="1"]:enabled');
      await option.waitFor();
      assert.equal(await option.locator('span').textContent(), 'Rest');
      assert.ok(await frame.locator('[data-choice="0"]').isHidden());
      await frame.locator('#scene.egret canvas').waitFor();
      await option.click();
    }
    await page.locator('button[data-seat="all"]').click();
    await screen('spectator').locator('body[data-phase="finished"]').waitFor();
    assert.ok(await screen('spectator').locator('#choices').isHidden());
    assert.deepEqual(sessions.map(session => session.views[0].seat).sort(), ['p1', 'p2', 'p3', 'spectator']);
    for (const { views, sent } of sessions) {
      const seat = views[0].seat;
      assert.equal(sent.filter(type => type === 'choose').length, seat === 'spectator' ? 0 : 1);
      for (const { view } of views) {
        if (seat === 'spectator') assert.equal(view.energy, null);
        if (seat !== view.turn) assert.deepEqual(view.choices, []);
      }
    }
    assert.deepEqual(errors, []);
  });

test('Wing opens a late seat on demand and keeps that player in the same quiz after switching away',
  { timeout: 40000 }, async t => {
    const { browser, page, sessions, errors, screen, ready, choice } = await openParty(t, [
      '--template', 'buzzer', '--players', '12'
    ]);
    assert.deepEqual(await choice.locator('option').evaluateAll(rows => rows.map(row => row.value)),
      ['', 'p3', 'p4', 'p5', 'p6', 'p7', 'p8', 'p9', 'p10', 'p11', 'p12']);
    await screen('p1').locator('#start').click();
    await screen('spectator').locator('body[data-phase="playing"]').waitFor();
    await choice.selectOption('p12');
    await ready('p12');
    const wrong = ((await buzz(screen('p12'))) + 1) % 4;
    await choice.selectOption('p10');
    await ready('p10');
    await choice.selectOption('p12');
    await screen('p12').locator('[data-choice="' + wrong + '"]:enabled').click();
    await screen('p12').locator('[data-choice].wrong').waitFor();
    await choice.selectOption('p10');
    const correct = await buzz(screen('p10'));
    await screen('p10').locator('[data-choice="' + correct + '"]').click();
    await page.getByRole('button', { name: '1、2 号和观众' }).click();
    await screen('spectator').locator('[data-player="p10"] b').filter({ hasText: /^1$/ }).waitFor();
    assert.equal(await page.locator('iframe:visible').count(), 3);
    assert.equal(await page.locator('iframe').count(), 5);
    assert.equal(await page.locator('iframe[data-seat="p12"]').isVisible(), false);
    assert.deepEqual(sessions.map(s => s.views[0]?.seat).sort(), ['p1', 'p10', 'p12', 'p2', 'spectator']);
    const { matchId } = sessions[0].views[0];
    for (const { views, sent, closed } of sessions) {
      assert.ok(!closed && views.every(row => row.matchId === matchId));
      const seat = views[0].seat;
      if (seat === 'spectator') {
        assert.deepEqual(sent, ['join']);
        assert.ok(views.every(({ view }) => view.actions.length === 0 && !('lastChoice' in view)));
      } else if (seat === 'p12') {
        assert.ok(views.some(({ view }) => view.lastChoice === wrong));
      } else {
        assert.ok(views.every(({ view }) => view.lastChoice === null));
      }
      assert.ok(views.every(({ view }) => !('lastChoices' in view)));
    }
    assert.ok(page.frames().every(frame => !new URL(frame.url()).hash));
    assert.ok(!/ticket=/.test(await page.content()));
    assert.deepEqual(errors, []);
    if (process.env.EGS_EVIDENCE) await page.screenshot({ path: join(process.env.EGS_EVIDENCE, 'wing-party.png') });
    t.diagnostic('Wing browser ' + browser.version() + ', 12 players, 3 initial screens, 2 seats opened on demand');
  });

// The author starts from an empty directory. After the preview closes, only
// the project and CLI are needed for an independent deployment and replay.
test('a Wing author takes an eight-seat placement game to a standalone deployment',
  { timeout: 60000 }, async t => {
    const root = mkdtempSync(join(realpathSync(tmpdir()), 'egs-outside-'));
    let manager, browser;
    t.after(async () => {
      try { await browser?.close(); } finally {
        try { await manager?.dispose(); } finally { rmSync(root, { recursive: true, force: true }); }
      }
    });
    const adapter = fileURLToPath(new URL('../egs-wing.mjs', import.meta.url));
    const install = fileURLToPath(new URL('../../examples/tiles/install.mjs', import.meta.url));
    const node = (...args) => execFileSync(process.execPath, args, { cwd: root, stdio: 'pipe', encoding: 'utf8' });
    const began = performance.now();
    node(adapter, '--egs', binary, 'new', 'seed', '--template', 'quest', '--players', '8', '--min-players', '8');
    node(install, 'seed', 'table');
    const project = join(root, 'table'), recordDir = join(root, 'records');
    const health = JSON.parse(node(adapter, '--egs', binary, '--project', project, 'check'));
    assert.equal(health.simulation.steps, 18);
    assert.equal(health.replay.steps, 18);
    manager = await createWingPreview({ binary, project, recordDir });
    browser = await chromium.launch({ executablePath: process.env.EGS_BROWSER, headless: true });
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const errors = [], sessions = observe(page);
    page.on('pageerror', e => errors.push(e.name));
    page.setDefaultTimeout(7000);
    try { await page.goto(manager.url); } catch { throw new Error('Placement preview unavailable'); }
    const screen = seat => page.frameLocator('iframe[data-seat="' + seat + '"]');
    const ready = seat => screen(seat).locator('body[data-state="ready"][data-seat="' + seat + '"]').waitFor();
    await Promise.all(['p1', 'p2', 'spectator'].map(ready));
    assert.equal(await page.locator('iframe:visible').count(), 3);
    await screen('p1').locator('#start').click();
    const switcher = page.getByRole('combobox', { name: '切换其他玩家视角' });
    for (let cell = 0; cell < 16; cell++) {
      const n = 1 + cell % 8, seat = 'p' + n;
      if (n > 2) await switcher.selectOption(seat);
      else if (cell === 8) await page.getByRole('button', { name: '1、2 号和观众' }).click();
      await ready(seat);
      const square = screen(seat).locator('[data-cell="' + cell + '"]');
      await square.click();
      if (cell === 7 && process.env.EGS_EVIDENCE) {
        await screen(seat).locator('[data-cell="7"]:disabled').waitFor();
        await page.screenshot({ path: join(process.env.EGS_EVIDENCE, 'wing-tiles.png') });
      }
    }
    await page.getByRole('button', { name: '1、2 号和观众' }).click();
    await screen('spectator').locator('body[data-phase="finished"]').waitFor();
    const elapsed = Math.round(performance.now() - began);
    const observer = sessions.find(s => s.views[0]?.seat === 'spectator');
    const winner = observer.views.at(-1).view.winner;
    assert.match(winner, /^p[1-8]$/);
    assert.equal(new Set(sessions.flatMap(s => s.views.map(v => v.matchId))).size, 1);
    assert.equal(sessions.length, 9);
    assert.deepEqual(observer.sent, ['join']);
    assert.ok(observer.views.every(({ view }) => view.energy === null && !view.choices.length && !view.actions.length));
    assert.equal(sessions.flatMap(s => s.sent).filter(v => v === 'place').length, 16);
    assert.ok(sessions.every(s => s.accepted.every(Boolean)));
    assert.deepEqual(errors, []);
    assert.ok(page.frames().every(frame => !new URL(frame.url()).hash));
    await manager.dispose();
    manager = undefined;
    const recordings = readdirSync(recordDir);
    assert.equal(recordings.length, 1);
    const output = join(root, 'dist');
    await runEgs({ binary, project }, ['build', '--output', output]);
    const result = await runEgs({ binary, project: output }, ['replay', join(recordDir, recordings[0])]);
    assert.equal(result.winner, winner);
    t.diagnostic('Chrome ' + browser.version() + ' · creation to finish ' + elapsed + ' ms, 16 placements, ' +
      result.steps + ' replay steps, CLI rebuild after preview stop');
  });

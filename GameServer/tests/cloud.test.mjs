// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test as nodeTest } from 'node:test';
import { binary } from './support.mjs';
import { fixture, url } from './cloud-fixture.mjs';

const test = process.env.EGS_TEST_LOBBY === '1' && process.env.EGS_TEST_DATABASE_URL ? nodeTest : nodeTest.skip;
const empty = slot => ({ slot, version: '0', data: null });

test('the public cloud client rotates devices and restores only the same account and game after a restart',
  { timeout: 20000 }, async t => {
    const { start, a, phone, b } = await fixture(t);
    const lobby = await start();
    const first = lobby.client(), other = lobby.client(), next = lobby.client();
    assert.equal((await first.login(a)).playerId, 'a');
    const data = { stage: 2, cards: ['雪', '🪷'], hero: { hp: 9, ratio: 9 / 37, position: 0.10101010101010101 }, note: '\u0000' };
    const saved = { slot: 7, version: '1', data };
    assert.deepEqual(await first.writeSave(7, '0', data), saved);
    assert.deepEqual(await first.readSave(0), empty(0));
    assert.equal((await other.login(b)).playerId, 'b');
    assert.deepEqual(await other.readSave(7), empty(7));
    await other.writeSave(7, '0', { stage: 8 });
    assert.equal((await next.login(phone)).playerId, 'a');
    await assert.rejects(first.writeSave(7, '1', { stage: 3 }), { code: 'CLOUD_UNAUTHORIZED' });
    assert.deepEqual(await next.readSave(7), saved);
    await assert.rejects(next.writeSave(7, '0', {}), { code: 'SAVE_CONFLICT' });
    await next.logout();
    await lobby.stop();

    const restarted = (await start()).client();
    await restarted.login(a);
    assert.deepEqual(await restarted.readSave(7), saved);
    assert.deepEqual(await restarted.deleteSave(7, '1'), { slot: 7, version: '2', data: null });
    const separate = (await start(randomUUID())).client();
    await separate.login(phone);
    assert.deepEqual(await separate.readSave(7), empty(7));
  });

test('two independent lobbies cannot both create or overwrite a slot and deletion preserves its revision',
  { timeout: 20000 }, async t => {
    const { start, a } = await fixture(t);
    const left = await start(), right = await start();
    const x = (await left.post(a, 'login', {})).session, y = (await right.post(a, 'login', {})).session;
    for (const version of ['0', '1']) {
      const writes = await Promise.all([left, right].map(({ request }, i) =>
        request(url + '/writeSave', i ? y : x, { slot: 2, version, data: { side: i } })));
      assert.deepEqual(writes.map(r => r.status).sort(), [200, 409]);
      const side = writes.findIndex(r => r.status === 200);
      const winner = { slot: 2, version: String(Number(version) + 1), data: { side } };
      assert.deepEqual(writes[side].data, winner);
      assert.deepEqual(await left.post(x, 'readSave', { slot: 2 }), winner);
      assert.deepEqual(await right.post(y, 'readSave', { slot: 2 }), winner);
    }
    const removed = { slot: 2, version: '3', data: null };
    assert.deepEqual(await left.post(x, 'writeSave', { slot: 2, version: '2', data: null }), removed);
    for (const version of ['0', '2']) await right.post(y, 'writeSave', { slot: 2, version, data: {} }, 409);
    assert.deepEqual(await right.post(y, 'readSave', { slot: 2 }), removed);
    assert.deepEqual(await right.post(y, 'writeSave', { ...removed, data: {} }), { slot: 2, version: '4', data: {} });
  });

test('save routes enforce session ownership, canonical versions and the UTF-8 request limit',
  { timeout: 15000 }, async t => {
    const { start, a } = await fixture(t);
    const { post } = await start();
    const { session } = await post(a, 'login', {});
    await post(a, 'readSave', { slot: 0 }, 401);
    await post(session, 'readSave', { slot: 0, playerId: 'b' }, 400);
    for (const slot of [-1, 8, '0', 0.5]) await post(session, 'readSave', { slot }, 400);
    const write = { slot: 0, version: '0', data: {} };
    for (const version of [0, '-1', '01', ' 0', '9223372036854775808']) {
      await post(session, 'writeSave', { ...write, version }, 400);
    }
    for (const patch of [{ playerId: 'b' }, { namespace: 'other' }, { data: undefined }, { data: [] }, { data: 1 }]) {
      await post(session, 'writeSave', { ...write, ...patch }, 400);
    }
    const room = 16384 - Buffer.byteLength(JSON.stringify({ ...write, data: { text: '' } }));
    const text = '雪'.repeat(Math.floor(room / 3)) + '.'.repeat(room % 3);
    await post(session, 'writeSave', { ...write, data: { text: text + '.' } }, 413);
    assert.deepEqual(await post(session, 'readSave', { slot: 0 }), empty(0));
    const saved = await post(session, 'writeSave', { ...write, data: { text } });
    assert.ok(saved.version === '1' && saved.data.text === text);
    assert.deepEqual(await post(session, 'logout', {}), { ok: true });
    await post(session, 'readSave', { slot: 0 }, 401);
    await post(session, 'writeSave', { slot: 0, version: '1', data: null }, 401);
  });

// Exercise the default browser fetch transport with the modules from a freshly generated project.
// Intercept only the test origin. The application endpoints still reach the real Rust lobby and database.
test('the browser imports the editable project, renews a seat and reads a save from another device',
  { skip: !process.env.EGS_BROWSER, timeout: 30000 }, async t => {
    const { chromium } = await import('../../Wing/node_modules/playwright-core/index.mjs');
    const { start, a, phone } = await fixture(t);
    const { post, request } = await start();
    const { session } = await post(a, 'login', {});
    const { roomId } = await post(session, 'create', { requestId: 'first' });
    await post(session, 'writeSave', { slot: 3, version: '0', data: { label: '星光🌌' } });
    const tmp = mkdtempSync(join(realpathSync(tmpdir()), 'egs-cloud-web-'));
    t.after(() => rmSync(tmp, { recursive: true, force: true }));
    const project = join(tmp, 'game');
    execFileSync(binary, ['new', project, '--template', 'firefly'], { stdio: 'pipe' });
    const browser = await chromium.launch({ executablePath: process.env.EGS_BROWSER, headless: true });
    try {
      const page = await browser.newPage();
      const origin = new URL(url).origin;
      const calls = [];
      let malformed = false;
      await page.route('**/*', async route => {
        const req = route.request();
        const target = req.url();
        if (target === origin + '/') return route.fulfill({ contentType: 'text/html', body: '<title>EGS</title>' });
        for (const name of ['cloud.mjs', 'engine.mjs']) {
          if (target === origin + '/' + name) return route.fulfill({
            contentType: 'text/javascript', path: join(project, 'client', name)
          });
        }
        if (!target.startsWith(url + '/') || req.method() !== 'POST') return route.abort();
        if (malformed) return route.fulfill({ status: 200, body: Buffer.from([0xc3, 0x28]) });
        const { authorization, cookie, referer } = await req.allHeaders();
        assert.ok(authorization?.startsWith('Bearer ') && !cookie && !referer);
        const { status, data } = await request(target, authorization.slice(7), req.postDataJSON());
        calls.push(target.slice(url.length + 1));
        await route.fulfill({ status, json: data });
      });
      await page.goto(origin);
      const result = await page.evaluate(async ({ url, phone }) => {
        document.cookie = 'unrelated=local; Secure';
        const { createGameCloud } = await import('/cloud.mjs');
        const cloud = createGameCloud({ url });
        try {
          const { rooms } = await cloud.login(phone);
          const { seat, game } = await cloud.getRoomGrant(rooms[0].roomId);
          const slot = await cloud.readSave(3);
          const saved = await cloud.writeSave(3, slot.version, { label: slot.data.label + '✓' });
          await cloud.logout();
          return { rooms, seat, game, saved };
        } finally { cloud.dispose(); }
      }, { url, phone });
      assert.deepEqual(result, { rooms: [{ roomId, seat: 'p1', status: 'waiting' }], seat: 'p1', game: 'buzzer',
        saved: { slot: 3, version: '2', data: { label: '星光🌌✓' } } });
      assert.deepEqual(calls, ['login', 'grant', 'readSave', 'writeSave', 'logout']);
      await post(session, 'readSave', { slot: 3 }, 401);
      const fresh = await post(a, 'login', {});
      assert.deepEqual(await post(fresh.session, 'readSave', { slot: 3 }), result.saved);
      malformed = true;
      assert.equal(await page.evaluate(async ({ url, phone }) => {
        const { createGameCloud } = await import('/cloud.mjs');
        const cloud = createGameCloud({ url });
        try { await cloud.login(phone); } catch (error) { return error.code; }
        finally { cloud.dispose(); }
      }, { url, phone }), 'INVALID_CLOUD_RESPONSE');
    } finally { await browser.close(); }
  });

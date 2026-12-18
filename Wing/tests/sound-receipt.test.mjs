// SPDX-License-Identifier: Apache-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { createWingServer } from '../server/index.mjs';
import { WebSocket } from 'ws';
import { once } from 'node:events';
import { createServer, get } from 'node:http';
import { serveRangedFile, serveStaticFile } from '../server/workbench/http.mjs';
import { generateSound } from '../server/workbench/sound-operation.mjs';
import { isolateWingHome } from './wing-home.mjs';

// The commit records and engine versions these tests write go to a Wing home of their own, removed at the end.
isolateWingHome();

test('sounds in one physical project share a journal worker while their providers overlap', {
  timeout: 30000
}, async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-sound-race-'));
  const dir = path.join(root, 'project');
  const alias = path.join(root, 'alias');
  const home = process.platform === 'win32' ? 'USERPROFILE' : 'HOME';
  const previous = process.env[home];
  const workers = new Set();
  const observe = worker => workers.add(worker);
  t.after(() => {
    process.off('worker', observe);
    if (previous === undefined) delete process.env[home];
    else process.env[home] = previous;
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 3 });
  });
  process.env[home] = root;
  fs.mkdirSync(dir);
  fs.symlinkSync(dir, alias, 'junction');
  const slots = ['select', 'return'].map(id => ({ id, kind: 'audio_sfx', prompt: id }));
  fs.writeFileSync(path.join(dir, 'slots.json'), JSON.stringify({ slots }));
  const ready = Promise.withResolvers();
  const calls = [];
  const byok = {
    async generateSlotAsset({ slotId, projectDir }) {
      calls.push(slotId);
      if (calls.length === slots.length) ready.resolve();
      await ready.promise;
      const name = slotId + '.wav';
      fs.mkdirSync(path.join(projectDir, 'assets'), { recursive: true });
      fs.writeFileSync(path.join(projectDir, 'assets', name), slotId);
      return { url: '/assets/' + name, provider: 'test' };
    }
  };
  process.on('worker', observe);
  const receipts = await Promise.all(
    slots.map((slot, index) =>
      generateSound({ target: { id: 'game', dir: index ? alias : dir }, slot, body: {}, byok, verifyOwner() {} })
    )
  );
  assert.equal(workers.size, 1);
  assert.deepEqual(calls.sort(), ['return', 'select']);
  assert.deepEqual(receipts.map(row => row.seq).sort(), [1, 2]);
  const saved = JSON.parse(fs.readFileSync(path.join(dir, 'slots.json'), 'utf8'));
  for (const { id, url } of saved.slots) assert.equal(url, '/games-live/game/assets/' + id + '.wav');
});

for (const ranged of [false, true]) {
  test('aborting a ' + (ranged ? 'ranged' : 'static') + ' response releases the open preview file', async t => {
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-abort-media-'));
    const file = path.join(folder, 'preview.wav');
    fs.writeFileSync(file, Buffer.alloc(256 * 1024));
    const piped = Promise.withResolvers();
    const server = createServer((req, res) => {
      res.once('pipe', stream => {
        piped.resolve(stream);
        res.destroy();
      });
      if (ranged) serveRangedFile(req, res, file);
      else serveStaticFile(res, file);
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    let stream;
    t.after(async () => {
      if (stream && !stream.closed) {
        stream.destroy();
        await once(stream, 'close');
      }
      await new Promise(resolve => server.close(resolve));
      fs.rmSync(folder, { recursive: true, force: true, maxRetries: 3 });
    });
    const request = get('http://127.0.0.1:' + server.address().port, { headers: { Range: 'bytes=1-' } });
    request.on('error', () => {});
    stream = await piped.promise;
    if (!stream.closed)
      await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(Error('Preview file still open after disconnect')), 2000);
        stream.once('close', () => {
          clearTimeout(timer);
          resolve();
        });
      });
    assert.equal(stream.fd, null);
  });
}

test('one sound operation survives lost replies, disconnection and server restart without a second provider request', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-sound-'));
  const gamesRoot = path.join(root, 'games'),
    id = 'five-lanterns',
    slotId = 'sfx-select',
    operationId = randomUUID();
  let app,
    socket,
    calls = 0;
  const release = Promise.withResolvers(),
    started = Promise.withResolvers();
  t.after(async () => {
    release.resolve();
    socket?.terminate();
    await app?.close();
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 });
  });
  fs.cpSync(path.join(import.meta.dirname, '../games', id), path.join(gamesRoot, id), { recursive: true });
  async function start() {
    app = await createWingServer({ gamesRoot, homeDir: path.join(root, 'home'), port: 0, protectTemplates: false });
    const settings = app.byok.loadRawConfig();
    app.byok.loadRawConfig = () => ({ ...settings, preferredBrain: 'builtin-synth' });
    const original = app.byok.generateSlotAsset.bind(app.byok);
    app.byok.generateSlotAsset = async args => {
      calls++;
      started.resolve();
      if (calls === 1) await release.promise;
      return original(args);
    };
  }
  const request = (prompt = 'select') =>
    fetch(app.url + '/api/projects/' + id + '/slots/' + slotId + '/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-wing-operation': operationId },
      body: JSON.stringify({ prompt })
    });
  await start();
  const first = request();
  await Promise.race([started.promise, first.then(() => assert.fail('provider did not run'))]);
  const duplicate = await request();
  release.resolve();
  const response = await first;
  assert.equal(duplicate.status, 409);
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.delivery.operationId, operationId);
  const connect = async () => {
    socket = new WebSocket(app.url.replace('http', 'ws') + '/ws');
    await once(socket, 'open');
    const reply = once(socket, 'message', { signal: AbortSignal.timeout(5000) });
    socket.send(JSON.stringify({ event: 'slot-subscribe', projectId: id }));
    const state = JSON.parse((await reply)[0]);
    assert.equal(state.event, 'slot-snapshot');
    assert.equal(state.slots.find(item => item.slotId === slotId)?.operationId, operationId);
    socket.terminate();
    return state;
  };
  const prior = await connect();
  await app.close();
  await start();
  assert.notEqual((await connect()).epoch, prior.epoch);
  const repeated = await (await request()).json();
  assert.equal(repeated.url, result.url);
  assert.equal(repeated.replayed, true);
  assert.equal((await request('different')).status, 409);
  const check = await fetch(app.url + '/api/projects/' + id + '/operations/' + operationId);
  assert.equal(check.status, 200);
  assert.equal((await check.json()).result.url, result.url);
  assert.equal(calls, 1);
  const { previewOrigin } = await (await fetch(app.url + '/api/bootstrap')).json();
  const url = previewOrigin + result.url;
  const bytes = fs.readFileSync(path.join(gamesRoot, id, 'assets', path.basename(result.url)));
  for (const [range, start, end] of [
    ['0-1', 0, 1],
    ['-4', bytes.length - 4, bytes.length - 1],
    ['3-', 3, bytes.length - 1]
  ]) {
    const part = await fetch(url, { headers: { Range: 'bytes=' + range } });
    assert.equal(part.status, 206);
    assert.equal(part.headers.get('content-range'), `bytes ${start}-${end}/${bytes.length}`);
    assert.equal(part.headers.get('cache-control'), 'no-store');
    assert.deepEqual(Buffer.from(await part.arrayBuffer()), bytes.subarray(start, end + 1));
  }
  const outside = await fetch(url, { headers: { Range: 'bytes=' + bytes.length + '-' } });
  assert.equal(outside.status, 416);
  const head = await fetch(url, { method: 'HEAD' });
  assert.equal(head.status, 200);
  assert.equal(Number(head.headers.get('content-length')), bytes.length);
  assert.equal(head.headers.get('accept-ranges'), 'bytes');
});

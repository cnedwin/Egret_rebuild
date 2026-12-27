// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { createWingServer } from '../server/index.mjs';
import { synthesizeDeepPlayableFromSpark } from '../server/gameplay-dna-library.mjs';
import { isolateWingHome } from './wing-home.mjs';

const home = isolateWingHome();

async function studio(t, template = false) {
  const gamesRoot = fs.mkdtempSync(path.join(home, 'games-'));
  const id = template ? 'five-lanterns' : 'voices';
  const dir = path.join(gamesRoot, id);
  if (template) fs.cpSync(path.resolve(import.meta.dirname, '../games', id), dir, { recursive: true });
  else {
    fs.mkdirSync(path.join(dir, 'assets'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'wing.project.json'), JSON.stringify({ id, title: 'Welcome', mode: '2d' }));
    fs.writeFileSync(
      path.join(dir, 'slots.json'),
      JSON.stringify({
        slots: [
          { id: 'voice-hello', kind: 'audio_voice', line: '欢迎', prompt: '沉稳' },
          { id: 'hero', kind: 'sprite2d', label: 'Hero' }
        ]
      })
    );
  }
  const app = await createWingServer({ gamesRoot, port: 0, protectTemplates: template });
  t.after(() => app.close());
  const base = app.url + '/api/projects/' + id;
  const send = (route, body, headers = {}) =>
    fetch(base + route, {
      method: route === '/release' ? 'PUT' : 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body)
    });
  return { app, base, send, dir };
}

test('release edits compare only touched fields and reject stale edits to the same field', async t => {
  const { send, base } = await studio(t);
  const read = async () => (await (await fetch(base + '/release')).json()).release;
  const before = await read();
  const update = (release, expected) => send('/release', { release, expected });
  const wechat = { appId: 'wx1234567890abcdef' };
  assert.equal((await update({ wechat }, { wechat: { appId: '' } })).status, 200);
  assert.equal((await update({ wechat: { rewardedAdUnit: 'unit' } }, { wechat: { rewardedAdUnit: '' } })).status, 200);
  assert.equal((await update({ name: { en: 'New' } }, { name: { en: before.name.en } })).status, 200);
  assert.equal((await update({ wechat: { appId: 'another' } }, { wechat: { appId: '' } })).status, 409);
  assert.equal((await update({ ...before, version: '2.0.0' })).status, 409);
  const final = await read();
  assert.equal(final.name.en, 'New');
  assert.deepEqual(final.wechat, { ...wechat, rewardedAdUnit: 'unit' });
  assert.equal(
    (await send('/release', { release: { version: '2.0.0' } }, { 'x-wing-project-key': 'stale' })).status,
    409
  );
});

test('invalid listings leave protected templates alone and a local report follows the copy', async t => {
  const { app, send, base } = await studio(t, true);
  const projects = async () => (await (await fetch(app.url + '/api/bootstrap')).json()).projects.map(p => p.id);
  const before = await projects();
  for (const release of [{ version: 'bad' }, { mobile: { versionCode: 0 } }, { servers: ['ftp://example.com'] }])
    assert.equal((await send('/release', { release })).status, 400);
  assert.deepEqual(await projects(), before);
  const save = async analyticsUrl => (await send('/release', { release: { analyticsUrl } })).json();
  const copy = await save(base + '/live');
  assert.equal(copy.autoForked, true);
  assert.equal(copy.release.analyticsUrl, app.url + '/api/projects/' + copy.projectId + '/live');
  const response = await fetch(copy.release.analyticsUrl, {
    method: 'POST',
    body: JSON.stringify({
      game: copy.projectId,
      version: '1.0.0',
      session: 'test',
      events: [{ at: Date.now(), event: 'screen', props: { id: 'title' } }]
    })
  });
  assert.equal(response.status, 204);
  const remote = 'https://stats.example.org/api/projects/five-lanterns/live';
  assert.equal((await save(remote)).release.analyticsUrl, remote);
});

test('a late voice stays available as a candidate without replacing a newer recording or a changed line', async t => {
  const { app, dir, send } = await studio(t);
  const file = path.join(dir, 'slots.json');
  const read = () => JSON.parse(fs.readFileSync(file));
  const first = read();
  app.byok.voiceProvider = () => 'mock';
  const installed = [];
  for (const change of ['upload', { line: '再见' }, { prompt: '欢快' }, { file: 'assets/manual.wav' }]) {
    fs.writeFileSync(file, JSON.stringify(first));
    const began = Promise.withResolvers(),
      finish = Promise.withResolvers();
    app.byok.generateSlotAsset = async ({ projectDir }) => {
      began.resolve();
      await finish.promise;
      fs.mkdirSync(path.join(projectDir, 'assets'), { recursive: true });
      fs.writeFileSync(path.join(projectDir, 'assets', 'late.wav'), 'late recording');
      return { provider: 'mock', url: '/games-live/voices/assets/late.wav' };
    };
    const pending = app.orchestrator.fillVoiceSlots('voices', { onSlot: slot => installed.push(slot) });
    await began.promise;
    try {
      if (change === 'upload') {
        // 8 kHz, mono, 16-bit PCM with one silent sample.
        const wav = '524946462600000057415645666d74201000000001000100401f0000803e00000200100064617461020000000000';
        const upload = await send('/slots/voice-hello/upload', {
          fileName: 'manual.wav',
          dataUrl: 'data:audio/wav;base64,' + Buffer.from(wav, 'hex').toString('base64')
        });
        assert.equal(upload.status, 200);
        assert.match(read().slots[0].url, /-upload-\d+\.wav$/);
      } else {
        const now = read();
        Object.assign(now.slots[0], change);
        fs.writeFileSync(file, JSON.stringify(now));
      }
    } finally {
      finish.resolve();
    }
    const now = read();
    const [result] = await pending;
    assert.deepEqual(read(), now);
    assert.equal(installed.length, 0);
    assert.match(result.candidate, /^\.wing\/voice-candidates\//);
    assert.equal(fs.readFileSync(path.join(dir, result.candidate), 'utf8'), 'late recording');
  }
  assert.deepEqual(await app.orchestrator.fillVoiceSlots('voices'), []);
});

test('a delayed voice cannot follow a project ID into another workspace', async t => {
  const { app, dir } = await studio(t);
  const other = path.join(home, 'another', 'voices');
  fs.cpSync(dir, other, { recursive: true });
  const before = fs.readFileSync(path.join(dir, 'slots.json'));
  app.byok.voiceProvider = () => 'mock';
  app.byok.generateSlotAsset = async ({ projectDir }) => {
    fs.mkdirSync(path.join(projectDir, 'assets'), { recursive: true });
    fs.writeFileSync(path.join(projectDir, 'assets', 'late.wav'), 'late recording');
    app.orchestrator.resolveProjectDirFn = () => other;
    return { provider: 'mock', url: '/games-live/voices/assets/late.wav' };
  };
  const [result] = await app.orchestrator.fillVoiceSlots('voices');
  assert.match(result.error, /工程已切换/);
  for (const location of [dir, other]) {
    assert.deepEqual(fs.readFileSync(path.join(location, 'slots.json')), before);
    assert.deepEqual(fs.readdirSync(path.join(location, 'assets')), []);
  }
});

test('an explicit local artist or local default never asks the primary model to animate', async t => {
  const { app, send, dir } = await studio(t);
  let calls = 0;
  app.byok.pickAvailableLlm = () => 'mock';
  app.byok.generateMultimodalText = async () => {
    calls++;
    return { text: '{}' };
  };
  for (const provider of ['procedural-hd', 'auto']) {
    app.byok.loadRawConfig = () => ({ preferredImageProvider: provider === 'auto' ? 'procedural-hd' : 'auto' });
    const response = await send('/slots/hero/generate', { provider, animate: true });
    assert.equal(response.status, 200);
    const result = await response.json();
    const sheet = JSON.parse(fs.readFileSync(path.join(dir, 'assets', path.basename(result.url))));
    assert.equal(sheet.type, 'wing-anim-4state');
    assert.equal(sheet.frames.length, 4);
    assert.equal(calls, 0);
  }
  app.byok.loadRawConfig = () => ({ preferredImageProvider: 'auto' });
  await send('/slots/hero/generate', { provider: 'auto', animate: true });
  assert.equal(calls, 1);
});

test('external drawings, including the sheet and each frame, follow the registered id after a folder rename', async t => {
  const { app, send, dir } = await studio(t);
  const folderPath = path.join(home, 'Renamed game');
  fs.cpSync(dir, folderPath, { recursive: true });
  fs.writeFileSync(path.join(folderPath, 'game.mjs'), 'export {};\n');
  const opened = await fetch(app.url + '/api/projects/open-external', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ folderPath, upgradeModular: 'if-empty' })
  });
  assert.equal(opened.status, 200);
  const { project } = await opened.json();
  assert.equal(project.id, 'voices');
  const preview = url => fetch(app.orchestrator.previewOrigin + url);
  const asset = async url => {
    assert.ok(url.startsWith('/games-live/voices/assets/'), url);
    const result = await preview(url);
    assert.equal(result.status, 200, url);
    const bytes = Buffer.from(await result.arrayBuffer());
    const stored = fs.readFileSync(path.join(folderPath, 'assets', path.basename(url)));
    if (url.endsWith('.json')) assert.deepEqual(JSON.parse(bytes), JSON.parse(stored));
    else assert.deepEqual(bytes, stored);
    return bytes;
  };
  for (const animate of [false, true]) {
    const response = await send(
      '/slots/hero/generate',
      { provider: 'procedural-hd', animate },
      { 'x-wing-project-key': project.projectKey }
    );
    assert.equal(response.status, 200);
    const picture = await response.json();
    const boot = await (await preview('/games-live/voices/boot.json')).json();
    assert.equal(boot.slots.hero, picture.url);
    const bytes = await asset(picture.url);
    if (!animate) continue;
    const sheet = JSON.parse(bytes);
    assert.equal(sheet.previewUrl, picture.previewUrl);
    assert.equal(sheet.frames.length, 4);
    assert.deepEqual(sheet.frames, picture.frames);
    for (const url of [sheet.previewUrl, ...sheet.frames]) await asset(url);
  }
  assert.deepEqual(fs.readdirSync(path.join(dir, 'assets')), []);
});

test('offline 3D stages use the chosen orientation in both metadata and game code', () => {
  for (const [orientation, width, height] of [
    ['portrait', 450, 800],
    ['landscape', 960, 540]
  ]) {
    const game = synthesizeDeepPlayableFromSpark('立体竖屏跑酷', [], { orientation, dimension: '3d' });
    assert.deepEqual([game.mode, game.width, game.height], ['3d', width, height]);
    assert.match(game.gameMjs, new RegExp('wingPlay3d\\(\\{\\s*width: ' + width + ',\\s*height: ' + height));
  }
});

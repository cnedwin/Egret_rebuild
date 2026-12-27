// SPDX-License-Identifier: Apache-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { importLocalDroppedAssets } from '../server/asset-pipeline.mjs';
import { decodePngToRgba, encodeRgbaToPng } from '../server/atlas-baker.mjs';
import { exportPlayableHtml } from '../server/exporter.mjs';
import { projectBoot } from '../server/play-preview.mjs';
import { startWorkbenchServer } from './workbench-server.mjs';

const wing = path.resolve(import.meta.dirname, '..');
const file = (name, data) => ({ name, dataBase64: Buffer.from(data).toString('base64') });
const image = (name, channel = 0) => {
  const color = [0, 0, 0, 255];
  color[channel] = 255;
  return file(name, encodeRgbaToPng(8, 8, Buffer.from(Array(64).fill(color).flat())));
};
const dropStagePos = { x: 460, y: 180 };

function project(slots = []) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-local-art-'));
  const gamesRoot = path.join(home, 'games');
  const projectDir = path.join(gamesRoot, 'demo');
  fs.mkdirSync(path.join(projectDir, 'src'), { recursive: true });
  const write = (name, data) =>
    fs.writeFileSync(path.join(projectDir, name), typeof data === 'string' ? data : JSON.stringify(data));
  write('wing.project.json', { id: 'demo', title: 'Demo', mode: '2d', width: 640, height: 360, revision: 1 });
  write('slots.json', { slots });
  write('tuning.json', { parameters: [] });
  write('game.mjs', "import './src/main.ts';");
  write(
    'src/main.ts',
    [
      "import { wingPlay } from '@egret/wing/runtime';",
      'await wingPlay({width:640,height:360,setup(game,wing){',
      "  (globalThis as any).hero=wing.slot2d('hero',{x:160,y:150,width:96,height:96});",
      '}});'
    ].join('\n')
  );
  const options = {
    projectDir,
    vendorDir: path.join(wing, 'vendor'),
    sdkPath: path.join(wing, 'public/runtime/wing-sdk.mjs')
  };
  return {
    home,
    gamesRoot,
    projectDir,
    cleanup: () => fs.rmSync(home, { recursive: true, force: true }),
    drop: (files, options) => importLocalDroppedAssets({ projectDir, projectId: 'demo', files, ...options }),
    read: name => JSON.parse(fs.readFileSync(path.join(projectDir, name), 'utf8')),
    bytes: url => fs.readFileSync(path.join(projectDir, 'assets', path.basename(url))),
    page: () => exportPlayableHtml(options)
  };
}

function fixture(t) {
  const game = project([{ id: 'hero', kind: 'sprite2d', url: '/games-live/demo/assets/original.png' }]);
  t.after(game.cleanup);
  return game;
}

test('local pictures, layout objects and sounds keep distinct identities even with the same safe name', t => {
  const { drop, bytes, read } = fixture(t);
  const pictures = [image('英雄.png'), image('地面.png', 1), image('英雄.png', 2)];
  const { importedItems } = drop(pictures, { dropStagePos });
  const props = read('layout.json').props;
  assert.equal(new Set(props.map(p => p.id)).size, 3);
  for (const [index, { slot }] of importedItems.entries()) {
    assert.equal(slot.url, props[index].imageUrl);
    assert.ok(slot.label.includes(pictures[index].name.slice(0, -4)));
    assert.equal(bytes(slot.url).toString('base64'), pictures[index].dataBase64);
  }
  drop([file('点击.wav', 'a')]);
  const { slots } = drop([file('跳跃.wav', 'b')]);
  assert.equal(new Set(slots.map(s => s.id)).size, 6);
  assert.equal(new Set(slots.map(s => s.url)).size, 6);
  assert.deepEqual(
    slots.slice(-2).map(slot => bytes(slot.url).toString()),
    ['a', 'b']
  );
});

test('a drop pairs each atlas before grouping consecutive numbered frames and keeps unrelated files', t => {
  const { drop, bytes, read } = fixture(t);
  const atlas = { frames: { run: { x: 0, y: 0, w: 8, h: 8 } } };
  const red = image('runner.png');
  const green = image('tiles.png', 1);
  const { importedItems, slots } = drop([
    image('other.png', 2),
    file('runner.json', JSON.stringify(atlas)),
    green,
    file('index.json', JSON.stringify({ ...atlas, meta: { image: green.name } })),
    red,
    image('monster1.png'),
    image('tree2.png'),
    image('walk02.png', 1),
    image('walk01.png'),
    image('walk04.png'),
    file('theme.wav', 'a')
  ]);
  assert.equal(slots[0].url, '/games-live/demo/assets/original.png');
  assert.equal(new Set(slots.map(s => s.id)).size, 9);
  const ofType = type => importedItems.filter(item => item.type === type);
  assert.deepEqual(
    ofType('atlas-sheet').map(a => bytes(a.slot.previewUrl).toString('base64')),
    [red.dataBase64, green.dataBase64]
  );
  assert.equal(ofType('audio').length, 1);
  assert.equal(ofType('image').length, 4);
  assert.equal(ofType('sequence').length, 1);
  const frames = JSON.parse(bytes(ofType('sequence')[0].slot.url)).frames;
  assert.deepEqual(
    frames.map(url => bytes(url).toString('base64')),
    [red.dataBase64, green.dataBase64]
  );
  assert.throws(() => drop([image('one.png'), image('two.png')], { targetSlotId: 'hero' }));
  assert.deepEqual(read('slots.json').slots, slots);
});

function animation(t) {
  const game = fixture(t);
  game.drop([image('walk01.png'), image('walk02.png', 1)], { targetSlotId: 'hero' });
  game.drop([image('prop.png', 2)], { dropStagePos });
  return game;
}

const inlineBoot = html => JSON.parse(/window\.__WING_INLINE_BOOT__ = (.*);\n/.exec(html)[1]);

test('the stage and standalone page preserve which themes the game plays itself', async t => {
  const game = project([
    { id: 'theme-bgm', kind: 'audio_bgm', playback: 'game', url: null },
    { id: 'duel-bgm', kind: 'audio_bgm', playback: 'game', url: null },
    { id: 'sfx-old', kind: 'audio_bgm', url: null },
    { id: 'sfx-coin-bgm', kind: 'audio_sfx', url: null }
  ]);
  t.after(game.cleanup);
  game.drop([file('calm.wav', 'RIFF')], { targetSlotId: 'theme-bgm' });
  const boot = projectBoot(game.projectDir, 'demo');
  const page = inlineBoot(await game.page());
  assert.deepEqual(boot.gameMusicSlots, ['theme-bgm', 'duel-bgm']);
  assert.deepEqual(page.gameMusicSlots, boot.gameMusicSlots);
  assert.deepEqual(page.audioKinds, boot.audioKinds);
  assert.match(page.slots['theme-bgm'], /^data:audio\/wav;base64,/);
});

test('single-file HTML embeds both the sheet type and the images placed in the layout', async t => {
  const { page, read } = animation(t);
  const boot = inlineBoot(await page());
  assert.match(boot.slots.hero, /\.sheet\.json$/);
  const sheet = await (await fetch(boot.slots.hero)).json();
  assert.equal(sheet.frames.length, 2);
  for (const url of [...sheet.frames, boot.layout.props[0].imageUrl]) assert.match(url, /^data:image\/png;base64,/);
  assert.match(read('layout.json').props[0].imageUrl, /^\/games-live\//);
});

test('the exported actor cycles and the placed picture remains visible without the server', {
  skip: !process.env.WING_TEST_BROWSER_EXE && 'Set WING_TEST_BROWSER_EXE for offline rendering'
}, async t => {
  const { page: exportPage, projectDir } = animation(t);
  const html = path.join(projectDir, 'game.html');
  fs.writeFileSync(html, await exportPage());
  const { chromium } = await import('playwright-core');
  const browser = await chromium.launch({ executablePath: process.env.WING_TEST_BROWSER_EXE, headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('requestfailed', request => errors.push(request.url().slice(0, 100)));
    await page.context().setOffline(true);
    await page.goto(pathToFileURL(html).href);
    await page.waitForFunction(() => globalThis.hero?.numChildren === 3, undefined, { timeout: 15000 });
    const colors = new Set();
    const deadline = Date.now() + 10000;
    while (Date.now() < deadline && colors.size < 2) {
      const { width, rgba: data } = decodePngToRgba(await page.screenshot());
      const rgb = (x, y) => [...data.subarray((width * y + x) * 4, (width * y + x) * 4 + 3)].join();
      if (rgb(460, 180) === '0,0,255') colors.add(rgb(160, 150));
    }
    assert.deepEqual([...colors].sort(), ['0,255,0', '255,0,0']);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});

test('a static upload and clear discard stale files and animation; new music slots reach the boot by kind', async t => {
  const game = project();
  t.after(game.cleanup);
  const { home, gamesRoot, drop, projectDir } = game;
  const { importedItems } = drop([image('walk01.png'), image('walk02.png', 1)], { targetSlotId: 'hero' });
  const old = importedItems[0].slot;
  old.file = 'assets/' + path.basename(old.url);
  fs.writeFileSync(path.join(projectDir, 'slots.json'), JSON.stringify({ slots: [old] }));
  const server = await startWorkbenchServer({ home, gamesRoot, protectTemplates: false });
  try {
    const base = server.url + '/api/projects/demo';
    const { project } = await (await fetch(base)).json();
    const post = async (route, body) => {
      const response = await fetch(base + route, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-wing-project-key': project.projectKey },
        body: JSON.stringify(body)
      });
      const result = await response.json();
      assert.equal(response.status, 200, result.error);
      return result;
    };
    const upload = '/slots/hero/upload';
    const pic = image('still.png');
    const {
      slots: [still]
    } = await post(upload, { fileName: pic.name, dataUrl: 'data:image/png;base64,' + pic.dataBase64 });
    assert.ok(!still.animated && !still.previewUrl && !still.spineMeta);
    assert.notEqual(still.file, old.file);
    const {
      slots: [empty]
    } = await post(upload, { clear: true });
    assert.ok(!empty.url && !empty.file && !empty.animated && !empty.previewUrl);
    assert.equal(inlineBoot(await game.page()).slots.hero, undefined);
    const { slot } = await post('/slots', { kind: 'audio_bgm', label: '关卡配乐' });
    assert.match(slot.id, /-bgm$/);
    assert.equal(projectBoot(projectDir, 'demo').audioKinds[slot.id], 'audio_bgm');
    const split = await post('/assets/import', {
      files: [image('walk01.png'), image('walk02.png', 1)],
      groupSequences: false
    });
    assert.deepEqual(
      split.importedItems.map(item => item.type),
      ['image', 'image']
    );
  } finally {
    await server.close();
  }
});

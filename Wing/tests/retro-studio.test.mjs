// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { startWorkbenchServer } from './workbench-server.mjs';
import { pathToFileURL } from 'node:url';
import { slotSnippet } from '../src/retro-rig-actions.ts';
import { proposeRigDesign } from '../server/retro-rig-design.mjs';
import { exportPlayableHtml } from '../server/exporter.mjs';
import { decodePngToRgba } from '../server/atlas-baker.mjs';
import { readZip } from '../server/motionforge/lib/zip.mjs';
import { createBonesRig } from '../public/runtime/egret-bones.mjs';

const skip = !process.env.WING_TEST_BROWSER_EXE && 'Set WING_TEST_BROWSER_EXE for Chromium artwork checks';
test(
  'a layered hero can rehearse and switch export resolution without publishing or calling a provider',
  { skip, timeout: 120000 },
  async t => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-studio-'));
    const gamesRoot = path.join(home, 'games'),
      project = 'five-lanterns',
      dir = path.join(gamesRoot, project);
    const report = process.env.WING_ART_REPORT;
    if (report) fs.mkdirSync(report, { recursive: true });
    let server, browser;
    t.after(async () => {
      try {
        await browser?.close();
      } finally {
        try {
          await server?.close();
        } finally {
          fs.rmSync(home, { recursive: true, force: true, maxRetries: 5 });
        }
      }
    });
    fs.cpSync(path.join(import.meta.dirname, '../games', project), dir, { recursive: true });
    const original = fs.readFileSync(path.join(dir, 'slots.json'));
    server = await startWorkbenchServer({ home, gamesRoot, slotFixtures: true });
    const { chromium } = await import('playwright-core');
    browser = await chromium.launch({ executablePath: process.env.WING_TEST_BROWSER_EXE, headless: true });
    const page = await browser.newPage({ viewport: { width: 1440, height: 960 }, locale: 'zh-CN' });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    let models = 0,
      writes = 0;
    page.on('request', req => {
      if (req.method() !== 'POST') return;
      if (req.url().endsWith('/retro-rig')) writes++;
      if (req.url().endsWith('/retro-rig-design')) models++;
    });
    const id = n => page.getByTestId('retro-' + n);
    await page.goto(server.url);
    await page.getByTestId('project-select').selectOption(project);
    await page.getByTestId('mode-retro').click();
    await id('tab-rig').click();
    await id('new-rig').click();
    const ready = async () => {
      await id('design-preview').waitFor();
      await page.waitForFunction(() => document.querySelector('[data-testid=retro-create-rig]')?.disabled === false);
    };
    const take = async key => {
      const picture = await id('design-preview').getAttribute('src');
      if (report) fs.writeFileSync(path.join(report, key + '.png'), Buffer.from(picture.split(',')[1], 'base64'));
      const pending = page.waitForResponse(r => r.url().endsWith('/retro-rig-rehearse'));
      await id('design-rehearse').click();
      const response = await pending;
      const body = await response.json();
      assert.equal(response.status(), 200, body.error);
      const { document: doc, atlasText, textureBytes } = body;
      const rig = createBonesRig(doc, atlasText);
      const dialog = id('rehearsal');
      await dialog.locator('canvas[data-skinning]').waitFor();
      t.diagnostic(
        JSON.stringify({
          key,
          bones: doc.bones.length,
          slots: doc.slots.length,
          clips: rig.animations.length,
          textureBytes,
          bounds: doc.skeleton
        })
      );
      for (const clip of rig.animations) {
        await id('rehearse-' + clip.name).click();
        const pose = rig.pose({ animation: clip.name, time: clip.duration * 0.5 });
        assert.ok(pose.draws.length > 3 && pose.draws.every(draw => draw.positions.every(Number.isFinite)));
        if (report) {
          const bar = dialog.getByLabel('动作进度');
          await bar.evaluate(el => {
            el.value = '.5';
            el.dispatchEvent(new Event('input', { bubbles: true }));
          });
          await dialog.getByRole('button', { name: '播放', exact: true }).waitFor();
          await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
          await dialog.screenshot({ path: path.join(report, key + '-' + clip.name + '.png') });
        }
      }
      await id('rehearsal-close').click();
      return body;
    };
    await id('rig-description').fill('一只西方的火龙');
    await ready();
    const dragon = await take('dragon');
    assert.ok(dragon.document.bones.some(b => b.name === 'jaw'));
    // A dormant flame must not push a resting dragon off center or shrink its body.
    t.diagnostic(JSON.stringify(await checkScene(browser, home, dragon, report, 'dragon')));
    await id('rig-description').fill('一只冰雪凤凰，绚丽，七彩羽翼，骨骼超过30个');
    await ready();
    const hd = await take('phoenix');
    assert.ok(hd.document.bones.length > 30);
    assert.ok(hd.document.bones.some(b => b.name.endsWith('_bend')));
    assert.ok(hd.document.animations.dive.bones.wing_left);
    await id('design-resolution').click();
    await ready();
    const mobile = await take('mobile');
    assert.deepEqual(
      mobile.document.bones.map(b => b.name),
      hd.document.bones.map(b => b.name)
    );
    assert.deepEqual(Object.keys(mobile.document.animations), Object.keys(hd.document.animations));
    assert.ok(mobile.textureBytes < hd.textureBytes * 0.72);
    assert.equal(models, 0);
    assert.equal(writes, 0);
    const saved = page.waitForResponse(r => r.url().endsWith('/retro-rig') && r.request().method() === 'POST');
    await id('create-rig').click();
    const response = await saved,
      data = await response.json();
    assert.equal(response.status(), 200, data.error);
    await id('rig-clip').waitFor();
    assert.deepEqual(data.document.animations, mobile.document.animations);
    assert.deepEqual(data.document.bones, mobile.document.bones);
    assert.deepEqual(Object.values(data.pages), Object.values(mobile.pages));
    assert.equal(writes, 1);
    const exported = page.waitForEvent('download');
    await id('export-bones').click();
    const archive = await exported;
    const files = readZip(fs.readFileSync(await archive.path()), { maxEntries: 64, maxTotalBytes: 64 * 1024 * 1024 });
    const preview = path.join(home, 'preview.html');
    fs.writeFileSync(preview, files.get('preview.html'));
    const offline = await browser.newPage({ viewport: { width: 1280, height: 860 } });
    await offline.context().setOffline(true);
    await offline.goto(pathToFileURL(preview).href);
    await offline.waitForFunction(() => !!window.__motionforge);
    const intact = await offline.evaluate(() => {
      const stage = document.getElementById('stage');
      const ctx = stage.getContext('2d');
      const { rig, seek } = window.__motionforge;
      for (const action of rig.animations) {
        seek(action.name, action.duration * 0.535);
        const { width: w, height: h } = stage;
        const painted = rect => ctx.getImageData(...rect).data.some((v, i) => i % 4 === 3 && v > 24);
        if (
          !painted([0, 0, w, h]) ||
          [
            [0, 0, 1, h],
            [w - 1, 0, 1, h],
            [0, 0, w, 1],
            [0, h - 1, w, 1]
          ].some(painted)
        )
          return action.name;
      }
      return true;
    });
    assert.equal(intact, true);
    await offline.close();
    t.diagnostic(JSON.stringify(await checkScene(browser, home, data, report, 'saved')));
    assert.deepEqual(fs.readFileSync(path.join(dir, 'slots.json')), original);

    // Supply a synthetic direction only at the provider boundary. The local
    // artwork, server compiler and browser player still run on the actual bytes.
    await id('new-rig').click();
    const recipe = {
      title: '海蓝龙',
      palette: ['#132035', '#174088', '#3288ee', '#50bffe', '#ffffff', '#ffa030'],
      tempo: 1.15,
      stroke: 1.05
    };
    await page.route('**/retro-rig-design', async route => {
      const request = route.request().postDataJSON();
      assert.deepEqual(request, { prompt: '一只西方的火龙', quality: 'directed' });
      const json = await proposeRigDesign(request, {
        loadRawConfig: () => ({ preferredBrain: 'openai' }),
        pickAvailableLlm: () => 'openai',
        generateMultimodalText: async () => ({ text: JSON.stringify(recipe) })
      });
      await route.fulfill({ json });
    });
    await id('rig-description').fill('一只西方的火龙');
    await id('design-directed').click();
    await ready();
    const custom = await take('directed');
    assert.equal(models, 1);
    assert.equal(writes, 1);
    assert.notDeepEqual(Object.values(custom.pages), Object.values(dragon.pages));
    assert.deepEqual(custom.document.bones, dragon.document.bones);
    assert.notDeepEqual(custom.document.animations.move, dragon.document.animations.move);
    assert.deepEqual(fs.readFileSync(path.join(dir, 'slots.json')), original);
    // A freehand draft reports action provenance and jumps to suspect
    // joints without writing a slot or asking the provider again.
    await page.unroute('**/retro-rig-design');
    const palette = ['#101526', '#304351', '#ab782f', '#ffeedd'];
    const layers = ['body', 'foot', 'hand', 'eye'].map((name, i) => [
      name,
      i ? 'body' : null,
      400,
      260 + i * 25,
      [
        [1, 'M160 240 L640 240 L640 350 L160 350 Z'],
        [2, 'M180 245 L400 246 L410 340 Z'],
        [3, 'M205 250 L310 250 L215 285 Z']
      ]
    ]);
    const design = {
      title: 'Brass bell',
      palette,
      layers,
      clips: [
        { name: 'idle', loop: true, duration: 2, keys: [{ at: 0.5, pose: { body: { y: 10 } } }] },
        { name: 'attack', loop: false, duration: 1, keys: [{ at: 0.42, pose: { hand: { x: 80 } } }] }
      ]
    };
    await page.route('**/retro-rig-design', async route => {
      const json = await proposeRigDesign(route.request().postDataJSON(), {
        loadRawConfig: () => ({ preferredBrain: 'openai' }),
        pickAvailableLlm: () => 'openai',
        generateMultimodalText: async () => ({ text: JSON.stringify(design) })
      });
      await route.fulfill({ json });
    });
    await id('rig-description').fill('机械怪跑动时挥拳砸地');
    await id('design-ai').click();
    await id('motion-review').waitFor();
    await ready();
    assert.match(await id('motion-review').innerText(), /Wing 补齐/);
    await id('design-rehearse').click();
    await id('spot-attack').click();
    const dialog = id('rehearsal');
    await dialog.getByRole('button', { name: '播放', exact: true }).waitFor();
    await page.waitForFunction(
      () => Math.abs(Number(document.querySelector('[aria-label="动作进度"]')?.value) - 0.42) < 0.002
    );
    await id('rehearsal-close').click();
    assert.equal(models, 2);
    assert.equal(writes, 1);
    assert.deepEqual(errors, []);
  }
);

// Mount the saved asset through the same snippet a developer receives. Wait for
// an animation event on the actual actor, then measure colored pixels in the game.
async function checkScene(browser, home, saved, report, key) {
  const projectDir = path.join(home, 'scene-' + key);
  const write = (f, value) =>
    fs.writeFileSync(
      path.join(projectDir, f),
      typeof value === 'string' || Buffer.isBuffer(value) ? value : JSON.stringify(value)
    );
  for (const dir of ['src', 'assets']) fs.mkdirSync(path.join(projectDir, dir), { recursive: true });
  const document = structuredClone(saved.document);
  const base = '/games-live/test/assets/';
  const meta = document._wingBonesMeta;
  meta.atlasUrl = base + 'actor.atlas';
  delete meta.previewUrl;
  for (const [page, url] of Object.entries(saved.pages)) {
    assert.equal(path.basename(page), page);
    write('assets/' + page, Buffer.from(url.split(',')[1], 'base64'));
    meta.pageUrls[page] = base + page;
  }
  meta.textureUrl = Object.values(meta.pageUrls)[0];
  document.events = { ...document.events, ready: {} };
  document.animations.idle.events = [{ name: 'ready', time: 0.05 }];
  write('assets/actor.bones.json', document);
  write('assets/actor.atlas', saved.atlasText);
  const stage = { width: 450, height: 800 };
  write('wing.project.json', { id: 'test', title: 'Fit', mode: '2d', ...stage, revision: 1 });
  write('slots.json', { slots: [{ id: 'hero', kind: 'spine2d', url: base + 'actor.bones.json' }] });
  write('layout.json', { props: [], uiWidgets: [] });
  write('tuning.json', { parameters: [] });
  write('game.mjs', "import './src/main.ts';");
  write(
    'src/main.ts',
    `import {wingPlay} from '/runtime/wing-sdk.mjs';
 await wingPlay({width:450,height:800,pauseButton:false,setup(game,wing){
  ${slotSnippet('hero', '', false, stage)}
  wing.onAnimationEvent(actor_hero,e=>{if(e.name==='ready')window.ready=true;});
 }});`
  );
  const root = path.resolve(import.meta.dirname, '..');
  write(
    'index.html',
    await exportPlayableHtml({
      projectDir,
      vendorDir: path.join(root, 'vendor'),
      sdkPath: path.join(root, 'public/runtime/wing-sdk.mjs'),
      offlineApp: true
    })
  );
  const page = await browser.newPage({ viewport: stage });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.context().setOffline(true);
  await page.goto(pathToFileURL(path.join(projectDir, 'index.html')).href);
  await page
    .waitForFunction(() => window.ready, undefined, { timeout: 10000 })
    .catch(e => assert.fail(errors.join('|') || e.message));
  const shot = await page.screenshot();
  if (report) fs.writeFileSync(path.join(report, key + '-game.png'), shot);
  const { width, height, rgba } = decodePngToRgba(shot);
  let minX = width,
    minY = height,
    maxX = 0,
    maxY = 0,
    pixels = 0;
  for (let i = 0; i < width * height; i++) {
    const [r, g, b] = rgba.subarray(i * 4, i * 4 + 3);
    if (Math.max(r, g, b) < 125 || Math.max(r, g, b) - Math.min(r, g, b) < 45) continue;
    const x = i % width,
      y = Math.floor(i / width);
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
    pixels++;
  }
  assert.ok(
    pixels > 4000 &&
      maxX - minX > 245 &&
      maxX - minX < 355 &&
      Math.abs((minX + maxX) / 2 - width / 2) < 35 &&
      Math.abs((minY + maxY) / 2 - height / 2) < 45,
    JSON.stringify({ minX, maxX, minY, maxY, pixels })
  );
  assert.deepEqual(errors, []);
  await page.close();
  return { minX, maxX, minY, maxY, pixels };
}

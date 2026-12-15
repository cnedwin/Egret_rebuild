// SPDX-License-Identifier: Apache-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { exportPlayableHtml } from '../server/exporter.mjs';
import { decodePngToRgba } from '../server/atlas-baker.mjs';
import { expressionFixture } from './retro-expression-fixture.mjs';

test('offline game queues rig controls, holds a non-looping state, restores locomotion and releases controls', {
  skip: !process.env.WING_TEST_BROWSER_EXE && 'Set WING_TEST_BROWSER_EXE to run the offline game'
}, async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-bone-controls-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const { files, document, slot } = expressionFixture();
  document.events = { finish: {}, pulse: {} };
  document.animations.idle.events = [{ name: 'pulse', time: 0.05 }];
  document.animations.lift = { bones: { head: { translatey: [{ value: 24 }, { time: 1, value: 24 }] } } };
  document.animations.pose = {
    bones: { head: { translatex: [{ value: 30 }, { time: 0.2, value: 30 }] } },
    events: [{ name: 'finish', time: 0.08 }]
  };
  files['assets/face.bones.json'] = JSON.stringify(document);
  fs.mkdirSync(path.join(dir, 'assets'));
  fs.mkdirSync(path.join(dir, 'src'));
  for (const [name, data] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), data);
  for (const [name, data] of Object.entries({
    'slots.json': { slots: [slot] },
    'wing.project.json': { id: 'demo', title: 'Controls', mode: '2d', width: 320, height: 400, revision: 1 },
    'layout.json': { props: [], uiWidgets: [] },
    'tuning.json': { parameters: [] }
  }))
    fs.writeFileSync(path.join(dir, name), JSON.stringify(data));
  fs.writeFileSync(path.join(dir, 'game.mjs'), "import './src/main.ts';");
  fs.writeFileSync(
    path.join(dir, 'src/main.ts'),
    `import {wingPlay} from '/runtime/wing-sdk.mjs';
 await wingPlay({width:320,height:400,pauseButton:false,setup(game,wing) {
 const a=wing.slot2d('face',{x:150,y:200,width:112,height:128/1.15});
 const track=[],controls=[{type:'offset',bone:'head',x:15}];
 wing.onAnimationEvent(a,e=>track.push(e.name));
 const state=(clip,opt)=>wing.setAnimationState(a,clip,opt);
 const layer=list=>wing.setAnimationLayers(a,list);
 const constrain=list=>wing.setBoneConstraints(a,list);
 const pending=[state('pose',{loop:false,mix:0}),layer([{animation:'lift',mask:['head']}]),constrain(controls)];
 controls[0].x=200;
 window.check={pending,track,exercise(){return [state('missing'),state('idle',{mix:-1}),constrain([{type:'offset',bone:'missing',x:4}]),layer([{animation:'missing'}]),layer(null),constrain(null),state(null)]},remove(){game.remove(a);return [state('pose'),constrain(null),layer(null)]}};
 }});`
  );
  const wing = path.resolve(import.meta.dirname, '..');
  const html = await exportPlayableHtml({
    projectDir: dir,
    vendorDir: path.join(wing, 'vendor'),
    sdkPath: path.join(wing, 'public/runtime/wing-sdk.mjs'),
    offlineApp: true
  });
  const file = path.join(dir, 'index.html');
  fs.writeFileSync(file, html);
  const { chromium } = await import('playwright-core');
  const browser = await chromium.launch({ executablePath: process.env.WING_TEST_BROWSER_EXE, headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 320, height: 400 } });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.context().setOffline(true);
    await page.goto(pathToFileURL(file).href);
    await page
      .waitForFunction(() => window.check?.track.includes('finish'), undefined, { timeout: 3500 })
      .catch(e => assert.fail(errors.join('|') || e.message));
    assert.deepEqual(await page.evaluate(() => window.check.pending), [false, false, false]);
    await page.waitForFunction(
      () =>
        new Promise(resolve => {
          const start = performance.now();
          function step() {
            if (performance.now() - start >= 500) resolve(true);
            else requestAnimationFrame(step);
          }
          step();
        })
    );
    async function faceCenter() {
      const { width, height, rgba } = decodePngToRgba(await page.screenshot());
      let x0 = width,
        y0 = height,
        x1 = 0,
        y1 = 0;
      for (let i = 0; i < width * height; i++) {
        const r = rgba[i * 4],
          g = rgba[i * 4 + 1],
          b = rgba[i * 4 + 2];
        if (r < 245 || Math.abs(g - 220) > 10 || Math.abs(b - 158) > 10) continue;
        const x = i % width,
          y = Math.floor(i / width);
        x0 = Math.min(x0, x);
        y0 = Math.min(y0, y);
        x1 = Math.max(x1, x);
        y1 = Math.max(y1, y);
      }
      assert.ok(x1 - x0 > 80 && y1 - y0 > 70);
      return [(x0 + x1) / 2, (y0 + y1) / 2];
    }
    const [x, y] = await faceCenter();
    assert.deepEqual(await page.evaluate(() => window.check.track), ['finish']);
    assert.deepEqual(await page.evaluate(() => window.check.exercise()), [
      false,
      false,
      false,
      false,
      true,
      true,
      true
    ]);
    await page.waitForFunction(() => window.check.track.includes('pulse'), undefined, { timeout: 3500 });
    await page.waitForFunction(() => window.check.track.filter(name => name === 'pulse').length >= 2, undefined, {
      timeout: 3500
    });
    const [restX, restY] = await faceCenter();
    assert.ok(Math.abs(x - restX - 45) <= 1, 'state plus queued offset: ' + (x - restX));
    assert.ok(Math.abs(y - restY + 24) <= 4, 'masked overlay: ' + (y - restY));
    assert.deepEqual(await page.evaluate(() => window.check.remove()), [false, false, false]);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});

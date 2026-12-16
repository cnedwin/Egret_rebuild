// SPDX-License-Identifier: Apache-2.0
// Run from a clean consumer. Bundle only installed packages, never repository aliases.
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';

const bundle = await build({
  stdin: {
    contents: `import * as egret from '@egret/engine';
      import { createSharedWebGL2Host } from '@egret/engine/webgl2';
      import { prepareBones } from '@egret/bones/egret';
      import { skeleton, atlasText } from '@egret/bones/examples/kite';
      globalThis.kiteTest = { egret, createSharedWebGL2Host, prepareBones, skeleton, atlasText };`,
    resolveDir: process.cwd()
  },
  write: false,
  bundle: true,
  platform: 'browser'
});
const browser = await chromium.launch({ executablePath: process.argv[2], headless: true });
try {
  const page = await browser.newPage();
  await page.context().setOffline(true);
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  const result = await page.evaluate(async () => {
    const { egret, createSharedWebGL2Host, prepareBones, skeleton, atlasText } = globalThis.kiteTest;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 64;
    const host = createSharedWebGL2Host({ canvas, enableReadback: true, pixelRatio: 1 });
    const engine = await egret.createEngineForProfile({ host }, 'egret.shared-frame2d/1');
    const mount = prepareBones(skeleton, atlasText);
    const art = document.createElement('canvas');
    const context = art.getContext('2d');
    function image(size) {
      art.width = art.height = size;
      context.fillStyle = '#ff0000';
      context.fillRect(0, 0, size, size);
      return art.toDataURL();
    }
    const options = { egret, engine, parent: engine.stage, initialize: p => p.play('rise') };
    async function pixels() {
      const read = host.requestReadback();
      engine.renderSharedFrame({ width: 64, height: 64, clearColor: 0, clearAlpha: 1 });
      const { bytes } = await read;
      await host.whenIdle();
      let count = 0,
        sum = 0;
      for (let i = 0; i < bytes.length; i += 4) {
        if (bytes[i] > 240 && bytes[i + 1] < 10 && bytes[i + 2] < 10) {
          count++;
          sum += Math.floor(i / 256);
        }
      }
      return { count, y: count ? sum / count : null };
    }
    try {
      let rejected = false;
      let releases = 0;
      let nativeError = '';
      try {
        await mount({
          ...options,
          pageUrl: name => name,
          nativeTextures: {
            async loadTexture() {
              return {
                value: { width: 16, height: 8 },
                release() {
                  releases++;
                }
              };
            }
          }
        });
      } catch (error) {
        nativeError = error.message;
      }
      try {
        await mount({ ...options, pageUrl: () => image(8) });
      } catch {
        rejected = engine.stage.numChildren === 0;
      }
      const url = image(16);
      const actor = await mount({ ...options, pageUrl: () => url });
      actor.node.x = actor.node.y = 32;
      const start = await pixels();
      const events = actor.update(0.5).map(e => e.name);
      const crest = await pixels();
      actor.dispose();
      actor.dispose();
      const end = await pixels();
      return { rejected, releases, nativeError, start, events, crest, end, children: engine.stage.numChildren };
    } finally {
      await engine.dispose();
    }
  });
  console.log(browser.version(), result);
  assert.equal(result.rejected, true);
  assert.equal(result.releases, 1);
  assert.equal(result.nativeError, 'Bones atlas size mismatch');
  assert.deepEqual(result.events, ['crest']);
  assert.equal(result.start.count, 256);
  assert.equal(result.crest.count, 256);
  assert.equal(result.start.y - result.crest.y, 12);
  assert.equal(result.children, 0);
  assert.equal(result.end.count, 0);
} finally {
  await browser.close();
}

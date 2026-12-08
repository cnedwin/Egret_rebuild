// SPDX-License-Identifier: Apache-2.0
// A play text in a real browser: its size from the moment it is made, its font as a CSS family list, and its words kept
// drawn while it is hidden, so that it shows them on the first frame it is shown. Each frame is read back as it is
// submitted, before the page composites it.
// Usage: node examples/play/verify-text-size.mjs <absolute Playwright index.mjs> <new absolute output directory>
//   <absolute Chromium or Edge executable>
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { once } from 'node:events';
import { pathToFileURL } from 'node:url';
import { createExampleServer } from '../../tools/serve-example.mjs';

const [playwrightFile, output, executablePath] = process.argv.slice(2);
assert.ok(
  [playwrightFile, output, executablePath].every(value => value && path.isAbsolute(value)),
  'Usage: node examples/play/verify-text-size.mjs <absolute Playwright index.mjs> <new absolute output directory> <absolute browser executable>'
);
const { chromium } = await import(pathToFileURL(playwrightFile).href);
const imports = JSON.parse(
  fs
    .readFileSync(new URL('index.html', import.meta.url), 'utf8')
    .match(/<script type="importmap">([\s\S]*?)<\/script>/u)[1]
).imports;
const html =
  '<!doctype html><meta charset="utf-8"><link rel="icon" href="data:,">' +
  '<script type="importmap">' +
  JSON.stringify({ imports }) +
  '</script>' +
  '<body style="margin:0"><canvas style="display:block;width:640px;height:360px"></canvas></body>';
fs.mkdirSync(output);
const report = { backend: 'WebGL2', ratios: [] };
const server = createExampleServer();
let browser;
try {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = 'http://127.0.0.1:' + server.address().port;
  browser = await chromium.launch({ executablePath, args: ['--no-proxy-server'] });
  report.browser = browser.version();
  for (const ratio of [1, 2]) {
    const page = await browser.newPage({ viewport: { width: 640, height: 360 }, deviceScaleFactor: 1 });
    const errors = [];
    page.on('pageerror', error => errors.push(String(error)));
    const result = { ratio, errors, passed: false };
    report.ratios.push(result);
    try {
      await page.route(origin + '/text-size', route =>
        route.fulfill({ contentType: 'text/html; charset=utf-8', body: html })
      );
      await page.goto(origin + '/text-size');
      result.data = await page.evaluate(async ratio => {
        const { play } = await import('@egret/engine/play');
        let after;
        const game = await play({
          canvas: document.querySelector('canvas'),
          width: 640,
          height: 360,
          background: 0xffffff,
          backend: 'webgl2',
          pixelRatio: ratio,
          audio: false,
          afterFrame() {
            const run = after;
            after = undefined;
            run?.();
          }
        });
        // The next frame, run after its submission: what it drew is still in the canvas. A pixel that changes each time
        // keeps the frame from being one the game had already drawn. A read of a frame the page had already composited
        // and cleared gives nothing, and the next frame drawn is read instead.
        const tick = game.rect(639.5, 359.5, 1, 1, 0xffffff, game.ui);
        const once = read => {
          tick.alpha = tick.alpha === 1 ? 0.99 : 1;
          return new Promise(resolve => (after = () => resolve(read())));
        };
        const frame = async (read = () => null) => {
          for (let tries = 0; tries < 30; tries++) {
            const value = await once(read);
            if (value !== undefined) return value;
          }
          throw new Error('No frame could be read');
        };
        const deadline = (promise, label) =>
          Promise.race([
            promise,
            new Promise((_, reject) => setTimeout(() => reject(new Error(label + ' was not drawn in time')), 8000))
          ]);
        const outcome = promise =>
          promise.then(
            () => 'drawn',
            cause => cause?.name ?? String(cause)
          );
        // Dark pixels of a box of the stage, in the frame just drawn; undefined when the frame is gone, as the corner of
        // the white background then reads as nothing.
        const copy = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
        const ink = box => {
          const source = game.canvas,
            scale = source.width / 640;
          copy.canvas.width = source.width;
          copy.canvas.height = source.height;
          copy.drawImage(source, 0, 0);
          if (copy.getImageData(Math.floor(632 * scale), Math.floor(4 * scale), 1, 1).data[3] !== 255) return undefined;
          const x = Math.max(0, Math.floor(box.x * scale)),
            y = Math.max(0, Math.floor(box.y * scale)),
            width = Math.min(source.width - x, Math.ceil(box.width * scale)),
            height = Math.min(source.height - y, Math.ceil(box.height * scale));
          if (width <= 0 || height <= 0) return 0;
          const data = copy.getImageData(x, y, width, height).data;
          let dark = 0;
          for (let index = 0; index < data.length; index += 4) if (data[index] < 128) dark++;
          return dark;
        };
        const onStage = text => {
          const box = text.getBounds(),
            at = text.localToGlobal(box.x, box.y),
            end = text.localToGlobal(box.x + box.width, box.y + box.height);
          return { x: at.x, y: at.y, width: end.x - at.x, height: end.y - at.y };
        };
        // What a picture of the words is wide, from the page's own canvas: its ink on the pixels, two clear pixels each
        // side, as the text cache plans it.
        // In the language the texts are in: a page without one takes the fonts of the browser's own language.
        const ruler = document.createElement('canvas').getContext('2d');
        if ('lang' in ruler) ruler.lang = 'en';
        else ruler.canvas.lang = 'en';
        const pictureWidth = (words, font) => {
          ruler.font = '0.5px serif';
          ruler.font = font;
          if (ruler.font === '0.5px serif') throw new Error('Not a font: ' + font);
          const read = ruler.measureText(words);
          return (
            (Math.ceil(read.actualBoundingBoxRight * ratio) +
              2 -
              (Math.floor(-read.actualBoundingBoxLeft * ratio) - 2)) /
            ratio
          );
        };
        const data = { defaultFamily: game.fontFamily };

        // A text's size is its words' as soon as it is made, and stays so once they are drawn.
        const words = 'Hamburgefonstiv Settings';
        const made = game.text(words, { x: 20, y: 20, size: 24, color: 0 });
        data.made = { width: made.width, height: made.height };
        await deadline(made.ready, 'made');
        await frame();
        data.drawn = { width: made.width, height: made.height };
        // `sans-serif` is the browser's sans face, not a font of that name; the page's default is a quoted name.
        data.sans = pictureWidth(words, 'normal 400 24px sans-serif');
        data.quoted = pictureWidth(words, 'normal 400 24px "sans-serif"');

        // A family list draws in its first face the device has.
        const list = 'Georgia, "Times New Roman", serif';
        const listed = game.text(words, { x: 20, y: 60, size: 24, color: 0, fontFamily: list });
        data.listMade = listed.width;
        await deadline(listed.ready, 'listed');
        await frame();
        data.listDrawn = listed.width;
        data.listExpected = pictureWidth(words, 'normal 400 24px ' + list);
        data.listQuoted = pictureWidth(words, 'normal 400 24px "' + list.replace(/"/g, '\\"') + '"');

        // Fitted as it is made: right on its first frame.
        const fit = game.text('A title that must fit its box', {
          x: 320,
          y: 120,
          size: 32,
          color: 0,
          align: 'center',
          baseline: 'middle'
        });
        fit.scaleX = 200 / fit.width;
        await deadline(fit.ready, 'fit');
        data.fitFirst = await frame(() => {
          const inside = ink({ x: 210, y: 95, width: 220, height: 50 }),
            left = ink({ x: 0, y: 95, width: 205, height: 50 }),
            right = ink({ x: 435, y: 95, width: 205, height: 50 });
          return inside === undefined || left === undefined || right === undefined
            ? undefined
            : { width: fit.width, inside, outside: left + right };
        });

        // A panel hidden by `visible` and one by `alpha`: their words are drawn while hidden, and show on the frame the
        // panel is shown.
        for (const [key, hide, show] of [
          ['visible', panel => (panel.visible = false), panel => (panel.visible = true)],
          ['alpha', panel => (panel.alpha = 0), panel => (panel.alpha = 1)]
        ]) {
          const panel = game.sprite(undefined, game.ui);
          hide(panel);
          const hidden = game.text('Hidden panel words', {
            x: 20,
            y: key === 'visible' ? 170 : 220,
            size: 28,
            color: 0,
            layer: panel
          });
          const ready = await outcome(deadline(hidden.ready, key));
          await frame();
          await frame();
          const box = onStage(hidden);
          const before = await frame(() => ink(box));
          show(panel);
          data[key] = { ready, before, first: await frame(() => ink(box)) };
        }

        // Hidden texts keep their words within a budget: four big ones are more than it, and the last ones give theirs
        // back until they are shown.
        const shelf = game.sprite(undefined, game.ui);
        shelf.visible = false;
        const big = Array.from({ length: 4 }, (_, index) =>
          game.text('WWWWWWWW', { x: 0, y: 300 + index, size: 250 / ratio, color: 0, layer: shelf })
        );
        await frame();
        await frame();
        data.budget = await Promise.all(big.map(text => outcome(text.ready)));
        shelf.visible = true;
        // Shown, they are drawn again: `ready` is read again after the frame that saw them shown.
        await frame();
        data.budgetShown = await Promise.all(big.map((text, index) => outcome(deadline(text.ready, 'big ' + index))));
        game.remove(shelf);

        // A text taken off the stage gives its words back, and draws them again when it is put back.
        const holder = game.sprite(undefined, game.ui);
        const off = game.text('Off the stage', { x: 400, y: 20, size: 20, color: 0, layer: holder });
        await deadline(off.ready, 'off');
        game.ui.removeChild(holder);
        await frame();
        data.off = await outcome(off.ready);
        data.offWidth = off.width;
        game.ui.addChild(holder);
        await frame();
        data.back = await outcome(deadline(off.ready, 'back'));

        // The game's font: of every text made after it is set that names none.
        game.fontFamily = list;
        const themed = game.text(words, { x: 20, y: 320, size: 24, color: 0 });
        await deadline(themed.ready, 'themed');
        await frame();
        data.themed = themed.width;
        try {
          game.fontFamily = '';
          data.refused = 'taken';
        } catch (cause) {
          data.refused = cause.code;
        }
        data.familyAfter = game.fontFamily;
        data.labels = game.browser.getLabelStatus();
        return data;
      }, ratio);
      await page.screenshot({ path: path.join(output, 'ratio-' + ratio + '.png') });
      const data = result.data,
        near = (a, b, label) => assert.ok(Math.abs(a - b) <= 1 / ratio + 1e-6, label + ': ' + a + ' and ' + b);
      assert.equal(data.defaultFamily, 'sans-serif');
      assert.ok(data.made.width > 0 && data.made.height > 0, 'a text has a size when it is made');
      near(data.made.width, data.drawn.width, 'width made and drawn');
      near(data.made.height, data.drawn.height, 'height made and drawn');
      near(data.drawn.width, data.sans, 'the default face is the generic sans-serif');
      if (Math.abs(data.sans - data.quoted) > 1)
        assert.ok(Math.abs(data.drawn.width - data.quoted) > 1, 'not "sans-serif"');
      near(data.listMade, data.listDrawn, 'list made and drawn');
      near(data.listDrawn, data.listExpected, 'a list draws in its first face');
      if (Math.abs(data.listExpected - data.listQuoted) > 1)
        assert.ok(Math.abs(data.listDrawn - data.listQuoted) > 1, 'a list is not one name');
      near(data.fitFirst.width, 200, 'a fitted text');
      assert.ok(data.fitFirst.inside > 0, 'a fitted text shows');
      assert.equal(data.fitFirst.outside, 0, 'a fitted text stays in its box');
      for (const key of ['visible', 'alpha']) {
        assert.equal(data[key].ready, 'drawn', key + ': a hidden text is drawn');
        assert.equal(data[key].before, 0, key + ': nothing shows while hidden');
        assert.ok(data[key].first > 0, key + ': the words show on the first frame the panel is shown');
      }
      assert.ok(data.budget.includes('drawn') && data.budget.includes('AbortError'), JSON.stringify(data.budget));
      assert.equal(data.budget[0], 'drawn');
      assert.deepEqual(data.budgetShown, ['drawn', 'drawn', 'drawn', 'drawn']);
      assert.equal(data.off, 'AbortError');
      assert.ok(data.offWidth > 0, 'a text off the stage keeps its size');
      assert.equal(data.back, 'drawn');
      near(data.themed, data.listExpected, "the game's font");
      assert.equal(data.refused, 'PLAY_OPTIONS_INVALID');
      assert.equal(data.familyAfter, 'Georgia, "Times New Roman", serif');
      assert.deepEqual(errors, []);
      result.passed = true;
    } catch (cause) {
      result.failure = cause instanceof Error ? cause.message : String(cause);
      await page.screenshot({ path: path.join(output, 'failure-' + ratio + '.png') }).catch(() => {});
    } finally {
      await page.close();
    }
  }
} finally {
  await browser?.close();
  await new Promise(resolve => server.close(resolve));
  fs.writeFileSync(path.join(output, 'report.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report, null, 2));
}
if (!report.ratios.length || report.ratios.some(entry => !entry.passed)) process.exitCode = 1;

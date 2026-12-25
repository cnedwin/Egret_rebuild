// SPDX-License-Identifier: Apache-2.0
// The parts of the comparison of finished games that need no browser: the game is answered with the engine of a side
// and with nothing of the engine it was published with, and the table says what the runs say.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { createTally, countContext, countGpu } from './counters.mjs';
import { paceGame, tellGame, watchGame } from './games-page.mjs';
import { engineOf, gameFailures, serveGame, sizeOf } from './games.mjs';
import { gamesMarkdown, summarizeGame } from './games-report.mjs';
import { MiB } from './report.mjs';

const put = (folder, files) => {
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(folder, name)), { recursive: true });
    fs.writeFileSync(path.join(folder, name), text);
  }
};

test('a game is served with the engine of the side, its own names for it, and none of its old engine', async context => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'egret-games-'));
  context.after(() => fs.rmSync(folder, { recursive: true, force: true }));
  const game = path.join(folder, 'game'),
    engine = path.join(folder, 'engine');
  put(game, {
    'index.html': '<script type="importmap">{"old":1}</script><p>game</p>',
    'vendor/egret-copy.json': JSON.stringify({ arguments: { entries: ['@egret/engine'] } }),
    'vendor/old.js': 'old',
    'assets/a b.png': '0123456789'
  });
  put(engine, { 'importmap.json': '{"new":"$1"}', 'index.js': 'engine' });
  assert.equal(engineOf(game).kind, 'folder');
  const replaced = new Map(['importmap.json', 'index.js'].map(name => ['vendor/' + name, path.join(engine, name)])),
    server = await serveGame(replaced)(game);
  try {
    const ask = async (name, headers) => {
      const answer = await fetch(server.url + name, { headers });
      return [answer.status, await answer.text()];
    };
    assert.deepEqual(await ask(''), [200, '<script type="importmap">{"new":"$1"}</script><p>game</p>']);
    assert.deepEqual(await ask('vendor/index.js'), [200, 'engine']);
    assert.equal((await ask('vendor/old.js'))[0], 404);
    assert.equal((await ask('..%2Fengine%2Findex.js'))[0], 404);
    assert.deepEqual(await ask('assets/a%20b.png', { range: 'bytes=2-4' }), [206, '234']);
  } finally {
    server.close();
  }
  const size = sizeOf(game, replaced);
  assert.deepEqual([size.files, size.engineBytes], [2, 6]);
  assert.throws(() => engineOf(engine), /No engine of Wing/);
});

test('a timer before the animation callback can still cost a whole frame', async () => {
  let time = 0;
  const starts = [0, 16, 32, 140, 156],
    tally = createTally(),
    window = {
      __measure: { tally, now: () => time },
      requestAnimationFrame: run => run(time),
      __compare: {
        real: { requestAnimationFrame: run => run((time = starts.shift())) },
        step() {
          if (time === 32) time += 90;
          window.requestAnimationFrame(() => {
            time += 2;
            tally.add('draws');
          });
        }
      }
    };
  runInNewContext('(' + paceGame + ')()', { window });
  await window.__measure.step(5);
  const run = summarizeGame(window.__measure.takeRows());
  assert.deepEqual([run.stutters, run.longStutters, run.frameMs.p95, run.fps], [1, 1, 108, 25.6]);
  assert.equal(run.outsideMs, 90);
});

test('a probe is no draw, a fallback is a different backend and an empty comparison fails', async () => {
  const gl = { getExtension: () => null, drawArrays() {}, bindFramebuffer() {} };
  class Canvas {
    getContext() { return gl; }
    addEventListener() {}
  }
  let overflow;
  const window = { __counters: { createTally, countContext, countGpu }, HTMLCanvasElement: Canvas },
    performance = {
      now: () => 123,
      getEntriesByType: () => [],
      setResourceTimingBufferSize(size) { assert.ok(size >= 1000); },
      addEventListener(event, notify) {
        if (event === 'resourcetimingbufferfull') overflow = notify;
      }
    },
    device = {
      lost: new Promise(() => {}),
      createCommandEncoder: () => ({ beginRenderPass: () => ({ draw() {} }) }),
      queue: { submit() {} }
    },
    context = { window, navigator: {}, performance },
    tell = () => runInNewContext('(' + tellGame + ')()', context);
  runInNewContext('(' + watchGame + ')()', context);
  new Canvas().getContext('webgl2');
  assert.equal(tell().backend, undefined);
  assert.match(gameFailures(tell(), 'webgpu').join(), /no draw/i);
  gl.bindFramebuffer(0x8d40, {});
  gl.drawArrays();
  assert.match(gameFailures(tell(), 'webgl2').join(), /no draw/i);
  gl.bindFramebuffer(0x8ca9, null);
  gl.drawArrays();
  const drawn = tell();
  assert.deepEqual(gameFailures(drawn, 'webgl2', { pictures: 1 }), []);
  assert.match(gameFailures(drawn, 'webgpu').join(), /webgl2/);
  assert.match(gameFailures(drawn, 'webgl2', { pictures: 0 }).join(), /no picture/i);
  assert.match(gameFailures(drawn, 'webgl2', { settled: false }).join(), /settle/);
  overflow();
  assert.match(gameFailures(tell(), 'webgl2').join(), /resource timing/i);

  // Start again and probe WebGL2 before the game chooses WebGPU.
  const fresh = { __counters: window.__counters, HTMLCanvasElement: class extends Canvas {} };
  context.window = fresh;
  context.navigator = { gpu: { requestAdapter: async () => ({ requestDevice: async () => device }) } };
  runInNewContext('(' + watchGame + ')()', context);
  new fresh.HTMLCanvasElement().getContext('webgl2');
  const adapter = await context.navigator.gpu.requestAdapter(),
    chosen = await adapter.requestDevice();
  chosen.createCommandEncoder().beginRenderPass().draw();
  assert.match(gameFailures(tell(), 'webgpu').join(), /submit/);
  chosen.queue.submit();
  assert.deepEqual(gameFailures(tell(), 'webgpu'), []);
  gl.drawArrays();
  assert.match(gameFailures(tell(), 'webgpu').join(), /mixed/);
});

test('only gaps between measured steps are left out, and the table names pictures that differ', () => {
  const row = (at, more) => ({
      ...{ at, cpu: 2, outcome: 'submitted', draws: 3, pages: 4, writtenBytes: 0, writtenTextures: 0, bufferBytes: 0 },
      ...{ programs: 0, outside: 0 },
      ...more
    }),
    rows = [row(0, { fresh: true }), row(16), row(32, { outside: 80, cpu: 20 }), row(140, { fresh: true }), row(156)],
    run = summarizeGame(rows);
  assert.deepEqual([run.stutters, run.outsideMs, run.slowCpu, run.fps], [0, 80, 1, 62.5]);
  const side = {
      still: {
        ...{ failures: [], errors: ['exception: broken'], shots: {}, run },
        end: { textures: { pageBytes: MiB, targetBytes: 0, peakBytes: 2 * MiB }, programs: { made: 8, live: 7 } }
      },
      paced: [{ failures: [], errors: [], shots: {}, run, memory: { after: 5 * MiB } }],
      starts: [
        { failures: ['failed start'], firstDrawMs: 1 },
        { firstDrawMs: 120, loadedMs: 300, fetchedBytes: MiB, programs: { waitedMs: 12, blockedMs: 1 } }
      ]
    },
    text = gamesMarkdown({
      name: 'A game',
      date: 'today',
      view: { width: 720, height: 1280 },
      machine: { system: 's', processor: 'p', browser: 'b', busy: true },
      sizes: { before: { gameBytes: MiB, engineBytes: 1024, engineGzip: 512, bytes: MiB } },
      backends: {
        webgl2: {
          sides: { before: side, after: side },
          pictures: [
            { label: 'title', same: true },
            { label: 'battle', same: false, pixels: 7, most: 3 }
          ]
        }
      }
    });
  for (const part of [
    '比了 2 张，1 张逐像素相同', 'battle（7 个像素，最多差 3）', '8（活着 7）', 'broken',
    'failed start', '不能当结论', '120（120–120） / 300（300–300）'
  ])
    assert.ok(text.includes(part), part);
});

test('a real WebGL link may finish before the first frame without releasing the game timers', async () => {
  const real = new Map(), held = [], gl = { getExtension: () => null, getProgramParameter: (_program, status) => status === 0x8b82 };
  class Canvas {
    getContext() { return gl; }
    addEventListener() {}
  }
  const window = {
    HTMLCanvasElement: Canvas,
    __counters: { createTally, countContext, countGpu },
    __compare: { real: { performance: { now: () => 0 }, setTimeout: run => real.set(1, run) && 1, clearTimeout: id => real.delete(id) } },
    setTimeout: run => held.push(run),
    requestAnimationFrame() {}
  };
  runInNewContext('(' + watchGame + ')()', { window, navigator: {}, performance: { setResourceTimingBufferSize() {}, addEventListener() {} }, queueMicrotask });
  new Canvas().getContext('webgl2');
  let resumed = 0;
  const schedule = () => window.setTimeout(() => resumed++, 8);
  schedule();
  assert.equal(gl.getProgramParameter({}, 0x91b1), false);
  window.setTimeout(() => {}, 5000);
  window.clearTimeout(schedule());
  assert.equal(real.size, 0);
  gl.getProgramParameter({}, 0x91b1);
  schedule();
  real.get(1)();
  assert.equal(resumed, 1);
  gl.getProgramParameter({}, 0x91b1);
  await Promise.resolve();
  schedule();
  gl.getProgramParameter({}, 0x8b82);
  await Promise.resolve();
  window.setTimeout(() => resumed++, 0);
  real.get(1)();
  assert.equal(resumed, 2);
  window.requestAnimationFrame(() => {});
  gl.getProgramParameter({}, 0x91b1);
  schedule();
  assert.equal(held.length, 4);
});

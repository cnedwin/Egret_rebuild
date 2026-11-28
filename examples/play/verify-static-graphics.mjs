// SPDX-License-Identifier: Apache-2.0
// Original public Play fixture for static Graphics preparation; a dense 22 by 14 board, nested in a native modal.
// node examples/play/verify-static-graphics.mjs <absolute Playwright index.mjs> <new absolute output directory> [software]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';

const root = fileURLToPath(new URL('../..', import.meta.url));
const [playwright, out, renderer] = process.argv.slice(2);
if (
  !playwright ||
  !out ||
  !path.isAbsolute(playwright) ||
  !path.isAbsolute(out) ||
  fs.existsSync(out) ||
  ![undefined, 'software'].includes(renderer)
)
  throw Error(
    'Usage: node examples/play/verify-static-graphics.mjs <absolute Playwright index.mjs> <new absolute output directory> [software]'
  );
fs.mkdirSync(out, { recursive: true });
const map = fs
  .readFileSync(new URL('./index.html', import.meta.url), 'utf8')
  .match(/<script type="importmap">[\s\S]+?<\/script>/)[0];
const html =
  '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
  '<style>html,body{margin:0;width:100%;height:100%;overflow:hidden;background:#182928}</style>' +
  map;
const server = http.createServer((request, response) => {
  const url = new URL(request.url, 'http://localhost');
  if (url.pathname === '/static-graphics') {
    response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    response.end(html);
    return;
  }
  if (url.pathname === '/favicon.ico') {
    response.writeHead(204);
    response.end();
    return;
  }
  const full = path.resolve(root, '.' + decodeURIComponent(url.pathname)),
    name = path.relative(root, full);
  if (name.startsWith('..') || path.isAbsolute(name) || !fs.existsSync(full) || !fs.statSync(full).isFile()) {
    response.writeHead(404);
    response.end();
    return;
  }
  const mime =
    { '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json' }[path.extname(full)] ??
    'application/octet-stream';
  response.writeHead(200, { 'content-type': mime });
  response.end(fs.readFileSync(full));
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const { chromium } = await import(pathToFileURL(playwright).href);
const { PNG } = createRequire(import.meta.url)('pngjs');
const browser = await chromium.launch(
  renderer === 'software'
    ? {
        headless: true,
        ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}),
        args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']
      }
    : { channel: 'msedge', headless: false }
);
const result = {
  profile: 'static-graphics-board/1',
  browser: browser.version(),
  renderer: renderer ?? 'installed Edge default',
  width: 800,
  height: 470,
  tiles: 308,
  density: 1.5,
  cases: []
};
try {
  for (const mode of ['direct', 'native', 'canvas']) {
    const context = await browser.newContext({ viewport: { width: 960, height: 600 }, deviceScaleFactor: 1 });
    const page = await context.newPage(),
      errors = [];
    page.on('pageerror', error => errors.push(String(error)));
    page.on('console', message => {
      if (message.type() === 'error') errors.push(message.text());
    });
    await page.goto('http://127.0.0.1:' + server.address().port + '/static-graphics');
    const handle = await page.evaluateHandle(async mode => {
      const { play } = await import('@egret/engine/play');
      const { Sprite, Bitmap } = await import('@egret/engine');
      let game,
        board,
        content,
        marker,
        lease,
        source,
        sourceScope,
        phase = 'warm',
        samples = [],
        failures = [],
        authoredMs = 0,
        bakeMs = 0;
      let firstSubmitMs = null,
        initialSubmits = 0;
      const started = performance.now(),
        longTasks = [];
      const longTaskObserver = PerformanceObserver.supportedEntryTypes.includes('longtask')
        ? new PerformanceObserver(list => {
            for (const entry of list.getEntries()) longTasks.push({ start: entry.startTime, duration: entry.duration });
          })
        : null;
      longTaskObserver?.observe({ entryTypes: ['longtask'] });
      // All three routes use one original drawing description. The Canvas reference is a comparison only.
      function artwork(draw) {
        const color = [0xbeac81, 0xa2aa76, 0x718568, 0xa99470, 0x76a7a2, 0xaa9f88, 0xc2b290];
        const hex = (x, y, fill, stroke) =>
          draw(
            Array.from({ length: 6 }, (_, i) => {
              const a = ((i * 60 - 30) * Math.PI) / 180;
              return [x + 19.05 * Math.cos(a), y + 19.05 * Math.sin(a)];
            }),
            fill,
            stroke,
            0.7
          );
        const rect = (x, y, w, h, fill, stroke) =>
          draw(
            [
              [x, y],
              [x + w, y],
              [x + w, y + h],
              [x, y + h]
            ],
            fill,
            stroke,
            0.7
          );
        const tri = (x, y, w, h, fill) =>
          draw(
            [
              [x - w, y],
              [x, y - h],
              [x + w, y]
            ],
            fill
          );
        rect(0, 0, 800, 470, 0x4b5744);
        for (let row = 0; row < 14; row++)
          for (let col = 0; col < 22; col++) {
            const x = 36 + col * 33 + (row % 2) * 16.5,
              y = 42 + row * 28.58,
              t = (row * 21 + col * 7 + Math.floor(col / 3)) % color.length;
            hex(x, y + 3, 0x555540, 0x555540);
            hex(x, y, color[t], 0x665d43);
            if (t === 2) {
              for (const [dx, dy] of [
                [-8, 5],
                [7, 7],
                [0, -1]
              ]) {
                tri(x + dx, y + dy, 6, 16, 0x365847);
                tri(x + dx, y + dy - 5, 5, 14, 0x6b865a);
              }
            } else if (t === 3) {
              tri(x - 6, y + 9, 10, 12, 0x65716b);
              tri(x + 8, y + 9, 9, 8, 0x889287);
            } else if (t === 5) {
              rect(x - 13, y - 5, 26, 10, 0xbfb69d, 0x5c615a);
              for (let i = -10; i <= 10; i += 6) rect(x + i, y - 9, 4, 4, 0xbfb69d);
            } else if (t === 6) {
              rect(x - 11, y - 3, 22, 12, 0xe1c9a0);
              tri(x, y - 3, 13, 10, 0x476361);
            }
            rect(x - 10, y - 3, 4, 0.65, 0x5f6249);
            rect(x + 8, y + 5, 4, 0.65, 0x5f6249);
          }
      }
      const summarize = values => {
        const sorted = [...values].sort((a, b) => a - b);
        return {
          count: sorted.length,
          p50: sorted[Math.floor((sorted.length - 1) * 0.5)] ?? null,
          p95: sorted[Math.floor((sorted.length - 1) * 0.95)] ?? null,
          max: sorted.at(-1) ?? null
        };
      };
      game = await play({
        width: 960,
        height: 600,
        pixelRatio: 1,
        backend: 'webgl2',
        audio: false,
        blendSpace: 'srgb',
        onError: error => failures.push(String(error)),
        onWarning: warning => failures.push(warning.code),
        onFrameTiming(sample) {
          if (sample.outcome === 'submitted' && firstSubmitMs === null) firstSubmitMs = sample.callbackEndMs - started;
          if (phase === 'warm' && sample.outcome === 'submitted') initialSubmits++;
          if (phase === 'sample')
            samples.push({ outcome: sample.outcome, renderMs: sample.renderMs, time: sample.rafTimestampMs });
        },
        update(_dt) {
          if (marker) marker.x = 400 + 10 * Math.sin(performance.now() / 250);
          if (phase === 'sample' && content) content.x = 5 * Math.sin(performance.now() / 230);
        },
        async setup(g) {
          board = g.show(
            {
              label: 'Static board',
              root: {
                type: 'panel',
                name: 'board',
                x: 60,
                y: 45,
                width: 840,
                height: 530,
                children: [{ type: 'button', name: 'close', text: 'Close', x: 690, y: 480, width: 130, height: 38 }]
              }
            },
            { modal: true, bind: { close: { tap: () => {} } } }
          );
          const into = board.get('board'),
            mount = g.sprite(undefined, into);
          mount.x = 20;
          mount.y = 10;
          mount.clipRect = { x: 0, y: 0, width: 800, height: 470 };
          content = g.sprite(undefined, mount);
          const temporary = g.engine.createScope();
          try {
            const start = performance.now();
            if (mode === 'canvas') {
              const canvas = new OffscreenCanvas(1200, 705),
                ctx = canvas.getContext('2d');
              ctx.scale(1.5, 1.5);
              const css = color => '#' + color.toString(16).padStart(6, '0');
              artwork((points, fill, stroke, w) => {
                ctx.beginPath();
                points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
                ctx.closePath();
                ctx.fillStyle = css(fill);
                ctx.fill();
                if (stroke !== undefined) {
                  ctx.lineWidth = w;
                  ctx.strokeStyle = css(stroke);
                  ctx.stroke();
                }
              });
              authoredMs = performance.now() - start;
              const begin = performance.now();
              lease = await g.browser.textureFromCanvas(canvas);
              bakeMs = performance.now() - begin;
            } else {
              source = temporary.use(new Sprite());
              // One substantial native Graphics mesh exercises the preparation partition, not a list of bitmap tiles.
              const graphics = source.graphics;
              artwork((points, fill, stroke, w) => {
                graphics.lineStyle(stroke === undefined ? 0 : w, stroke ?? 0);
                graphics.beginFill(fill);
                points.forEach(([x, y], i) => (i ? graphics.lineTo(x, y) : graphics.moveTo(x, y)));
                graphics.lineTo(...points[0]);
                graphics.endFill();
              });
              authoredMs = performance.now() - start;
              if (mode === 'native') {
                const begin = performance.now();
                lease = await g.browser.textureFromStaticGraphics(source, { width: 800, height: 470, density: 1.5 });
                bakeMs = performance.now() - begin;
              } else {
                sourceScope = temporary; // Keep the genuine direct source scope until the fixture closes.
                content.addChild(source);
              }
            }
            if (lease) {
              const bitmap = g.scope.use(new Bitmap(lease));
              bitmap.scaleX = bitmap.scaleY = 1 / 1.5;
              content.addChild(bitmap);
              temporary.dispose();
            }
          } catch (error) {
            temporary.dispose();
            throw error;
          }
          marker = g.sprite(gg => gg.beginFill(0xffe9b5).drawCircle(0, 0, 9).endFill(), mount);
          marker.y = 235;
        }
      });
      const observe = () => {
        const frame = game.engine.captureSharedFrame(game.browser.frame);
        return {
          commands: frame.commands.length,
          mesh: frame.commands.filter(c => c.kind === 'mesh').length,
          triangles: frame.commands
            .filter(c => c.kind === 'mesh')
            .reduce((n, c) => n + frame.geometries[c.geometryIndex].triangleCount, 0),
          pages: frame.pages.length,
          usage: game.browser.getFrameUsage()
        };
      };
      const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
      await sleep(400);
      const captured = observe();
      const gl = game.canvas.getContext('webgl2'),
        ext = gl?.getExtension('WEBGL_debug_renderer_info');
      const actualRenderer = ext
        ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)
        : (gl?.getParameter(gl.RENDERER) ?? null);
      const initial = {
        authoredMs,
        bakeMs,
        captured,
        firstSubmitMs,
        initialSubmits,
        actualRenderer,
        schedulerYield: typeof globalThis.scheduler?.yield === 'function'
      };
      return {
        initial,
        async sample() {
          const panStart = performance.now();
          phase = 'sample';
          await sleep(4000);
          phase = 'review';
          const panEnd = performance.now(),
            panFrames = samples;
          content.x = 0;
          await sleep(150);
          const submitted = panFrames.filter(s => s.outcome === 'submitted');
          const taskMetrics = (from, to) => {
            const durations = longTasks.filter(t => t.start >= from && t.start < to).map(t => t.duration);
            return {
              supported: longTaskObserver !== null,
              count: durations.length,
              max: durations.length ? Math.max(...durations) : null
            };
          };
          return {
            ...initial,
            failures,
            submitted: submitted.length,
            outcomes: panFrames.reduce((r, s) => ((r[s.outcome] = (r[s.outcome] ?? 0) + 1), r), {}),
            renderMs: summarize(submitted.map(s => s.renderMs)),
            rafMs: summarize(panFrames.slice(1).map((s, i) => s.time - panFrames[i].time)),
            longTaskBeforePan: taskMetrics(started, panStart),
            longTaskDuringPan: taskMetrics(panStart, panEnd),
            panWindowMs: panEnd - panStart,
            texture: lease ? { width: lease.value.imageData.width, height: lease.value.imageData.height } : null
          };
        },
        close: async () => {
          longTaskObserver?.disconnect();
          sourceScope?.dispose();
          lease?.release();
          await game.dispose();
        }
      };
    }, mode);
    const available = await handle.evaluate(value => value.initial);
    await page.screenshot({ path: path.join(out, mode + '-first-available.png') });
    const row = await handle.evaluate(value => value.sample());
    row.initialCapture = available;
    row.mode = mode;
    row.errors = errors;
    const picture = path.join(out, mode + '.png');
    await page.screenshot({ path: picture });
    const image = PNG.sync.read(fs.readFileSync(picture));
    row.pixel = (x, y) => [...image.data.subarray((y * image.width + x) * 4, (y * image.width + x) * 4 + 4)];
    row.center = row.pixel(480, 300);
    delete row.pixel;
    await handle.evaluate(value => value.close());
    await context.close();
    result.cases.push(row);
    assert.equal(row.errors.length, 0, mode + ' uncaught errors');
    if (mode !== 'direct') {
      assert.deepEqual(row.texture, { width: 1200, height: 705 });
      assert.ok(row.captured.mesh <= 2, 'modal and dynamic marker remain native meshes');
      assert.ok(row.submitted > 0);
      assert.deepEqual(row.failures, []);
    }
  }
  const [direct, native, canvas] = result.cases;
  assert.ok(direct.captured.triangles > 5000, 'real board geometry is dense');
  assert.ok(
    native.captured.triangles < direct.captured.triangles / 100,
    'cached frame no longer carries source triangles'
  );
  assert.equal(native.captured.triangles, canvas.captured.triangles);
  assert.equal(native.captured.mesh, canvas.captured.mesh);
  assert.ok(
    direct.failures.some(text => text.includes('WEBGL2_GEOMETRY_RANGE')) &&
      direct.failures.some(text => text.includes('FRAME_RENDER_FAILED')),
    'uncached full board reaches the existing native preparation guard'
  );
  assert.ok(
    native.center.every((v, i) => Math.abs(v - canvas.center[i]) <= 8),
    'interior fixture pixel matches Canvas reference'
  );
  result.pass = true;
} finally {
  fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(result, null, 2) + '\n');
  await browser.close();
  server.close();
}
console.log(JSON.stringify(result, null, 2));

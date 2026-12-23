// SPDX-License-Identifier: Apache-2.0
// Gradients, soft edges, effects and full frames of a 2D game in a real browser, on WebGL2 and on WebGPU. What has to be
// on the screen is worked out here, by arithmetic of this file's own: the colour of every point of a gradient from its
// box and stops, how far the edge of a circle is from its middle, what a colour matrix makes of a colour, and which
// points a clip leaves. A frame that holds too much has to be left out, told, and followed by the next that does not.
// Usage: node examples/play/verify-shapes-and-effects.mjs <absolute Playwright index.mjs> <new absolute output directory>
//   <absolute Chromium or Edge executable> [software|hardware]
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { once } from 'node:events';
import { pathToFileURL } from 'node:url';
import { PNG } from 'pngjs';
import { createExampleServer } from '../../tools/serve-example.mjs';

const [playwrightFile, output, executablePath, renderer = 'software'] = process.argv.slice(2);
assert.ok(
  [playwrightFile, output, executablePath].every(value => value && path.isAbsolute(value)) &&
    ['software', 'hardware'].includes(renderer),
  'Usage: node examples/play/verify-shapes-and-effects.mjs <absolute Playwright index.mjs> <new absolute output directory> <absolute browser executable> [software|hardware]'
);
const { chromium } = await import(pathToFileURL(playwrightFile).href);

const WIDTH = 640,
  HEIGHT = 480,
  GROUND = [0x20, 0x30, 0x40];
/** The gradients: where each is seen, the box it is given, and its stops as colour, alpha and place from 0 to 255. */
const GRADIENTS = [
  {
    name: 'turned box',
    type: 'linear',
    seen: { x: 10, y: 10, width: 300, height: 220 },
    box: { width: 300, height: 120, turn: Math.PI / 6, x: 10, y: 60 },
    stops: [
      [0xff3020, 1, 0],
      [0xffe040, 1, 90],
      [0x2060ff, 1, 255]
    ]
  },
  {
    name: 'box smaller than its shape',
    type: 'linear',
    seen: { x: 330, y: 10, width: 300, height: 220 },
    box: { width: 80, height: 80, turn: Math.PI / 2, x: 420, y: 80 },
    stops: [
      [0x10c080, 1, 0],
      [0x402080, 1, 255]
    ]
  },
  {
    name: 'fading ring',
    type: 'radial',
    seen: { x: 10, y: 250, width: 300, height: 220 },
    box: { width: 280, height: 200, turn: 0, x: 20, y: 260 },
    stops: [
      [0xffffff, 1, 0],
      [0xffa020, 0.8, 120],
      [0xff4020, 0, 255]
    ]
  },
  {
    name: 'steep stops',
    type: 'linear',
    seen: { x: 330, y: 250, width: 300, height: 220 },
    box: { width: 300, height: 220, turn: -Math.PI / 4, x: 330, y: 250 },
    stops: [
      [0x000000, 1, 0],
      [0xffffff, 1, 120],
      [0xc02040, 1, 128],
      [0x20c040, 1, 255]
    ]
  }
];
const channels = colour => [(colour >> 16) & 255, (colour >> 8) & 255, colour & 255];
/** The colour of a gradient at a point, over the ground. The box is that of Egret 5: 1638.4 across, turned and moved. */
function gradientAt({ type, box, stops }, x, y) {
  const [cos, sin] = [Math.cos(box.turn), Math.sin(box.turn)],
    [wide, high] = [box.width / 1638.4, box.height / 1638.4],
    [a, b, c, d] = [cos * wide, sin * high, -sin * wide, cos * high],
    [dx, dy] = [x - box.x - box.width / 2, y - box.y - box.height / 2],
    whole = a * d - b * c,
    along = (d * dx - c * dy) / whole,
    aside = (a * dy - b * dx) / whole;
  const place =
    255 * Math.min(1, Math.max(0, type === 'linear' ? (along + 819.2) / 1638.4 : Math.hypot(along, aside) / 819.2));
  const next = Math.max(
      1,
      stops.findIndex(([, , at]) => at >= place)
    ),
    [from, to] = [stops[next - 1], stops[next]],
    share = Math.min(1, Math.max(0, (place - from[2]) / (to[2] - from[2]))),
    mixed = (one, two) => one + (two - one) * share,
    alpha = mixed(from[1], to[1]);
  return channels(from[0]).map((value, i) => mixed(value, channels(to[0])[i]) * alpha + GROUND[i] * (1 - alpha));
}

/** 32 tiles, each an effect group of its own: a colour matrix that turns red to green, green to blue and blue to red. */
const TILES = Array.from({ length: 32 }, (_, i) => ({
  x: 20 + (i % 8) * 76,
  y: 20 + Math.floor(i / 8) * 76,
  size: 60,
  colour: (((i * 53) % 256) << 16) | (((i * 97 + 40) % 256) << 8) | ((i * 151 + 90) % 256)
}));
const TURNED = [0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 1, 0];
/** 12,000 squares, 24,000 triangles, all inside one clip. */
const FIELD = { x: 40, y: 60, across: 160, down: 75, size: 3 },
  CLIP = { x: 80, y: 90, width: 400, height: 150 };
/** A circle drawn small and shown four times as large, with an edge one pixel of the screen soft. */
const CIRCLES = [
  { x: 180, y: 170, radius: 37.5, scale: 4, smoothing: 0.25 },
  { x: 450, y: 120, radius: 80, scale: 1, smoothing: 1 },
  { x: 480, y: 340, radius: 6, scale: 16, smoothing: 1 / 16 }
];
/** What says which frame is on the screen, in the corner. */
const MARK = { x: 600, y: 440, size: 30 };

const imports = JSON.parse(
  fs
    .readFileSync(new URL('index.html', import.meta.url), 'utf8')
    .match(/<script type="importmap">([\s\S]*?)<\/script>/u)[1]
).imports;
const html =
  '<!doctype html><meta charset="utf-8"><link rel="icon" href="data:,">' +
  `<script type="importmap">${JSON.stringify({ imports })}</script>` +
  `<body style="margin:0"><canvas id="game" style="display:block;width:${WIDTH}px;height:${HEIGHT}px"></canvas></body>`;
fs.mkdirSync(output);
const report = { renderer, backends: [] };
const server = createExampleServer();
let browser;
try {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = 'http://127.0.0.1:' + server.address().port;
  browser = await chromium.launch({
    executablePath,
    args: [
      '--no-proxy-server',
      ...(renderer === 'hardware' ? ['--enable-gpu', '--ignore-gpu-blocklist', '--enable-unsafe-webgpu'] : [])
    ]
  });
  report.browser = browser.version();
  for (const backend of ['webgl2', 'webgpu']) {
    const page = await browser.newPage({ viewport: { width: WIDTH, height: HEIGHT }, deviceScaleFactor: 1 });
    const errors = [];
    page.on('pageerror', error => errors.push(String(error)));
    const result = { backend, errors, passed: false };
    report.backends.push(result);
    await page.route(origin + '/shapes', route =>
      route.fulfill({ contentType: 'text/html; charset=utf-8', body: html })
    );
    await page.goto(origin + '/shapes');
    result.device = await page.evaluate(
      async ({ backend, width, height, ground, mark }) => {
        const { play } = await import('@egret/engine/play'),
          { Matrix } = await import('@egret/engine');
        const warnings = [],
          game = await play({
            canvas: document.getElementById('game'),
            width,
            height,
            background: ground,
            backend,
            pixelRatio: 1,
            audio: false,
            onWarning: ({ code }) => warnings.push(code)
          });
        const box = (x, y, w, h, colour, parent) =>
          game.sprite(g => g.beginFill(colour).drawRect(x, y, w, h).endFill(), parent);
        window.shapes = {
          game,
          warnings,
          Matrix,
          box,
          /** A square as an outline of its own, which is cut into two triangles; `drawRect` would stay a rectangle. */
          square: (g, x, y, size) =>
            g
              .moveTo(x, y)
              .lineTo(x + size, y)
              .lineTo(x + size, y + size)
              .lineTo(x, y + size)
              .lineTo(x, y),
          /** Begins an empty picture, with a mark of its own colour. */
          begin(colour) {
            game.world.removeChildren();
            this.layer = game.sprite(() => {}, game.world);
            this.mark(colour);
            return this.layer;
          },
          mark(colour) {
            this.marked?.dispose();
            this.marked = box(mark.x, mark.y, mark.size, mark.size, colour, game.ui);
          },
          /** Waits until what was made is on the screen, or was left out. */
          async shown() {
            for (let turn = 0; turn < 3; turn++) {
              await new Promise(requestAnimationFrame);
              await game.browser.host.whenIdle();
            }
            return { backend: game.browser.backend, warnings: warnings.splice(0), time: game.time };
          }
        };
        if (backend === 'webgpu') {
          const { info } = await navigator.gpu.requestAdapter();
          return [info.vendor, info.architecture, info.description].filter(Boolean).join(' ');
        }
        const gl = document.createElement('canvas').getContext('webgl2'),
          named = gl.getExtension('WEBGL_debug_renderer_info');
        return String(gl.getParameter(named?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER));
      },
      { backend, width: WIDTH, height: HEIGHT, ground: (GROUND[0] << 16) | (GROUND[1] << 8) | GROUND[2], mark: MARK }
    );
    let taken = 0;
    /** What the page tells of the frame, and a reader of the points that are on the screen. */
    const look = async name => {
      const told = await page.evaluate(() => window.shapes.shown());
      assert.equal(told.backend, backend);
      const { data } = PNG.sync.read(
        await page.screenshot({ path: path.join(output, `${backend}-${++taken}-${name}.png`) })
      );
      return { ...told, at: (x, y) => [...data.subarray((y * WIDTH + x) * 4, (y * WIDTH + x) * 4 + 3)] };
    };
    const near = (seen, due) => Math.max(...seen.map((value, i) => Math.abs(value - due[i])));
    const marked = view => view.at(MARK.x + MARK.size / 2, MARK.y + MARK.size / 2);

    // Gradients, point by point.
    await page.evaluate(gradients => {
      const { game, Matrix } = window.shapes,
        layer = window.shapes.begin(0x808080);
      for (const { type, seen, box, stops } of gradients) {
        const matrix = new Matrix();
        matrix.createGradientBox(box.width, box.height, box.turn, box.x, box.y);
        game.sprite(g => {
          g.beginGradientFill(type, ...[0, 1, 2].map(part => stops.map(stop => stop[part])), matrix);
          g.drawRect(seen.x, seen.y, seen.width, seen.height).endFill();
        }, layer);
      }
    }, GRADIENTS);
    let view = await look('gradients');
    result.gradients = {};
    for (const gradient of GRADIENTS) {
      const { seen } = gradient;
      let gap = 0,
        far = 0,
        points = 0;
      for (let y = seen.y + 1; y < seen.y + seen.height - 1; y++)
        for (let x = seen.x + 1; x < seen.x + seen.width - 1; x++) {
          if (x >= MARK.x - 1 && y >= MARK.y - 1) continue;
          const off = near(view.at(x, y), gradientAt(gradient, x + 0.5, y + 0.5));
          gap = Math.max(gap, off);
          points++;
          if (off > 4) far++;
        }
      result.gradients[gradient.name] = { points, gap: Math.round(gap * 10) / 10, far };
    }
    assert.deepEqual(view.warnings, []);

    // Edges: in every direction, how far out half of the shape's colour is.
    await page.evaluate(circles => {
      const { game } = window.shapes,
        layer = window.shapes.begin(0x808080);
      game.sprite(g => g.beginFill(0).drawRect(0, 0, 590, 480).endFill(), layer);
      for (const { x, y, radius, scale, smoothing } of circles) {
        const node = game.sprite(g => {
          g.smoothing = smoothing;
          g.beginFill(0xffffff).drawCircle(0, 0, radius).endFill();
        }, layer);
        Object.assign(node, { x, y, scaleX: scale, scaleY: scale });
      }
    }, CIRCLES);
    view = await look('circles');
    result.circles = CIRCLES.map(({ x, y, radius, scale, smoothing }) => {
      const light = (px, py) => {
        const [left, top] = [Math.floor(px - 0.5), Math.floor(py - 0.5)],
          [right, below] = [px - 0.5 - left, py - 0.5 - top],
          [a, b, c, d] = [
            [0, 0],
            [1, 0],
            [0, 1],
            [1, 1]
          ].map(([across, down]) => view.at(left + across, top + down)[0]);
        return (a * (1 - right) + b * right) * (1 - below) + (c * (1 - right) + d * right) * below;
      };
      const due = (radius + smoothing / 2) * scale,
        off = Array.from({ length: 240 }, (_, i) => {
          const turn = (i * Math.PI) / 120;
          let out = due - 3;
          while (out < due + 3 && light(x + Math.cos(turn) * out, y + Math.sin(turn) * out) > 127.5) out += 0.02;
          return out - due;
        });
      return {
        radius: radius * scale,
        inside: Math.round(Math.min(...off) * 100) / 100,
        outside: Math.round(Math.max(...off) * 100) / 100
      };
    });

    // 32 effect groups are drawn. With one more the frame is left out: the mark keeps the colour it had.
    await page.evaluate(
      ({ tiles, turned }) => {
        const { box } = window.shapes,
          layer = window.shapes.begin(0x20a040);
        for (const { x, y, size, colour } of tiles)
          box(x, y, size, size, colour, layer).renderEffect = { colorMatrix: turned };
      },
      { tiles: TILES, turned: TURNED }
    );
    view = await look('effects');
    const tileGap = () =>
      Math.max(
        ...TILES.map(({ x, y, size, colour }) => {
          const [red, green, blue] = channels(colour);
          return near(view.at(x + size / 2, y + size / 2), [blue, red, green]);
        })
      );
    result.effects = { groups: TILES.length, gap: tileGap(), warnings: view.warnings };
    assert.deepEqual(marked(view), [0x20, 0xa0, 0x40]);
    await page.evaluate(turned => {
      const { box, layer } = window.shapes;
      window.shapes.mark(0xe02020);
      box(20, 400, 40, 40, 0xffffff, layer).renderEffect = { colorMatrix: turned };
      window.shapes.extra = layer.getChildAt(layer.numChildren - 1);
    }, TURNED);
    let before = view.time;
    view = await look('one-effect-too-many');
    result.oneMore = {
      warnings: [...new Set(view.warnings)],
      kept: marked(view),
      gap: tileGap(),
      goesOn: view.time > before
    };
    await page.evaluate(() => window.shapes.extra.dispose());
    view = await look('effects-again');
    result.afterwards = { warnings: view.warnings, mark: marked(view), gap: tileGap() };

    // Many triangles inside one clip, and more than a frame may hold.
    await page.evaluate(
      ({ field, clip }) => {
        const { game } = window.shapes,
          layer = window.shapes.begin(0x20a040);
        const clipped = game.sprite(() => {}, layer);
        for (let row = 0; row < field.down; row++)
          game.sprite(g => {
            for (const odd of [0, 1]) {
              g.beginFill(odd ? 0x3070f0 : 0xf0b030);
              for (let column = 0; column < field.across; column++)
                if ((row + column) % 2 === odd)
                  window.shapes.square(g, field.x + column * field.size, field.y + row * field.size, field.size);
              g.endFill();
            }
          }, clipped);
        clipped.mask = clip;
      },
      { field: FIELD, clip: CLIP }
    );
    view = await look('clip');
    let wrong = 0,
      points = 0;
    for (let y = FIELD.y - 5; y < FIELD.y + FIELD.down * FIELD.size + 5; y++)
      for (let x = FIELD.x - 5; x < FIELD.x + FIELD.across * FIELD.size + 5; x++) {
        const inside = x >= CLIP.x && x < CLIP.x + CLIP.width && y >= CLIP.y && y < CLIP.y + CLIP.height,
          odd = (Math.floor((x - FIELD.x) / FIELD.size) + Math.floor((y - FIELD.y) / FIELD.size)) % 2,
          due = !inside ? GROUND : odd ? [0x30, 0x70, 0xf0] : [0xf0, 0xb0, 0x30];
        points++;
        if (near(view.at(x, y), due) > 2) wrong++;
      }
    result.clip = { triangles: FIELD.across * FIELD.down * 2, points, wrong, warnings: view.warnings };
    await page.evaluate(() => {
      const { game, layer } = window.shapes;
      window.shapes.mark(0xe02020);
      window.shapes.extra = game.sprite(() => {}, layer);
      // 21,000 squares more: 66,000 triangles.
      for (let row = 0; row < 105; row++)
        game.sprite(g => {
          g.beginFill(0xffffff);
          for (let column = 0; column < 200; column++) window.shapes.square(g, column * 3, row * 4, 2);
          g.endFill();
        }, window.shapes.extra);
    });
    before = view.time;
    view = await look('too-many-triangles');
    result.tooMany = { warnings: [...new Set(view.warnings)], kept: marked(view), goesOn: view.time > before };
    await page.evaluate(() => window.shapes.extra.dispose());
    view = await look('clip-again');
    result.afterThem = { warnings: view.warnings, mark: marked(view) };

    for (const [name, { gap }] of Object.entries(result.gradients))
      assert.ok(gap <= 4, `${name}: ${gap} from its colours`);
    for (const { radius, inside, outside } of result.circles)
      assert.ok(inside >= -0.4 && outside <= 0.4, `a circle of ${radius} is ${inside} to ${outside} off`);
    assert.deepEqual([result.effects.warnings, result.afterwards.warnings], [[], []]);
    assert.ok(Math.max(result.effects.gap, result.oneMore.gap, result.afterwards.gap) <= 2);
    assert.deepEqual(result.oneMore.warnings, ['FRAME_EFFECT_BUDGET']);
    assert.deepEqual([result.oneMore.kept, result.oneMore.goesOn], [[0x20, 0xa0, 0x40], true]);
    assert.deepEqual(result.afterwards.mark, [0xe0, 0x20, 0x20]);
    assert.deepEqual([result.clip.wrong, result.clip.warnings], [0, []]);
    assert.deepEqual(result.tooMany, { warnings: ['FRAME_BUDGET_EXCEEDED'], kept: [0x20, 0xa0, 0x40], goesOn: true });
    assert.deepEqual(result.afterThem, { warnings: [], mark: [0xe0, 0x20, 0x20] });
    assert.deepEqual(errors, []);
    result.passed = true;
    await page.close();
  }
} finally {
  fs.writeFileSync(path.join(output, 'report.json'), JSON.stringify(report, null, 2) + '\n');
  await browser?.close();
  server.closeAllConnections();
  await new Promise(resolve => server.close(resolve));
}
for (const { backend, device, gradients, circles } of report.backends)
  console.log(
    `${backend}: PASS on ${device}; gradients within ${Math.max(...Object.values(gradients).map(one => one.gap))} of 255,` +
      ` edges within ${Math.max(...circles.flatMap(one => [-one.inside, one.outside]))} pixels`
  );

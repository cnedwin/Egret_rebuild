// SPDX-License-Identifier: Apache-2.0
// Draws every effect in headless Edge at three moments with WebGL2 and with WebGPU and measures the pictures: the shader
// compiles without a word, changes enough of what is drawn, moves while time passes and stays still while it does not,
// draws nothing outside its place or far from its object, tints no empty pixel, leaves no dark edge, and is the same
// picture on both backends.
// Then a thousand figures flash at different moments under one material, and the draw calls are counted.
//
//   node examples/shader-effects/verify.mjs <Playwright index.mjs> [--backend webgl2|webgpu|both] [--only <id,id>]
//     [--output <folder>] [--thumbs]
//
// The folder gets result.json and sheets of pictures; without it a folder in the system's temporary one is used.
// --thumbs writes the small pictures that effects.json names. A judgement of beauty is not among the checks: look at
// the sheets.
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { coverage, darkEdges, difference, leaked, strayed } from '../../tools/shader-2d/measure.mjs';

const here = path.dirname(fileURLToPath(import.meta.url)),
  root = path.resolve(here, '../..');
const { values: options, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    backend: { type: 'string', default: 'both' },
    only: { type: 'string' },
    output: { type: 'string' },
    thumbs: { type: 'boolean', default: false }
  }
});
if (positionals.length !== 1 || !['webgl2', 'webgpu', 'both'].includes(options.backend))
  throw new Error('Usage: node examples/shader-effects/verify.mjs <Playwright index.mjs> [--backend …] [--output …]');
const { chromium } = await import(pathToFileURL(positionals[0]).href);
const output = path.resolve(options.output ?? path.join(os.tmpdir(), 'egret-shader-effects'));
fs.mkdirSync(output, { recursive: true });
const catalog = JSON.parse(fs.readFileSync(path.join(here, 'effects.json'), 'utf8')).effects,
  chosen = options.only ? catalog.filter(effect => options.only.split(',').includes(effect.id)) : catalog,
  backends = options.backend === 'both' ? ['webgl2', 'webgpu'] : [options.backend];

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.json': 'application/json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg'
};
const server = http.createServer((request, response) => {
  const file = path.resolve(root, decodeURIComponent(new URL(request.url, 'http://x').pathname).slice(1));
  if (!file.startsWith(root + path.sep) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    response.writeHead(404);
    return response.end();
  }
  response.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream' });
  response.end(fs.readFileSync(file));
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const address = `http://127.0.0.1:${server.address().port}/examples/shader-effects/index.html`;

/** Effects that paint a whole plane by themselves, or read the screen, cannot be compared with a bare picture. */
const PAINTS = new Set(['energy-shield', 'portal', 'water', 'heat-haze']);
const failures = [],
  results = {};
const check = (backend, id, what, right, seen) => {
  if (!right) failures.push(`${backend} ${id}: ${what} (${seen})`);
};
const short = value => Number(value.toFixed(4));

const browser = await chromium.launch({ channel: 'msedge', args: ['--use-mock-keychain'] });
const frames = new Map();
async function open(id, backend) {
  const page = await browser.newPage({ viewport: { width: 700, height: 700 } }),
    said = [];
  page.on('pageerror', error => said.push(error.message));
  await page.goto(`${address}?effect=${id}&backend=${backend}&clock=manual&lang=en`);
  await page
    .waitForFunction(() => globalThis.__effectsReady === true, null, { timeout: 30_000 })
    .catch(error => {
      throw new Error(`${backend} ${id}: ${said.join('\n') || error.message}`);
    });
  const draw = async (time, how) => {
    const { pixels, ...rest } = await page.evaluate(([at, given]) => __effects.draw(at, given), [time, how]);
    return { ...rest, data: Buffer.from(pixels, 'base64') };
  };
  return { page, said, draw };
}
try {
  for (const backend of backends)
    for (const { id, use, cost } of chosen) {
      const { page, said, draw } = await open(id, backend);
      const { area, around, corners, moments, reports } = await page.evaluate(() => ({
        area: __effects.area,
        around: __effects.around,
        corners: __effects.corners,
        moments: __effects.moments,
        reports: __effects.reports
      }));
      for (const report of reports)
        check(
          backend,
          id,
          'compiles without a message',
          report.state === 'ready' && report.messages.length === 0,
          `${report.state} ${report.messages.map(one => `${one.line}:${one.column} ${one.text}`).join(' ')}`
        );
      check(backend, id, 'the Host compiles it', reports.length > 0, 'no report');
      const shots = [],
        alone = [];
      for (const time of moments) {
        // Only the clock of the shader moves on from the last moment; the game's tweens stay where they were.
        if (shots.length > 0) {
          const last = shots.at(-1),
            waited = await draw(time, { posed: last.row.time });
          alone.push(difference(waited, last.on, { far: 2 }).apart);
        }
        const on = await draw(time),
          again = await draw(time),
          off = await draw(time, { on: false }),
          scale = on.width / 320,
          [x, y, width, height] = area.map(value => value * scale),
          outside = (px, py) => px < x || py < y || px >= x + width || py >= y + height;
        // A twelfth of the area at each of its corners.
        const inCorner = (px, py) =>
          Math.min(px - x, x + width - 1 - px) >= 0 &&
          Math.min(py - y, y + height - 1 - py) >= 0 &&
          Math.min(px - x, x + width - 1 - px) < width / 12 &&
          Math.min(py - y, y + height - 1 - py) < height / 12;
        const row = {
          time,
          changed: difference(on, off).apart,
          outside: difference(on, off, { inside: outside, far: 2 }).apart,
          still: difference(on, again, { far: 0 }).worst
        };
        if (corners) row.corners = difference(on, off, { inside: inCorner, far: 4 }).apart;
        if (!PAINTS.has(id)) {
          const [black, white, plainBlack, plainWhite] = [
            await draw(time, { ground: 'black' }),
            await draw(time, { ground: 'white' }),
            await draw(time, { ground: 'black', on: false }),
            await draw(time, { ground: 'white', on: false })
          ];
          const cover = coverage(black, white),
            before = coverage(plainBlack, plainWhite);
          // A filter draws around its object and moved corners elsewhere; a material only where the picture is.
          if (use === 'material' && id !== 'wind') row.leaked = leaked(before, cover);
          if (around)
            row.strayed = strayed(
              before,
              cover,
              on.width,
              Object.fromEntries(Object.entries(around).map(([name, value]) => [name, Math.round(value * scale)]))
            );
          row.dark = darkEdges(black, cover).share;
          row.darkBefore = darkEdges(plainBlack, before).share;
        }
        shots.push({ on, off, row });
      }
      const rows = shots.map(shot => shot.row),
        moved = shots.slice(1).map((shot, index) => difference(shot.on, shots[index].on).apart);
      check(
        backend,
        id,
        'every frame is drawn',
        shots.every(shot => shot.on.drawn && shot.off.drawn),
        'refused'
      );
      check(
        backend,
        id,
        'changes the picture',
        Math.max(...rows.map(row => row.changed)) > 0.02,
        rows.map(row => short(row.changed))
      );
      check(
        backend,
        id,
        'changes nothing outside its place',
        rows.every(row => row.outside === 0),
        rows.map(row => short(row.outside))
      );
      check(
        backend,
        id,
        'stands still while time does',
        rows.every(row => row.still <= 1),
        rows.map(row => row.still)
      );
      check(backend, id, 'moves', Math.min(...moved) > 0.002, moved.map(short));
      check(
        backend,
        id,
        cost.time ? 'moves by its own clock' : 'reads no clock, as effects.json says',
        cost.time ? Math.min(...alone) > 0.002 : Math.max(...alone) === 0,
        alone.map(short)
      );
      check(
        backend,
        id,
        'tints no empty pixel',
        rows.every(row => (row.leaked ?? 0) === 0),
        rows.map(row => short(row.leaked ?? 0))
      );
      check(
        backend,
        id,
        'draws nothing far from its object',
        rows.every(row => (row.strayed ?? 0) === 0),
        rows.map(row => short(row.strayed ?? 0))
      );
      check(
        backend,
        id,
        'leaves the corners of its place alone',
        rows.every(row => (row.corners ?? 0) === 0),
        rows.map(row => short(row.corners ?? 0))
      );
      check(
        backend,
        id,
        'leaves no dark edge',
        rows.every(row => (row.dark ?? 0) <= (row.darkBefore ?? 0) + 0.05),
        rows.map(row => [short(row.dark ?? 0), short(row.darkBefore ?? 0)])
      );
      const problems = [...said, ...(await page.evaluate(() => __effects.problems))];
      check(backend, id, 'nothing is warned of', problems.length === 0, problems.join(' '));
      frames.set(
        `${backend} ${id}`,
        shots.map(({ on, off }) => ({ on, off }))
      );
      results[id] ??= {};
      results[id][backend] = {
        draws: { on: shots[0].on.draws, off: shots[0].off.draws },
        moved: moved.map(short),
        alone: alone.map(short),
        moments: rows.map(row => Object.fromEntries(Object.entries(row).map(([name, value]) => [name, short(value)])))
      };
      await page.close();
    }
  if (backends.length === 2)
    for (const { id } of chosen) {
      const [one, two] = backends.map(backend => frames.get(`${backend} ${id}`)),
        gaps = one.map((shot, index) => difference(shot.on, two[index].on, { far: 16 }));
      results[id].between = gaps.map(gap => ({ mean: short(gap.mean), apart: short(gap.apart), worst: gap.worst }));
      check(
        'both',
        id,
        'WebGL2 and WebGPU draw the same',
        gaps.every(gap => gap.mean < 1 && gap.apart < 0.003),
        JSON.stringify(results[id].between)
      );
    }
  if (!options.only)
    for (const backend of backends) {
      const { page, draw } = await open('crowd', backend),
        on = await draw(0.5),
        off = await draw(0.5, { on: false });
      results.crowd ??= { figures: 1000 };
      results.crowd[backend] = {
        drawsWithShader: on.draws,
        drawsWithout: off.draws,
        changed: short(difference(on, off).apart)
      };
      // Two vectors of parameters a figure: 511 figures fit in one window, so a thousand are two draw calls.
      check(
        backend,
        'crowd',
        'a thousand figures share two draw calls',
        on.draws - off.draws <= 1,
        `${on.draws} against ${off.draws}`
      );
      check(
        backend,
        'crowd',
        'the figures flash',
        results.crowd[backend].changed > 0.02,
        results.crowd[backend].changed
      );
      await page.close();
    }

  // Sheets: a row for each effect and backend, without the shader first and then the three moments.
  const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
  await page.goto('about:blank');
  const picture = async (shot, width, type, quality) =>
    Buffer.from(
      await page.evaluate(
        async ([text, w, h, to, kind, q]) => {
          const bytes = Uint8Array.from(atob(text), one => one.charCodeAt(0));
          const bitmap = await createImageBitmap(new ImageData(new Uint8ClampedArray(bytes.buffer), w, h), {
            resizeWidth: to,
            resizeQuality: 'high'
          });
          const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
          canvas.getContext('2d').drawImage(bitmap, 0, 0);
          const blob = await canvas.convertToBlob({ type: kind, quality: q });
          const out = new Uint8Array(await blob.arrayBuffer());
          let words = '';
          for (let at = 0; at < out.length; at += 0x8000)
            words += String.fromCharCode(...out.subarray(at, at + 0x8000));
          return btoa(words);
        },
        [shot.data.toString('base64'), shot.width, shot.height, width, type, quality]
      ),
      'base64'
    );
  for (let start = 0; start < chosen.length; start += 4) {
    const group = chosen.slice(start, start + 4),
      cells = [];
    for (const { id } of group)
      for (const backend of backends) {
        const shots = frames.get(`${backend} ${id}`);
        for (const shot of [shots[0].off, ...shots.map(one => one.on)]) {
          const data = await picture(shot, 360, 'image/jpeg', 0.85);
          cells.push(
            `<figure><img src="data:image/jpeg;base64,${data.toString('base64')}"><b>${id} ${backend}</b></figure>`
          );
        }
      }
    await page.setViewportSize({ width: 1440, height: 270 * group.length * backends.length });
    await page.setContent(
      `<style>body{margin:0;display:grid;grid-template-columns:repeat(4,360px)}figure{margin:0;position:relative}img{display:block;width:360px;height:270px}b{position:absolute;left:4px;top:2px;font:11px sans-serif;color:#fff;text-shadow:0 0 3px #000}</style>${cells.join('')}`
    );
    await page.screenshot({ path: path.join(output, `sheet-${start / 4 + 1}.jpg`), type: 'jpeg', quality: 85 });
  }
  if (options.thumbs)
    for (const { id, thumbnail } of chosen) {
      const shots = frames.get(`${backends[0]} ${id}`);
      fs.mkdirSync(path.join(here, path.dirname(thumbnail)), { recursive: true });
      fs.writeFileSync(path.join(here, thumbnail), await picture(shots[1].on, 320, 'image/webp', 0.72));
    }
} finally {
  await browser.close();
  server.close();
}
fs.writeFileSync(
  path.join(output, 'result.json'),
  JSON.stringify({ format: 'egret.shader-effects-check/1', failures, results }, null, 2) + '\n'
);
console.log(`${chosen.length} effects, ${backends.join(' and ')}: ${path.join(output, 'result.json')}`);
for (const failure of failures.slice(0, 40)) console.log('WRONG ' + failure);
console.log(failures.length === 0 ? 'shader effects: PASS' : `shader effects: ${failures.length} FAILED`);
process.exitCode = failures.length === 0 ? 0 : 1;

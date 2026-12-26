// SPDX-License-Identifier: Apache-2.0
// Browser mode takes the CPU driver's --baseline, --candidate, --mode, --calibration and --out options.
// Add --esbuild <folder> --playwright <index.mjs> [--channel msedge] [--probe] [--backend webgl2|webgpu].
// --scene shop, dynamic or target calibrates the candidate with --mode aa, then compares --mode bc.
// No application traffic leaves the browser. The only served paths are a fixed page and its in-memory bundle.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { gzipSync } from 'node:zlib';
import { atlasSchedule, requireAtlasCalibration, compareBrowser } from './bench-display76-stats.mjs';

const { values: args } = parseArgs({
  options: {
    baseline: { type: 'string' },
    candidate: { type: 'string' },
    mode: { type: 'string' },
    out: { type: 'string' },
    esbuild: { type: 'string' },
    playwright: { type: 'string' },
    calibration: { type: 'string' },
    backend: { type: 'string' },
    channel: { type: 'string' },
    probe: { type: 'boolean' },
    sizes: { type: 'boolean' },
    scene: { type: 'string' }
  }
});
const mode = args.mode;
const scene = args.scene ?? 'atlas';
assert.ok(['atlas', 'shop', 'dynamic', 'target'].includes(scene));
assert.ok(mode === 'aa' || mode === (scene === 'atlas' ? 'ab' : 'bc'));
const backends = args.backend ? [args.backend] : ['webgl2', 'webgpu'];
for (const k of backends) assert.ok(k === 'webgl2' || k === 'webgpu');
const out = path.resolve(args.out);
mkdirSync(path.dirname(out), { recursive: true });
mkdirSync(out);
const esbuild = createRequire(import.meta.url)(path.resolve(args.esbuild));
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const save = (name, value) =>
  writeFileSync(path.join(out, name + '.json'), JSON.stringify(value) + '\n', { flag: 'wx' });
const roots = {
  a: path.resolve(args.baseline),
  b: path.resolve(args.candidate ?? path.join(import.meta.dirname, '..'))
};
const pageSource = readFileSync(path.join(import.meta.dirname, 'bench-display76-browser.mjs'), 'utf8');
const fixture =
  scene === 'atlas'
    ? ''
    : readFileSync(
        path.join(import.meta.dirname, scene === 'target' ? 'bench-display76-target.mjs' : 'bench-display76-shop.mjs'),
        'utf8'
      );
const game = readFileSync(path.join(roots.a, 'examples/play/breakout.mjs'), 'utf8');
const programs = {};
async function make(root, code, filename, dir) {
  const output = await esbuild.build({
    stdin: { contents: code, sourcefile: filename, resolveDir: root },
    absWorkingDir: root,
    minify: true,
    bundle: true,
    write: false,
    format: 'esm',
    target: 'es2022',
    platform: 'browser',
    legalComments: 'none',
    metafile: true
  });
  assert.equal(output.outputFiles.length, 1);
  const bytes = Buffer.from(output.outputFiles[0].contents);
  const inputs = Object.entries(Object.values(output.metafile.outputs)[0].inputs).map(([name, info]) => [
    name,
    info.bytesInOutput
  ]);
  save(dir + '-parts', inputs);
  return { bytes, stats: { raw: bytes.length, gzip: gzipSync(bytes, { level: 9 }).length, sha256: sha(bytes) } };
}
const sizes = { bundler: esbuild.version, game: sha(game), arms: {} };
for (const arm of new Set(mode)) {
  const root = scene === 'atlas' ? roots[arm] : roots.b;
  const { stats } = await make(root, game, 'breakout.mjs', arm + '-game');
  sizes.arms[arm] = stats;
  if (!args.sizes) programs[arm] = await make(root, pageSource + '\n' + fixture, 'measure.mjs', arm + '-measure');
}
if (mode === 'bc') {
  assert.deepEqual(sizes.arms.b, sizes.arms.c, 'Candidate build changed');
  if (!args.sizes) assert.deepEqual(programs.b.stats, programs.c.stats);
}
if (mode === 'ab') {
  const { a, b } = sizes.arms;
  sizes.deltaGzip = b.gzip - a.gzip;
  sizes.pass = sizes.deltaGzip <= Math.min(4096, a.gzip * 0.01);
}
save('game-sizes', sizes);
console.log(JSON.stringify(sizes));
if (args.sizes) process.exitCode = sizes.pass === false ? 1 : 0;
else {
  const { chromium } = await import(pathToFileURL(path.resolve(args.playwright)).href);
  const channel = args.channel || 'msedge';
  const playwright = JSON.parse(
    readFileSync(path.join(path.dirname(path.resolve(args.playwright)), 'package.json'))
  ).version;
  const pairs = args.probe ? 1 : mode === 'aa' ? 5 : 7;
  const warmup = args.probe ? 20 : 300,
    frames = args.probe ? 40 : 1800;
  const protocol =
    scene === 'atlas' ? { driver: sha(readFileSync(import.meta.filename)), schedule: atlasSchedule(frames) } : {};
  // Refuse an incompatible calibration before spending seven pairs on it.
  if (scene === 'atlas' && mode === 'ab' && !args.probe) {
    assert.ok(args.calibration, 'Desktop atlas comparison requires --calibration <A/A directory>');
    const reference = JSON.parse(readFileSync(path.join(args.calibration, 'summary.json'), 'utf8'));
    requireAtlasCalibration({ ...protocol, frames }, reference, backends);
  }
  const start = () => chromium.launch({ channel, headless: true });
  let browser = await start();
  const manifest = {
    mode,
    suite: 'gpu',
    scene,
    channel,
    playwright,
    browser: browser.version(),
    node: process.version,
    started: Date.now(),
    pairs,
    warmup,
    frames,
    backends,
    isolatedPairs: true,
    probe: Boolean(args.probe),
    headless: true,
    bundler: esbuild.version,
    ...protocol,
    worker: sha(pageSource + fixture),
    build: Object.fromEntries(Object.entries(programs).map(([k, p]) => [k, p.stats]))
  };
  save('manifest', manifest);
  const headers = {
    'Cross-Origin-Opener-Policy': 'same-origin',
    'Cross-Origin-Embedder-Policy': 'require-corp'
  };
  async function run(backend, pair) {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
    try {
      const errors = [];
      page.on('pageerror', err => errors.push(err.message));
      await page.route('**/*', route => {
        const url = route.request().url();
        if (url === 'http://localhost/')
          return route.fulfill({
            headers,
            contentType: 'text/html',
            body:
              '<!doctype html><style>body{margin:0}canvas{width:640px;height:360px}</style>' +
              '<canvas width="1280" height="720"></canvas>'.repeat(2)
          });
        for (const index of [0, 1])
          if (url === 'http://localhost/' + index + '.mjs')
            return route.fulfill({ headers, contentType: 'text/javascript', body: programs[mode[index]].bytes });
        return route.abort();
      });
      await page.goto('http://localhost/');
      const results = await page.evaluate(
        async params => {
          const { backend, warmup, frames, scene, mode, pair, leaders } = params;
          const canvases = document.querySelectorAll('canvas');
          const workers = await Promise.all(
            [0, 1].map(async i => {
              const module = await import('/' + i + '.mjs');
              return (module.target ?? module.default)(
                backend,
                warmup,
                frames,
                canvases[i],
                scene,
                mode[i],
                module.setup
              );
            })
          );
          // A block drains before the other arm starts. Warmup consumes no
          // measurement slot. Reuse the same 30 leaders for the GPU replay.
          const state = [];
          let block = 0;
          do {
            const first = leaders ? leaders[block] : (pair - 1) % 2;
            state[first] = await workers[first].next();
            state[1 - first] = await workers[1 - first].next();
            if (state[0].done !== state[1].done || (!state[0].done && state[0].value !== state[1].value))
              throw Error('Unequal measurement phases');
            if (leaders && !state[0].done && state[0].value !== 'ready') block = (block + 1) % leaders.length;
          } while (!state[0].done);
          return state.map(item => item.value);
        },
        { backend, warmup, frames, scene, mode, pair, leaders: protocol.schedule?.[pair % 2 ? 'odd' : 'even'] }
      );
      return results.map(result => ({ errors, ...result }));
    } finally {
      await page.close();
    }
  }
  try {
    for (let pair = 1; pair <= pairs; pair++) {
      for (const backend of pair % 2 ? backends : [...backends].reverse()) {
        // Release the entire context/device pair before requesting two more native graphics queues.
        browser ??= await start();
        assert.equal(browser.version(), manifest.browser);
        const results = await run(backend, pair);
        for (const [side, value] of results.entries()) {
          const name = backend + '-' + pair + (side ? '-right' : '-left');
          save(name, value);
          console.log(
            name,
            Math.round((Date.now() - manifest.started) / 1000) + 's',
            JSON.stringify({
              device: value.device,
              cpuFrames: value.samples.length,
              gpuFrames: value.gpuMs.length,
              draws: value.counters.draws,
              refused: value.samples.filter(s => s.accepted === false).length
            })
          );
        }
        await browser.close();
        browser = undefined;
      }
    }
  } catch (err) {
    save('error', { message: err.message, stack: err.stack });
    throw err;
  } finally {
    await browser?.close();
  }
  if (!args.probe) {
    const report = compareBrowser(out, args.calibration);
    save('summary', report);
    console.log(report.verdict);
    if (report.verdict !== 'pass' || sizes.pass === false) process.exitCode = 1;
  }
}

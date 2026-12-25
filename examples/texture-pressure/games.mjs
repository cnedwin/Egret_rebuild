// SPDX-License-Identifier: Apache-2.0
// Plays one finished game on two builds of the engine, with the same files, the same steps, the same random numbers
// and the same clock, and compares every picture and the cost of every frame. The game is never changed: the engine's
// files are answered from another folder while it runs.
//
//   node examples/texture-pressure/games.mjs --playwright <playwright-core folder> --output <new folder>
//     --game <folder of a finished web game> --steps <steps.mjs> --before <engine> --after <engine>
//     [--other <folder>] [--backend webgl2,webgpu] [--view 720x1280] [--rounds 2] [--soak 0] [--name <title>]
//
// An engine is a checkout of this repository, built with `node tools/build.mjs`, or a folder that
// tools/pack-single-file.mjs wrote. `--other` is the same game in another form, such as without its shaders; it is
// played on the engine of `--after` as a third side. `--rounds 2` measures in the order before, after, after, before.
// `--soak 60` lets the game go on for so many seconds after its steps and measures the memory six times.
//
// Every game is played twice in each form: once with every wait for the device settled inside the frame, for the
// pictures and the counts, and then at the pace of the screen, for the times. Exits with 1 when a step failed, a page
// had an error, or two pictures of one step differ.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { createFileNames, openSide, playerOf } from '../../tools/egret-migrate/compare.mjs';
import { consoleTrouble } from '../../tools/egret-migrate/compare-judge.mjs';
import { awaitDevice, stampEvents } from '../../tools/egret-migrate/rewrite/game-page.mjs';
import { decodePng } from '../../tools/egret-migrate/rewrite/png.mjs';
import { paceGame, tellGame, watchGame } from './games-page.mjs';
import { gamesMarkdown, summarizeGame } from './games-report.mjs';
import { difference } from './report.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.wasm': 'application/wasm',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
  '.m4a': 'audio/mp4',
  '.woff2': 'font/woff2'
};
const usage =
  'Usage: node examples/texture-pressure/games.mjs --playwright <playwright-core folder> --output <new folder> ' +
  '--game <web game> --steps <steps.mjs> --before <engine> --after <engine> [--other <web game>] ' +
  '[--backend webgl2,webgpu] [--view 720x1280] [--rounds 2] [--soak 0] [--name <title>] [--channel msedge]';

function options(args) {
  const { values } = parseArgs({
    args,
    options: {
      playwright: { type: 'string' },
      output: { type: 'string' },
      game: { type: 'string' },
      other: { type: 'string' },
      steps: { type: 'string' },
      before: { type: 'string' },
      after: { type: 'string' },
      backend: { type: 'string', default: 'webgl2,webgpu' },
      view: { type: 'string', default: '720x1280' },
      rounds: { type: 'string', default: '2' },
      soak: { type: 'string', default: '0' },
      name: { type: 'string' },
      channel: { type: 'string', default: 'msedge' }
    }
  });
  const [width, height] = values.view.split('x').map(Number),
    rounds = Number(values.rounds),
    soak = Number(values.soak),
    backends = values.backend.split(',');
  if (!values.playwright || !values.output || !values.game || !values.steps || !(values.before || values.after))
    throw new TypeError(usage);
  if (![width, height, rounds].every(Number.isSafeInteger) || width < 1 || height < 1 || rounds < 0)
    throw new TypeError(usage);
  if (!Number.isFinite(soak) || soak < 0 || (values.other && !values.after)) throw new TypeError(usage);
  if (backends.some(backend => backend !== 'webgl2' && backend !== 'webgpu')) throw new TypeError(usage);
  return { ...values, view: { width, height }, rounds, soak, backends };
}

const isFile = file => fs.existsSync(file) && fs.statSync(file).isFile();
/** The files below a folder, as addresses from it. */
function filesOf(folder, below = '') {
  return fs.readdirSync(path.join(folder, below), { withFileTypes: true }).flatMap(entry => {
    const name = below + entry.name;
    if (entry.isDirectory()) return filesOf(folder, name + '/');
    return entry.isFile() ? [name] : [];
  });
}

/** Where the engine of a game is: one file that Wing exported, or the folder that vendor-game.mjs made. */
export function engineOf(game) {
  if (isFile(path.join(game, 'vendor/egret/egret2d.mjs'))) return { kind: 'file', at: 'vendor/egret/egret2d.mjs' };
  const copy = path.join(game, 'vendor/egret-copy.json');
  if (isFile(copy)) return { kind: 'folder', at: 'vendor/', copy: JSON.parse(fs.readFileSync(copy, 'utf8')) };
  throw new TypeError(`No engine of Wing or of tools/vendor-game.mjs in ${game}`);
}

/** The addresses at which this engine's own files are answered, for a game that carries its engine this way. */
function engineFiles(engine, wanted, work) {
  const given = path.resolve(engine),
    checkout = isFile(path.join(given, 'tools/vendor-game.mjs'));
  if (wanted.kind === 'file') {
    const file = checkout ? undefined : path.join(given, 'egret2d.mjs');
    if (file === undefined || !isFile(file))
      throw new TypeError(
        `This game has its engine in one file. Pack one: node tools/pack-single-file.mjs --esbuild <esbuild> --out <folder> --with studio`
      );
    return new Map([[wanted.at, file]]);
  }
  if (!checkout) throw new TypeError(`This game has its engine in a folder: ${given} has to be a built checkout.`);
  fs.mkdirSync(work, { recursive: true });
  execFileSync(
    process.execPath,
    [path.join(given, 'tools/vendor-game.mjs'), work, ...wanted.copy.arguments.entries, '--no-agent-kit'],
    { cwd: given, stdio: ['ignore', 'ignore', 'inherit'] }
  );
  return new Map(filesOf(path.join(work, 'vendor')).map(name => ['vendor/' + name, path.join(work, 'vendor', name)]));
}

/** Answers with the files of the game, but for the engine, whose files come from `replaced`. */
export function serveGame(replaced) {
  return async root => {
    const server = http.createServer((request, response) => {
      const url = new URL(request.url, 'http://localhost');
      let name;
      try {
        name = decodeURIComponent(url.pathname).replace(/^\/+/, '') || 'index.html';
      } catch {
        name = '';
      }
      const file = replaced.get(name) ?? path.resolve(root, name),
        // A file that only the engine of the published game has is not there for another engine.
        foreign = replaced.has('vendor/importmap.json') && name.startsWith('vendor/') && !replaced.has(name),
        inside = replaced.has(name) || (!foreign && !path.relative(root, file).startsWith('..'));
      if (!inside || !isFile(file)) return response.writeHead(name === 'favicon.ico' ? 204 : 404).end();
      let bytes = fs.readFileSync(file);
      // Each engine says itself which names its files import; the page has those of the engine it was published with.
      const names = replaced.get('vendor/importmap.json');
      if (names !== undefined && name === 'index.html')
        bytes = Buffer.from(
          bytes
            .toString('utf8')
            .replace(
              /(<script type="importmap">)[\s\S]*?(<\/script>)/,
              (_, open, close) => open + fs.readFileSync(names, 'utf8') + close
            )
        );
      const range = /^bytes=(\d+)-(\d*)$/.exec(request.headers.range ?? ''),
        start = range ? Number(range[1]) : 0,
        end = range?.[2] ? Math.min(Number(range[2]), bytes.length - 1) : bytes.length - 1;
      response.writeHead(range ? 206 : 200, {
        'content-type': TYPES[path.extname(file).toLowerCase()] ?? 'application/octet-stream',
        'cache-control': 'no-store',
        'accept-ranges': 'bytes',
        'content-length': Math.max(0, end - start + 1),
        ...(range && { 'content-range': `bytes ${start}-${end}/${bytes.length}` })
      });
      response.end(bytes.subarray(start, end + 1));
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    return {
      url: `http://127.0.0.1:${server.address().port}/`,
      close() {
        server.close();
        server.closeAllConnections();
      }
    };
  };
}

/** What the player downloads: every file the finished game holds, and the engine's share of it. */
export function sizeOf(game, replaced) {
  const names = new Set(filesOf(game).filter(name => !replaced.has(name) && !name.startsWith('vendor/')));
  let bytes = 0,
    engineBytes = 0,
    engineGzip = 0;
  for (const name of names) bytes += fs.statSync(path.join(game, name)).size;
  for (const [name, file] of replaced) {
    if (!/\.(m?js|wasm)$/.test(name)) continue;
    const content = fs.readFileSync(file);
    engineBytes += content.length;
    engineGzip += zlib.gzipSync(content, { level: 9 }).length;
  }
  return { files: names.size, gameBytes: bytes, engineBytes, engineGzip, bytes: bytes + engineBytes };
}

const countersText = () =>
  `(() => {${fs
    .readFileSync(path.join(here, 'counters.mjs'), 'utf8')
    .replace(/^export /gm, '')}\nwindow.__counters = { createTally, countContext, countGpu };})();`;

async function launch(settings) {
  const { chromium } = createRequire(import.meta.url)(path.resolve(settings.playwright));
  return chromium.launch({
    channel: settings.channel,
    headless: true,
    args: [
      '--mute-audio',
      '--autoplay-policy=no-user-gesture-required',
      '--use-mock-keychain',
      '--password-store=basic',
      '--no-first-run',
      '--disable-threaded-animation',
      // Nothing outside this computer is there for a game that is measured.
      '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',
      '--no-proxy-server'
    ]
  });
}

const hideWebGpu = () =>
  Object.defineProperty(Navigator.prototype, 'gpu', { configurable: true, get: () => undefined });
const addressOf = (steps, backend) => {
  const query = new URLSearchParams(steps.query ?? '');
  query.set('backend', backend);
  return '?' + query;
};
async function heapOf(session) {
  await session.send('HeapProfiler.collectGarbage');
  const { usedSize, backingStorageSize = 0, embedderHeapUsedSize = 0 } = await session.send('Runtime.getHeapUsage');
  return usedSize + backingStorageSize + embedderHeapUsedSize;
}

/** How often a page is loaded to see how long it takes to start. */
const STARTS = 8;

/** Both the timed starts and the steps need evidence of a draw on the requested backend. */
export function gameFailures(told, backend, { pictures, settled } = {}) {
  const failures = [];
  if (!Number.isFinite(told.firstDrawMs) || !told.totals.draws) failures.push('No draw was recorded.');
  else if (told.backend !== backend) failures.push(`The game drew with ${told.backend}, expected ${backend}.`);
  else if (backend === 'webgpu' && !told.totals.submits) failures.push('WebGPU did not submit any commands.');
  if (pictures === 0) failures.push('The steps took no pictures.');
  if (settled === false) failures.push('The start did not settle in 30 seconds.');
  if (told.overflow) failures.push('The resource timing buffer filled up.');
  return failures;
}

/** Loads the page as a player's browser does, without a held clock, and says when it first drew and had its files. */
async function measureStart(browser, { settings, steps, side, backend }) {
  const server = await serveGame(side.replaced)(side.game),
    errors = new Set();
  let context;
  try {
    context = await browser.newContext({ viewport: settings.view, deviceScaleFactor: 1, locale: 'zh-CN' });
    const page = await context.newPage();
    page.on('pageerror', error => errors.add(error.message));
    page.on('console', message => {
      const trouble = consoleTrouble(message.type(), message.text());
      if (trouble) errors.add(trouble.join(': '));
    });
    page.on('response', response => {
      if (response.status() >= 400) errors.add('missing file: ' + new URL(response.url()).pathname);
    });
    if (backend === 'webgl2') await page.addInitScript(hideWebGpu);
    await page.addInitScript(countersText());
    await page.addInitScript(watchGame);
    await page.goto(server.url + addressOf(steps, backend), { waitUntil: 'load', timeout: 60000 });
    let told,
      quiet = 0;
    for (let index = 0; index < 120 && quiet < 6; index++) {
      await page.waitForTimeout(250);
      const next = await page.evaluate(tellGame),
        still = next.firstDrawMs !== undefined && next.fetchedFiles === told?.fetchedFiles && !next.programs.waiting;
      quiet = still ? quiet + 1 : 0;
      told = next;
    }
    const { firstDrawMs, loadedMs, fetchedBytes, fetchedFiles, programs } = told;
    return {
      firstDrawMs,
      loadedMs,
      fetchedBytes,
      fetchedFiles,
      programs,
      backend: told.backend,
      failures: [...gameFailures(told, backend, { settled: quiet === 6 }), ...errors, ...told.errors]
    };
  } catch (error) {
    return { failures: [...errors, String(error.message).split('\n')[0].slice(0, 300)] };
  } finally {
    await context?.close().catch(() => {});
    server.close();
  }
}

/** Plays the steps once. `paced` keeps the times; without it the pictures are kept. */
async function play(browser, { settings, steps, side, backend, paced, out }) {
  const servers = [],
    result = { state: 'ok', shots: {}, failures: [], errors: [] };
  let page;
  const { gameOf } = steps;
  const opened = await openSide(browser, side.name, {
    root: side.game,
    classic: false,
    serve: serveGame(side.replaced),
    view: settings.view,
    density: 1,
    language: 'zh-CN',
    query: addressOf(steps, backend),
    control: { seed: 20261224, epoch: Date.UTC(2026, 11, 24, 2), storage: steps.storage ?? null, online: false },
    out,
    servers,
    fileOf: createFileNames(),
    milliseconds: 60000,
    async before(given) {
      page = given;
      if (backend === 'webgl2') await page.addInitScript(hideWebGpu);
      await page.addInitScript(stampEvents);
      if (!paced) await page.addInitScript(awaitDevice);
      await page.addInitScript(countersText());
      await page.addInitScript(watchGame);
      if (gameOf) await page.addInitScript(`window.__pressureGame = () => (${gameOf})();`);
      await page.addInitScript(paceGame);
    },
    /** Modules come in real time: no frame goes by before the game has asked for its context and waits for a frame. */
    async ready(given) {
      const ends = Date.now() + 60000;
      let ahead = 0;
      while (!(await given.evaluate(() => window.__measure.waits))) {
        if (Date.now() > ends) throw new Error('The game asked for no graphics and no frame within 60 seconds.');
        // A game that shows something else first needs frames to get there. A busy computer is no reason for them.
        if (Date.now() > ends - 30000)
          ahead += (await given.evaluate(() => window.__compare.step(1))) === undefined ? 1 : 0;
        else await new Promise(resolve => setTimeout(resolve, 10));
      }
      if (ahead > 0) result.failures.push(`${ahead} frames went by before the game waited for one with its graphics.`);
    }
  }).catch(error => {
    for (const server of servers) void Promise.resolve(server).then(one => one.close());
    throw error;
  });
  try {
    const rows = [],
      { shot } = opened;
    opened.step = async (frames = 1) => {
      opened.frames += frames;
      for (let left = frames; left > 0; ) {
        // A few seconds at a time, so that a page that never ends does not hold the whole run.
        const now = Math.min(left, 600),
          leaves = await page.evaluate(count => window.__measure.step(count), now);
        if (leaves) throw new Error('The game sent its page to ' + leaves.to);
        left -= now;
      }
      rows.push(...(await page.evaluate(() => window.__measure.takeRows())));
    };
    // A picture costs time of its own, so the paced run takes none.
    if (paced) opened.shot = async () => {};
    else
      opened.shot = async label => {
        await shot(label);
        rows.push(...(await page.evaluate(() => window.__measure.takeRows())));
      };
    const session = await page.context().newCDPSession(page),
      before = await heapOf(session);
    await steps.default(playerOf(opened));
    result.memory = { before, after: await heapOf(session) };
    if (paced && settings.soak > 0) {
      result.trend = [];
      const parts = 6,
        frames = Math.round((settings.soak * 60) / parts),
        ran = rows.length;
      for (let part = 0; part <= parts; part++) {
        if (part > 0) await (steps.soak ?? ((player, count) => player.step(count)))(playerOf(opened), frames);
        const { textures, programs } = await page.evaluate(tellGame);
        result.trend.push({
          frames: opened.frames,
          heap: await heapOf(session),
          textures: textures.pageBytes + textures.targetBytes,
          programs: programs.live
        });
      }
      // The numbers of the run are those of its steps; what went on afterwards is there for the memory.
      result.soak = summarizeGame(rows.splice(ran));
    }
    result.run = summarizeGame(rows);
    result.rows = rows;
    result.end = await page.evaluate(tellGame);
    result.failures.push(...gameFailures(result.end, backend, { pictures: paced ? undefined : opened.pictures.size }));
    if (!result.run.drawn) result.failures.push('No frame was drawn during the steps.');
  } catch (error) {
    result.failures.push(String(error.message).split('\n')[0].slice(0, 300));
  } finally {
    result.failures.push(...opened.failures);
    result.errors.push(...opened.errors.values(), ...(result.end?.errors ?? []));
    for (const [label, file] of opened.pictures) result.shots[label] = file;
    await opened.close().catch(() => {});
  }
  if (result.failures.length + result.errors.length > 0) result.state = 'failed';
  return result;
}

const busyNow = () => (process.platform === 'win32' ? undefined : os.loadavg()[0] / os.availableParallelism());

async function main(args) {
  const settings = options(args),
    output = path.resolve(settings.output),
    game = path.resolve(settings.game),
    steps = await import(pathToFileURL(path.resolve(settings.steps)).href);
  fs.mkdirSync(output);
  const wanted = engineOf(game),
    sides = ['before', 'after']
      .filter(name => settings[name])
      .map(name => ({
        name,
        game,
        replaced: engineFiles(settings[name], wanted, path.join(output, 'engine-' + name))
      }));
  if (settings.other)
    sides.push({ name: 'other', game: path.resolve(settings.other), replaced: sides.at(-1).replaced });
  const report = {
    schema: 'egret.game-comparison/1',
    date: new Date().toISOString(),
    name: settings.name ?? path.basename(game),
    view: settings.view,
    rounds: settings.rounds,
    soak: settings.soak,
    sizes: Object.fromEntries(sides.map(side => [side.name, sizeOf(side.game, side.replaced)])),
    machine: {
      system: `${os.type()} ${os.release()} ${os.arch()}`,
      processor: os.cpus()[0]?.model ?? 'unknown',
      cores: os.availableParallelism()
    },
    backends: {}
  };
  const loads = [busyNow()];
  let wrong = 0;
  for (const backend of settings.backends) {
    const told = (report.backends[backend] = { sides: {}, pictures: [] });
    for (const side of sides) told.sides[side.name] = { starts: [], paced: [] };
    const run = async (side, paced) => {
      const out = path.join(output, 'shots', backend, side.name);
      if (!paced) fs.mkdirSync(out, { recursive: true });
      // A browser of its own for each run, so that none finds the shaders or the memory of another.
      const browser = await launch(settings);
      report.machine.browser = `${settings.channel} ${browser.version()}`;
      try {
        const { rows, ...result } = await play(browser, { settings, steps, side, backend, paced, out });
        if (paced && rows) {
          const file = path.join(output, `frames-${backend}-${side.name}-${told.sides[side.name].paced.length}.json`);
          fs.writeFileSync(file, JSON.stringify(rows) + '\n');
        }
        if (result.failures.length + result.errors.length > 0) wrong++;
        return result;
      } finally {
        await browser.close();
        loads.push(busyNow());
      }
    };
    for (const side of sides) {
      const kept = (told.sides[side.name].still = await run(side, false));
      console.log(
        `${backend} ${side.name} pictures ${Object.keys(kept.shots).length} ${[...kept.failures, ...kept.errors].join('; ').slice(0, 300)}`
      );
    }
    for (let round = 0; round < settings.rounds; round++)
      for (const side of round % 2 === 0 ? sides : [...sides].reverse()) {
        const kept = await run(side, true);
        told.sides[side.name].paced.push(kept);
        console.log(
          `${backend} ${side.name} paced ${kept.run?.fps} fps, ${kept.run?.cpuMs.mean} ms ${[...kept.failures, ...kept.errors].join('; ').slice(0, 300)}`
        );
      }
    // Starts differ by hundreds of milliseconds from one to the next, so there are more of them than of the long runs.
    for (let start = 0; settings.rounds > 0 && start < STARTS; start++)
      for (const side of start % 2 === 0 ? sides : [...sides].reverse()) {
        const browser = await launch(settings);
        try {
          const measured = await measureStart(browser, { settings, steps, side, backend });
          told.sides[side.name].starts.push(measured);
          if (measured.failures.length) wrong++;
        } finally {
          await browser.close();
        }
      }
    const [first, second] = [told.sides.before, told.sides.after];
    if (first && second)
      for (const label of new Set([...Object.keys(first.still.shots), ...Object.keys(second.still.shots)])) {
        const files = [first.still.shots[label], second.still.shots[label]];
        if (files.some(file => file === undefined)) {
          told.pictures.push({ label, same: false, missing: true });
          wrong++;
          continue;
        }
        const [a, b] = files.map(file => {
            const { width, height, data } = decodePng(fs.readFileSync(file));
            return { width, height, pixels: data };
          }),
          { pixels, most } = difference(a, b);
        told.pictures.push({ label, same: pixels === 0, pixels, most, of: a.width * a.height });
        if (pixels > 0) wrong++;
      }
    for (const { still, paced } of Object.values(told.sides))
      for (const one of [still, ...paced])
        one.shots = Object.fromEntries(
          Object.entries(one.shots).map(([label, file]) => [
            label,
            path.relative(output, file).split(path.sep).join('/')
          ])
        );
  }
  const known = loads.filter(value => value !== undefined);
  report.machine.loadPerCore = known.length === 0 ? undefined : Number(Math.max(...known).toFixed(2));
  report.machine.busy = known.length === 0 ? undefined : known.some(value => value > 0.5);
  fs.writeFileSync(path.join(output, 'report.json'), JSON.stringify(report, null, 2) + '\n');
  fs.writeFileSync(path.join(output, '对照表.md'), gamesMarkdown(report));
  console.log(output);
  if (wrong > 0) process.exitCode = 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  main(process.argv.slice(2)).catch(error => {
    console.error(error.message ?? error);
    process.exit(1);
  });

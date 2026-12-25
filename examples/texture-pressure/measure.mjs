// SPDX-License-Identifier: Apache-2.0
// Runs the same scenes on one or two builds of the engine in the installed Edge, headless, and writes report.json,
// 对照表.md, the pixels of fixed steps as PNG files and the time of every frame. Build the engines first.
//
//   node examples/texture-pressure/measure.mjs --playwright <playwright-core folder> --output <new folder>
//     [--before <packages folder>] [--after <packages folder>] [--backend webgl2,webgpu] [--scenes a,b,c]
//     [--seconds 3] [--long-seconds 20] [--repeat 1] [--channel msedge] [--headed] [--cold]
//
// With both folders every scene runs on one engine and then on the other; with one, on that one alone; with neither,
// on this repository's own packages.
// Exits with 1 when a count was wrong, a page failed, or the two engines drew different pictures.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { SCENES, sceneOf } from './catalog.mjs';
import { difference, failedRuns, markdown, middle, summarize } from './report.mjs';
import { SEED, decodePng, digest, encodePng, paint } from './textures.mjs';

/** A long run stops this many times for the memory to be collected and measured, so that a leak shows as a slope. */
const LONG_PARTS = 6;
const here = path.dirname(fileURLToPath(import.meta.url)),
  root = path.join(here, '..', '..');
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.wasm': 'application/wasm',
  '.png': 'image/png'
};
const usage =
  'Usage: node examples/texture-pressure/measure.mjs --playwright <playwright-core folder> --output <new folder> ' +
  '[--before <packages folder>] [--after <packages folder>] [--backend webgl2,webgpu] [--scenes a,b] [--seconds 3] ' +
  '[--long-seconds 20] [--repeat 1] [--channel msedge] [--headed] [--cold]';

function options(args) {
  const { values } = parseArgs({
    args,
    options: {
      playwright: { type: 'string' },
      output: { type: 'string' },
      before: { type: 'string' },
      after: { type: 'string' },
      backend: { type: 'string', default: 'webgl2,webgpu' },
      scenes: { type: 'string' },
      seconds: { type: 'string', default: '3' },
      'long-seconds': { type: 'string', default: '20' },
      repeat: { type: 'string', default: '1' },
      channel: { type: 'string', default: 'msedge' },
      headed: { type: 'boolean', default: false },
      cold: { type: 'boolean', default: false }
    }
  });
  const seconds = Number(values.seconds),
    longSeconds = Number(values['long-seconds']),
    repeat = Number(values.repeat),
    backends = values.backend.split(','),
    scenes = (values.scenes?.split(',') ?? SCENES.map(scene => scene.name)).map(name => {
      const scene = sceneOf(name);
      if (scene === undefined)
        throw new TypeError(`No scene ${name}. Scenes: ${SCENES.map(one => one.name).join(' ')}`);
      return scene;
    });
  if (
    !values.playwright ||
    !values.output ||
    ![seconds, longSeconds].every(
      value => Number.isSafeInteger(Math.round(value * 60)) && Math.round(value * 60) > 0
    ) ||
    !Number.isSafeInteger(repeat) ||
    repeat < 1
  )
    throw new TypeError(usage);
  if (backends.some(backend => backend !== 'webgl2' && backend !== 'webgpu')) throw new TypeError(usage);
  const sides = ['before', 'after']
    .filter(name => values[name] !== undefined)
    .map(name => ({ name, packages: path.resolve(values[name]) }));
  if (sides.length === 0) sides.push({ name: 'after', packages: path.join(root, 'packages') });
  for (const side of sides)
    if (!fs.existsSync(path.join(side.packages, 'engine', 'dist', 'index.js')))
      throw new TypeError(`No built engine in ${side.packages}; run node tools/build.mjs there first.`);
  return { ...values, seconds, longSeconds, repeat, backends, scenes, sides, output: path.resolve(values.output) };
}

/** The import map of a packages folder, read from what its packages say they export. */
function importMap(packages) {
  const imports = {};
  for (const name of ['contracts', 'runtime', 'engine']) {
    const described = JSON.parse(fs.readFileSync(path.join(packages, name, 'package.json'), 'utf8')),
      targetOf = value => (typeof value === 'string' ? value : (value.import ?? value.default)),
      address = value => '/packages/' + name + targetOf(value).slice(1);
    for (const [key, value] of Object.entries(described.exports))
      if (targetOf(value)?.endsWith('.js')) imports['@egret/' + name + key.slice(1)] = address(value);
    for (const [key, value] of Object.entries(described.imports ?? {})) imports[key] = address(value);
  }
  imports['robust-predicates'] = '/packages/engine/node_modules/robust-predicates/index.js';
  return { imports };
}
function git(folder, ...args) {
  try {
    return execFileSync('git', ['-C', folder, ...args], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore']
    }).trim();
  } catch {
    return undefined;
  }
}

const painted = new Map();
/** The file of a picture, made once: a PNG, or a KTX2 file by the encoder the content build uses. */
async function pictureFile(file) {
  let bytes = painted.get(file);
  if (bytes !== undefined) return bytes;
  const picture = paint(file.replace(/\.(png|ktx2)$/, ''));
  if (picture === undefined) return undefined;
  if (file.endsWith('.ktx2'))
    ({ bytes } = await (await import('../../tools/content/ktx2.mjs')).encodeKtx2Page(picture));
  else bytes = encodePng(picture);
  painted.set(file, bytes);
  return bytes;
}

/** A server for the page, one build of the engine at a time, the pictures, and the pixels the page sends back. */
async function serve() {
  const state = { packages: undefined, code: new Map(), extra: new Map(), shots: new Map() };
  const answer = async (request, response) => {
    const url = new URL(request.url, 'http://localhost'),
      pathname = decodeURIComponent(url.pathname),
      send = (bytes, type) => {
        response.writeHead(200, { 'content-type': type ?? 'application/octet-stream', 'cache-control': 'no-store' });
        response.end(bytes);
      };
    if (request.method === 'POST' && pathname === '/shot') {
      const parts = [];
      for await (const part of request) parts.push(part);
      state.shots.set(url.searchParams.get('name'), {
        width: Number(url.searchParams.get('width')),
        height: Number(url.searchParams.get('height')),
        pixels: new Uint8Array(Buffer.concat(parts))
      });
      return send('');
    }
    if (pathname.startsWith('/assets/')) {
      const bytes = await pictureFile(pathname.slice(8));
      if (bytes !== undefined) return send(bytes, TYPES[path.extname(pathname)]);
    } else if (pathname.startsWith('/pixels/')) {
      const picture = paint(pathname.slice(8));
      if (picture !== undefined) return send(picture.pixels);
    } else {
      const [folder, base] = pathname.startsWith('/packages/')
        ? [state.packages, pathname.slice(10)]
        : pathname.startsWith('/basis/')
          ? [path.join(root, 'third-party', 'basis-universal-2.50'), pathname.slice(7)]
          : pathname.startsWith('/shader-effects/')
            ? [path.join(root, 'examples', 'shader-effects'), pathname.slice(16)]
            : [here, pathname.slice(1) || 'index.html'];
      const file = path.join(folder, base);
      if (!path.relative(folder, file).startsWith('..') && fs.existsSync(file) && fs.statSync(file).isFile()) {
        let bytes = fs.readFileSync(file);
        if (folder === here && base === 'index.html')
          bytes = bytes
            .toString('utf8')
            .replace('{ "imports": {} }', () => JSON.stringify(importMap(state.packages), null, 2));
        if (folder === state.packages) state.code.set(base, bytes);
        if (pathname.startsWith('/basis/')) state.extra.set(base, bytes.length);
        return send(bytes, TYPES[path.extname(file)]);
      }
    }
    response.writeHead(404);
    response.end();
  };
  const server = http.createServer((request, response) => {
    answer(request, response).catch(error => {
      response.writeHead(500);
      response.end(String(error?.message ?? error));
    });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return { state, origin: 'http://127.0.0.1:' + server.address().port, close: () => server.close() };
}

/** Whether the computer says it is short of memory: 0 no, 1 short, 2 very short. */
function memoryPressure() {
  if (process.platform === 'darwin') {
    try {
      const level = Number(execFileSync('sysctl', ['-n', 'kern.memorystatus_vm_pressure_level'], { encoding: 'utf8' }));
      return level >= 4 ? 2 : level >= 2 ? 1 : 0;
    } catch {
      return 0;
    }
  }
  const free = process.platform === 'linux' ? process.availableMemory() : os.freemem();
  return free < 1024 ** 3 ? 2 : free < 2 * 1024 ** 3 ? 1 : 0;
}
const busyNow = () => (process.platform === 'win32' ? undefined : os.loadavg()[0] / os.availableParallelism());

/** Kilobytes of the page's and the graphics process's memory, as the system counts them. */
async function processes(browser) {
  if (process.platform === 'win32') return undefined;
  try {
    const { processInfo } = await browser.send('SystemInfo.getProcessInfo'),
      sizes = {};
    for (const { type, id } of processInfo) {
      const kilobytes = Number(execFileSync('ps', ['-o', 'rss=', '-p', String(id)], { encoding: 'utf8' }));
      if (/renderer|gpu/i.test(type)) sizes[type] = Math.max(sizes[type] ?? 0, kilobytes);
    }
    return sizes;
  } catch {
    return undefined;
  }
}
/** Bytes of the page's script heap and of the buffers it holds, after a collection. */
async function heap(session) {
  await session.send('HeapProfiler.collectGarbage');
  const { usedSize, backingStorageSize = 0, embedderHeapUsedSize = 0 } = await session.send('Runtime.getHeapUsage');
  return usedSize + backingStorageSize + embedderHeapUsedSize;
}

/**
 * A page in a context of its own, spoken to through the browser's session. A page that Playwright makes is always told
 * that it is in front; this one is hidden when another tab is, as a player's is.
 */
async function openPage(chromium, settings, address) {
  const browser = await chromium.launch({
    channel: settings.channel,
    headless: !settings.headed,
    args: ['--use-mock-keychain', '--no-first-run']
  });
  try {
    const top = await browser.newBrowserCDPSession(),
      { browserContextId } = await top.send('Target.createBrowserContext'),
      open = (url, size = {}) => top.send('Target.createTarget', { url, browserContextId, ...size }),
      { targetId } = await open('about:blank', { width: 1300, height: 860 }),
      { sessionId } = await top.send('Target.attachToTarget', { targetId, flatten: false }),
      waiting = new Map(),
      errors = [];
    let last = 0,
      crash;
    const crashed = new Promise((_, reject) => (crash = reject));
    crashed.catch(() => {});
    top.on('Target.targetCrashed', () => crash(new Error('The page crashed')));
    top.on('Target.receivedMessageFromTarget', ({ message }) => {
      const { id, method, params, error, result } = JSON.parse(message);
      if (method === 'Runtime.exceptionThrown') {
        const { exception, text } = params.exceptionDetails;
        errors.push(String(exception?.description ?? text).slice(0, 300));
      }
      const answer = waiting.get(id);
      waiting.delete(id);
      if (error !== undefined) answer?.reject(new Error(error.message));
      else answer?.resolve(result);
    });
    const send = (method, params = {}) =>
      Promise.race([
        crashed,
        new Promise((resolve, reject) => {
          waiting.set(++last, { resolve, reject });
          top
            .send('Target.sendMessageToTarget', { sessionId, message: JSON.stringify({ id: last, method, params }) })
            .catch(reject);
        })
      ]);
    const evaluate = async expression => {
      const { result, exceptionDetails } = await send('Runtime.evaluate', {
        expression,
        awaitPromise: true,
        returnByValue: true
      });
      if (exceptionDetails !== undefined)
        throw new Error(String(exceptionDetails.exception?.description ?? exceptionDetails.text));
      return result.value;
    };
    await send('Runtime.enable');
    await send('Page.navigate', { url: address });
    const ends = Date.now() + 60000;
    while ((await evaluate("document.documentElement?.dataset.ready ?? ''").catch(() => '')) !== 'yes') {
      if (Date.now() > ends) throw new Error('The page did not start: ' + errors.join('; '));
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    return {
      errors,
      send,
      top,
      version: browser.version(),
      call: (name, ...args) => evaluate(`window.__pressure[${JSON.stringify(name)}](...${JSON.stringify(args)})`),
      /** Another tab in front of this one for a while. */
      async hide(milliseconds) {
        const other = await open('about:blank');
        await top.send('Target.activateTarget', { targetId: other.targetId });
        await new Promise(resolve => setTimeout(resolve, milliseconds));
        await top.send('Target.activateTarget', { targetId });
        await top.send('Target.closeTarget', { targetId: other.targetId });
      },
      close: () => browser.close()
    };
  } catch (error) {
    await browser.close();
    throw error;
  }
}

async function runScene({ chromium, settings, server, side, backend, scene }) {
  const result = { state: 'ok', shots: {} };
  if ((scene.level ?? 0) > 0 && memoryPressure() > 0) return { ...result, state: 'skipped', reason: '电脑内存吃紧' };
  for (const name of [...scene.pictures, ...(scene.streams ?? [])])
    await pictureFile(name.includes('.') ? name : name + '.png');
  server.state.packages = side.packages;
  server.state.code.clear();
  server.state.extra.clear();
  server.state.shots.clear();
  let page, watch;
  try {
    const cold = settings.cold ? '&cold=' + (1 + Math.floor(Math.random() * 899999)) : '';
    const address = `${server.origin}/index.html?scene=${scene.name}&backend=${backend}${cold}`;
    page = await openPage(chromium, settings, address);
    const { errors } = page,
      stopped = new Promise((_, reject) => {
        watch = setInterval(() => {
          if (memoryPressure() === 2) reject(Object.assign(new Error('memory'), { memory: true }));
        }, 3000);
      });
    stopped.catch(() => {});
    const call = (...args) => Promise.race([page.call(...args), stopped]);
    result.browser = page.version;
    result.load = await call('load');
    result.code = measuredCode(server.state.code);
    const refused = result.load.refused;
    if (refused !== undefined) {
      result.errors = errors;
      result.state = errors.length ? 'failed' : 'refused';
      result.reason = errors[0] ?? refused.cause ?? refused.code;
      result.message = refused.message;
      return result;
    }
    const memoryBefore = await heap(page),
      steps = Math.round((scene.long ? settings.longSeconds : settings.seconds) * 60),
      parts = scene.long ? LONG_PARTS : 1,
      rows = [];
    let ran;
    if (scene.long) result.trend = [];
    for (let part = 0; part < parts; part++) {
      const from = Math.round((steps * part) / parts),
        { rows: more, ...rest } = await call('run', Math.round((steps * (part + 1)) / parts) - from, from);
      rows.push(...more);
      ran = { ...rest, steps: from + rest.steps, timeout: rest.timeout };
      if (scene.long) {
        const { textures } = rest;
        result.trend.push({
          step: ran.steps,
          heap: await heap(page),
          textures: textures.pageBytes + textures.targetBytes,
          programs: (await call('status')).programs.live
        });
      }
      if (rest.timeout || rest.failure !== undefined) break;
    }
    result.rows = rows;
    result.run = summarize(rows);
    result.textures = ran.textures;
    result.sceneCounts = ran.scene;
    result.steps = ran.steps;
    result.timed = scene.timed;
    result.extra = [...server.state.extra];
    result.memory = { before: memoryBefore, after: await heap(page) };
    result.processes = await processes(page.top);
    if (ran.failure === undefined && (result.load.drawn || result.run.drawn > 0)) {
      if (!scene.timed) result.capture = await call('shots', scene.shots);
      if (scene.event === 'lost') {
        result.event = await call('lose');
      }
      if (scene.event === 'pressure') {
        result.event = await call('press');
      }
      if (scene.event === 'hidden') {
        await page.hide(1500);
        const seen = await call('hidden');
        result.event = { hiddenSeen: seen.visibility.some(([state]) => state === 'hidden'), loop: seen.loop };
      }
      if (scene.event) result.recapture = await call('shots', [scene.shots.at(-1)], 'again');
    }
    result.end = await call('status');
    result.errors = errors;
    const { warnings, failure } = result.end;
    if (ran.timeout) Object.assign(result, { state: 'failed', reason: '到时间还没跑完' });
    else if (failure !== undefined)
      Object.assign(result, { state: 'stopped', reason: failure.cause ?? failure.code, message: failure.message });
    else if (errors.length > 0) Object.assign(result, { state: 'failed', reason: errors[0] });
    else if (result.run.refused > 0)
      Object.assign(result, {
        state: result.run.drawn > 0 ? 'partly' : 'refused',
        reason: Object.keys(warnings).find(code => code.endsWith('BUDGET') || code.endsWith('EXCEEDED'))
      });
    await call('dispose');
    if (scene.timed && (result.state === 'ok' || result.state === 'partly') && result.run.drawn && result.load.drawn) {
      // Elapsed game time cannot be rewound. Take reference pictures without changing the measured clock or counts.
      await page.close();
      server.state.code.clear();
      page = await openPage(chromium, settings, address);
      result.capture = await call('timedShots', scene.shots);
      if (measuredCode(server.state.code).sha256 !== result.code.sha256)
        throw new Error('The measured game and the reference pictures used different engine files.');
      await call('dispose');
      errors.push(...page.errors);
      if (errors.length || result.capture.failure)
        Object.assign(result, { state: 'failed', reason: errors[0] ?? result.capture.failure.message });
    }
  } catch (error) {
    Object.assign(
      result,
      error.memory
        ? { state: 'skipped', reason: '电脑内存吃紧，中途停下' }
        : { state: 'failed', reason: String(error.message).split('\n')[0].slice(0, 200) }
    );
  } finally {
    clearInterval(watch);
    await page?.close().catch(() => {});
    result.pixels = new Map(server.state.shots);
  }
  return result;
}
/** The engine files the page asked for: how many, their bytes, their bytes once compressed, and one digest of all. */
function measuredCode(files) {
  const hash = createHash('sha256');
  let bytes = 0,
    gzipBytes = 0;
  for (const [name, content] of [...files].sort(([a], [b]) => (a < b ? -1 : 1))) {
    hash.update(name + '\0').update(content);
    bytes += content.length;
    gzipBytes += zlib.gzipSync(content, { level: 9 }).length;
  }
  return { files: files.size, bytes, gzipBytes, sha256: hash.digest('hex') };
}

async function checkCounts({ chromium, settings, server, side, backend }) {
  server.state.packages = side.packages;
  const page = await openPage(chromium, settings, `${server.origin}/index.html?scene=atlas-4&backend=${backend}`);
  try {
    return { side: side.name, backend, rows: await page.call('check') };
  } finally {
    await page.close();
  }
}

/** Writes the pictures and frames of a run, and leaves their names and digests in it. */
export function keep(output, name, run, scene) {
  const { pixels = [], rows, ...rest } = run;
  for (const [shot, image] of pixels) {
    const file = path.join('shots', `${name}-${shot}.png`);
    fs.writeFileSync(path.join(output, file), encodePng(image));
    rest.shots[shot] = { sha256: digest(image.pixels), file };
  }
  const same = (a, b) => (a === undefined || b === undefined ? undefined : a.sha256 === b.sha256);
  rest.firstSame = same(rest.shots.first, rest.shots['step-0']);
  const again = Object.keys(rest.shots).find(shot => shot.startsWith('again-'));
  if (rest.event !== undefined && again !== undefined)
    rest.event.same = same(rest.shots[again], rest.shots[again.replace('again', 'step')]);
  // A missing picture has no digest to compare. Require it on each side, even when measuring one build.
  if (rest.state === 'ok' || rest.state === 'partly') {
    const missing = scene.shots.filter(step => !rest.shots['step-' + step]).map(step => 'step-' + step);
    if (rest.load?.drawn && !rest.shots.first) missing.push('first');
    const repeated = 'again-' + scene.shots.at(-1);
    if (scene.event && !rest.shots[repeated]) missing.push(repeated);
    if (rest.run?.drawn === 0 || rest.load?.drawn === false)
      Object.assign(rest, { state: 'failed', reason: '实测页启动或计时期间没有绘制' });
    else if (rest.event?.hiddenSeen === false) Object.assign(rest, { state: 'failed', reason: '未观察到页面进入后台' });
    else if (missing.length) Object.assign(rest, { state: 'failed', reason: '缺少画面 ' + missing.join(', ') });
    else if (rest.event?.drawn === false || rest.event?.redrawn === false)
      Object.assign(rest, { state: 'failed', reason: '未能恢复绘制' });
    else if (rest.event?.same === false) Object.assign(rest, { state: 'failed', reason: '恢复前后画面不同' });
  }
  if (rows !== undefined) fs.writeFileSync(path.join(output, 'frames', name + '.json'), JSON.stringify(rows) + '\n');
  return rest;
}

/** Pair the builds by round. Their middle CPU times can come from different rounds. */
export function compareRounds({ before, after }, read) {
  if (!before || !after) return [];
  return after.flatMap((run, index) =>
    Object.entries(run.shots).flatMap(([name, b]) => {
      const a = before[index].shots[name];
      if (!a) return [];
      const same = a.sha256 === b.sha256;
      return [
        { name, ...(after.length > 1 && { round: index + 1 }), same, ...(!same && difference(read(a), read(b))) }
      ];
    })
  );
}

async function main(args) {
  const settings = options(args),
    { output, sides, backends, scenes } = settings,
    require = createRequire(import.meta.url),
    { chromium } = require(path.resolve(settings.playwright));
  fs.mkdirSync(output);
  for (const folder of ['shots', 'frames']) fs.mkdirSync(path.join(output, folder));
  const server = await serve(),
    began = Date.now(),
    loads = [busyNow()];
  const report = {
    date: new Date().toISOString(),
    seed: SEED,
    steps: Math.round(settings.seconds * 60),
    longSteps: Math.round(settings.longSeconds * 60),
    repeat: settings.repeat,
    backends,
    sides: sides.map(({ name, packages }) => ({
      name,
      commit: git(packages, 'rev-parse', '--short=9', 'HEAD'),
      changed: Boolean(git(packages, 'status', '--porcelain', '--', '.')),
      code: {}
    })),
    checks: [],
    scenes: []
  };
  try {
    for (const side of sides)
      for (const backend of backends) {
        report.checks.push(await checkCounts({ chromium, settings, server, side, backend }));
        console.log(`${side.name} ${backend} counts checked`);
      }
    for (const backend of backends)
      for (const scene of scenes) {
        const all = Object.fromEntries(sides.map(side => [side.name, []]));
        for (let round = 0; round < settings.repeat; round++)
          // The order turns round each time, so that neither engine is always the warmer one.
          for (const side of round % 2 === 0 ? sides : [...sides].reverse()) {
            const run = await runScene({ chromium, settings, server, side, backend, scene });
            const saved = keep(output, `${side.name}-${backend}-${scene.name}-${round}`, run, scene);
            all[side.name].push(saved);
            loads.push(busyNow());
            console.log(
              [side.name, backend, scene.name, saved.state, saved.reason, run.run && `${run.run.fps} fps`]
                .filter(Boolean)
                .join(' ')
            );
          }
        const runs = Object.fromEntries(sides.map(side => [side.name, middle(all[side.name])]));
        for (const side of report.sides) {
          side.code[backend] ??= runs[side.name].code;
          if (side.code[backend] === undefined) delete side.code[backend];
        }
        const pictures = compareRounds(all, shot => decodePng(fs.readFileSync(path.join(output, shot.file))));
        report.scenes.push({
          name: scene.name,
          zh: scene.zh,
          en: scene.en,
          backend,
          runs,
          pictures,
          rounds: settings.repeat > 1 ? all : undefined
        });
      }
  } finally {
    server.close();
  }
  const known = loads.filter(value => value !== undefined),
    finished = report.scenes.flatMap(scene => Object.values(scene.runs));
  report.machine = {
    system: `${os.type()} ${os.release()} ${os.arch()}`,
    processor: os.cpus()[0]?.model ?? 'unknown',
    browser: `${settings.channel} ${finished.find(run => run.browser)?.browser ?? ''}${settings.headed ? '' : '（无头）'}`,
    renderers: [...new Set(finished.map(run => run.load?.renderer).filter(Boolean))],
    loadPerCore: known.length === 0 ? undefined : Number(Math.max(...known).toFixed(2)),
    busy: known.length === 0 ? undefined : known.some(value => value > 0.5)
  };
  report.software = report.machine.renderers.some(name => /swiftshader|software|llvmpipe|warp/i.test(name));
  report.minutes = Number(((Date.now() - began) / 60000).toFixed(1));
  fs.writeFileSync(path.join(output, 'report.json'), JSON.stringify(report, null, 2) + '\n');
  fs.writeFileSync(path.join(output, '对照表.md'), markdown(report));
  const wrong = [
    ...report.checks
      .filter(check => check.rows.some(row => !row.ok))
      .map(check => `count ${check.side} ${check.backend}`),
    ...report.scenes
      .filter(scene => failedRuns(scene).length > 0)
      .map(scene => `failed ${scene.backend} ${scene.name}`),
    ...report.scenes
      .filter(scene => scene.pictures.some(picture => !picture.same))
      .map(scene => `picture ${scene.backend} ${scene.name}`)
  ];
  console.log(`${report.minutes} minutes; ${output}`);
  if (wrong.length > 0) {
    console.log('To look at: ' + wrong.join(', '));
    process.exitCode = 1;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  main(process.argv.slice(2)).catch(error => {
    console.error(error.message ?? error);
    process.exit(1);
  });

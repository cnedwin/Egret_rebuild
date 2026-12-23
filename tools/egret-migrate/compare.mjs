// SPDX-License-Identifier: Apache-2.0
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { PNG } from 'pngjs';
import { inputHashes, isFile, isFolder } from './classic-project.mjs';
import { centerOf, controlPage, findTargets } from './compare-page.mjs';
import { discoverModulePath } from './doctor.mjs';
import { hash, json, refuse } from './inspect.mjs';

/**
 * Runs a ported project twice at once, on the classic renderer and on Egret 7, and compares what both show. Time,
 * random numbers, loads and input are the same for both, so the same frame of the game is compared each time.
 */

const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.xml': 'text/xml; charset=utf-8',
  '.exml': 'text/xml; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
  '.mp4': 'video/mp4',
  '.wasm': 'application/wasm'
};
/** Differences of this size come from rounding and cannot be seen. */
const ROUNDING = 4;
/** A difference that can be seen when two pictures are laid over each other. */
const VISIBLE = 16;

/** The engine waits for the graphics device, which works in real time while the clock of the page stands still. */
const inRealTime = text =>
  'const __real = globalThis.__compare?.real ?? globalThis, { setTimeout, clearTimeout, performance } = __real;' +
  text.replace(/\bglobalThis\.(setTimeout|clearTimeout|performance)\b/g, '__real.$1');

/** Serves a folder on this computer. The classic side gets an empty renderer script and is otherwise the same. */
export async function serve(root, classic) {
  const server = http.createServer((request, response) => {
    const asked = decodeURIComponent(new URL(request.url, 'http://localhost').pathname),
      key = asked.replace(/^\/+/, '').replace(/(^|\/)$/, '$1index.html'),
      file = path.resolve(root, key);
    const inside = path.relative(root, file);
    if (inside.startsWith('..') || path.isAbsolute(inside) || !isFile(file)) {
      response.writeHead(key === 'favicon.ico' ? 204 : 404);
      return response.end();
    }
    const headers = {
      'content-type': types[path.extname(file).toLowerCase()] ?? 'application/octet-stream',
      'cache-control': 'no-store'
    };
    if (key === 'js/egret7-classic.js' && classic) return response.writeHead(200, headers).end();
    if (key === 'js/egret7-engine.js')
      return response.writeHead(200, headers).end(inRealTime(fs.readFileSync(file, 'utf8')));
    // A browser knows how long a sound is only when it knows how large the file is.
    const { size } = fs.statSync(file),
      range = /^bytes=(\d+)-(\d*)$/.exec(request.headers.range ?? ''),
      start = range ? Number(range[1]) : 0,
      end = range?.[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
    headers['accept-ranges'] = 'bytes';
    if (range && start > end) return response.writeHead(416, { 'content-range': `bytes */${size}` }).end();
    headers['content-length'] = end - start + 1;
    if (range) headers['content-range'] = `bytes ${start}-${end}/${size}`;
    response.writeHead(range ? 206 : 200, headers);
    if (size === 0) return response.end();
    fs.createReadStream(file, { start, end }).pipe(response);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return {
    url: `http://127.0.0.1:${server.address().port}/`,
    close() {
      server.close();
      server.closeAllConnections();
    }
  };
}

async function openBrowser(options, raster) {
  const file =
    discoverModulePath(options.playwright, 'playwright', 'EGRET_MIGRATE_PLAYWRIGHT') ??
    discoverModulePath(undefined, 'playwright-core');
  if (!file || !isFile(file))
    refuse(
      'COMPARE_BROWSER',
      'Install playwright (`npm install --save-dev playwright`) or pass --playwright <module>.'
    );
  const loaded = await import(pathToFileURL(file).href),
    chromium = loaded.chromium ?? loaded.default?.chromium;
  const settings = {
    headless: options.headed !== true,
    args: [
      '--mute-audio',
      '--autoplay-policy=no-user-gesture-required',
      '--use-mock-keychain',
      '--password-store=basic',
      // A build server without a graphics device still gets WebGL from software. Elsewhere this changes nothing.
      '--enable-unsafe-swiftshader',
      // What a server elsewhere says differs from run to run, so a game sees none unless it is asked for.
      ...(options.online ? [] : ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']),
      // Both sides paint text and shapes on 2D canvases. A browser that does so in memory rounds edges in another way.
      ...(raster === 'cpu' ? ['--disable-accelerated-2d-canvas'] : [])
    ]
  };
  if (options.executable) return chromium.launch({ ...settings, executablePath: path.resolve(options.executable) });
  let first;
  for (const channel of [undefined, 'chrome', 'msedge'])
    try {
      return await chromium.launch(channel ? { ...settings, channel } : settings);
    } catch (error) {
      first ??= error;
    }
  refuse(
    'COMPARE_BROWSER',
    `No Chromium browser started. Pass --executable <browser>. ${first.message.split('\n')[0]}`
  );
}

/** One side of a comparison: a page with the game, and what a script or the tour does with it. */
async function openSide(browser, name, { root, classic, view, density, language, query, control, out, servers }) {
  const opening = serve(root, classic);
  servers.push(opening);
  const server = await opening,
    context = await browser.newContext({ viewport: view, deviceScaleFactor: density, locale: language }),
    page = await context.newPage(),
    side = { name, page, errors: [], states: {}, pictures: new Map(), covered: new Set(), failures: [], frames: 0 };
  const note = (kind, text) => {
    const line = `${kind}: ${String(text).replaceAll(server.url, '/').split('\n').slice(0, 4).join(' | ').slice(0, 600)}`;
    if (!side.errors.includes(line) && side.errors.length < 40) side.errors.push(line);
  };
  page.on('pageerror', error => note('exception', error.stack ?? error.message));
  page.on('console', message => {
    const text = message.text();
    // The browser also logs a file it did not get. That one is noted below, with its name.
    if (['error', 'warning'].includes(message.type()) && !text.startsWith('Failed to load resource'))
      note(message.type(), text);
    // The project template of Egret catches what its start throws and only logs it.
    else if (/^\w*Error\b.*\n\s+at /.test(text)) note('logged exception', text);
  });
  page.on('response', response => {
    if (response.status() >= 400) note('missing file', new URL(response.url()).pathname);
  });
  await page.addInitScript(controlPage, control);
  const devtools = await context.newCDPSession(page);
  let screen = view;
  // The browser takes a picture in the pixels of the screen only for a session that names the screen.
  const nameScreen = () =>
    devtools.send('Emulation.setDeviceMetricsOverride', { ...screen, deviceScaleFactor: density, mobile: false });
  await nameScreen();
  const isWhole = png =>
    Math.abs(png.readUInt32BE(16) - screen.width * density) <= 1 &&
    Math.abs(png.readUInt32BE(20) - screen.height * density) <= 1;
  await page.goto(server.url + query, { waitUntil: 'load' });
  Object.assign(side, {
    async step(frames = 1) {
      side.frames += frames;
      await page.evaluate(count => window.__compare.step(count), frames);
    },
    wait: milliseconds => side.step(Math.max(1, Math.round((milliseconds * 60) / 1000))),
    async shot(label) {
      const file = path.join(out, `${name}-${fileName(label)}.png`);
      await page.evaluate(() => window.__compare.settle());
      const { data } = await devtools.send('Page.captureScreenshot', { format: 'png', optimizeForSpeed: true });
      const png = Buffer.from(data, 'base64');
      if (!isWhole(png)) throw new Error('The browser took a picture of another size than the screen.');
      fs.writeFileSync(file, png);
      side.pictures.set(label, file);
      if (await page.evaluate(() => window.egret7?.status?.shown === 'classic')) side.covered.add(label);
    },
    evaluate: (run, argument) => page.evaluate(run, argument),
    async state(label, read, argument) {
      return (side.states[label] = await page.evaluate(read, argument));
    },
    async tap(x, y, frames = 3) {
      await page.mouse.move(x, y);
      await page.mouse.down();
      await side.step(frames);
      await page.mouse.up();
      await side.step(2);
    },
    async drag(x, y, toX, toY, frames = 12) {
      await page.mouse.move(x, y);
      await page.mouse.down();
      await side.step();
      for (let i = 1; i <= frames; i++) {
        await page.mouse.move(x + ((toX - x) * i) / frames, y + ((toY - y) * i) / frames);
        await side.step();
      }
      await page.mouse.up();
      await side.step();
    },
    async press(find, frames) {
      const { x, y } = await page.evaluate(centerOf, String(find));
      await side.tap(x, y, frames);
    },
    /** Gives the window another size, as when a phone is turned. A page hears of it in real time, so this waits. */
    async resize(width, height) {
      if (width === screen.width && height === screen.height) return;
      screen = { width, height };
      await page.evaluate(() => window.__compare.expectResize());
      await page.setViewportSize(screen);
      await nameScreen();
      await page.evaluate(() => window.__compare.resized);
    },
    async part(label, run) {
      try {
        await run();
      } catch (error) {
        side.failures.push(`${label}: ${error.message.split('\n')[0]}`);
      }
    },
    targets: () => page.evaluate(findTargets),
    async close() {
      side.sounds = await page.evaluate(() => window.__compare.sounds).catch(() => []);
      side.device = await page.evaluate(deviceName).catch(() => null);
      side.renderer = await page
        .evaluate(() => {
          const { state, frames, covered, errors } = window.egret7?.status ?? {};
          return state && { state, frames, covered, errors };
        })
        .catch(() => null);
      await context.close().catch(() => {});
      server.close();
    }
  });
  return side;
}

function deviceName() {
  const gl = document.createElement('canvas').getContext('webgl2'),
    info = gl?.getExtension('WEBGL_debug_renderer_info');
  return info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : null;
}

const fileName = label => label.replace(/[^\p{L}\p{N}.-]+/gu, '_').slice(0, 60);

/**
 * Plays without a script: lets the game start, then presses one thing after another that a player could press, first
 * what was pressed least. The classic side leads, and every side does the same.
 */
async function tour(sides, { turns, seed, until, done }) {
  const [lead, ...others] = sides,
    all = run => Promise.all(sides.map(run)),
    pressed = new Map();
  let random = seed >>> 0;
  const pick = count => {
    random = (Math.imul(random, 1664525) + 1013904223) >>> 0;
    return Math.floor((random / 4294967296) * count);
  };
  const shoot = async (turn, what) => {
    const label = `${String(turn).padStart(3, '0')}-${what}`;
    await all(side => side.shot(label));
  };
  await all(side => side.step(30));
  await shoot(0, 'start');
  await all(side => side.step(90));
  for (let turn = 1; turn <= turns && Date.now() < until; turn++) {
    const targets = await lead.targets();
    for (const side of others) {
      const found = await side.targets();
      side.states[`targets ${turn}`] = found;
    }
    lead.states[`targets ${turn}`] = targets;
    if (targets.length === 0) {
      done.push({ kind: 'wait' });
      await all(side => side.step(60));
      await shoot(turn, 'wait');
      continue;
    }
    const least = Math.min(...targets.map(target => pressed.get(target.name) ?? 0)),
      fresh = targets.filter(target => (pressed.get(target.name) ?? 0) === least),
      target = fresh[pick(fresh.length)];
    pressed.set(target.name, least + 1);
    done.push(target);
    await all(async side => {
      await perform(side, target);
      await side.step(6);
    });
    await shoot(turn, target.label);
    await all(side => side.step(54));
  }
}

async function perform(side, { kind, x, y, reach }) {
  if (kind === 'wait') await side.step(60);
  else if (kind === 'drag') await side.drag(x, y, x + reach.x, y + reach.y);
  else await side.tap(x, y);
}

/** What two pictures of the same size differ by. */
export function comparePictures(oldFile, newFile, out) {
  const one = PNG.sync.read(fs.readFileSync(oldFile)),
    other = PNG.sync.read(fs.readFileSync(newFile));
  if (one.width !== other.width || one.height !== other.height)
    return { largest: 255, beyondRounding: 1, visible: 1, sizes: true };
  const picture = new PNG({ width: one.width, height: one.height });
  let largest = 0,
    beyondRounding = 0,
    visible = 0,
    flat = true;
  const box = { left: one.width, top: one.height, right: 0, bottom: 0 };
  for (let i = 0; i < one.data.length; i += 4) {
    let gap = 0;
    for (let c = 0; c < 3; c++) gap = Math.max(gap, Math.abs(one.data[i + c] - other.data[i + c]));
    if (gap > largest) largest = gap;
    for (let c = 0; flat && c < 3; c++) flat = one.data[i + c] === one.data[c] && other.data[i + c] === other.data[c];
    if (gap > ROUNDING) {
      beyondRounding++;
      const x = (i / 4) % one.width,
        y = Math.floor(i / 4 / one.width);
      box.left = Math.min(box.left, x);
      box.right = Math.max(box.right, x + 1);
      box.top = Math.min(box.top, y);
      box.bottom = Math.max(box.bottom, y + 1);
    }
    if (gap > VISIBLE) visible++;
    const marked = gap > ROUNDING;
    picture.data[i] = marked ? 255 : one.data[i] >> 2;
    picture.data[i + 1] = marked ? Math.max(0, 220 - gap) : one.data[i + 1] >> 2;
    picture.data[i + 2] = marked ? 0 : one.data[i + 2] >> 2;
    picture.data[i + 3] = 255;
  }
  if (out && beyondRounding > 0) fs.writeFileSync(out, PNG.sync.write(picture));
  const share = count => Number((count / (one.width * one.height)).toFixed(6));
  return {
    largest,
    beyondRounding: share(beyondRounding),
    visible: share(visible),
    ...(beyondRounding > 0 ? { box } : {}),
    ...(flat ? { flat } : {})
  };
}

/** `same`: no more than rounding. `close`: a few edge pixels that take a magnifying glass. Otherwise `different`. */
/**
 * While Egret 7 cannot draw, the project's own renderer shows the stage. A right picture then says nothing about
 * Egret 7, so it is `covered`. A wrong one is wrong for the player all the same.
 */
export const verdict = ({ largest, visible, sizes }, covered = false) =>
  sizes || (largest > ROUNDING && visible > 0.0005)
    ? 'different'
    : covered
      ? 'covered'
      : largest <= ROUNDING
        ? 'same'
        : 'close';

export const firstDifference = (one, other) => {
  let at = 0;
  while (at < one.length && JSON.stringify(one[at]) === JSON.stringify(other[at])) at++;
  return at === one.length && at === other.length
    ? null
    : { at, old: one.slice(at, at + 3), new: other.slice(at, at + 3) };
};

function readRecord(folder) {
  const file = path.join(folder, 'port.json');
  if (!isFile(file) || !isFolder(path.join(folder, 'web')))
    refuse('COMPARE_INPUT', 'Pass --ported with a folder that `egret-migrate port` wrote.');
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

/** What changed since the port was made: parts of the project it came from, and scripts of the port itself. */
export function changesSince(folder, { source, files = {} }) {
  const owner = path.resolve(folder, source.folder ?? '.'),
    now = source.inputs && isFolder(owner) ? inputHashes(owner, source.kind) : source.inputs;
  return {
    project: Object.keys({ ...source.inputs, ...now }).filter(part => source.inputs[part] !== now[part]),
    port: Object.keys(files).filter(key => {
      const file = path.join(folder, 'web', key);
      return !isFile(file) || hash(fs.readFileSync(file)) !== files[key];
    })
  };
}

function viewOf(asked, start) {
  const size = /^(\d{2,4})x(\d{2,4})$/.exec(asked ?? '');
  if (asked !== undefined && !size) refuse('COMPARE_INPUT', '--view is a size like 720x1280.');
  if (size) return { width: Number(size[1]), height: Number(size[2]) };
  const width = Number(start['content-width']) || 640,
    height = Number(start['content-height']) || 1136,
    scale = Math.min(1, 1400 / Math.max(width, height));
  return { width: Math.round(width * scale), height: Math.round(height * scale) };
}

export async function comparePort(options) {
  const folder = path.resolve(options.ported),
    out = path.resolve(options.out),
    record = readRecord(folder),
    web = path.join(folder, 'web'),
    began = Date.now(),
    until = began + (options.seconds ?? 120) * 1000;
  if (fs.existsSync(out)) refuse('COMPARE_INPUT', 'The output folder exists. Name a new one.');
  const query = new URLSearchParams([options.query ?? []].flat().join('&'));
  if (options.backend) query.set('egret7-backend', options.backend);
  const seed = options.seed ?? 7,
    shared = {
      view: viewOf(options.view, record.source.start),
      density: options.density ?? 1,
      language: options.language ?? 'zh-CN',
      query: query.size ? `?${query}` : '',
      control: {
        seed,
        online: options.online === true,
        epoch: Date.UTC(2020, 0, 1, 4),
        storage: options.storage ? JSON.parse(fs.readFileSync(path.resolve(options.storage), 'utf8')) : null
      },
      out,
      servers: []
    },
    old = { root: options.old ? path.resolve(options.old) : web, classic: true },
    next = { root: web, classic: false };
  if (!isFile(path.join(old.root, 'index.html')))
    refuse('COMPARE_INPUT', '--old is a folder with an index.html that runs.');
  const steps = options.steps ? (await import(pathToFileURL(path.resolve(options.steps)).href)).default : null;
  if (options.steps && typeof steps !== 'function')
    refuse('COMPARE_INPUT', 'A steps file exports one default function that takes a player.');
  const raster = options.raster ?? 'gpu';
  if (raster !== 'gpu' && raster !== 'cpu') refuse('COMPARE_INPUT', '--raster is gpu or cpu.');
  const browser = await openBrowser(options, raster);
  fs.mkdirSync(out, { recursive: true });
  const play = async (plans, actions) => {
    const sides = await Promise.all(plans.map(([name, plan]) => openSide(browser, name, { ...shared, ...plan })));
    let done = actions ?? [],
      late = false;
    // A script or a game may stop answering. What was seen until then is still compared.
    const alarm = setTimeout(
      () => {
        late = true;
        for (const side of sides) side.page.context().close();
      },
      Math.max(5000, until + 5000 - Date.now())
    );
    const failed = (side, error) =>
      side.failures.push(
        late
          ? `The time ran out after ${side.frames} frames. Pass --seconds for more.`
          : error.stack.split('\n').slice(0, 3).join(' | ')
      );
    if (steps) await Promise.all(sides.map(side => steps(side).catch(error => failed(side, error))));
    else
      try {
        if (actions) await replay(sides[0], actions);
        else await tour(sides, { turns: options.turns ?? 24, seed, until, done });
      } catch (error) {
        for (const side of sides) failed(side, error);
      }
    clearTimeout(alarm);
    await Promise.all(sides.map(side => side.close()));
    return { sides, done };
  };
  try {
    const {
      sides: [classic, seven],
      done
    } = await play([
      ['old', old],
      ['new', next]
    ]);
    const pictures = [...classic.pictures].map(([label, file]) => {
      const other = seven.pictures.get(label);
      const found = other
        ? comparePictures(file, other, path.join(out, `diff-${fileName(label)}.png`))
        : { largest: 255, beyondRounding: 1, visible: 1, sizes: true };
      return { name: label, status: verdict(found, seven.covered.has(label)), ...found };
    });
    // A game may show the time of day or what a server says. What differs between two classic runs says nothing here.
    if (pictures.some(one => one.status === 'different')) {
      const again = (await play([['again', old]], done)).sides[0];
      for (const one of pictures)
        if (['close', 'different'].includes(one.status) && again.pictures.has(one.name)) {
          const found = comparePictures(classic.pictures.get(one.name), again.pictures.get(one.name));
          if (verdict(found) === 'different') one.status = 'unsteady';
        }
    }
    const states = Object.keys(classic.states)
      .filter(name => JSON.stringify(classic.states[name]) !== JSON.stringify(seven.states[name]))
      .map(name => ({ name, old: classic.states[name], new: seven.states[name] ?? null }));
    const sounds = firstDifference(classic.sounds, seven.sounds),
      errors = seven.errors.filter(line => !classic.errors.includes(line));
    const failed = seven.failures.length > 0 || classic.failures.length > 0;
    const count = status => pictures.filter(one => one.status === status).length;
    const notes = [],
      empty = pictures.every(one => one.flat),
      drew = seven.renderer?.frames > 0;
    if (pictures.length > 0 && empty)
      notes.push(
        'Every picture is one flat colour on both sides, so nothing was compared. The game may need a platform such ' +
          'as a mini game, a server (--online) or arguments in its address (--query). errors.old lists what it reported.'
      );
    else if (!drew) notes.push('Egret 7 drew no frame, so its pictures come from the classic renderer.');
    else if (seven.renderer.covered > 0)
      notes.push(
        `The project's own renderer showed ${seven.renderer.covered} frames that Egret 7 did not draw` +
          (count('covered') > 0 ? `. Pictures taken then, which say nothing about Egret 7: ${count('covered')}.` : '.')
      );
    const changed = changesSince(folder, record);
    if (changed.project.length > 0)
      notes.push(
        `The project changed after this port (${changed.project.join(', ')}), so this says nothing about it as it is now. Run port again.`
      );
    if (changed.port.length > 0)
      notes.push(
        `Edited after the port, so the next port writes them anew: ${changed.port.slice(0, 5).join(', ')}${changed.port.length > 5 ? ` and ${changed.port.length - 5} more` : ''}. Edit the project instead.`
      );
    if (!steps && pictures.length > 1 && done.every(({ kind }) => kind === 'wait'))
      notes.push('Nothing on the stage could be pressed. Pass --steps with a script that plays the game.');
    const result = {
      schemaVersion: 1,
      status:
        failed || empty || !drew || changed.project.length > 0
          ? 'incomplete'
          : count('different') > 0 || states.length > 0 || sounds || errors.length > 0
            ? 'different'
            : count('covered') > 0
              ? 'incomplete'
              : count('close') > 0
                ? 'close'
                : 'same',
      migrate: record.migrate,
      engine: record.engine.version,
      classicEngine: record.source.engine,
      view: `${shared.view.width}x${shared.view.height}@${shared.density}`,
      raster,
      device: seven.device,
      renderer: seven.renderer,
      frames: classic.frames,
      pictures: {
        same: count('same'),
        close: count('close'),
        different: count('different'),
        unsteady: count('unsteady'),
        covered: count('covered'),
        largest: Math.max(0, ...pictures.filter(one => one.status !== 'unsteady').map(one => one.largest)),
        list: pictures
      },
      states: { compared: Object.keys(classic.states).length, different: states },
      sounds: { played: classic.sounds.length, difference: sounds, old: classic.sounds, new: seven.sounds },
      errors: { new: errors, old: classic.errors },
      notes,
      failures: { old: classic.failures, new: seven.failures },
      actions: steps ? undefined : done.map(({ kind, name, x, y }) => ({ kind, name, x, y })),
      seconds: Math.round((Date.now() - began) / 100) / 10
    };
    fs.writeFileSync(path.join(out, 'compare.json'), json(result));
    fs.writeFileSync(path.join(out, 'index.html'), reportPage(result));
    const { actions, ...report } = result;
    return {
      ...report,
      pictures: { ...result.pictures, list: pictures.filter(one => one.status !== 'same').slice(0, 40) },
      states: { ...result.states, different: states.slice(0, 5) },
      sounds: { played: classic.sounds.length, difference: sounds },
      report: path.join(out, 'index.html')
    };
  } finally {
    // A server that still listens would keep the command from ending.
    for (const server of await Promise.all(shared.servers)) server.close();
    await browser.close().catch(() => {});
  }
}

async function replay(side, actions) {
  await side.step(30);
  await side.shot('000-start');
  await side.step(90);
  for (const [index, target] of actions.entries()) {
    await perform(side, target);
    if (target.kind !== 'wait') await side.step(6);
    await side.shot(`${String(index + 1).padStart(3, '0')}-${target.kind === 'wait' ? 'wait' : target.label}`);
    if (target.kind !== 'wait') await side.step(54);
  }
}

const escape = text => String(text).replace(/[&<>"]/g, char => `&#${char.charCodeAt(0)};`);

function reportPage({
  status,
  pictures,
  classicEngine,
  engine,
  view,
  states,
  sounds,
  errors,
  notes: remarks,
  failures
}) {
  const row = one => {
    const file = fileName(one.name);
    const picture = (side, title) =>
      `<figure><img loading="lazy" src="${side}-${encodeURIComponent(file)}.png" alt=""><figcaption>${title}</figcaption></figure>`;
    return `<section class="${one.status}"><h2>${escape(one.name)} <small>${one.status}, largest difference ${one.largest} of 255</small></h2><div>${picture('old', `Egret ${escape(classicEngine)}`)}${picture('new', one.status === 'covered' ? "The project's own renderer, in place of Egret 7" : `Egret ${escape(engine)}`)}${one.largest > ROUNDING ? picture('diff', 'Difference') : ''}</div></section>`;
  };
  const rank = { different: 0, covered: 1, unsteady: 2, close: 3, same: 4 };
  const notes = [
    ...remarks,
    ...failures.old.map(line => `The classic side stopped: ${line}`),
    ...failures.new.map(line => `The side with Egret 7 stopped: ${line}`),
    ...errors.new.map(line => `Only with Egret 7: ${line}`),
    ...states.different.map(one => `State ${one.name} differs.`),
    ...(sounds.difference ? [`Sounds differ from number ${sounds.difference.at + 1} on.`] : [])
  ];
  return `<!DOCTYPE html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width">
<title>Egret ${escape(classicEngine)} and Egret ${escape(engine)}: ${status}</title>
<style>
body { font: 15px/1.5 system-ui, sans-serif; margin: 24px; color: #1c2430; background: #f4f6f8 }
section { background: #fff; border-left: 5px solid #2e9e6b; border-radius: 6px; padding: 12px 16px; margin: 16px 0 }
section.close { border-color: #c9a227 } section.different { border-color: #d0402b }
section.unsteady, section.covered { border-color: #7b8794 }
section div { display: flex; gap: 12px; flex-wrap: wrap } figure { margin: 0; flex: 1 1 240px; max-width: 480px }
h1, h2 { line-height: 1.25 } h2 { font-size: 16px } small { font-weight: 400; color: #5b6776 } img { width: 100%; background: #dfe4ea }
</style>
<h1>${status === 'same' ? 'Every picture is the same' : `Result: ${status}`}</h1>
<p>${pictures.same} same, ${pictures.close} close, ${pictures.different} different, ${pictures.unsteady} that also differ between two classic runs, ${pictures.covered} not drawn by Egret 7. View ${escape(view)}.</p>
${notes.length ? `<ul>${notes.map(line => `<li>${escape(line)}</li>`).join('')}</ul>` : ''}
${[...pictures.list]
  .sort((one, other) => rank[one.status] - rank[other.status])
  .map(row)
  .join('\n')}
</html>
`;
}

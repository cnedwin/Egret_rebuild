// SPDX-License-Identifier: Apache-2.0
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { pipeline } from 'node:stream';
import { pathToFileURL } from 'node:url';
import { external, inputHashes, isFile, isFolder, readPage, withoutQuery } from './classic-project.mjs';
import { conclude, consoleTrouble, errorKey, judgePictures, markUnsteady } from './compare-judge.mjs';
import { controlPage } from './compare-page.mjs';
import { reportPage } from './compare-report.mjs';
import { combineDiagnostics } from './compat/render-diagnostics.mjs';
import { discoverModulePath, discoverPlaywright, toolFolder } from './doctor.mjs';
import { hash, json, refuse } from './inspect.mjs';
import { EGRET5, EGRET7 } from './origins/looks.mjs';
import {
  askedAnew,
  drawn,
  findOnStage,
  inPage,
  isAlike,
  middleOf,
  noteSeen,
  standIn,
  wasSeen
} from './rewrite/find.mjs';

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
/** The engine waits for the graphics device, which works in real time while the clock of the page stands still. */
const inRealTime = text =>
  'const __real = globalThis.__compare?.real ?? globalThis, { setTimeout, clearTimeout, performance } = __real;' +
  text.replace(/\bglobalThis\.(setTimeout|clearTimeout|performance)\b/g, '__real.$1');

/** A page may load what it came with, make things itself, and reach nothing else. */
const ALONE = "default-src 'self' 'unsafe-inline' 'unsafe-eval' data: blob:";

/**
 * Serves a folder on this computer. The classic side gets an empty renderer script and is otherwise the same. A game
 * that somebody plays stays open for long, so it answers only a browser that came with the `key`, and `alone` keeps it
 * off the network.
 */
export async function serve(root, classic, { key: secret, alone = false } = {}) {
  const server = http.createServer((request, response) => {
    let asked = withoutQuery(request.url);
    if (secret) {
      const pass = `play-${server.address().port}=${secret}`;
      if (new URLSearchParams(request.url.split('?')[1]).get('play-key') === secret)
        response.setHeader('set-cookie', `${pass}; HttpOnly; SameSite=Strict; Path=/`);
      // A browser asks for the manifest of a page without its cookies, and complains when it gets none.
      else if (!(request.headers.cookie ?? '').split(/; */).includes(pass) && !asked.endsWith('.webmanifest'))
        return response.writeHead(403).end();
      response.setHeader('referrer-policy', 'no-referrer');
    }
    if (alone) response.setHeader('content-security-policy', ALONE);
    try {
      asked = decodeURIComponent(asked);
    } catch {
      // A game may ask for `50%.png` as the file is called. That is no address of the web, and is looked for as it is.
    }
    const key = asked.replace(/^\/+/, '').replace(/(^|\/)$/, '$1index.html'),
      file = path.resolve(root, key);
    const inside = path.relative(root, file);
    let isThere = false;
    try {
      isThere = isFile(file);
    } catch {
      // No file can have this name, such as a picture that a game asks for by its content. It is missing like any other.
    }
    if (inside.startsWith('..') || path.isAbsolute(inside) || !isThere) {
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
    pipeline(fs.createReadStream(file, { start, end }), response, () => {});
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

const signals = { SIGHUP: 1, SIGINT: 2, SIGTERM: 15 };
/** Ends the whole command on a signal. A browser that it opened ends with it, and removes its files. */
const stop = signal => process.exit(128 + signals[signal]);

export function openBrowser(options, raster) {
  for (const signal of Object.keys(signals)) if (!process.listeners(signal).includes(stop)) process.once(signal, stop);
  return launchBrowser(options, raster);
}

/** Starts Chromium, Chrome or Edge without a say in how the command ends. */
export async function launchBrowser(options, raster) {
  // `auto` and `guard` install one that does for every command.
  const file =
    discoverPlaywright(options.playwright) ?? discoverModulePath(undefined, 'playwright-core', undefined, toolFolder());
  if (!file || !isFile(file))
    refuse(
      'COMPARE_BROWSER',
      'Install Playwright (`npm install --save-dev playwright-core`) or pass --playwright <module>.'
    );
  const loaded = await import(pathToFileURL(file).href),
    chromium = loaded.chromium ?? loaded.default?.chromium;
  const settings = {
    headless: options.headed !== true,
    // `stop` ends the whole command on a signal, and the browser ends with it.
    ...{ handleSIGINT: false, handleSIGTERM: false, handleSIGHUP: false },
    args: [
      '--mute-audio',
      '--autoplay-policy=no-user-gesture-required',
      '--use-mock-keychain',
      '--password-store=basic',
      // The page's own styles move with its clock. The compositor would start them by itself and draw their edges as it
      // had them then.
      '--disable-threaded-animation',
      // A build server without a graphics device still gets WebGL from software. Elsewhere this changes nothing.
      '--enable-unsafe-swiftshader',
      // What a server elsewhere says differs from run to run, so a game sees none unless it is asked for. Where the
      // computer uses a proxy, the proxy would find it.
      ...(options.online ? [] : ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1', '--no-proxy-server']),
      // Both sides paint text and shapes on 2D canvases. A browser that does so in memory rounds edges in another way.
      ...(raster === 'cpu' ? ['--disable-accelerated-2d-canvas'] : [])
    ]
  };
  const own = options.executable && { executablePath: path.resolve(options.executable) };
  let first;
  for (const which of own ? [own] : [{}, { channel: 'chrome' }, { channel: 'msedge' }])
    try {
      return await chromium.launch({ ...settings, ...which });
    } catch (error) {
      first ??= error;
    }
  refuse(
    'COMPARE_BROWSER',
    `No Chromium browser started. Pass --executable <browser>. ${first.message.split('\n')[0]}`
  );
}

/** What a promise gives, or nothing when that takes too long, as with a page that never stops working. */
function within(milliseconds, promise) {
  let timer;
  const late = new Promise(resolve => (timer = setTimeout(resolve, milliseconds)));
  return Promise.race([promise, late])
    .catch(() => undefined)
    .finally(() => clearTimeout(timer));
}

/** Gives each name a file name of its own, also on a disk that takes A and a for the same letter. */
export function createFileNames() {
  const known = new Map(),
    taken = new Set();
  return name => {
    if (known.has(name)) return known.get(name);
    const plain = name
      .normalize('NFC')
      .replace(/[^\p{L}\p{N}.-]+/gu, '_')
      .slice(0, 60);
    let file = plain;
    for (let i = 2; taken.has(file.toLowerCase()); i++) file = `${plain}-${i}`;
    taken.add(file.toLowerCase());
    known.set(name, file);
    return file;
  };
}

/** A name that `taken` does not have yet: the second of one name gets a number, so that it does not replace the first. */
function numbered(taken, name) {
  let own = name;
  for (let i = 2; taken.has(own); i++) own = `${name} (${i})`;
  return own;
}

/** So often a page that loads itself anew is followed. A game without its server may do so again and again. */
const FOLLOWS = 3;

/**
 * What the earlier of two versions of a game showed whenever its steps looked for something. The later one asks for it
 * when it finds nothing: a change may have given the thing another name. `key` says which look it is, and `frames` how
 * long it has been going on, so that both are at the same moment. After `over` nobody waits any longer.
 */
export function createTrail() {
  const looks = new Map(),
    done = new Set(),
    /** Every look and place that the earlier version has shown on this way so far. */
    shown = new Map();
  let isOver = false;
  const at = key => looks.get(key) ?? looks.set(key, { seen: new Map(), waiting: [] }).get(key),
    isKnown = ({ seen, last }, frames) => isOver || last !== undefined || seen.has(frames);
  const wake = look => {
    const ready = look.waiting.filter(one => isKnown(look, one.frames));
    look.waiting = look.waiting.filter(one => !ready.includes(one));
    for (const { resolve } of ready) resolve();
  };
  return {
    showed: told => noteSeen(shown, told),
    /**
     * Whether the earlier version showed `node` there before it showed `next`. Then it is no new name: it has only not
     * changed yet.
     */
    knew: (node, next) => !isAlike(node, next) && wasSeen(shown, node, next),
    tell(key, frames, found) {
      if (done.has(key)) return;
      at(key).seen.set(frames, found);
      wake(at(key));
    },
    /** The look has ended after so many frames. */
    end(key, frames) {
      if (done.has(key)) return;
      at(key).last = frames;
      wake(at(key));
    },
    async seen(key, frames) {
      const look = at(key);
      if (!isKnown(look, frames)) await new Promise(resolve => look.waiting.push({ frames, resolve }));
      return look.seen.get(look.seen.has(frames) ? frames : look.last);
    },
    /** Nobody asks for this one again. */
    drop(key) {
      looks.delete(key);
      done.add(key);
    },
    over() {
      isOver = true;
      looks.forEach(wake);
    }
  };
}

/** A finger on the glass, with the calls of a mouse. What a game shows under a resting mouse never comes up for it. */
function fingerOf(devtools) {
  let place,
    isDown = false;
  const send = (type, touchPoints) => devtools.send('Input.dispatchTouchEvent', { type, touchPoints });
  return {
    async move(x, y) {
      place = { x, y };
      if (isDown) await send('touchMove', [place]);
    },
    async down() {
      isDown = true;
      await send('touchStart', [place]);
    },
    async up() {
      isDown = false;
      await send('touchEnd', []);
    }
  };
}

/** How the engine of a game is looked at: as Egret 5 for the original, unless it was made with another one. */
export const lookOf = ({ look, classic }) => look ?? (classic ? EGRET5 : EGRET7);

/**
 * One side of a comparison: a page with the game, and what a script or the tour does with it.
 */
export async function openSide(browser, name, shared) {
  const { root, classic, view, density, language, query, control, out, servers, fileOf, milliseconds } = shared,
    look = lookOf(shared);
  // `serve` answers the page with other files than those of `root`, for a tool that swaps the engine of a game.
  const opening = (shared.serve ?? serve)(root, classic);
  servers.push(opening);
  const server = await opening,
    context = await browser.newContext({
      ...{ viewport: view, deviceScaleFactor: density, locale: language },
      // A phone tells of a screen that its window lies on.
      ...(look.isTouched && { hasTouch: true, screen: view })
    }),
    page = await context.newPage(),
    side = {
      ...{ name: classic ? 'old' : 'new', page, frames: 0, failures: [], sounds: [] },
      ...{ egret: null, device: null, renderer: null },
      ...{ errors: new Map(), states: new Map(), pictures: new Map(), covered: new Set(), blank: new Set() },
      ...{ unanswered: new Set(), renamed: new Map() }
    };
  const note = (kind, given) => {
    const text = String(given).replaceAll(server.url, '/'),
      key = errorKey(kind, text);
    // A game may say something new in every frame.
    if (side.errors.has(key) || side.errors.size >= 5000) return;
    side.errors.set(key, `${kind}: ${text.split('\n').slice(0, 4).join(' | ').slice(0, 600)}`);
  };
  // A script that cannot be read has an empty stack, and so has something thrown that is no error, such as a text.
  page.on('pageerror', error =>
    note('exception', error.stack || [error.name, error.message].filter(Boolean).join(': '))
  );
  page.on('console', message => {
    const trouble = consoleTrouble(message.type(), message.text());
    if (trouble) note(...trouble);
  });
  page.on('response', response => {
    if (response.status() >= 400) note('missing file', new URL(response.url()).pathname);
  });
  // What another server gives is missing in both games while they are offline. Then their pictures are alike for that
  // reason alone, and somebody has to know.
  const inVain = address => {
    const { protocol, origin } = new URL(address);
    if (/^(?:http|ws)s?:$/.test(protocol) && origin !== new URL(server.url).origin) side.unanswered.add(origin);
  };
  page.on('requestfailed', request => {
    // A page that goes away breaks off what it was waiting for.
    if (request.failure()?.errorText !== 'net::ERR_ABORTED') inVain(request.url());
  });
  page.on('websocket', socket => socket.on('socketerror', () => inVain(socket.url())));
  await page.addInitScript(controlPage, look.isFine ? { ...control, isFine: true } : control);
  for (const script of look.before ?? []) await page.addInitScript(script);
  const devtools = await context.newCDPSession(page),
    hand = look.isTouched ? fingerOf(devtools) : page.mouse;
  let screen = view;
  // The browser takes a picture in the pixels of the screen only for a session that names the screen.
  const nameScreen = () =>
    devtools.send('Emulation.setDeviceMetricsOverride', { ...screen, deviceScaleFactor: density, mobile: false });
  await nameScreen();
  await shared.before?.(page);
  const isWhole = png =>
    Math.abs(png.readUInt32BE(16) - screen.width * density) <= 1 &&
    Math.abs(png.readUInt32BE(20) - screen.height * density) <= 1;
  /** Notes what the page says about itself, before it goes away. */
  const ask = async () => {
    const told = await within(
      3000,
      page.evaluate(() => {
        const {
          state,
          backend = null,
          frames,
          covered,
          reasons,
          rests,
          errors,
          diagnostics
        } = window.egret7?.status ?? {};
        return {
          egret: window.egret?.Capabilities?.engineVersion ?? null,
          sounds: window.__compare.sounds,
          renderer: state ? { state, backend, frames, covered, reasons, rests, errors, diagnostics } : null
        };
      })
    );
    if (!told) return;
    side.egret = told.egret ?? (look.version ? ((await within(3000, page.evaluate(look.version))) ?? null) : null);
    side.sounds.push(...told.sounds);
    side.renderer = addUp(side.renderer, told.renderer);
  };
  const loaded = { waitUntil: 'load', timeout: milliseconds };
  // A page that does not open and a game that does not start are findings as well. What else is played still counts.
  try {
    await page.goto(server.url + query, loaded);
    await shared.ready?.(page);
  } catch (error) {
    side.failures.push(error.message.split('\nCall log:')[0]);
  }
  /** How often the steps have looked for each thing, and the names that they have for what they look for. */
  const asked = new Map(),
    sought = new Set(),
    { names = {}, trail } = shared;
  /**
   * Looks for `what` as long as `look` wants, which gets the stage, what was found there and the frames that went by.
   * Steps that are older than a change ask for a thing by the name that it had: `names` holds the one it has now, and
   * without it the earlier version of the game, which plays beside this one, shows where to look. `stride` gives the
   * frames until the next look.
   */
  const lookFor = async (act, what, look, stride = () => 2) => {
    const call = `${act} ${JSON.stringify(what)}`,
      nth = (asked.get(call) ?? 0) + 1,
      key = `${call} ${nth}`,
      others = names[JSON.stringify(what)] ?? [];
    asked.set(call, nth);
    for (let one = what; one; one = one.near) if (one.name ?? one.id) sought.add(one.name ?? one.id);
    let frames = 0;
    try {
      for (;;) {
        const told = await (side.sees ?? side.scene)(),
          own = told && findOnStage(told, what),
          // One name may have become several, each in its own place. The one that lies on top counts.
          [by] =
            own || !told
              ? []
              : others
                  .map(other => ({ other, node: findOnStage(told, other) }))
                  .filter(({ node }) => node)
                  .sort((one, next) => drawn(told).indexOf(next.node) - drawn(told).indexOf(one.node));
        let found = own ?? by?.node ?? null;
        if (name === 'old') {
          if (told) trail?.showed(told);
          trail?.tell(key, frames, found ? { told, node: found, by: by?.other } : undefined);
        }
        if (name === 'new' && told && !found && trail) {
          const known = [...side.renamed.values()].filter(one => JSON.stringify(one.what) === JSON.stringify(what));
          // What is gone has no other name, unless it was found under one before. That name is looked for, and not the
          // place: what stands there next, as after a press, has other words in both versions.
          if (act === 'gone')
            for (const { before, now } of known) found ??= findOnStage(told, askedAnew(what, before, now).what);
          else {
            const before = await trail.seen(key, frames);
            found = before && standIn(told, before);
            if (found && !known.length && trail.knew(found, before.node)) found = null;
            if (found) {
              const now = { told, node: found };
              side.renamed.set(JSON.stringify([what, askedAnew(what, before, now).what]), { what, before, now });
            }
          }
        }
        const answer = await look({ told, found, frames });
        if (answer !== undefined) return answer;
        const more = await stride();
        await side.step(more);
        frames += more;
      }
    } finally {
      if (name === 'old') trail?.end(key, frames);
      if (name === 'new') trail?.drop(key);
    }
  };
  let followed = 0;
  /** Goes where the game sent its page. Another site is not there for a comparison. */
  const follow = async to => {
    if (!to.startsWith(server.url)) return note('navigation', `The game sent its page to ${to}. It stayed here.`);
    if (++followed > FOLLOWS)
      return note('navigation', 'The game loads its page anew again and again. It stayed here.');
    await side.reload(to);
  };
  Object.assign(side, {
    ...{ note, sought },
    /** Breaks off a script that never ends, so that the page answers again, and tells whether there was one. */
    async breakOff() {
      const told = () => true;
      // A page that is gone says so at once, and has no loop.
      if (await within(3000, page.evaluate(told).then(told, told))) return false;
      await within(3000, devtools.send('Runtime.terminateExecution'));
      return true;
    },
    async step(frames = 1) {
      // Whoever watches sees a long way in parts, and both games at about the same place of it.
      const most = shared.live ? 24 : name === 'old' && trail ? 12 : frames;
      for (let rest = frames; rest > 0; rest -= most) {
        const part = Math.min(rest, most);
        side.frames += part;
        for (let left = part; left > 0; ) {
          const leaves = await page.evaluate(count => window.__compare.step(count), left);
          if (!leaves) break;
          ({ left } = leaves);
          await follow(leaves.to);
        }
        await shared.live?.moved(name, side.frames, devtools, screen, density);
        // What stands there while the steps only wait is no new name either.
        if (name === 'old' && trail && frames > 2) {
          const told = await side.scene();
          if (told) trail.showed(told);
        }
      }
    },
    wait: milliseconds => side.step(Math.max(1, Math.round((milliseconds * 60) / 1000))),
    async shot(given) {
      const label = numbered(side.pictures, String(given)),
        file = path.join(out, `${shared.prefix ?? `${name}-`}${fileOf(label)}.png`);
      await page.evaluate(() => window.__compare.settle());
      const { data } = await devtools.send('Page.captureScreenshot', { format: 'png', optimizeForSpeed: true });
      const png = Buffer.from(data, 'base64');
      if (!isWhole(png)) throw new Error('The browser took a picture of another size than the screen.');
      fs.writeFileSync(file, png);
      side.pictures.set(label, file);
      if (await page.evaluate(() => window.egret7?.status?.shown === 'classic')) side.covered.add(label);
      if ((await page.evaluate(look.state)) !== 'draws') side.blank.add(label);
    },
    evaluate: (run, argument) => page.evaluate(run, argument),
    async state(given, read, argument) {
      const value = await page.evaluate(read, argument);
      side.states.set(numbered(side.states, String(given)), value);
      return value;
    },
    async down(x, y) {
      shared.live?.touched(name, [x / screen.width, y / screen.height]);
      await side.move(x, y);
      await hand.down();
    },
    /** `aim` is the frame of the original, once both games have met. A place in the page is always one of its page. */
    move: async (...place) =>
      hand.move(...(look.place ? await page.evaluate(look.place, { place, frame: side.aim }) : place)),
    up: () => hand.up(),
    async tap(x, y, frames = 3) {
      await side.down(x, y);
      await side.step(frames);
      await hand.up();
      await side.step(2);
    },
    async drag(x, y, toX, toY, frames = 12) {
      await side.down(x, y);
      await side.step();
      for (let i = 1; i <= frames; i++) {
        await side.move(x + ((toX - x) * i) / frames, y + ((toY - y) * i) / frames);
        await side.step();
      }
      await hand.up();
      await side.step();
    },
    async press(find, frames) {
      const { x, y } = await page.evaluate(look.center, String(find));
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
    /**
     * Loads the page anew, as when a player closes the game and comes back. What it saved stays, and time goes on. `to` is
     * another address of the game, if it asked for one.
     */
    async reload(to = page.url()) {
      // Steps may be written by an agent. The browser reads more than they may.
      if (to !== page.url() && !String(to).startsWith(server.url))
        throw new Error(`Only an address of the game can be loaded, not ${to}.`);
      await ask();
      await page.evaluate(() => window.__compare.leave());
      await (to === page.url() ? page.reload(loaded) : page.goto(to, loaded));
      await shared.ready?.(page);
    },
    /** What the tour may press now. A page that does not tell that says what it shows, and what of that hears a finger. */
    async targets() {
      if (look.targets) return page.evaluate(look.targets);
      const told = await side.scene();
      return told ? targetsIn(told, await side.pressable()) : [];
    },
    /** What of the stage a finger can press or drag now. `scene` has to be asked first. */
    pressable: () => page.evaluate(look.pressable),
    /** The size that the game was made for, and how it fits a window. */
    settings: () => page.evaluate(look.settings),
    /** The pictures that the game paints while it runs, of those that have one of these names. */
    drawnPictures: words => page.evaluate(look.drawn, words),
    /** What the stage shows, object by object. */
    scene: () => page.evaluate(look.describe, shared.keys ?? look.names),
    /** Whether the stage shows these words, or `{ picture }`, `{ id }` and the like, now. */
    shows: what => lookFor('shows', what, ({ found }) => Boolean(found)),
    /** Takes steps until the stage shows it, and says how many. */
    async until(what, { within = 600 } = {}) {
      const frames = await lookFor('until', what, look => {
        if (look.found) return look.frames;
        if (look.frames >= within) throw new Error(`Nothing on the stage shows ${JSON.stringify(what)}.`);
        return undefined;
      });
      const met = await page.evaluate(() => window.__compare.meet());
      if (!met) return frames;
      shared.live?.met(name, side.frames);
      const day = await shared.meetings?.dayOf(name, met);
      if (day !== undefined) await page.evaluate(at => window.__compare.setDay(at), day);
      return frames;
    },
    /** Takes steps until the stage no longer shows it. */
    gone: (what, { within = 600 } = {}) =>
      lookFor('gone', what, ({ found, frames }) => {
        if (!found) return frames;
        if (frames >= within) throw new Error(`The stage still shows ${JSON.stringify(what)}.`);
        return undefined;
      }),
    /**
     * Where a press reaches it, in the page. Waits until it is there and nothing lies over it. Egret 5 may lay out what
     * is new on the stage some frames later, so only its place at the third look counts. This takes the same frames in
     * both games: one that asks for the time of day at a press gets the same answer. A game that is some frames further in
     * its scene than the original takes less between its looks.
     */
    async find(what, { off = [0, 0], within = 300 } = {}) {
      const meeting = await side.comes?.(`find ${JSON.stringify(what)}`);
      let looks = 0,
        isClear = false;
      const placeOf = node => middleOf(node).map((at, n) => at + off[n]),
        placeIn = (told, place) => inPage(side.aim ?? told, place),
        spotOf = (told, place) => ({
          place: placeIn(told, place),
          away: (...by) =>
            placeIn(
              told,
              place.map((at, n) => at + by[n])
            )
        });
      const spot = await lookFor(
        'find',
        what,
        async ({ told, found, frames }) => {
          let why = `Nothing on the stage shows ${JSON.stringify(what)}.`;
          if (found) {
            const place = placeOf(found),
              over = await page.evaluate(look.covers, { n: found.n, x: place[0], y: place[1] });
            isClear = !over;
            if (over) why = `${JSON.stringify(what)} lies behind ${over}.`;
            else if (++looks === 3 || frames >= within) return [told, place];
          }
          if (frames >= within) throw new Error(why);
          return undefined;
        },
        // Whatever hides it goes away in its own time.
        async () => (isClear ? await side.stride?.() : undefined) ?? 2
      );
      // Where that is in the page is told by the window in which both games meet. Before, it may have had another size.
      if (!(await side.align?.(meeting))?.wait) return spotOf(...spot);
      // It may have moved on while this game waited for the other one.
      const told = await side.scene(),
        found = told && findOnStage(told, what);
      return spotOf(...(found ? [told, placeOf(found)] : spot));
    },
    /** Presses what shows these words or this picture. `off` moves the finger away from the middle, in stage units. */
    async tapOn(what, { frames, ...where } = {}) {
      shared.live?.did(name, what);
      const { place } = await side.find(what, where);
      await side.tap(...place, frames);
    },
    /** Drags from what shows these words or this picture, by a way in stage units. */
    async dragOn(what, [byX, byY], { frames, ...where } = {}) {
      shared.live?.did(name, what);
      const { place, away } = await side.find(what, where);
      await side.drag(...place, ...away(byX, byY), frames);
    },
    async close() {
      shared.live?.over(name);
      await ask();
      side.device = (await within(3000, page.evaluate(deviceName))) ?? null;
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

/** What a renderer did in pages that followed each other. */
function addUp(before, now) {
  if (!before || !now) return now ?? before;
  const sum = {
    ...now,
    reasons: { ...before.reasons },
    diagnostics: combineDiagnostics(before.diagnostics, now.diagnostics)
  };
  for (const name of ['frames', 'covered', 'rests', 'errors']) sum[name] += before[name];
  for (const [reason, frames] of Object.entries(now.reasons)) sum.reasons[reason] = (sum.reasons[reason] ?? 0) + frames;
  return sum;
}

const guarded = [
  ...['step', 'wait', 'shot', 'state', 'evaluate', 'targets', 'reload', 'resize'],
  ...['scene', 'shows', 'until', 'gone', 'find', 'tapOn', 'dragOn'],
  ...['tap', 'drag', 'press', 'down', 'move', 'up']
];

/**
 * What a steps file plays with. A call that begins before the last one has ended would mix the frames of both, in
 * another way each time.
 */
export function playerOf(side) {
  const player = {
    ...{ name: side.name, page: side.page },
    /** Steps that may fail without stopping the ones after them. */
    async part(label, run) {
      try {
        await run();
      } catch (error) {
        side.failures.push(`${label}: ${error.message.split('\n')[0]}`);
      }
    }
  };
  let running;
  const call = async (name, args) => {
    if (running)
      throw new Error(`${name} began before ${running} had ended. Put \`await\` in front of every call of the player.`);
    running = name;
    try {
      return await side[name](...args);
    } finally {
      running = undefined;
    }
  };
  for (const name of guarded)
    player[name] = (...args) => {
      const result = call(name, args);
      // Without this, a call that nobody waits for would end the command when the page closes below it.
      result.catch(() => {});
      return result;
    };
  return player;
}

/**
 * Plays without a script: lets the game start, then presses one thing after another that a player could press, first
 * what was pressed least. The classic side leads, and every side does the same.
 */
export async function tour(sides, { turns, seed, until, done }) {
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
    for (const side of others) side.states.set(`targets ${turn}`, seen(await side.targets()));
    lead.states.set(`targets ${turn}`, seen(targets));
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

export function viewOf(asked, start) {
  const size = /^(\d{2,4})x(\d{2,4})$/.exec(asked ?? '');
  if (asked !== undefined && !size) refuse('COMPARE_INPUT', '--view is a size like 720x1280.');
  if (size) return { width: Number(size[1]), height: Number(size[2]) };
  const width = Number(start['content-width']) || 640,
    height = Number(start['content-height']) || 1136,
    scale = Math.min(1, 1400 / Math.max(width, height));
  return { width: Math.round(width * scale), height: Math.round(height * scale) };
}

/** What the browser holds for the game before it begins, from the file of `--storage`. */
export function storageOf(file) {
  if (!file) return null;
  try {
    return JSON.parse(fs.readFileSync(path.resolve(file), 'utf8').replace(/^\uFEFF/, ''));
  } catch (error) {
    return refuse('COMPARE_INPUT', `--storage is a file of JSON like { "key": "value" }. ${error.message}`);
  }
}

/** A folder with a page and the scripts that page loads. One that was never built shows nothing for the original. */
function checkBuild(root) {
  const page = path.join(root, 'index.html');
  if (!isFile(page)) refuse('COMPARE_INPUT', '--old is a folder with an index.html that runs.');
  const { kind, engine, scripts } = readPage(fs.readFileSync(page, 'utf8')),
    listed = path.join(root, 'manifest.json');
  let needed = [];
  if (kind === 'manifest') {
    needed.push('manifest.json');
    if (isFile(listed))
      try {
        const { initial = [], game = [] } = JSON.parse(fs.readFileSync(listed, 'utf8'));
        needed = [...initial, ...game];
      } catch {
        refuse('COMPARE_INPUT', '--old holds a manifest.json that is not JSON.');
      }
  } else if (kind === 'scripts')
    needed = [engine.src, ...scripts.map(({ src }) => src).filter(src => /^(?:\.\/)?bin-debug\//.test(src))];
  const missing = needed.filter(key => !external(key) && !isFile(path.join(root, withoutQuery(key))));
  if (missing.length > 0)
    refuse(
      'COMPARE_INPUT',
      `--old lacks scripts that its page loads: ${missing.slice(0, 5).join(', ')}${missing.length > 5 ? ` and ${missing.length - 5} more` : ''}. ` +
        "Build the original first, or leave out --old to compare with the port on the project's own renderer."
    );
}

export async function comparePort(options) {
  const folder = path.resolve(options.ported),
    out = path.resolve(options.out),
    record = readRecord(folder),
    web = path.join(folder, 'web'),
    began = Date.now(),
    milliseconds = (options.seconds ?? 300) * 1000;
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
        storage: storageOf(options.storage)
      },
      ...{ out, milliseconds, servers: [], fileOf: createFileNames() }
    },
    old = { root: options.old ? path.resolve(options.old) : web, classic: true },
    next = { root: web, classic: false };
  if (options.old) checkBuild(old.root);
  const steps = options.steps ? (await import(pathToFileURL(path.resolve(options.steps)).href)).default : null;
  if (options.steps && typeof steps !== 'function')
    refuse('COMPARE_INPUT', 'A steps file exports one default function that takes a player.');
  const raster = options.raster ?? 'gpu';
  if (raster !== 'gpu' && raster !== 'cpu') refuse('COMPARE_INPUT', '--raster is gpu or cpu.');
  let browser;
  /** Runs the sides at once until the script or the tour has ended, or the time has run out. */
  const play = async (plans, actions) => {
    const until = Date.now() + milliseconds,
      sides = await Promise.all(plans.map(([name, plan]) => openSide(browser, name, { ...shared, ...plan }))),
      done = actions ?? [],
      turns = options.turns ?? 24,
      closed = sides.find(side => side.failures.length);
    if (closed) throw new Error(closed.failures[0]);
    let alarm,
      late = false;
    // A script or a game may stop answering. What was seen until then is still compared.
    const limit = new Promise((_, reject) => {
      // The tour looks at the time itself before each turn, and may end the one it is in.
      const last = until + (steps ? 0 : 5000);
      alarm = setTimeout(
        () => {
          late = true;
          reject(new Error('late'));
        },
        Math.max(1000, last - Date.now())
      );
    });
    const watch = (watched, run) =>
      Promise.race([Promise.resolve().then(run), limit]).catch(error => {
        for (const side of watched)
          side.failures.push(
            late
              ? `The time ran out after ${side.frames} frames. Pass --seconds for more, and run fewer programs beside it.`
              : (error?.stack ?? String(error)).split('\n').slice(0, 3).join(' | ')
          );
      });
    if (steps) await Promise.all(sides.map(side => watch([side], () => steps(playerOf(side)))));
    else await watch(sides, () => (actions ? replay(sides[0], actions) : tour(sides, { turns, seed, until, done })));
    clearTimeout(alarm);
    await Promise.all(sides.map(side => side.close()));
    return { sides, late, tour: steps ? null : { turns, done } };
  };
  try {
    browser = await openBrowser(options, raster);
    fs.mkdirSync(out, { recursive: true });
    const {
      sides: [classic, seven],
      late,
      tour: played
    } = await play([
      ['old', old],
      ['new', next]
    ]);
    const pictures = judgePictures(classic, seven, name => path.join(out, `diff-${shared.fileOf(name)}.png`));
    const found = {
      ...{ classic, seven, pictures, tour: played },
      ...{ against: options.old ? 'build' : 'port', changed: changesSince(folder, record) }
    };
    const first = conclude(found),
      differs =
        pictures.some(one => one.status === 'different') ||
        first.states.different.length > 0 ||
        first.sounds.difference ||
        first.errors.new.length > 0;
    // A game may show the time of day or what a server says. What two runs of the old side disagree on says nothing.
    if (differs && !late) {
      found.again = (await play([['again', old]], played?.done)).sides[0];
      markUnsteady(pictures, classic, seven, found.again);
    }
    const { status, notes, states, sounds, errors } = conclude(found);
    const count = name => pictures.filter(one => one.status === name).length;
    for (const one of pictures) one.file = shared.fileOf(one.name);
    const result = {
      schemaVersion: 1,
      status,
      migrate: record.migrate,
      engine: record.engine.version,
      classicEngine: classic.egret ?? record.source.engine,
      against: found.against,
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
      states,
      sounds: { played: classic.sounds.length, ...sounds, old: classic.sounds, new: seven.sounds },
      errors,
      notes,
      failures: { old: classic.failures, new: seven.failures },
      actions: played?.done.map(({ kind, name, x, y }) => ({ kind, name, x, y })),
      seconds: Math.round((Date.now() - began) / 100) / 10
    };
    fs.writeFileSync(path.join(out, 'compare.json'), json(result));
    fs.writeFileSync(path.join(out, 'index.html'), reportPage(result));
    const { actions, ...report } = result;
    return {
      ...report,
      pictures: { ...result.pictures, list: pictures.filter(one => one.status !== 'same').slice(0, 40) },
      states: { ...states, different: states.different.slice(0, 5) },
      sounds: { played: classic.sounds.length, ...sounds },
      errors: { new: errors.new.slice(0, 40), old: errors.old.slice(0, 40) },
      report: path.join(out, 'index.html')
    };
  } finally {
    // A server that still listens would keep the command from ending.
    for (const server of await Promise.all(shared.servers)) server.close();
    await browser?.close().catch(() => {});
  }
}

/** What the tour may press, in the words of `findTargets`. A field to write in is left to a steps file. */
function targetsIn(told, pressable) {
  const ways = new Map(),
    wordsIn = node =>
      (typeof node.text === 'string' && node.text.replace(/\s+/g, ' ').trim()) ||
      (node.children ?? []).map(wordsIn).find(Boolean) ||
      '';
  (function walk(node, way) {
    ways.set(node.n, { node, way });
    node.children?.forEach(child => walk(child, `${way}/${child.id ?? child.class}`));
  })(told.tree, '');
  return pressable
    .filter(one => one.kind !== 'input')
    .map(({ n, kind, by: [across, down] = [0, 0], x, y }) => {
      const { node, way } = ways.get(n),
        words = wordsIn(node).slice(0, 12),
        [at, to] = [
          [x, y],
          [x + across, y + down]
        ].map(place => inPage(told, place));
      return {
        ...{
          kind,
          words,
          name: `${way}:${words}`,
          label: `${node.id ?? node.class} ${words}`.trim(),
          x: at[0],
          y: at[1]
        },
        ...(kind === 'drag' && { reach: { x: to[0] - at[0], y: to[1] - at[1] } })
      };
    });
}

/** Where things are and what they say. The names of their classes depend on the compiler of each build. */
const seen = targets => targets.map(({ kind, words, x, y }) => ({ kind, words, x, y }));

/** Does once more on one side what the tour did. */
async function replay(side, actions) {
  await side.step(30);
  await side.shot('000-start');
  await side.step(90);
  for (const [index, target] of actions.entries()) {
    side.states.set(`targets ${index + 1}`, seen(await side.targets()));
    await perform(side, target);
    if (target.kind !== 'wait') await side.step(6);
    await side.shot(`${String(index + 1).padStart(3, '0')}-${target.kind === 'wait' ? 'wait' : target.label}`);
    if (target.kind !== 'wait') await side.step(54);
  }
}

// SPDX-License-Identifier: Apache-2.0
/**
 * The browser of the preview bench (`model-look.mjs`): Edge or Chrome as installed, headless, started by Wing outside
 * any agent's sandbox at the first look and kept for the looks after it. Its page runs a module an agent wrote, so it
 * may load only what the bench gives it. Wing itself answers on 127.0.0.1, and a module that could ask it for things
 * would have the creator's keys and games: every request goes through one handler that knows the bench's own files, the
 * page's policy lets it connect nowhere else, and the browser is given a proxy no one listens at, this machine's own
 * addresses included, for anything that would slip past both.
 */
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { BENCH_ORIGIN, ENGINE_URL, GAME_URL, MODULE_URL } from './model-look-bundle.mjs';
import { findBrowser } from './playtest.mjs';
import { projectFile, validSegment } from './project-modules.mjs';

/** How long one look may take in the page: what is not done by then is stopped where it stands. */
export const LOOK_PAGE_MS = 20_000;
/** How long the browser may take to start, and to close when asked. */
const START_MS = 20_000;
const CLOSE_MS = 4000;
/** The largest file of the game's `assets/` a look loads, and how long it waits for the last of them. */
const ASSET_BYTES = 64 * 1024 * 1024;
const ASSETS_MS = 4000;
/** What a page of a sealed bench may hold in its heap and its arrays, its browser in all, and how often each is asked. */
const SEALED_BYTES = 1.5 * 1024 ** 3;
const SEALED_BROWSER_BYTES = 3 * 1024 ** 3;
const SEALED_ASKS_MS = 500;
/** How often the profiler notes what the page runs, in microseconds: two hundred times in a second. */
const SAMPLE_US = 5000;
/** What the module printed: the lines and the characters kept of it. */
const SAID_LINES = 12;
const SAID_CHARACTERS = 240;

const PAGE = `<!doctype html><meta charset="utf-8"><title>Wing: a look at a model</title><script type="module" src="/bench/page.mjs"></script>`;
const POLICY = [
  "default-src 'none'",
  // A module may compile WebAssembly and start a worker of its own text, as an engine module in a game may.
  "script-src 'self' blob: 'wasm-unsafe-eval'",
  'worker-src blob:',
  "connect-src 'self' blob: data:",
  "img-src 'self' blob: data:",
  "media-src 'self' blob: data:",
  "font-src 'self' data:",
  "style-src 'unsafe-inline'",
  "base-uri 'none'",
  "form-action 'none'"
].join('; ');
/** The policy of a sealed bench: an origin that is nobody's, so no storage either, and its scripts alone to load. */
const SEALED_POLICY = [
  'sandbox allow-scripts',
  "default-src 'none'",
  "script-src 'self'",
  "base-uri 'none'",
  "form-action 'none'"
].join('; ');
const TYPES = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
  '.gltf': 'model/gltf+json',
  '.glb': 'model/gltf-binary',
  '.bin': 'application/octet-stream',
  '.ktx2': 'image/ktx2',
  '.hdr': 'application/octet-stream'
};

/** What the bench's browser is started with, beside what Playwright gives a headless one, on `platform`. */
export function benchBrowserOptions(platform = process.platform) {
  return {
    headless: true,
    timeout: START_MS,
    // Chromium's own sandbox, which Playwright leaves off: the page runs code nobody has read. On Windows it also ends
    // a page in an endless loop with its browser when Wing is killed, which otherwise ran on alone. As in the browser
    // lent to an agent (`agent-browser.mjs`), it stays off on Linux: runners that forbid unprivileged user namespaces
    // stop it from starting, and with it the browser.
    chromiumSandbox: platform !== 'linux',
    // Nobody listens at this port, and the rule takes away the exception browsers make for this machine's addresses.
    proxy: { server: 'http://127.0.0.1:9', bypass: '<-loopback>' },
    args: [
      '--host-resolver-rules=MAP * ~NOTFOUND',
      '--webrtc-ip-handling-policy=disable_non_proxied_udp',
      '--mute-audio',
      // WebGL in software where the machine has no graphics card for it.
      '--enable-unsafe-swiftshader'
    ]
  };
}

const after = (ms, value) =>
  new Promise(resolve => {
    setTimeout(resolve, ms, value).unref?.();
  });

/** What the processes `ids` of the browser `program` hold in memory, in bytes; 0 where the system does not tell. */
function heldBy(program, ids) {
  const windows = process.platform === 'win32';
  const [tool, asked, row] = windows
    ? [
        path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tasklist.exe'),
        ['/fo', 'csv', '/nh', '/fi', `IMAGENAME eq ${path.basename(program)}`],
        /^"[^"]*","(\d+)",.*"([^"]*)"\s*$/gm
      ]
    : ['ps', ['-o', 'pid=,rss=', '-p', ids.join(',')], /^\s*(\d+)\s+(\d+)\s*$/gm];
  return new Promise(resolve => {
    execFile(tool, asked, { windowsHide: true, timeout: 5000 }, (_, said) => {
      const rows = [...String(said).matchAll(row)].filter(([, id]) => ids.includes(Number(id)));
      // Both tell kilobytes, Windows with the separators and the unit of its language.
      resolve(rows.reduce((sum, [, , held]) => sum + Number(held.replace(/\D/g, '')) * 1024, 0));
    });
  });
}

/** Starts the browser: `{ browser }`, or `{ missing }` with why there is none. */
async function launch(browserPath) {
  if (!browserPath) return { missing: 'no Microsoft Edge, Google Chrome or Chromium is installed on this machine' };
  let chromium;
  try {
    ({ chromium } = await import('playwright-core'));
  } catch {
    return { missing: 'this Wing has no playwright-core to start a browser with' };
  }
  try {
    return { browser: await chromium.launch({ executablePath: browserPath, ...benchBrowserOptions() }) };
  } catch (error) {
    return { missing: `the browser did not start: ${String(error?.message ?? error).split('\n')[0]}` };
  }
}

/**
 * The bench's browser: `run` gives a look a page of its own, `close` ends the browser. It is started when a look first
 * needs it, and again when the one it had is gone. `browserPath` is the browser's program, null for none. A `sealed`
 * bench is for a module of a model Wing asked on its own: its pages load that module and the engine and nothing else, the
 * game's assets included, and one that holds more than `SEALED_BYTES`, or whose browser holds more than
 * `SEALED_BROWSER_BYTES`, is ended as one that ran out of memory.
 */
export function openBench({ browserPath = findBrowser(), pageMs = LOOK_PAGE_MS, sealed = false } = {}) {
  let starting = null;
  let closed = false;
  const running = () => (starting ??= launch(browserPath));
  const drop = async browser => {
    starting = null;
    // A browser that does not answer is ended by Playwright, which owns its process, when Wing exits.
    await Promise.race([browser.close().catch(() => {}), after(CLOSE_MS)]);
  };

  /**
   * Opens the bench's page for the game in `dir` with the bundle `code`, and has `work(page, look)` use it; `look` tells
   * what the page did meanwhile, and in `until` when it has to be done. Resolves with `{ done }`, work's answer, or with
   * `{ missing }` without a browser, `{ late, frames }` when the page was not done in time, `frames` being where it ran,
   * `{ crashed }`, or `{ left }` when the module took the page to another address. `ms` is the time this page has, when
   * it is not the bench's. `look.sampled()`, which a sealed bench does not have, tells what the page has run until then,
   * as V8's profiler samples it (`mostlyIn`); a look takes about a twentieth longer for it.
   */
  async function run({ dir, engineFile, code, ms = pageMs }, work) {
    if (closed) return { missing: 'the bench has closed' };
    let { browser, missing } = await running();
    if (browser && !browser.isConnected()) {
      starting = null;
      ({ browser, missing } = await running());
    }
    if (!browser) {
      starting = null;
      return { missing };
    }
    const look = { said: [], errors: [], refused: new Set(), absent: new Set(), pending: 0, quiet: Date.now() };
    let context;
    let timer;
    let asking;
    let finished = false;
    try {
      context = await browser.newContext({
        viewport: { width: 640, height: 480 },
        serviceWorkers: 'block',
        acceptDownloads: false
      });
      const page = await context.newPage();
      // The page's own time says when it is late, and not Playwright's.
      page.setDefaultTimeout(0);
      await context.routeWebSocket(/.*/, socket => socket.close());
      await context.route(/.*/, route => answer(route, { dir, engineFile, code, look, sealed }));
      listen(page, look);
      const session = await context.newCDPSession(page);
      // A frame of a stopped page names its script by number alone.
      const scripts = new Map();
      session.on('Debugger.scriptParsed', ({ scriptId, url }) => scripts.set(scriptId, url));
      // Asked now and not when the time is up: a page that never comes to rest does not take the question then.
      await session.send('Debugger.enable');
      let gone;
      const lost = new Promise(resolve => (gone = resolve));
      page.once('crash', () => gone({ crashed: true }));
      if (!sealed) {
        await session.send('Profiler.enable');
        await session.send('Profiler.setSamplingInterval', { interval: SAMPLE_US });
        await session.send('Profiler.start');
        look.sampled = async () => (await session.send('Profiler.stop')).profile;
      }
      if (sealed) {
        // A sealed page has no second window or worker to take these from. What WebAssembly holds is in no count, and
        // WebRTC looks for a name by asking the local network, past the proxy and the policy.
        await page.addInitScript(() => {
          for (const name of ['WebAssembly', 'RTCPeerConnection', 'webkitRTCPeerConnection']) delete globalThis[name];
        });
        // Paused to be asked, as a page that never comes to rest answers nothing, and left paused with too much.
        session.on('Debugger.paused', async () => {
          const { totalSize = 0, backingStorageSize = 0 } = await session
            .send('Runtime.getHeapUsage')
            .catch(() => ({}));
          if (totalSize + backingStorageSize > SEALED_BYTES) gone({ crashed: true });
          else session.send('Debugger.resume').catch(() => {});
        });
        asking = setInterval(() => session.send('Debugger.pause').catch(() => {}), SEALED_ASKS_MS);
        // A page keeps much outside its heap: canvases, WebGL, the texts of its document, messages nobody reads. All of
        // it shows in what the system says the browser holds.
        const weigh = async () => {
          const system = await browser.newBrowserCDPSession();
          while (!finished) {
            const { processInfo } = await system.send('SystemInfo.getProcessInfo');
            const held = await heldBy(
              browserPath,
              processInfo.map(({ id }) => id)
            );
            if (held > SEALED_BROWSER_BYTES) gone({ crashed: true });
            await after(SEALED_ASKS_MS);
          }
          await system.detach();
        };
        weigh().catch(() => {});
      }
      look.until = Date.now() + ms;
      const late = new Promise(resolve => {
        timer = setTimeout(resolve, ms, { late: true });
      });
      // Closed under work that is late, the page fails it with nobody waiting for it.
      const working = (async () => {
        await page.goto(`${BENCH_ORIGIN}${GAME_URL}`);
        await page.waitForFunction(() => Boolean(window.__wingLook));
        page.on('framenavigated', frame => {
          if (frame === page.mainFrame() && !frame.url().startsWith(`${BENCH_ORIGIN}${GAME_URL}`)) gone({ left: true });
        });
        return { done: await work(page, look) };
      })();
      // What the page was asked fails when the page is gone, at times a moment before it is known to be.
      const outcome = await Promise.race([
        working.catch(async error => {
          const why = await Promise.race([lost, after(300)]);
          if (why) return why;
          // A busy computer tells of the new address much later. Only a page that goes away takes its context with it.
          if (/Execution context was destroyed/.test(error?.message)) return { left: true };
          throw error;
        }),
        lost,
        late
      ]);
      if (outcome.late) outcome.frames = await stopped(session, scripts);
      return outcome;
    } finally {
      finished = true;
      clearTimeout(timer);
      clearInterval(asking);
      // A page in an endless loop is stopped above. One that still does not close takes its browser with it.
      const ended = context
        ? await Promise.race([
            context.close().then(
              () => true,
              () => false
            ),
            after(CLOSE_MS, false)
          ])
        : true;
      if (!ended) await drop(browser);
    }
  }

  return {
    run,
    async close() {
      closed = true;
      const { browser } = (await starting) ?? {};
      if (browser) await drop(browser);
    }
  };
}

/** Stops a page that runs on and on, and tells where it was: its frames, the innermost first; none when it only waited. */
async function stopped(session, scripts) {
  const paused = new Promise(resolve => session.once('Debugger.paused', ({ callFrames }) => resolve(callFrames)));
  session.send('Debugger.pause').catch(() => {});
  const frames = await Promise.race([paused, after(1500, [])]);
  session.send('Runtime.terminateExecution').catch(() => {});
  if (frames.length) session.send('Debugger.resume').catch(() => {});
  return frames.map(({ location }) => ({
    url: scripts.get(location.scriptId) ?? '',
    line: location.lineNumber + 1,
    column: (location.columnNumber ?? 0) + 1
  }));
}

/** Keeps what the module prints, the errors no one catches, and the addresses it was refused. */
function listen(page, look) {
  page.on('console', message => {
    const text = message.text();
    const told = message.type() === 'error' || message.type() === 'warning';
    if (told && /Content Security Policy|^Mixed Content/.test(text)) {
      const addresses = [...text.matchAll(/'((?:https?|wss?):[^']+)'/g)].map(([, address]) => address);
      const away = addresses.find(address => !address.startsWith(BENCH_ORIGIN));
      if (away) look.refused.add(away.slice(0, 160));
      return;
    }
    // What the browser says of the time its drawing takes is no word of the module.
    if (told && /^(?:Failed to load resource|Access to \w+ at |\[\.WebGL-\w+\]\s*GL Driver Message)/.test(text)) return;
    if (!text.trim()) return;
    if (look.said.length < SAID_LINES)
      look.said.push(
        `${message.type() === 'log' ? '' : `${message.type()}: `}${text.replace(/\s+/g, ' ').slice(0, SAID_CHARACTERS)}`
      );
  });
  page.on('pageerror', error => {
    if (look.errors.length < 4) look.errors.push({ message: error.message, stacks: [String(error.stack)] });
  });
}

/** Answers one request of the page: the bench's own files and the game's assets, and nothing else. */
async function answer(route, { dir, engineFile, code, look, sealed }) {
  const url = new URL(route.request().url());
  const give = (contentType, body, headers = {}) =>
    route.fulfill({
      status: 200,
      contentType,
      body,
      // A sealed page is of another origin than its own scripts.
      headers: { 'cache-control': 'no-store', 'access-control-allow-origin': '*', ...headers }
    });
  try {
    if (url.origin !== BENCH_ORIGIN) {
      look.refused.add(url.href.slice(0, 160));
      return await route.abort('blockedbyclient');
    }
    switch (url.pathname) {
      case GAME_URL:
        return await give('text/html', PAGE, { 'content-security-policy': sealed ? SEALED_POLICY : POLICY });
      case '/bench/page.mjs':
        return await give('text/javascript', fs.readFileSync(new URL('./model-look-page.mjs', import.meta.url)));
      case '/bench/measure.mjs':
        return await give('text/javascript', fs.readFileSync(new URL('./model-look-measure.mjs', import.meta.url)));
      case ENGINE_URL:
        return await give('text/javascript', fs.readFileSync(engineFile));
      case MODULE_URL:
        return await give('text/javascript', code);
    }
    look.pending++;
    try {
      const file = !sealed && assetOf(dir, url.pathname);
      if (file)
        return await give(TYPES[path.extname(file).toLowerCase()] ?? 'application/octet-stream', fs.readFileSync(file));
      look.absent.add(url.pathname.replace(GAME_URL, '').slice(0, 160));
      return await route.fulfill({ status: 404, body: '' });
    } finally {
      look.pending--;
      look.quiet = Date.now();
    }
  } catch {
    // The page has gone away: nobody waits for the answer.
  }
}

/** The file of the game's `assets/` at an address of the bench; null for any other address, a link or a large file. */
function assetOf(dir, pathname) {
  let relative;
  try {
    relative = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  if (!relative.startsWith(`${GAME_URL}assets/`)) return null;
  relative = relative.slice(GAME_URL.length);
  if (!relative.split('/').every(validSegment)) return null;
  const file = projectFile(dir, relative);
  return file && fs.statSync(file).size <= ASSET_BYTES ? file : null;
}

/** Waits until the pictures a model asked for have come and had a moment to be read, if it asked for any. */
export async function assetsRead(look, started) {
  if (look.quiet <= started && !look.pending) return;
  const until = Date.now() + ASSETS_MS;
  while (Date.now() < until && (look.pending || Date.now() - look.quiet < 120)) await after(30);
}

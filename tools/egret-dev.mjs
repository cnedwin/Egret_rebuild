// SPDX-License-Identifier: Apache-2.0
// The operator chooses a trusted game and Playwright at launch. The JSONL client receives only the operations below.
// No client input is evaluated, imported or used as a file name. Reload replaces the context, never the browser.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { advanceSeconds, browserBuildTypes, counters, driver, installGameClock } from './verify-game.mjs';

import { DEV_OPERATIONS, DEV_INPUTS } from './egret-commands.mjs';
const viewport = { width: 960, height: 640 };
const limit = 4096;
const types = {
  ...browserBuildTypes,
  '.wasm': 'application/wasm',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.ttf': 'font/ttf',
  '.woff': 'font/woff',
  '.gif': 'image/gif'
};
const policy = [
  "default-src 'none'",
  "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "media-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
  "worker-src 'none'",
  'sandbox allow-scripts allow-same-origin'
].join('; ');

function invalid() {
  throw new RangeError('Invalid dev request.');
}
function partsOf(value) {
  const parts = value.split('/');
  if (
    parts.some(
      p =>
        !p ||
        p.startsWith('.') ||
        /[. ]$|[\\:%?#\x00-\x1f]/.test(p) ||
        /^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)|^node_modules$/i.test(p)
    )
  )
    invalid();
  return parts;
}

// Pin the selected directory and check each descendant again on every request. Reject links, hidden paths,
// alternate streams, device names and files shared by hard link. Never expose a directory listing.
function projectFiles(cwd, folder) {
  let base = fs.realpathSync.native(cwd);
  if (folder !== '.') {
    for (const part of partsOf(folder)) {
      base = path.join(base, part);
      if (!fs.lstatSync(base).isDirectory()) invalid();
    }
  }
  const root = fs.realpathSync.native(base);
  const identity = fs.statSync(root, { bigint: true });
  function asset(name) {
    if (fs.realpathSync.native(root) !== root) invalid();
    const current = fs.lstatSync(root, { bigint: true });
    if (!current.isDirectory() || current.dev !== identity.dev || current.ino !== identity.ino) invalid();
    const parts = partsOf(name);
    const type = types[path.extname(name).toLowerCase()];
    if (!type) invalid();
    let file = root,
      entry;
    for (const [i, part] of parts.entries()) {
      file = path.join(file, part);
      entry = fs.lstatSync(file, { bigint: true });
      if (
        i === parts.length - 1 ? !entry.isFile() || entry.nlink !== 1n || entry.size > 67108864n : !entry.isDirectory()
      )
        invalid();
    }
    if (fs.realpathSync.native(file) !== file) invalid();
    return { file, type, entry };
  }
  asset('index.html');
  return asset;
}

async function localServer(asset) {
  const token = randomBytes(32).toString('hex');
  const server = http.createServer((req, res) => {
    try {
      if (
        req.method !== 'GET' ||
        req.headers['x-egret-session'] !== token ||
        req.headers.host !== host ||
        !req.url.startsWith('/')
      )
        invalid();
      const name = decodeURIComponent(req.url.slice(1).split('?')[0]);
      const { file, type, entry } = asset(name);
      // Recheck the open handle so a replaced path cannot supply a different file between lookup and read.
      const fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
      let data;
      try {
        const opened = fs.fstatSync(fd, { bigint: true });
        if (
          !opened.isFile() ||
          opened.ino !== entry.ino ||
          opened.dev !== entry.dev ||
          opened.size !== entry.size ||
          opened.nlink !== 1n
        )
          invalid();
        data = fs.readFileSync(fd);
      } finally {
        fs.closeSync(fd);
      }
      res.writeHead(200, {
        'content-type': type,
        'content-security-policy': policy,
        'cache-control': 'no-store',
        'x-content-type-options': 'nosniff',
        'referrer-policy': 'no-referrer',
        'x-dns-prefetch-control': 'off'
      });
      res.end(data);
    } catch {
      res.writeHead(404);
      res.end();
    }
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const host = '127.0.0.1:' + server.address().port;
  return {
    origin: 'http://' + host,
    token,
    close: () =>
      new Promise(resolve => {
        server.close(resolve);
        server.closeAllConnections();
      })
  };
}

function validate(row) {
  if (!row || typeof row !== 'object' || Array.isArray(row) || !DEV_OPERATIONS.includes(row.op)) invalid();
  const exact = (...keys) => {
    if (Object.keys(row).length !== keys.length + 1 || keys.some(k => !Object.hasOwn(row, k))) invalid();
  };
  if (row.op === 'advance') {
    exact('seconds');
    advanceSeconds(row.seconds);
  } else if (row.op === 'input') {
    if (!DEV_INPUTS.includes(row.action)) invalid();
    if (['key', 'hold', 'letGo'].includes(row.action)) {
      exact('action', 'key');
      if (typeof row.key !== 'string' || !/^([a-z0-9]|left|right|up|down|space|enter|escape|shift)$/i.test(row.key))
        invalid();
    } else if (row.action === 'release') exact('action');
    else {
      exact('action', 'x', 'y');
      if (!Number.isFinite(row.x) || !Number.isFinite(row.y) || row.x < 0 || row.y < 0) invalid();
    }
  } else exact();
}

// A page may contribute small, plain data. Never serialize a page object, stack, URL or absolute host path.
function readState() {
  let remaining = 128;
  function copy(value, depth) {
    if (depth > 4 || --remaining < 0) return null;
    if (typeof value === 'boolean' || Number.isFinite(value)) return value;
    if (typeof value === 'string') return value.slice(0, 160);
    if (!value || typeof value !== 'object') return null;
    if (Array.isArray(value)) return value.slice(0, 24).map(v => copy(v, depth + 1));
    const entries = [];
    for (const key of Object.keys(value).slice(0, 32)) {
      if (!/^[A-Za-z][A-Za-z0-9_]{0,39}$/.test(key)) continue;
      const d = Object.getOwnPropertyDescriptor(value, key);
      if (d && 'value' in d) entries.push([key, copy(d.value, depth + 1)]);
    }
    return Object.fromEntries(entries);
  }
  const game = window.egretGame;
  return {
    ready: typeof game?.ready === 'boolean' ? game.ready : null,
    state: copy(game?.state ?? window.state, 0),
    frames: window.__verify.frames,
    canvasCount: document.querySelectorAll('canvas').length,
    warnings: window.__verify.engineWarnings.slice(-10).map(w => w.code),
    rejections: window.__verify.rejections.slice(-10),
    graphics: window.__egretDevGraphics
  };
}
/**
 * Text from the page as a reply may carry it: at most 160 characters, and withheld whole as `[redacted]` when it looks
 * like a host path, URL or escape: a backslash, a slash other than one between two digits (Wave 2/5), a drive letter
 * and colon not followed by a space (C:/, D:x, but not "x: 3" or "TypeError:"), or a percent-escape.
 */
export function safeText(value) {
  const text = String(value).slice(0, 160);
  return /\\|(?<!\d)\/|\/(?!\d)|\b[A-Za-z]:(?!\s)|%[0-9a-f]{2}/i.test(text) ? '[redacted]' : text;
}

async function openPage(browser, local) {
  const context = await browser.newContext({ viewport, serviceWorkers: 'block', acceptDownloads: false });
  try {
    const page = await context.newPage();
    const errors = [];
    const report = (kind, message = '') => {
      if (errors.length >= 24) errors.shift();
      errors.push({ kind, message: safeText(message) });
    };
    page.on('pageerror', e => report('page', e.message));
    page.on('console', msg => {
      if (msg.type() === 'error') report('console', msg.text());
    });
    page.on('requestfailed', () => report('request'));
    page.on('response', r => {
      if (r.status() >= 400) report('http', r.status());
    });
    page.on('crash', () => report('crash'));
    context.on('page', other => {
      if (other !== page) void other.close().catch(() => {});
    });
    const address = local.origin + '/index.html';
    let first = true;
    await context.route('**/*', async route => {
      try {
        const r = route.request();
        if (
          !r.url().startsWith(local.origin + '/') ||
          r.method() !== 'GET' ||
          r.frame() !== page.mainFrame() ||
          (r.isNavigationRequest() && (!first || r.url() !== address))
        ) {
          report('blocked');
          await route.abort();
          return;
        }
        if (r.isNavigationRequest()) first = false;
        await route.continue({ headers: { ...r.headers(), 'x-egret-session': local.token } });
      } catch {
        await route.abort().catch(() => {});
      }
    });
    await context.routeWebSocket('**/*', socket => {
      report('blocked');
      void socket.close().catch(() => {});
    });
    await installGameClock(page);
    await page.addInitScript(counters);
    await page.addInitScript(() => {
      window.__egretDevGraphics = 'unobserved';
      for (const type of ['webglcontextlost', 'webglcontextrestored', 'contextlost', 'contextrestored'])
        window.addEventListener(
          type,
          event => {
            // Only report loss and restoration observed from the browser on a canvas.
            if (event.isTrusted && event.target instanceof HTMLCanvasElement) window.__egretDevGraphics = type;
          },
          true
        );
    });
    const loaded = await page.goto(address, { waitUntil: 'load', timeout: 12000 });
    if (!loaded?.ok() || page.url() !== address) throw new Error('Page unavailable.');
    const player = driver(page, null, null, null, { fixedClock: true, boundedInput: true });
    let elapsedMs = 0;
    return {
      context,
      async execute(row) {
        if (page.isClosed() || page.url() !== address) throw new Error('Reload required.');
        if (row.op === 'inspect') {
          const snapshot = await player.read(readState);
          const { rejections, ...data } = snapshot;
          return {
            ...data,
            elapsedMs,
            errors: [...errors, ...rejections.map(message => ({ kind: 'rejection', message }))]
          };
        }
        if (row.op === 'screenshot')
          return { png: (await page.screenshot({ type: 'png', timeout: 5000 })).toString('base64') };
        if (row.op === 'advance') {
          elapsedMs += await player.advance(row.seconds);
          return { elapsedMs };
        }
        if (row.key !== undefined) await player[row.action](row.key);
        else if (row.action === 'release') await player.release();
        else await player[row.action](row.x, row.y);
        return {};
      }
    };
  } catch (error) {
    await context.close().catch(() => {});
    throw error;
  }
}

// Bound both valid and malformed lines without a growing readline queue. Consume the next request only after reply.
async function* lines(input) {
  let pending = Buffer.alloc(0),
    oversize = false;
  for await (const chunk of input) {
    const bytes = Buffer.from(chunk);
    for (let i = 0; i < bytes.length; ) {
      const end = bytes.indexOf(10, i);
      const next = end < 0 ? bytes.length : end;
      if (next - i + pending.length > limit) oversize = true;
      if (!oversize) pending = Buffer.concat([pending, bytes.subarray(i, next)]);
      if (end >= 0) {
        yield oversize ? '' : pending.toString('utf8');
        pending = Buffer.alloc(0);
        oversize = false;
      }
      i = next + 1;
    }
  }
  if (pending.length || oversize) yield oversize ? '' : pending.toString('utf8');
}

async function deadline(work) {
  let timer;
  try {
    return await Promise.race([
      work,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('Timeout')), 15000);
      })
    ]);
  } finally {
    clearTimeout(timer);
  }
}

export async function startDev({ folder = '.', playwright }, cwd) {
  let asset;
  try {
    asset = projectFiles(cwd, folder);
  } catch {
    return { error: 'project' };
  }
  let browser, local, current, closing;
  const close = () =>
    (closing ??= (async () => {
      try {
        await browser?.close();
      } finally {
        await local?.close();
      }
    })());
  try {
    // Only the operator's launch option or a dependency of this tool supplies executable Node code.
    const module = playwright
      ? path.resolve(cwd, playwright)
      : path.join(path.dirname(createRequire(import.meta.url).resolve('playwright/package.json')), 'index.mjs');
    const { chromium } = await import(pathToFileURL(module).href);
    browser = await chromium.launch({
      headless: true,
      timeout: 15000,
      executablePath: process.env.EGRET_DEV_CHROMIUM,
      args: [
        '--disable-background-networking',
        '--disable-quic',
        '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',
        '--force-webrtc-ip-handling-policy=disable_non_proxied_udp'
      ]
    });
    local = await localServer(asset);
    current = await deadline(openPage(browser, local));
  } catch {
    await close();
    return { error: 'startup' };
  }
  return {
    close,
    async run(input, output) {
      const write = data =>
        new Promise((resolve, reject) => {
          const scrub = (_, value) => (typeof value === 'string' ? safeText(value) : value);
          const line = JSON.stringify(data, data.op === 'screenshot' ? undefined : scrub);
          output.write(line + '\n', err => (err ? reject(err) : resolve()));
        });
      const interrupt = () => input.destroy();
      process.once('SIGINT', interrupt);
      process.once('SIGTERM', interrupt);
      browser.once('disconnected', interrupt);
      try {
        for await (const line of lines(input)) {
          let row;
          try {
            row = JSON.parse(line);
            validate(row);
          } catch {
            await write({ ok: false, code: 'INVALID_REQUEST' });
            continue;
          }
          const { op } = row;
          if (op === 'stop') {
            await write({ ok: true, op });
            break;
          }
          let result;
          try {
            if (op === 'reload') {
              await current?.context.close().catch(() => {});
              current = undefined;
              current = await deadline(openPage(browser, local));
              result = { elapsedMs: 0 };
            } else {
              if (!current) throw new Error('Reload required.');
              result = await deadline(current.execute(row));
            }
          } catch (error) {
            if (error instanceof RangeError) await write({ ok: false, op, code: 'OUTSIDE_CANVAS' });
            else {
              // A timed-out navigation may own a context before openPage has returned it.
              await Promise.all(browser.contexts().map(context => context.close().catch(() => {})));
              current = undefined;
              await write({ ok: false, op, code: 'PAGE_UNAVAILABLE', next: 'reload' });
            }
            continue;
          }
          await write({ ok: true, op, ...result });
        }
      } finally {
        process.off('SIGINT', interrupt);
        process.off('SIGTERM', interrupt);
        browser.off('disconnected', interrupt);
        await close();
      }
    }
  };
}

// SPDX-License-Identifier: Apache-2.0
/**
 * A browser Wing lends the agent that builds a game, so that the agent can see and play what it made while it works.
 *
 * An agent checks its work in a browser: it opens its game, presses its keys, reads its errors and keeps pictures. In
 * Codex's unelevated Windows sandbox no browser can start. Chromium's processes talk over named pipes, and the
 * sandbox's restricted token is denied them, so Chrome, Edge and Playwright's headless shell each ended at their first
 * pipe (`mojo/public/cpp/platform/platform_channel.cc`, "Check failed: Access is denied") on a breakpoint
 * (0x80000003), and each left an error box on the creator's desktop: 48 in four hours of building, in 19 of 39 agent
 * sessions. The day before, in Codex's elevated sandbox, agents had used browsers over a thousand times without one.
 *
 * So Wing starts the browser itself, outside the sandbox, as it does for its own playtests: Edge or Chrome as
 * installed, headless, with a profile of its own in the temporary folder, open to the Chrome DevTools Protocol on
 * 127.0.0.1 only. Inside the sandbox, an agent's program can still reach that port: Playwright's
 * `chromium.connectOverCDP` opened a page there, drew WebGL2 and kept a picture of it in the game's folder. The
 * browser's address, the game's page and where Wing's Playwright lies are written for the agent to
 * `.wing/studio/browser.json` (`AGENT_BROWSER_FILE`), which the studio's task points to. The browser lasts the build,
 * and ends with it, or with Wing.
 */
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { findBrowser } from './playtest.mjs';

/** Where in a game's studio folder the agent finds the browser lent to it, as the task names it. */
export const AGENT_BROWSER_FILE = '.wing/studio/browser.json';

/** How long a browser may take to open its port before Wing builds without one. */
export const AGENT_BROWSER_START_MS = 20_000;

/** The profiles of the browsers lent now, whose browsers end if Wing exits before their builds do. */
const lent = new Set();
let guarded = false;

/**
 * The command line of a browser lent to an agent, its profile in `profile`, on `platform`. The browser reaches this
 * machine only: it runs outside the agent's sandbox, and must not take the agent to a network its sandbox keeps from it.
 */
export function agentBrowserArgs(profile, platform = process.platform) {
  return [
    '--headless=new',
    // The protocol answers on this machine only, on a port the browser chooses and writes to `DevToolsActivePort`.
    '--remote-debugging-address=127.0.0.1',
    '--remote-debugging-port=0',
    // No name resolves but this machine's; addresses such as 127.0.0.1 are not looked up.
    '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost',
    // As Playwright starts it for Wing's playtests: Linux runners that forbid unprivileged user namespaces stop
    // Chrome's own sandbox from starting, and with it the browser.
    ...(platform === 'linux' ? ['--no-sandbox'] : []),
    // Also as Playwright starts it: a profile thrown away after the build has no secret to keep, and macOS had asked
    // the creator about their keychain when a build began.
    ...(platform === 'darwin' ? ['--use-mock-keychain'] : []),
    `--user-data-dir=${profile}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-extensions',
    '--disable-background-networking',
    '--disable-sync',
    // A game's music may start before a player's first press, as it does in Wing's playtests, and is not heard: the
    // creator works at the same machine, and a game the agent plays must not sound from their speakers.
    '--autoplay-policy=no-user-gesture-required',
    '--mute-audio',
    // WebGL in software where the machine has no graphics card for it.
    '--enable-unsafe-swiftshader',
    'about:blank'
  ];
}

/** The port a browser with profile `profile` says it listens on; null before it has said so. */
function portOf(profile) {
  try {
    const port = Number(fs.readFileSync(path.join(profile, 'DevToolsActivePort'), 'utf8').split(/\r?\n/)[0]);
    return Number.isInteger(port) && port > 0 ? port : null;
  } catch {
    return null;
  }
}

/** Whether the protocol answers at `endpoint`, as a client connecting to it first asks. */
async function answers(endpoint) {
  try {
    const response = await fetch(`${endpoint}/json/version`, { signal: AbortSignal.timeout(2000) });
    return response.ok && typeof (await response.json()).webSocketDebuggerUrl === 'string';
  } catch {
    return false;
  }
}

/**
 * Ends the processes of the browser whose profile is `profile`, at once, wherever they came from: Edge, started, starts
 * its browser anew and exits, so the process Wing started is not the browser. The profile is a folder of the
 * temporary folder made for this browser alone, and only a process whose command line names it is ended.
 */
function endProfile(profile) {
  if (process.platform === 'win32') {
    const script =
      'Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -and $_.CommandLine.Contains($env:WING_BROWSER_PROFILE) } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }';
    spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
      windowsHide: true,
      stdio: 'ignore',
      timeout: 15_000,
      env: { ...process.env, WING_BROWSER_PROFILE: profile }
    });
    return;
  }
  spawnSync('pkill', ['-KILL', '-f', '--', profile], { stdio: 'ignore', timeout: 15_000 });
}

/** Asks the browser at `endpoint` to close itself (`Browser.close`), and resolves once it has answered or gone. */
async function closeOverProtocol(endpoint) {
  try {
    const version = await (await fetch(`${endpoint}/json/version`, { signal: AbortSignal.timeout(2000) })).json();
    await new Promise(resolve => {
      const socket = new WebSocket(version.webSocketDebuggerUrl);
      const done = () => {
        clearTimeout(timer);
        try {
          socket.close();
        } catch {}
        resolve();
      };
      const timer = setTimeout(done, 3000);
      socket.onopen = () => socket.send(JSON.stringify({ id: 1, method: 'Browser.close' }));
      socket.onmessage = done;
      socket.onerror = done;
      socket.onclose = done;
    });
  } catch {}
}

/** Ends the browsers still lent when Wing exits. */
function guardLent() {
  if (guarded) return;
  guarded = true;
  process.once('exit', () => {
    for (const profile of lent) endProfile(profile);
  });
}

/**
 * Starts a browser for an agent: `{ endpoint, close }`, where `endpoint` is the address of its DevTools Protocol
 * (`http://127.0.0.1:<port>`) and `close` ends it and removes its profile. Null without a browser on this machine, or
 * when the browser did not open its port within `timeoutMs`.
 */
export async function startAgentBrowser({ browserPath = findBrowser(), timeoutMs = AGENT_BROWSER_START_MS } = {}) {
  if (!browserPath) return null;
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-agent-browser-'));
  let failed = false;
  try {
    const child = spawn(browserPath, agentBrowserArgs(profile), { stdio: 'ignore', windowsHide: true });
    // A browser that could not be started says so here.
    child.on('error', () => {
      failed = true;
    });
  } catch {
    failed = true;
  }
  lent.add(profile);
  guardLent();
  let endpoint = null;
  let closed = null;
  const close = () => {
    closed ??= (async () => {
      if (endpoint) {
        await closeOverProtocol(endpoint);
        const deadline = Date.now() + 5000;
        while (Date.now() < deadline && (await answers(endpoint)))
          await new Promise(resolve => setTimeout(resolve, 200));
      }
      // What did not close when asked, or never answered, is ended.
      endProfile(profile);
      lent.delete(profile);
      // The browser's processes may hold its profile for a moment after they have ended.
      try {
        fs.rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
      } catch {}
    })();
    return closed;
  };
  const deadline = Date.now() + timeoutMs;
  while (!failed && Date.now() < deadline) {
    const port = portOf(profile);
    const found = port && `http://127.0.0.1:${port}`;
    if (found && (await answers(found))) {
      endpoint = found;
      return { endpoint, close };
    }
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  await close();
  return null;
}

/** The folder of the Playwright Wing has (`playwright-core`), for an agent to connect with; null without one. */
export function playwrightFolder() {
  try {
    return path.dirname(createRequire(import.meta.url).resolve('playwright-core/package.json'));
  } catch {
    return null;
  }
}

/**
 * Lends an agent working in `dir` a browser for the build: starts one (`start`), and writes its address, the page of
 * the game being built (`game`) and Wing's Playwright to `AGENT_BROWSER_FILE`. Resolves with `{ endpoint, close }`;
 * `close` removes the file and ends the browser, and may be called more than once. Without a browser the file is not
 * written, `endpoint` is null and the agent sees the game through Wing's playtests alone.
 */
export async function lendAgentBrowser(dir, { game = '', start = startAgentBrowser } = {}) {
  let browser = null;
  try {
    browser = await start();
  } catch {}
  const file = path.join(dir, AGENT_BROWSER_FILE);
  if (!browser) return { endpoint: null, close: async () => {} };
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const lending = { endpoint: browser.endpoint, game: game || null, playwright: playwrightFolder() };
    fs.writeFileSync(file, `${JSON.stringify(lending, null, 2)}\n`);
  } catch {
    await browser.close();
    return { endpoint: null, close: async () => {} };
  }
  return {
    endpoint: browser.endpoint,
    close: async () => {
      fs.rmSync(file, { force: true });
      await browser.close();
    }
  };
}

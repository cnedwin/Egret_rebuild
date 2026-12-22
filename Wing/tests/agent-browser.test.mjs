// SPDX-License-Identifier: Apache-2.0
// The browser Wing lends the agent that builds a game (server/agent-browser.mjs). No browser can start in Codex's
// unelevated Windows sandbox, so Wing starts one outside it: it answers the DevTools Protocol on 127.0.0.1 only, it is
// written down for the agent, a client connected over the protocol plays a page in it, and it ends with its profile
// when the build lets it go. Without a browser the build goes on without one.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { AGENT_BROWSER_FILE, agentBrowserArgs, lendAgentBrowser, startAgentBrowser } from '../server/agent-browser.mjs';
import { findBrowser } from '../server/playtest.mjs';

const browser = findBrowser();

function tempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-lent-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));
  return dir;
}

/**
 * Whether the protocol answers at `endpoint`, asked again for up to `seconds`. On a Windows runner busy with the
 * replays of the same part, one question timed out now and then though the browser was up; a closed browser refuses
 * at once, so the question after it ends asks once.
 */
async function answering(endpoint, seconds = 10) {
  const until = Date.now() + seconds * 1000;
  for (;;) {
    try {
      if ((await fetch(`${endpoint}/json/version`, { signal: AbortSignal.timeout(2000) })).ok) return true;
    } catch {
      // Not yet, or not at all.
    }
    if (Date.now() >= until) return false;
    await new Promise(resolve => setTimeout(resolve, 250));
  }
}

/** The profiles of lent browsers in the temporary folder now. */
function profiles() {
  return fs.readdirSync(os.tmpdir()).filter(name => name.startsWith('wing-agent-browser-'));
}

test('a lent browser answers on this machine only, on a port it chooses, with a profile of its own', () => {
  const args = agentBrowserArgs('PROFILE', 'win32');
  assert.ok(args.includes('--headless=new'));
  assert.ok(args.includes('--remote-debugging-address=127.0.0.1'));
  assert.ok(args.includes('--remote-debugging-port=0'));
  assert.ok(args.includes('--user-data-dir=PROFILE'));
  // It reaches this machine only, and keeps Chrome's own sandbox where that can start.
  assert.ok(args.includes('--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost'));
  // The creator at the same machine hears nothing of the games it plays.
  assert.ok(args.includes('--mute-audio'));
  assert.equal(args.includes('--no-sandbox'), false);
  assert.ok(agentBrowserArgs('PROFILE', 'linux').includes('--no-sandbox'));
  // A profile thrown away after the build asks nobody for the keychain of the Mac it runs on.
  assert.ok(agentBrowserArgs('PROFILE', 'darwin').includes('--use-mock-keychain'));
});

test('without a browser the build goes on without one, and nothing is written for the agent', async t => {
  const dir = tempDir(t);
  assert.equal(await startAgentBrowser({ browserPath: null }), null);
  const lending = await lendAgentBrowser(dir, { start: async () => null });
  assert.equal(lending.endpoint, null);
  assert.equal(fs.existsSync(path.join(dir, AGENT_BROWSER_FILE)), false);
  await lending.close();
  // A start that throws is a build without a browser too.
  const failed = await lendAgentBrowser(dir, {
    start: async () => {
      throw new Error('no browser');
    }
  });
  assert.equal(failed.endpoint, null);
});

test('an agent plays a page in the lent browser over the protocol, and the browser ends with the build', {
  skip: !browser && 'no Edge or Chrome on this machine'
}, async t => {
  const dir = tempDir(t);
  const before = new Set(profiles());
  const game = 'http://127.0.0.1:1/stage.html?project=studio-test';
  const lending = await lendAgentBrowser(dir, { game });
  t.after(() => lending.close());
  assert.match(lending.endpoint, /^http:\/\/127\.0\.0\.1:\d+$/);
  const written = JSON.parse(fs.readFileSync(path.join(dir, AGENT_BROWSER_FILE), 'utf8'));
  assert.deepEqual(Object.keys(written), ['endpoint', 'game', 'playwright']);
  assert.equal(written.endpoint, lending.endpoint);
  assert.equal(written.game, game);

  // As the task tells the agent: Wing's Playwright, from the folder the file names, connected over the protocol.
  const { chromium } = await import(pathToFileURL(path.join(written.playwright, 'index.mjs')).href);
  const client = await chromium.connectOverCDP(written.endpoint);
  const context = client.contexts()[0] ?? (await client.newContext());
  const page = await context.newPage();
  await page.setContent('<p>lent</p><script>document.title = String(6 * 7)</script>');
  assert.equal(await page.title(), '42');
  // A page out on the network is not reached: the browser runs outside the agent's sandbox.
  await assert.rejects(page.goto('http://example.com/'), /ERR_NAME_NOT_RESOLVED/);
  await page.close();
  // Disconnecting leaves the browser to the build.
  await client.close();
  assert.equal(await answering(lending.endpoint), true, 'the browser still answers after the agent disconnects');

  await lending.close();
  assert.equal(fs.existsSync(path.join(dir, AGENT_BROWSER_FILE)), false);
  assert.equal(await answering(lending.endpoint, 0), false, 'the browser ends with the build');
  assert.deepEqual(
    profiles().filter(name => !before.has(name)),
    [],
    'the lent browser leaves no profile behind'
  );
  // Closing again does nothing more.
  await lending.close();
});

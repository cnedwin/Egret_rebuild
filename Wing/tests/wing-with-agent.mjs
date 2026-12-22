// SPDX-License-Identifier: Apache-2.0
// A Wing server for a test to drive as the workbench does, with a stand-in (fixtures/fake-agent.mjs) for Codex.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, mock } from 'node:test';
import { createWingServer } from '../server/index.mjs';
import { LOCAL_CLI_CATALOG, PROVIDER_CATALOG } from '../server/multimodal-byok.mjs';

const fixtures = path.resolve(import.meta.dirname, 'fixtures');

/**
 * For a test file that runs in its own process and supplies its own agents. Emptying PATH alone leaves Wing able
 * to run an agent installed alongside Node or in the user's profile, or to select a model from the environment.
 */
export function isolateAgentDiscovery() {
  const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-no-agents-'));
  for (const key of ['PATH', 'LOCALAPPDATA', 'APPDATA', 'HOME', 'USERPROFILE']) process.env[key] = empty;
  for (const { envVar } of PROVIDER_CATALOG) if (envVar) delete process.env[envVar];
  delete process.env.VOLCENGINE_API_KEY;
  delete process.env.TENCENTCLOUD_SECRET_KEY;

  // Hide only discovery candidates next to Node. Explicit stand-ins and Node itself must still be executable.
  const nodeDir = path.dirname(process.execPath);
  const tools = [...LOCAL_CLI_CATALOG.flatMap(item => item.bins), 'tripo'];
  const hidden = new Set(
    tools.flatMap(name => ['', '.cmd', '.exe', '.ps1'].map(ext => path.join(nodeDir, name + ext)))
  );
  const exists = fs.existsSync;
  const check = mock.method(fs, 'existsSync', file => !hidden.has(file) && exists(file));
  after(() => {
    check.mock.restore();
    fs.rmSync(empty, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });
  return empty;
}

/**
 * A Wing server whose games a stand-in for Codex writes, in a home of its own under `EGRET_WING_HOME`, which the test
 * file has isolated (`isolateWingHome`). `env` is what the stand-in is told, null for no agent at all, and `settings`
 * go to AI Center. `call` asks the server (`app`), `calls` gives what the agent was asked, and `answer` is the file that
 * holds what it answers with when it works in no folder of its own.
 */
export async function startWing(t, env, settings = {}) {
  const home = fs.mkdtempSync(path.join(process.env.EGRET_WING_HOME, 'with-agent-'));
  const log = path.join(home, 'agent.jsonl');
  const game = path.join(home, 'game.json');
  const code = fs.readFileSync(path.join(fixtures, 'games', 'catch-the-moon', 'game.mjs'), 'utf8');
  fs.writeFileSync(game, JSON.stringify({ gameMjs: code }));
  const script = path.join(fixtures, 'fake-agent.mjs');
  const all = Object.entries({ FAKE_AGENT_MODE: 'game', FAKE_AGENT_LOG: log, FAKE_AGENT_GAME: game, ...env });
  const windows = process.platform === 'win32';
  const bin = path.join(home, windows ? 'codex.cmd' : 'codex');
  if (env) {
    fs.writeFileSync(
      bin,
      windows
        ? `${all.map(([key, value]) => `@set "${key}=${value}"\r\n`).join('')}@"${process.execPath}" "${script}" %*\r\n`
        : `#!/bin/sh\nexport ${all.map(([key, value]) => `${key}='${value}'`).join(' ')}\nexec "${process.execPath}" "${script}" "$@"\n`,
      { mode: 0o755 }
    );
  }
  fs.writeFileSync(
    path.join(home, 'providers.local.json'),
    JSON.stringify({
      preferredBrain: 'local-cli',
      preferredCli: 'codex',
      customCliPaths: { codex: bin },
      studioReviewRounds: 0,
      ...settings
    })
  );
  const previous = process.env.EGRET_WING_HOME;
  process.env.EGRET_WING_HOME = home;
  const gamesRoot = path.join(home, 'games');
  fs.mkdirSync(gamesRoot);
  const app = await createWingServer({ gamesRoot, port: 0 });
  t.after(async () => {
    await app.close();
    if (previous === undefined) delete process.env.EGRET_WING_HOME;
    else process.env.EGRET_WING_HOME = previous;
    fs.rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });
  const call = async (route, body, { method = body === undefined ? 'GET' : 'POST', ...headers } = {}) => {
    const res = await fetch(app.url + route, {
      method,
      headers: { 'Content-Type': 'application/json', ...headers },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    return { status: res.status, ...(await res.json()) };
  };
  const calls = () =>
    fs.existsSync(log)
      ? fs
          .readFileSync(log, 'utf8')
          .trim()
          .split('\n')
          .map(line => JSON.parse(line))
      : [];
  return { app, call, calls, home, gamesRoot, answer: game, url: app.url };
}

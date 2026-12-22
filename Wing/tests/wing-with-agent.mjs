// SPDX-License-Identifier: Apache-2.0
// A Wing server for a test to drive as the workbench does, with a stand-in (fixtures/fake-agent.mjs) for Codex.
import fs from 'node:fs';
import path from 'node:path';
import { createWingServer } from '../server/index.mjs';

const fixtures = path.resolve(import.meta.dirname, 'fixtures');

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

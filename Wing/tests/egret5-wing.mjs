// SPDX-License-Identifier: Apache-2.0
// What the tests of Egret 5 imports work with: a small old project written for them, a registry on this computer, and a
// Wing that imports with a stand-in for Egret Migrate and rewrites with a stand-in for Codex.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createWingServer } from '../server/index.mjs';
import { COMPILER_VERSION, MIGRATE_ENGINE, MIGRATE_PACKAGE, MIGRATE_VERSION } from '../server/migrate-tool.mjs';
import { standInRelease, startEngineSources, tarGz } from './fixtures/engine-releases.mjs';

const COMPILER = "module.exports = 'a stand-in for the TypeScript compiler';\n";
export const sha256 = data => crypto.createHash('sha256').update(data).digest('hex');

/** A folder that goes away with the test. */
export function tempDir(t, name) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), `wing-${name}-`)));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));
  return dir;
}

/** A small project of Egret 5, written for these tests. `files` adds to it, and null leaves one of its files out. */
export function oldGame(folder, { version = '5.2.10', files = {} } = {}) {
  const all = {
    'egretProperties.json': { engineVersion: version, modules: [{ name: 'egret' }, { name: 'eui' }] },
    'index.html': '<!doctype html><title>Paper Boat</title><div class="egret-player"></div>',
    'tsconfig.json': { include: ['src'] },
    'src/Main.ts': 'class Main extends egret.DisplayObjectContainer {}\n',
    'libs/modules/egret/egret.js': `egret.Capabilities.engineVersion = "${version}";\n`,
    'libs/modules/egret/egret.web.js': '',
    'libs/modules/eui/eui.js': '',
    ...files
  };
  for (const [name, data] of Object.entries(all)) {
    if (data === null) continue;
    fs.mkdirSync(path.dirname(path.join(folder, name)), { recursive: true });
    fs.writeFileSync(path.join(folder, name), typeof data === 'string' ? data : JSON.stringify(data));
  }
  return folder;
}

/** An npm registry on this computer with a stand-in for each thing an import downloads. */
export async function registry(t) {
  const script = fs.readFileSync(path.join(import.meta.dirname, 'fixtures/stand-in-migrate.mjs'));
  const pack = (name, version, files) =>
    tarGz([
      ['package.json', JSON.stringify({ name, version, type: name === 'typescript' ? 'commonjs' : 'module' })],
      ...files
    ]);
  const served = await startEngineSources({
    releases: [{ version: MIGRATE_ENGINE, packages: await standInRelease(MIGRATE_ENGINE) }],
    dependencies: {
      [MIGRATE_PACKAGE]: { [MIGRATE_VERSION]: pack(MIGRATE_PACKAGE, MIGRATE_VERSION, [['bin.mjs', script]]) },
      typescript: { [COMPILER_VERSION]: pack('typescript', COMPILER_VERSION, [['lib/typescript.js', COMPILER]]) }
    }
  });
  t.after(() => served.close());
  return served;
}

/** Gives a Wing the stand-in for Codex, told `env`, as the agent its creator chose. */
function lendAgent(home, env) {
  const script = path.join(import.meta.dirname, 'fixtures/fake-agent.mjs'),
    windows = process.platform === 'win32',
    file = path.join(home, windows ? 'codex.cmd' : 'codex'),
    all = Object.entries({ FAKE_AGENT_LOG: path.join(home, 'agent.jsonl'), ...env });
  fs.writeFileSync(
    file,
    windows
      ? `${all.map(([key, value]) => `@set "${key}=${value}"\r\n`).join('')}@"${process.execPath}" "${script}" %*\r\n`
      : `#!/bin/sh\nexport ${all.map(([key, value]) => `${key}='${value}'`).join(' ')}\nexec "${process.execPath}" "${script}" "$@"\n`,
    { mode: 0o755 }
  );
  fs.writeFileSync(
    path.join(home, 'providers.local.json'),
    JSON.stringify({ preferredBrain: 'local-cli', preferredCli: 'codex', customCliPaths: { codex: file } })
  );
}

const linesOf = file =>
  fs.existsSync(file)
    ? fs
        .readFileSync(file, 'utf8')
        .trim()
        .split('\n')
        .map(line => JSON.parse(line))
    : [];

/**
 * A Wing with a home of its own that imports with the stand-in. `browser` is what it takes for a browser. `turn` is a
 * module that does the turns of the creator's agent (`FAKE_AGENT_TURN`), and `agent` what else that agent is told.
 */
export async function startImportingWing(
  t,
  {
    home = tempDir(t, 'egret5-home'),
    served = null,
    browser = process.execPath,
    turn = '',
    agent = {},
    rewriter = {},
    ...tools
  } = {}
) {
  if (turn) lendAgent(home, { FAKE_AGENT_TURN: turn, ...agent });
  const log = path.join(home, 'calls.jsonl'),
    previous = [process.env.EGRET_WING_HOME, process.env.STAND_IN_MIGRATE_LOG];
  Object.assign(process.env, { EGRET_WING_HOME: home, STAND_IN_MIGRATE_LOG: log });
  const app = await createWingServer({
    homeDir: home,
    gamesRoot: path.join(home, 'games'),
    port: 0,
    engineSources: served?.sources ?? null,
    importBrowser: () => browser,
    rewriter,
    migrateTools: { repository: null, env: {}, compilerSha256: sha256(COMPILER), ...tools }
  });
  let closed;
  const close = () => (closed ??= app.close());
  t.after(async () => {
    await close();
    for (const [index, name] of ['EGRET_WING_HOME', 'STAND_IN_MIGRATE_LOG'].entries())
      if (previous[index] === undefined) delete process.env[name];
      else process.env[name] = previous[index];
  });
  const ask = async (pathname, body) => {
    const response = await fetch(app.url + pathname, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) })
    });
    return { status: response.status, body: await response.json() };
  };
  /** What the tool was called with, and what the agent was asked. */
  const calls = () => linesOf(log);
  const asked = () => linesOf(path.join(home, 'agent.jsonl'));
  /** Waits until an import is no longer at work, or for what `until` asks of it. */
  const settled = async (id, until = one => one.state !== 'running') => {
    for (const end = Date.now() + 60_000; ; await new Promise(resolve => setTimeout(resolve, 40))) {
      const one = (await ask('/api/egret5/imports/' + id)).body.import;
      if (until(one)) return one;
      assert.ok(Date.now() < end, `Still ${one.state}: ${one.says}`);
    }
  };
  const begin = async body => {
    const { status, body: answer } = await ask('/api/egret5/imports', body);
    assert.equal(status, 202, JSON.stringify(answer));
    return answer.import;
  };
  return { app, ask, begin, settled, calls, asked, close, home };
}

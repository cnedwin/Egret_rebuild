// SPDX-License-Identifier: Apache-2.0
// The preview bench (server/model-look.mjs) as the studio lends it for a build: a 3D game's agent finds the script and,
// as Claude Code, the one tool; a 2D game's agent finds neither; and the game that is kept holds nothing of the bench.
// A stand-in works as Codex or as Claude Code. It asks the bench for a module that is not there, which Wing answers
// without a browser.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { LOOK_FOLDER, LOOK_SCRIPT } from '../server/model-look.mjs';
import { createWingServer } from '../server/index.mjs';
import { isolateWingHome } from './wing-home.mjs';

const wingHome = isolateWingHome();
const fixtures = fileURLToPath(new URL('./fixtures/', import.meta.url));

/**
 * The stand-in of the other studio tests (`fixtures/fake-agent.mjs`), which first writes down what it was started with,
 * and what the script of the bench told it.
 */
const AGENT = `import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
const args = process.argv.slice(2);
if (args[0] !== '--version' && args[0] !== 'sandbox') {
  const lent = fs.existsSync(${JSON.stringify(LOOK_SCRIPT)});
  const ran = lent ? spawnSync(process.execPath, [${JSON.stringify(LOOK_SCRIPT)}, 'src/none.ts'], { encoding: 'utf8' }) : null;
  fs.appendFileSync(
    process.env.LOOK_AGENT_LOG,
    JSON.stringify({ args, cwd: process.cwd(), lent, status: ran?.status, said: ran?.stdout }) + '\\n'
  );
}
await import(${JSON.stringify(pathToFileURL(path.join(fixtures, 'fake-agent.mjs')).href)});
`;

function agent(t, name, { game: written = 'snow-shrine-3d', ...env } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-look-agent-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));
  const script = path.join(dir, 'agent.mjs');
  const log = path.join(dir, 'log.jsonl');
  const game = path.join(dir, 'game.json');
  fs.writeFileSync(script, AGENT);
  fs.writeFileSync(
    game,
    JSON.stringify({ gameMjs: fs.readFileSync(path.join(fixtures, 'games', written, 'game.mjs'), 'utf8') })
  );
  const all = { FAKE_AGENT_MODE: 'game', FAKE_AGENT_GAME: game, FAKE_AGENT_PLAN: '0', LOOK_AGENT_LOG: log, ...env };
  const windows = process.platform === 'win32';
  const bin = path.join(dir, windows ? `${name}.cmd` : name);
  const text = windows
    ? `${Object.entries(all)
        .map(([key, value]) => `@set "${key}=${value}"\r\n`)
        .join('')}@"${process.execPath}" "${script}" %*\r\n`
    : `#!/bin/sh\nexport ${Object.entries(all)
        .map(([key, value]) => `${key}='${value}'`)
        .join(' ')}\nexec "${process.execPath}" "${script}" "$@"\n`;
  fs.writeFileSync(bin, text, { mode: 0o755 });
  const calls = () =>
    fs.existsSync(log)
      ? fs
          .readFileSync(log, 'utf8')
          .split('\n')
          .filter(Boolean)
          .map(line => JSON.parse(line))
      : [];
  return { bin, calls };
}

/** A workbench of its own whose games are written by one stand-in. */
async function workbench(t, name, { bin }) {
  const home = fs.mkdtempSync(path.join(wingHome, 'look-home-'));
  const before = process.env.EGRET_WING_HOME;
  process.env.EGRET_WING_HOME = home;
  fs.writeFileSync(
    path.join(home, 'providers.local.json'),
    JSON.stringify({
      preferredBrain: 'local-cli',
      preferredCli: name,
      customCliPaths: { [name]: bin },
      studioReviewRounds: 0
    })
  );
  const gamesRoot = path.join(home, 'games');
  fs.mkdirSync(gamesRoot);
  const app = await createWingServer({ gamesRoot, port: 0 });
  t.after(async () => {
    await app.close();
    process.env.EGRET_WING_HOME = before;
    fs.rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  });
  const call = async (route, body) => {
    const answer = await fetch(app.url + route, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    return { status: answer.status, ...(await answer.json()) };
  };
  return { call, gamesRoot };
}

const nothingLeft = dir => {
  for (const name of [LOOK_SCRIPT, LOOK_FOLDER]) assert.equal(fs.existsSync(path.join(dir, name)), false, name);
};

for (const name of ['codex', 'claude'])
  test(`${name} is lent the bench for the build and the edit of a 3D game, and the game keeps nothing of it`, async t => {
    const helper = agent(t, name);
    const wing = await workbench(t, name, helper);
    const made = await wing.call('/api/projects/spark-create', {
      brief: '在海湾里拾贝壳',
      choices: { dimension: '3d' }
    });
    assert.equal(made.status, 200, made.error);
    assert.equal(made.project.mode, '3d');
    const building = helper.calls();
    assert.ok(building.length > 0);
    nothingLeft(path.join(wing.gamesRoot, made.project.id));

    const changed = await wing.call(`/api/projects/${made.project.id}/iterate`, { prompt: '在岸边挂一盏灯笼' });
    assert.equal(changed.status, 200, changed.error);
    const editing = helper.calls().slice(building.length);
    assert.ok(editing.length > 0);
    // An edit is made in a copy of the game, which has a bench of its own.
    assert.notEqual(editing[0].cwd, building[0].cwd);
    nothingLeft(path.join(wing.gamesRoot, made.project.id));

    for (const { args, cwd, lent, status, said } of helper.calls()) {
      assert.equal(lent, true);
      assert.equal(status, 1);
      assert.match(said, /There is no module "src\/none\.ts" in the game's folder/);
      const config = args.indexOf('--mcp-config');
      if (name === 'codex') {
        assert.equal(config, -1);
        continue;
      }
      const { mcpServers } = JSON.parse(args[config + 1]);
      assert.deepEqual(Object.keys(mcpServers), ['wing']);
      assert.equal(
        fs.realpathSync.native(path.dirname(mcpServers.wing.args[1])),
        fs.realpathSync.native(path.dirname(cwd))
      );
      assert.ok(args.includes('--strict-mcp-config'));
      const { permissions } = JSON.parse(args[args.indexOf('--settings') + 1]);
      assert.deepEqual(permissions.allow, ['mcp__wing__look_at_model']);
    }
  });

test('the agent of a 2D game is lent no bench, and starts with the arguments it always had', async t => {
  const helper = agent(t, 'claude', { game: 'catch-the-moon' });
  const wing = await workbench(t, 'claude', helper);
  const made = await wing.call('/api/projects/spark-create', { brief: '在海湾里拾贝壳', choices: { dimension: '2d' } });
  assert.equal(made.status, 200, made.error);
  const calls = helper.calls();
  assert.ok(calls.length > 0);
  for (const { args, lent } of calls) {
    assert.equal(lent, false);
    assert.ok(!args.includes('--mcp-config'));
    assert.equal(JSON.parse(args[args.indexOf('--settings') + 1]).permissions.allow, undefined);
  }
});

test('a build that fails closes the bench too', async t => {
  const helper = agent(t, 'codex', { FAKE_AGENT_STUDIO: 'idle' });
  const wing = await workbench(t, 'codex', helper);
  const refused = await wing.call('/api/projects/spark-create', {
    brief: '在海湾里拾贝壳',
    choices: { dimension: '3d' }
  });
  assert.equal(refused.status, 502);
  assert.ok(helper.calls().every(({ lent }) => lent));
  // Its folder goes with it: a program still in it, or a watcher, would keep it on Windows.
  assert.deepEqual(fs.readdirSync(wing.gamesRoot), []);
});

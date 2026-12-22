// SPDX-License-Identifier: Apache-2.0
// The preview bench (server/model-look.mjs) as the studio lends it for a build: a 3D game's agent finds the script and,
// as Claude Code, the one tool; a 2D game's agent finds neither; and the game that is kept holds nothing of the bench.
// A stand-in works as Codex or as Claude Code. It asks the bench for a module that is not there, which Wing answers
// without a browser. In a browser, a model an agent exports there is followed from its module to the finished game.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { unzipSync } from 'fflate';
import { modelBudgets } from '../server/agent-orchestrator.mjs';
import { decodePngToRgba } from '../server/atlas-baker.mjs';
import { inspectModels } from '../server/model-check.mjs';
import { LOOK_FOLDER, LOOK_SCRIPT } from '../server/model-look.mjs';
import { createWingServer } from '../server/index.mjs';
import { isolateWingHome } from './wing-home.mjs';

const wingHome = isolateWingHome();
const fixtures = fileURLToPath(new URL('./fixtures/', import.meta.url));

/**
 * The stand-in of the other studio tests (`fixtures/fake-agent.mjs`), which first writes down what it was started with,
 * what the script of the bench told it, and what its task says of looking at a model.
 */
const AGENT = `import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
const args = process.argv.slice(2);
if (args[0] !== '--version' && args[0] !== 'sandbox') {
  const lent = fs.existsSync(${JSON.stringify(LOOK_SCRIPT)});
  const ran = lent ? spawnSync(process.execPath, [${JSON.stringify(LOOK_SCRIPT)}, 'src/none.ts'], { encoding: 'utf8' }) : null;
  const task = ['AGENTS.md', '.wing/studio/art.md'].filter(fs.existsSync).map(file => fs.readFileSync(file, 'utf8'));
  const told = task.join('\\n').match(/look\\.mjs|look_at_model/g) ?? [];
  fs.appendFileSync(
    process.env.LOOK_AGENT_LOG,
    JSON.stringify({ args, cwd: process.cwd(), lent, status: ran?.status, said: ran?.stdout, told }) + '\\n'
  );
}
await import(${JSON.stringify(pathToFileURL(path.join(fixtures, 'fake-agent.mjs')).href)});
`;

function agent(t, name, { game: written = 'snow-shrine-3d', fixture, ...env } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-look-agent-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));
  const script = fixture ? path.join(fixtures, fixture) : path.join(dir, 'agent.mjs');
  const log = path.join(dir, 'log.jsonl');
  const game = path.join(dir, 'game.json');
  if (!fixture) fs.writeFileSync(script, AGENT);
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
  return { call, gamesRoot, url: app.url };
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

    for (const { args, cwd, lent, status, said, told } of helper.calls()) {
      assert.equal(lent, true);
      assert.deepEqual([...new Set(told)], [name === 'codex' ? 'look.mjs' : 'look_at_model']);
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
  for (const { args, lent, told } of calls) {
    assert.equal(lent, false);
    assert.deepEqual(told, []);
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

test('a model an agent exports for its slot is on the stage, in the check, through an edit and in the finished game', {
  skip: !process.env.WING_TEST_BROWSER_EXE && 'Set WING_TEST_BROWSER_EXE to look at the game in Chromium'
}, async t => {
  const helper = agent(t, 'codex', { fixture: 'exporting-agent.mjs', FAKE_AGENT_STUDIO: 'idle' });
  const wing = await workbench(t, 'codex', helper);
  const made = await wing.call('/api/projects/spark-create', { brief: '一条小船', choices: { dimension: '3d' } });
  assert.equal(made.status, 200, made.error);
  const [exported] = helper.calls();
  assert.equal(exported.status, 0, exported.said);
  const { id } = made.project;
  const dir = path.join(wing.gamesRoot, id);
  const slotNow = () => JSON.parse(fs.readFileSync(path.join(dir, 'slots.json'), 'utf8')).slots[0];
  const file = fs.readFileSync(path.join(dir, 'assets', 'boat.glb'));
  const url = `/games-live/${id}/assets/boat.glb`;
  assert.equal(slotNow().url, url);
  const served = await fetch(wing.url + url);
  assert.equal(served.headers.get('content-type'), 'model/gltf-binary');
  assert.ok(file.equals(Buffer.from(await served.arrayBuffer())));

  const { chromium } = await import('playwright-core');
  const browser = await chromium.launch({ executablePath: process.env.WING_TEST_BROWSER_EXE, headless: true });
  t.after(() => browser.close());
  /** Sees the boat in its orange in the game at `address`, and that the model check counts the file for its slot. */
  const shown = async address => {
    const page = await browser.newPage({ viewport: { width: 320, height: 320 } });
    await page.goto(address);
    const loaded = () => window.__wingController?.getSlotModels?.().length === 1;
    await page.waitForFunction(loaded, undefined, { timeout: 30_000 });
    // The first frames after the model has loaded may not show it yet.
    let orange = 0;
    for (let tries = 0; orange < 0.05 && tries < 40; tries++) {
      const { rgba } = decodePngToRgba(await page.screenshot());
      let pixels = 0;
      for (let at = 0; at < rgba.length; at += 4) if (rgba[at] > 90 && rgba[at] > rgba[at + 2] * 2) pixels++;
      orange = (pixels * 4) / rgba.length;
    }
    assert.ok(orange >= 0.05, `${address}: ${orange}`);
    const looks = path.join(dir, '..', 'looks');
    const { models } = await inspectModels(page, { outDir: looks, budgets: modelBudgets(dir) });
    await page.close();
    const [{ slotId, file: isFile, triangles, budget, problems }] = models;
    assert.deepEqual([models.length, slotId, isFile, triangles, budget, problems], [1, 'boat', true, 44, 8000, []]);
  };
  const stage = `${wing.url}/stage.html?project=${id}`;
  await shown(stage);

  const before = slotNow();
  const changed = await wing.call(`/api/projects/${id}/iterate`, { prompt: '让潮水涨起来' });
  assert.equal(changed.status, 200, changed.error);
  assert.match(fs.readFileSync(path.join(dir, 'src', 'main.ts'), 'utf8'), /the tide/);
  assert.deepEqual(slotNow(), before);
  assert.ok(file.equals(fs.readFileSync(path.join(dir, 'assets', 'boat.glb'))));
  await shown(stage);

  // The finished game carries the file and nothing of the module it was made from, which the project keeps.
  const download = async name => {
    const answer = await fetch(`${wing.url}/api/projects/${id}/export/${name}`);
    assert.equal(answer.status, 200, name);
    return Buffer.from(await answer.arrayBuffer());
  };
  const html = await download('playable.html');
  assert.ok(html.includes(file.toString('base64')));
  assert.ok(!html.includes('hull-of-the-module'));
  const page = path.join(dir, '..', 'boat.html');
  fs.writeFileSync(page, html);
  await shown(pathToFileURL(page).href);
  const source = unzipSync(await download('source.zip'));
  const names = Object.keys(source);
  const entry = name => source[names.find(at => at === name || at.endsWith('/' + name))];
  assert.ok(file.equals(Buffer.from(entry('assets/boat.glb'))));
  assert.match(Buffer.from(entry('src/models/boat.ts')).toString(), /hull-of-the-module/);
});

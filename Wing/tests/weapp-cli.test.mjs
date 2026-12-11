// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createWingServer, ROOT_DIR } from '../server/index.mjs';

test('CLI checks the saved Wing game by default and refreshes a directory only on request', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-wechat-cli-'));
  const home = path.join(root, 'home');
  const gamesRoot = path.join(root, 'games');
  const id = 'catch-the-moon';
  fs.cpSync(path.join(ROOT_DIR, 'tests/fixtures/games', id), path.join(gamesRoot, id), { recursive: true });
  const oldHome = process.env.EGRET_WING_HOME;
  process.env.EGRET_WING_HOME = home;
  let server;
  t.after(async () => {
    await server?.close();
    if (oldHome === undefined) delete process.env.EGRET_WING_HOME;
    else process.env.EGRET_WING_HOME = oldHome;
    fs.rmSync(root, { recursive: true, force: true });
  });
  server = await createWingServer({ gamesRoot, homeDir: home, port: 0, getLanHosts: () => [] });
  const run = async (...args) => {
    const child = await promisify(execFile)(process.execPath, [
      path.join(ROOT_DIR, 'bin/wing-wechat.mjs'),
      ...args,
      '--port=' + new URL(server.url).port
    ]);
    return JSON.parse(child.stdout);
  };
  const list = await run('--list');
  assert(list.projects.some(p => p.id === id));
  const first = await run(id);
  assert.equal(first.report.ok, true);
  assert.ok(first.report.drawCalls > 0);
  assert.equal(fs.existsSync(path.join(home, 'projects', id + '-wechat-build')), false);
  const build = await run(id, '--build');
  assert.equal(build.launched, false);
  assert.equal(build.buildDir, path.join(fs.realpathSync.native(home), 'projects', id + '-wechat-build'));
  assert.equal(build.inspection.tourist, true);
  assert.ok(fs.existsSync(path.join(build.buildDir, 'game.js')));
  await assert.rejects(run(id, '--open', '--build'), { code: 2 });
  await assert.rejects(run('../bad'), { code: 2 });
  await assert.rejects(run('absent'), { code: 1 });
});

// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

const command = path.resolve(import.meta.dirname, '..', 'Start-Egret-Wing.command');
const bash = { skip: process.platform === 'win32' && 'The macOS launcher uses /bin/bash.' };

function fixture(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'Wing launcher '));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const root = path.join(home, 'Game tools');
  const script = path.join(root, path.basename(command));
  const node = path.join(home, '.nvm', 'versions/node/v26.7.0/bin/node');
  fs.mkdirSync(path.dirname(node), { recursive: true });
  fs.symlinkSync(process.execPath, node);
  fs.mkdirSync(path.join(root, 'bin'), { recursive: true });
  fs.mkdirSync(path.join(root, 'dist'));
  fs.writeFileSync(path.join(root, 'dist/index.html'), 'fixture');
  fs.copyFileSync(command, script);
  const pkg = path.join(root, 'package.json');
  fs.writeFileSync(pkg, JSON.stringify({ dependencies: {} }));
  const entry = path.join(root, 'bin/egret-wing.mjs');
  const record = path.join(root, 'report.ndjson');
  fs.writeFileSync(
    entry,
    `import fs from 'node:fs';
import path from 'node:path';
const { EGRET_WING_DESKTOP_SHELL: desktop, EGRET_WING_WATCHDOG_RESTARTS: count, MODE } = process.env;
const args = process.argv.slice(2);
fs.appendFileSync(path.resolve(import.meta.dirname,'../report.ndjson'), JSON.stringify({ desktop, count, args }) + '\\n');
if (MODE === 'mobile') process.exit(0);
if (MODE === 'fail') process.exit(17);
console.log('Wing http://127.0.0.1:4812');
if (MODE === 'restart' && count === '1') process.exit(23);
`
  );
  return {
    pkg,
    run(mode, args = [], env = {}) {
      const result = spawnSync('/bin/bash', [script, ...args], {
        cwd: home,
        env: { HOME: home, PATH: '/usr/bin:/bin', MODE: mode, ...env },
        encoding: 'utf8',
        timeout: 12000,
        killSignal: 'SIGKILL'
      });
      assert.ifError(result.error);
      const rows = fs.existsSync(record)
        ? fs
            .readFileSync(record, 'utf8')
            .trim()
            .split('\n')
            .map(line => JSON.parse(line))
        : [];
      return { ...result, rows };
    }
  };
}

test('Finder launch finds the fixed Node and reuses the bound port without opening a second window', bash, t => {
  const { status, rows, stderr } = fixture(t).run('restart', ['--port=0']);
  assert.equal(status, 23, stderr);
  assert.deepEqual(rows, [
    { desktop: '1', count: '0', args: ['--port=0'] },
    { desktop: '1', count: '1', args: ['--no-open', '--port=4812'] }
  ]);
});

test('the macOS wrapper leaves one-shot mobile commands outside the desktop restart loop', bash, t => {
  const args = ['mobile', 'build', '我的项目', '--json'];
  const { status, rows, stderr } = fixture(t).run('mobile', args, { EGRET_WING_NODE: process.execPath });
  assert.equal(status, 0, stderr);
  assert.deepEqual(rows, [{ args }]);
});

test('startup failures stop with guidance and fast successful exits are bounded', bash, t => {
  const error = fixture(t).run('fail', ['--no-open']);
  assert.equal(error.status, 17);
  assert.equal(error.rows.length, 1);
  const loop = fixture(t).run('loop', ['--no-open']);
  assert.notEqual(loop.status, 0);
  assert.equal(loop.rows.length, 3);
  assert.match(loop.stderr, /重启/);
  const bad = fixture(t);
  const noNode = bad.run('fail', [], { EGRET_WING_NODE: 'relative/node' });
  assert.match(noNode.stderr, /26\.7\.0/);
  assert.deepEqual(noNode.rows, []);
  fs.writeFileSync(bad.pkg, JSON.stringify({ dependencies: { 'missing-wing-module': '1.0.0' } }));
  const noDeps = bad.run('fail');
  assert.match(noDeps.stderr, /npm ci --ignore-scripts/);
  assert.deepEqual(noDeps.rows, []);
});

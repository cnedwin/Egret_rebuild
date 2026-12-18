// SPDX-License-Identifier: Apache-2.0
// The commit records of a project live in Wing's home with its other records: under `EGRET_WING_HOME` when it is set,
// else under `~/.egret-wing`. A Wing given a home of its own, as every test is, writes nothing under the user's.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';

const commitUrl = pathToFileURL(path.resolve(import.meta.dirname, '..', 'server', 'project', 'commit.mjs')).href;

// A read in this thread and a commit in the module's worker, each of which opens the project's records.
const CHILD = `
import fs from 'node:fs';
import path from 'node:path';
const [url, dir] = process.argv.slice(1);
const { commitProject, projectSequence } = await import(url);
fs.writeFileSync(path.join(dir, 'a'), 'old');
projectSequence(dir);
await commitProject(dir, { changes: { a: { before: 'old', after: 'new' } } });
process.stdout.write(String(projectSequence(dir)));
`;

function run(t, wingHome) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-commit-home-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 3 }));
  const user = path.join(root, 'user');
  const project = path.join(root, 'project');
  fs.mkdirSync(user);
  fs.mkdirSync(project);
  const env = { ...process.env, HOME: user, USERPROFILE: user };
  delete env.EGRET_WING_HOME;
  if (wingHome) env.EGRET_WING_HOME = path.join(root, wingHome);
  const child = spawnSync(process.execPath, ['--input-type=module', '-e', CHILD, commitUrl, project], {
    env,
    encoding: 'utf8'
  });
  assert.equal(child.status, 0, child.stderr);
  assert.equal(child.stdout, '1');
  const records = dir => (fs.existsSync(dir) ? fs.readdirSync(dir).filter(name => name.endsWith('.sqlite')) : []);
  return {
    user: records(path.join(user, '.egret-wing', 'commits-v1')),
    wing: records(path.join(root, wingHome ?? '-', 'commits-v1'))
  };
}

test('a Wing with a home of its own keeps its commit records there, and none under the user', t => {
  const { user, wing } = run(t, 'wing-home');
  assert.equal(wing.length, 1);
  assert.deepEqual(user, []);
});

test('without EGRET_WING_HOME the commit records stay in ~/.egret-wing', t => {
  const { user } = run(t, undefined);
  assert.equal(user.length, 1);
});

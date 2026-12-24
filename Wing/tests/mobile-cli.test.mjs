// SPDX-License-Identifier: Apache-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { buildEnvironment } from '../server/mobile-build.mjs';

test('only the selected platform sees its signing material', () => {
  const env = {
    PATH: 'tools',
    EGRET_ANDROID_STORE_PASSWORD: 'test-only',
    APPLE_TEAM_ID: 'test',
    WING_HARMONY_SIGN_DIR: 'test'
  };
  for (const [format, extra] of [
    [undefined, []],
    ['apk', []],
    ['simulator', []],
    ['hap', []],
    ['release-apk', ['EGRET_ANDROID_STORE_PASSWORD']],
    ['aab', ['EGRET_ANDROID_STORE_PASSWORD']],
    ['ipa', ['APPLE_TEAM_ID']],
    ['signed-hap', ['WING_HARMONY_SIGN_DIR']]
  ]) {
    assert.deepEqual(Object.keys(buildEnvironment(env, format)), ['PATH', ...extra]);
  }
});

test('one-shot IDE commands leave desktop update trials untouched and execute the installed CLI', t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'wing ota '));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const activeSlotDir = path.join(home, 'staged');
  const entry = path.resolve(import.meta.dirname, '../bin/egret-wing.mjs');
  const state = path.join(home, 'ota-state.json');
  fs.mkdirSync(path.join(activeSlotDir, 'server'), { recursive: true });
  fs.writeFileSync(path.join(activeSlotDir, 'server', 'index.mjs'), '');
  const env = { ...process.env, EGRET_WING_HOME: home, EGRET_WING_FORCE_BASE: '0' };
  for (const trialAttempts of [0, 2]) {
    const before = JSON.stringify({ status: 'trial', activeSlotDir, activeVersion: '99.0.0', trialAttempts });
    fs.writeFileSync(state, before);
    const help = spawnSync(process.execPath, [entry, 'mobile', '--help'], { env, encoding: 'utf8' });
    assert.equal(fs.readFileSync(state, 'utf8'), before);
    assert.equal(help.status, 0, help.stderr);
    assert.match(JSON.parse(help.stdout).usage, /egret-wing mobile/);
  }
});

test('the command prints its use, refuses an unknown one, and opens no workbench for either', t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'wing help '));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const run = (...args) =>
    spawnSync(process.execPath, [path.resolve(import.meta.dirname, '../bin/egret-wing.mjs'), ...args], {
      env: { ...process.env, EGRET_WING_HOME: home },
      encoding: 'utf8',
      timeout: 30000
    });
  for (const word of ['help', '--help', '-h']) {
    const { status, stdout, stderr } = run(word);
    assert.deepEqual([status, stderr], [0, ''], word);
    for (const command of ['egret-wing git', 'egret-wing mobile', 'egret-wing apple'])
      assert.ok(stdout.includes(command));
  }
  const { status, stdout, stderr } = run('exprot');
  assert.deepEqual([status, stdout], [1, '']);
  assert.match(stderr, /没有“exprot”这个命令/);
  assert.deepEqual(fs.readdirSync(home), []);
});

test('IDE export and reimport preserve native edits, detect stale pages and reject invalid CLI flags', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wing ide '));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const dir = path.resolve(import.meta.dirname, '..');
  const game = path.join(root, '游戏');
  fs.cpSync(path.join(dir, 'tests/fixtures/games/catch-the-moon'), game, { recursive: true });
  const out = path.join(root, 'IDE project');
  const invoke = (status, ...args) => {
    const result = spawnSync(process.execPath, [path.join(dir, 'bin/egret-wing.mjs'), 'mobile', ...args], {
      cwd: root,
      encoding: 'utf8',
      env: {
        ...process.env,
        EGRET_WING_FORCE_BASE: '1',
        EGRET_WING_HOME: root,
        EGRET_ANDROID_KEY_PASSWORD: 'test-secret'
      }
    });
    assert.equal(result.status, status, result.stderr);
    assert.ok(!(result.stdout + result.stderr).includes('test-secret'));
    return JSON.parse(status === 1 ? result.stderr : result.stdout);
  };
  const args = ['ios', game, '--runtime', 'h5', '--out', out];
  const first = invoke(0, 'export', ...args);
  assert.match(first.engine, /^\d+\.\d+\.\d+/);
  assert.equal(first.target, 'ios');
  assert.match(invoke(1, 'export', ...args).error, /EEXIST|存在/);
  assert.equal(invoke(0, 'sync', ...args).changed, false);
  const source = path.join(out, 'Game.swift');
  fs.appendFileSync(source, '\n// IDE edit\n');
  const original = fs.readFileSync(source);
  fs.writeFileSync(path.join(game, 'layout.json'), JSON.stringify({ props: [], overrides: { sky: { x: 3 } } }));
  const refresh = invoke(0, 'sync', ...args);
  assert.equal(refresh.changed, true);
  assert.notEqual(refresh.sha256, first.sha256);
  assert.deepEqual(original, fs.readFileSync(source));
  const page = path.join(out, first.page);
  fs.writeFileSync(page, 'retained');
  assert.match(invoke(1, 'sync', ...args).error, /手工修改/);
  assert.equal(fs.readFileSync(page, 'utf8'), 'retained');
  assert.match(invoke(1, 'doctor', 'android', '--format', 'ipa').error, /格式/);
  assert.match(invoke(1, 'build', ...args, '--format', 'ipa', '--password', 'not-accepted').error, /egret-wing/);
  if (process.platform !== 'win32') {
    const before = path.join(root, 'external');
    fs.renameSync(page, before);
    fs.symlinkSync(before, page);
    assert.match(invoke(1, 'sync', ...args).error, /符号链接/);
    assert.equal(fs.readFileSync(before, 'utf8'), 'retained');
  }
});

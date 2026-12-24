// SPDX-License-Identifier: Apache-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { mobileCli } from '../server/mobile-cli.mjs';
import { mobileDoctor, buildEnvironment } from '../server/mobile-build.mjs';
import { isolateWingHome } from './wing-home.mjs';

// The commit records and engine versions these tests write go to a Wing home of their own, removed at the end.
isolateWingHome();

function area(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-release-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
}

test('native is the default even with no installed kit and never falls back to H5', async t => {
  const root = area(t);
  const env = { PATH: '', HOME: root, EGRET_RSDK_ROOT: path.join(root, 'absent') };
  const status = mobileDoctor('android', 'aab', env);
  assert.equal(status.runtime, 'native');
  assert.equal(status.ready, false);
  assert.ok(status.missing.some(m => m.includes('RSDK')));
  const game = path.resolve(import.meta.dirname, '../games/five-lanterns');
  const out = path.join(root, 'native');
  await assert.rejects(mobileCli(['export', 'ios', game, '--out', out], env), /RSDK/);
  assert.ok(!fs.existsSync(out));
  await assert.rejects(mobileCli(['doctor', 'ios', '--format', 'ipa', '--runtime', 'auto'], env), /runtime/);
  assert.throws(() => mobileDoctor('ios', 'archive', env, 'h5'), /格式/);
  assert.deepEqual(buildEnvironment({ APPLE_TEAM_ID: 'test', EGRET_ANDROID_STORE_PASSWORD: 'unrelated' }, 'archive'), {
    APPLE_TEAM_ID: 'test'
  });
  const result = await mobileCli(['export', 'ios', game, '--runtime', 'h5', '--out', out], env);
  assert.equal(result.runtime, 'h5');
  assert.ok(fs.existsSync(path.join(out, 'index.html')));
  assert.match(fs.readFileSync(path.join(out, 'Game.swift'), 'utf8'), /WKWebView/);
});

test('export and sync transfer only the selected native game and refuse manual edits and wrong runtimes', async t => {
  const dir = area(t);
  const game = path.join(dir, 'game');
  const out = path.join(dir, 'native output');
  fs.cpSync(path.resolve(import.meta.dirname, '../games/tidelight'), game, { recursive: true });
  const env = { ...process.env, EGRET_RSDK_ROOT: path.resolve(import.meta.dirname, '../..') };
  const invoke = (cmd, runtime = 'native') => mobileCli([cmd, 'ios', game, '--out', out, '--runtime', runtime], env);
  const first = await invoke('export');
  assert.equal(first.runtime, 'native');
  assert.ok(!fs.existsSync(path.join(out, 'index.html')));
  assert.ok(!fs.existsSync(path.join(out, 'network.json')));
  assert.equal((await invoke('sync')).changed, false);
  const { releaseProject } = await import('../server/rsdk-project.mjs');
  const exported = () => releaseProject({ projectDir: out, portable: true }, 'ios', 'native', env);
  const meta = path.join(out, 'wing-mobile.json');
  const original = JSON.parse(fs.readFileSync(meta));
  assert.equal((await exported()).receipt.sha256, first.sha256);
  for (const override of [
    { version: '1.1.0' },
    { appId: 'com.example.alt' },
    { versionCode: 2 },
    { engine: '7.2.3' }
  ]) {
    fs.writeFileSync(meta, JSON.stringify({ ...original, ...override }));
    await assert.rejects(exported(), /已改变|不匹配/);
  }
  fs.writeFileSync(meta, JSON.stringify(original));
  const file = path.join(game, 'tuning.json');
  const data = JSON.parse(fs.readFileSync(file));
  data.parameters[0].value = 12;
  fs.writeFileSync(file, JSON.stringify(data));
  const ide = path.join(out, 'settings.txt');
  fs.writeFileSync(ide, 'IDE-owned');
  const next = await invoke('sync');
  assert.equal(next.changed, true);
  assert.notEqual(next.sha256, first.sha256);
  assert.equal(fs.readFileSync(ide, 'utf8'), 'IDE-owned');
  const boot = path.join(out, 'game/wing-boot.json');
  assert.equal(JSON.parse(fs.readFileSync(boot)).tuning.glowWidth, 12);
  await assert.rejects(invoke('sync', 'h5'));
  fs.appendFileSync(boot, ' ');
  await assert.rejects(invoke('sync'), /手工修改/);
  assert.ok(fs.readFileSync(boot, 'utf8').endsWith(' '));
});

test('a native project carries the servers of its game, which are part of what is confirmed', async t => {
  const dir = area(t);
  const game = path.join(dir, 'game');
  const out = path.join(dir, 'native output');
  fs.cpSync(path.resolve(import.meta.dirname, '../games/tidelight'), game, { recursive: true });
  const env = { ...process.env, EGRET_RSDK_ROOT: path.resolve(import.meta.dirname, '../..') };
  const release = JSON.parse(fs.readFileSync(path.join(game, 'release.json')));
  const servers = value =>
    fs.writeFileSync(path.join(game, 'release.json'), JSON.stringify({ ...release, servers: value }));
  servers(['wss://game.example.com/room', 'https://api.example.com']);
  const invoke = cmd => mobileCli([cmd, 'android', game, '--out', out], env);
  await invoke('export');
  const read = name => JSON.parse(fs.readFileSync(path.join(out, name)));
  const listed = ['https://api.example.com', 'wss://game.example.com'];
  assert.deepEqual(read('network.json'), { schemaVersion: 2, origins: listed, webSocketRedirects: 'reject' });
  assert.deepEqual(read('wing-mobile.json').servers, listed);
  assert.equal((await invoke('sync')).changed, false);
  const { releaseProject } = await import('../server/rsdk-project.mjs');
  const portable = () => releaseProject({ projectDir: out, portable: true }, 'android', 'native', env);
  assert.deepEqual((await portable()).receipt.servers, listed);
  servers(['https://other.example.com']);
  await assert.rejects(invoke('sync'), /应用配置已改变/);
  // What the package may reach cannot be changed after it was exported.
  fs.writeFileSync(
    path.join(out, 'network.json'),
    JSON.stringify({ schemaVersion: 2, origins: ['https://other.example.com'], webSocketRedirects: 'reject' })
  );
  await assert.rejects(portable(), /已改变/);
  servers(['http://api.example.com']);
  await assert.rejects(mobileCli(['export', 'android', game, '--out', out + '-2'], env), /https:\/\/ 或 wss/);
});

test('approved numeric overrides are scoped, bounded and activated only on the next open', async t => {
  const dir = area(t);
  const config = path.join(dir, 'mobile-tuning.json');
  const url = 'https://studio.example.org/mobile.json';
  fs.writeFileSync(
    path.join(dir, 'tuning.json'),
    JSON.stringify({ parameters: [{ key: 'speed', value: 1, min: 0.5, max: 2, step: 0.1 }] })
  );
  const { tuningSpec } = await import('../server/rsdk-tuning.mjs');
  const identity = { appId: 'com.example.check', version: '1.0.0', versionCode: 7 };
  assert.equal(tuningSpec(dir, identity), undefined);
  for (const input of [
    { url: 'http://studio.example.org/a.json', keys: ['speed'] },
    { url: url + '?x=1', keys: ['speed'] },
    { url, keys: ['newGame'] },
    { url, keys: ['constructor'] },
    { url, keys: ['speed', 'speed'] },
    { url, keys: ['speed'], script: 'invalid' }
  ]) {
    fs.writeFileSync(config, JSON.stringify(input));
    assert.throws(() => tuningSpec(dir, identity));
  }
  fs.writeFileSync(config, JSON.stringify({ url, keys: ['speed'] }));
  const spec = tuningSpec(dir, identity);
  const { build } = await import('esbuild');
  const output = path.join(dir, 'tuning.mjs');
  await build({
    entryPoints: [path.resolve(import.meta.dirname, '../server/rsdk-tuning-runtime.mjs')],
    bundle: true,
    format: 'esm',
    alias: {
      '@egret/native-player-network': path.resolve(import.meta.dirname, '../../runtime-sdk/project/network.mjs')
    },
    outfile: output
  });
  const { pathToFileURL } = await import('node:url');
  const { startTuning } = await import(pathToFileURL(output));
  const state = new Map();
  const signal = new AbortController();
  const host = {
    storage: { getItem: key => state.get(key), setItem: (key, value) => state.set(key, value) },
    signal: signal.signal,
    network: {
      request: async endpoint => {
        assert.equal(endpoint, url);
        return { status: 200, bytes: Buffer.from(JSON.stringify(response)) };
      }
    }
  };
  const base = { ...identity, revision: 1, values: { speed: 1.3 } };
  let response = base;
  const tuning = { speed: 1 };
  assert.equal(await startTuning(host, spec, tuning), true);
  assert.equal(tuning.speed, 1);
  assert.equal(await startTuning(host, spec, tuning), false);
  assert.equal(tuning.speed, 1.3);
  for (const invalid of [
    { revision: 0 },
    { versionCode: 6 },
    { version: '1.0.1' },
    { appId: 'com.example.other' },
    { script: 'foo' },
    { values: { speed: 1.51 } },
    { values: { speed: 3 } },
    { values: { speed: 'text' } },
    { values: { speed: 1.4, extra: 0 } },
    { values: JSON.parse('{"__proto__":1}') }
  ]) {
    response = { ...base, revision: 2, ...invalid };
    assert.equal(await startTuning(host, spec, tuning), false);
    assert.equal(tuning.speed, 1.3);
  }
  response = { ...base, revision: 2, values: {} };
  assert.equal(await startTuning(host, spec, tuning), true);
  signal.abort();
  const fresh = { speed: 1 };
  assert.equal(await startTuning(host, spec, fresh), false);
  assert.equal(fresh.speed, 1);
});

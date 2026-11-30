// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { readNetworkOrigins, readNetworkProfile } from './network-profile.mjs';

test('exporters share canonical TLS-only origin validation', async t => {
  const directory = await mkdtemp(path.join(os.tmpdir(),'egret-origins-'));
  t.after(() => rm(directory,{ recursive:true, force:true }));
  const file = path.join(directory,'network.json');
  const profile = async origins => {
    await writeFile(file,JSON.stringify({ schemaVersion:1, origins }));
    return readNetworkOrigins(file);
  };
  assert.deepEqual(await profile(['https://unit.example','wss://unit.example:444']),['https://unit.example','wss://unit.example:444']);
  for(const candidate of ['https://unit.example/path','https://unit.example/','https://unit.example:443',
    'https://name@unit.example','https://unit.example#x','http://unit.example','ws://unit.example','https://unit.example:0']) {
    await assert.rejects(profile([candidate]), TypeError);
  }
});

test('the strict WSS profile is explicit and versioned without reinterpreting legacy projects', async t => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'egret-strict-origins-'));
  t.after(() => rm(directory, {recursive:true, force:true}));
  const file = path.join(directory, 'network.json');
  const origins = ['https://unit.example','wss://unit.example'];
  await writeFile(file, JSON.stringify({schemaVersion:1, origins}));
  assert.deepEqual(await readNetworkProfile(file), {origins, webSocketRedirects:'platform-default'});
  await writeFile(file, JSON.stringify({schemaVersion:2, origins, webSocketRedirects:'reject'}));
  assert.deepEqual(await readNetworkProfile(file), {origins, webSocketRedirects:'reject'});
  for (const config of [
    {schemaVersion:2,origins},
    {schemaVersion:2,origins,webSocketRedirects:'follow'},
    {schemaVersion:1,origins,webSocketRedirects:'reject'}
  ]) {
    await writeFile(file, JSON.stringify(config));
    await assert.rejects(readNetworkProfile(file), TypeError);
  }
});

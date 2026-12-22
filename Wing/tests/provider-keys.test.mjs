// SPDX-License-Identifier: Apache-2.0
// The provider key file holds only the keys a creator saved. A key Wing reads from the environment is used, and never
// written into the file.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { MultimodalByokHub } from '../server/multimodal-byok.mjs';

const ENV_KEY = 'sk-test-from-environment-0001';

function tempDir(t, name) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `wing-keys-${name}-`));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function withEnv(t, values) {
  const previous = Object.fromEntries(Object.keys(values).map(key => [key, process.env[key]]));
  Object.assign(process.env, values);
  t.after(() => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
}

test('a key from the environment is used and never written into the key file', t => {
  const home = tempDir(t, 'env');
  const file = path.join(home, 'providers.local.json');
  withEnv(t, { DEEPSEEK_API_KEY: ENV_KEY });
  const hub = new MultimodalByokHub(home);
  assert.equal(hub.loadRawConfig().deepseek.apiKey, ENV_KEY);
  assert.equal(hub.getPublicStatus().providers.deepseek.configured, true);
  assert.equal(hub.getPublicStatus().providers.deepseek.keySource, 'env');

  // Saving anything else, the provider's other settings included, leaves the environment's key out of the file.
  hub.saveConfig({ preferredCli: 'codex' });
  hub.saveConfig({ providers: { deepseek: { baseUrl: 'https://api.example.test/v1' } } });
  assert.doesNotMatch(fs.readFileSync(file, 'utf8'), /sk-test-/);
  assert.equal(hub.loadRawConfig().deepseek.apiKey, ENV_KEY);
  assert.equal(hub.loadRawConfig().deepseek.baseUrl, 'https://api.example.test/v1');

  // A key the creator types is saved and used; cleared, the environment's is used again.
  hub.saveConfig({ providers: { deepseek: { apiKey: 'sk-test-typed-0004' } } });
  assert.match(fs.readFileSync(file, 'utf8'), /sk-test-typed-0004/);
  assert.equal(hub.loadRawConfig().deepseek.apiKey, 'sk-test-typed-0004');
  assert.equal(hub.getPublicStatus().providers.deepseek.keySource, 'saved');
  hub.saveConfig({ providers: { deepseek: { clearKey: true } } });
  assert.doesNotMatch(fs.readFileSync(file, 'utf8'), /sk-test-/);
  assert.equal(hub.loadRawConfig().deepseek.apiKey, ENV_KEY);
});

test('a 3D key from the environment makes no models unasked until the creator turns that on, and saves keep it', t => {
  const home = tempDir(t, 'filling');
  withEnv(t, { TRIPO_API_KEY: 'tsk_test_environment' });
  const hub = new MultimodalByokHub(home);
  assert.equal(hub.pick3dProvider(), 'tripo');
  assert.equal(hub.modelFillingProvider(), null);
  // Only a boolean is taken; anything else, and a save of other settings, leaves the choice as it was.
  for (const autoFill3dModels of ['true', 1, {}, null])
    assert.equal(hub.saveConfig({ autoFill3dModels }).autoFill3dModels, false);
  assert.equal(hub.saveConfig({ autoFill3dModels: true }).autoFill3dModels, true);
  hub.saveConfig({ preferredCli: 'codex' });
  assert.equal(hub.saveConfig({ autoFill3dModels: 'false' }).autoFill3dModels, true);
  assert.equal(new MultimodalByokHub(home).modelFillingProvider(), 'tripo');
  // The agent's own models, or a service without a key, leave nothing to make them with.
  for (const preferred3dProvider of ['agent', 'meshy', 'tripo-cli']) {
    hub.saveConfig({ preferred3dProvider });
    assert.equal(hub.modelFillingProvider(), null, preferred3dProvider);
  }
  assert.equal(hub.saveConfig({ autoFill3dModels: false }).autoFill3dModels, false);
  assert.doesNotMatch(fs.readFileSync(path.join(home, 'providers.local.json'), 'utf8'), /tsk_test/);
});

test('a key file an earlier Wing wrote with an environment key is not rewritten on its own', t => {
  const home = tempDir(t, 'earlier');
  const file = path.join(home, 'providers.local.json');
  withEnv(t, { DEEPSEEK_API_KEY: ENV_KEY });
  const earlier = JSON.stringify({ deepseek: { apiKey: ENV_KEY, baseUrl: 'https://api.example.test/v1' } });
  fs.writeFileSync(file, earlier);
  const hub = new MultimodalByokHub(home);
  assert.equal(hub.getPublicStatus().providers.deepseek.keySource, 'saved');
  assert.equal(fs.readFileSync(file, 'utf8'), earlier);
  // The key it holds is the creator's to remove: cleared, it leaves the file, and the environment's key is used.
  hub.saveConfig({ providers: { deepseek: { clearKey: true } } });
  assert.doesNotMatch(fs.readFileSync(file, 'utf8'), /sk-test-/);
  assert.equal(hub.getPublicStatus().providers.deepseek.keySource, 'env');
});

test("a test passed with the environment's key holds while other settings are saved", t => {
  const home = tempDir(t, 'checked');
  withEnv(t, { DEEPSEEK_API_KEY: ENV_KEY });
  const hub = new MultimodalByokHub(home);
  const checked = { at: '2026-12-18T00:00:00.000Z', ok: true };
  hub.saveConfig({ providers: { deepseek: { checked } } });
  hub.saveConfig({ preferredCli: 'claude' });
  assert.deepEqual(hub.getPublicStatus().providers.deepseek.checked, checked);
  assert.doesNotMatch(fs.readFileSync(path.join(home, 'providers.local.json'), 'utf8'), /sk-test-/);
});

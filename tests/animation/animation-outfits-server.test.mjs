// SPDX-License-Identifier: Apache-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createExampleServer } from '../../tools/serve-example.mjs';
test('animation example exposes only bounded scene, artifact and pinned optional runtime routes', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'egret-outfit-server-'));
  const files = [
    'examples/animation-outfits/index.html',
    'examples/animation-outfits/main.mjs',
    'examples/animation-outfits/scene.mjs',
    'examples/animation-outfits/content.mjs',
    'work/animation-outfits/manifest.json',
    'work/animation-outfits/assets/character',
    'work/animation-outfits/assets/warm',
    'work/animation-outfits/assets/sparks_alt',
    'packages/spine/dist/index.js',
    'node_modules/@esotericsoftware/spine-core/dist/index.js'
  ];
  const denied = [
    'examples/animation-outfits/author.mjs',
    'examples/animation-outfits/verify.mjs',
    'work/animation-outfits/sources/character',
    'work/animation-outfits/private.json',
    'work/animation-outfits/assets/sparks_alt_alt',
    'work/private/config.json',
    '.git/config',
    '.env',
    'node_modules/@esotericsoftware/spine-core/package.json',
    'node_modules/@esotericsoftware/spine-core/dist/private.txt'
  ];
  for (const file of [...files, ...denied]) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), file);
  }
  fs.writeFileSync(
    path.join(root, 'node_modules/@esotericsoftware/spine-core/package.json'),
    JSON.stringify({ name: '@esotericsoftware/spine-core', version: '4.3.13' })
  );
  const server = createExampleServer(root);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const url = 'http://127.0.0.1:' + server.address().port;
  try {
    for (const file of files) assert.equal((await fetch(url + '/' + file)).status, 200, file);
    for (const file of denied) assert.equal((await fetch(url + '/' + file)).status, 404, file);
    assert.equal((await fetch(url + '/vendor/spine-core/index.js')).status, 200);
    assert.equal((await fetch(url + '/vendor/spine-core/index.js', { method: 'POST' })).status, 405);
    assert.equal((await fetch(url + '/vendor/spine-core/%2e%2e%2fpackage.json')).status, 400);
    fs.writeFileSync(
      path.join(root, 'node_modules/@esotericsoftware/spine-core/package.json'),
      JSON.stringify({ name: '@esotericsoftware/spine-core', version: '4.3.12' })
    );
    assert.equal((await fetch(url + '/vendor/spine-core/index.js')).status, 404);
  } finally {
    await new Promise(resolve => server.close(resolve));
    fs.rmSync(root, { recursive: true, force: true });
  }
});

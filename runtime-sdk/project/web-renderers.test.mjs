// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {readdirSync, readFileSync} from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {omitWebRenderers} from './web-renderers.mjs';

const root = path.resolve(import.meta.dirname, '../..'), web = path.join(root, 'packages/engine/dist/web'), opener = path.join(web, 'game/BrowserGame.js');
/** What a packer of a native player resolves an import to. */
function resolve(request) {
  let found;
  omitWebRenderers({onResolve({filter}, look) { if (filter.test(request.path)) found = look(request); }});
  return found?.path;
}

test('the renderers of a page are opened in one place, which gets a stand-in for them', async () => {
  const opens = [];
  for (const file of readdirSync(path.join(root, 'packages/engine/dist'), {recursive:true})) {
    if (!file.endsWith('.js')) continue;
    for (const [, name] of readFileSync(path.join(root, 'packages/engine/dist', file), 'utf8').matchAll(/import\(\s*['"]([^'"]*\/web(?:gl2|gpu)\.js)['"]\s*\)/g)) opens.push([file.replaceAll('\\', '/'), name]);
  }
  assert.deepEqual(opens.sort(), [['web/game/BrowserGame.js', '../webgl2.js'], ['web/game/BrowserGame.js', '../webgpu.js']]);
  for (const [, name] of opens) {
    const file = resolve({path:name, kind:'dynamic-import', importer:opener});
    const module = await import(pathToFileURL(file)), maker = name.includes('webgpu') ? 'createSharedWebGPUHost' : 'createSharedWebGL2Host';
    // It has the function that is called there, which says why there is none.
    assert.ok(readFileSync(opener, 'utf8').includes('.' + maker + '('));
    assert.throws(() => module[maker]({}), /the player opens the game/);
  }
});

test('what a game imports itself stays what it is', () => {
  assert.equal(resolve({path:'../webgl2.js', kind:'import-statement', importer:opener}), undefined);
  assert.equal(resolve({path:'../webgl2.js', kind:'dynamic-import', importer:path.join(web, 'world3d/app3D.js')}), undefined);
  assert.equal(resolve({path:'@egret/engine/webgl2', kind:'dynamic-import', importer:opener}), undefined);
});

test('each native packer leaves them out', () => {
  for (const file of ['desktop/prepare.mjs', 'ios/prepare.mjs', 'harmonyos/prepare.mjs', 'android/player/export-project.mjs']) {
    assert.match(readFileSync(fileURLToPath(new URL('../' + file, import.meta.url)), 'utf8'), /setup\(builder\) \{\s*omitWebRenderers\(builder\);/, file);
  }
});

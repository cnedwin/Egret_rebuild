// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {readdirSync, readFileSync} from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {omitWebRenderers} from './web-renderers.mjs';

const root = path.resolve(import.meta.dirname, '../..'), web = path.join(root, 'packages/engine/dist/web'), opener = path.join(web, 'game/BrowserGame.js');
/** What a packer of a native player resolves an import to. */
function resolve(request, project) {
  let found;
  omitWebRenderers({
    onLoad() {},
    resolve(name, {kind}) { assert.equal(kind, request.kind); return {path:name}; },
    onResolve({filter}, look) { if (filter.test(request.path)) found ??= look(request); }
  }, project);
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

test('only the exact public display entry uses the workspace host-neutral implementation', () => {
  for (const kind of ['import-statement', 'dynamic-import']) {
    assert.equal(resolve({path:'@egret/engine/display', kind}), '#egret-display');
    for (const name of ['@egret/engine/web/input', '@egret/engine/display/web', './display.js', '#egret-display'])
      assert.equal(resolve({path:name, kind}), undefined, name);
  }
});

test('explicit browser renderer imports stay visible to admission', () => {
  assert.equal(resolve({path:'../webgl2.js', kind:'import-statement', importer:opener}), undefined);
  assert.equal(resolve({path:'../webgl2.js', kind:'dynamic-import', importer:path.join(web, 'world3d/app3D.js')}), undefined);
  assert.equal(resolve({path:'@egret/engine/webgl2', kind:'dynamic-import', importer:opener}), undefined);
});

test('what translates custom shaders is left out of a project that says each of its own is translated', () => {
  const file = path.join(web, 'shader2d/shader2D.js'), loads = [...readFileSync(file, 'utf8').matchAll(/import\(\s*['"]([^'"]+)['"]\s*\)/g)].map(([, name]) => name);
  assert.deepEqual(loads.map(name => path.basename(name)).sort(), ['shaderCompiler.js', 'shaderDiagnosticText2D.js', 'shaderMsl2D.js']);
  for (const name of loads) {
    const load = {path:name, kind:'dynamic-import', importer:file};
    assert.equal(resolve(load, {shadersTranslated:true}), 'none', name);
    for (const project of [undefined, {}, {shadersTranslated:false}]) assert.equal(resolve(load, project), undefined, name);
    assert.equal(resolve({...load, importer:path.join(web, 'shader2d.js')}, {shadersTranslated:true}), undefined, name);
  }
});

test('each native packer leaves them out', () => {
  for (const file of ['desktop/prepare.mjs', 'ios/prepare.mjs', 'harmonyos/prepare.mjs', 'android/player/export-project.mjs']) {
    assert.match(readFileSync(fileURLToPath(new URL('../' + file, import.meta.url)), 'utf8'), /setup\(builder\) \{\s*omitWebRenderers\(builder, (?:project|desc)\);/, file);
  }
});

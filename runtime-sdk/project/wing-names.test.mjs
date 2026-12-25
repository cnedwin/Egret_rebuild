// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import {pathToFileURL} from 'node:url';
import {SINGLE_FILE_ENTRIES,SINGLE_FILE_ENTRIES_3D,STUDIO_ENTRIES,singleFileNames,workspaceModules} from '../../tools/pack-single-file.mjs';
import {absentNames} from './wing-names.mjs';
import {fixture} from './wing-session.fixture.mjs';

// The page environment of the packaged game adds this one to the session's: Wing/server/native-ports.mjs.
const PACKAGED = ['createBrowserAudio'];

/** The names of the engine that a game of Wing imports, each with what it is. */
async function engineNames(mode) {
  const modules = workspaceModules(), found = new Map(), spaces = [];
  for (const entry of [...(mode === '3d' ? SINGLE_FILE_ENTRIES_3D : SINGLE_FILE_ENTRIES), ...STUDIO_ENTRIES])
    spaces.push([entry, await import(pathToFileURL(modules.get(entry)).href)]);
  const names = singleFileNames(spaces);
  for (const [entry, space] of spaces) for (const [name, value] of Object.entries(space)) if (names.get(name) === entry) found.set(name, value);
  return found;
}

/** What a native session of this mode gives a game. */
async function givenNames(mode, extras) {
  let egret;
  await assert.rejects(fixture(mode, session => { egret = session.egret; }, extras).open(), /must await wingPlay/);
  return egret;
}

for (const mode of ['2d', '3d']) test(`a native ${mode} game has every name of the engine, or is told why it has none`, async () => {
  const engine = await engineNames(mode), egret = await givenNames(mode), absent = Object.keys(absentNames(mode));
  assert.ok(engine.size > 200);
  assert.deepEqual([...engine.keys()].filter(name => !(name in egret) && !PACKAGED.includes(name)), [],
    'Give these names in wing-session.mjs, or say in wing-names.mjs why a native game has none');
  // What is no longer in the engine needs no explanation.
  assert.deepEqual(absent.filter(name => !engine.has(name)), []);
  for (const [name, value] of engine) if (!absent.includes(name) && !PACKAGED.includes(name)) assert.equal(typeof egret[name], typeof value, name);

  for (const name of absent) {
    let told;
    for (const use of [() => egret[name](), () => new egret[name]()]) assert.throws(use, error => {
      told = error.message;
      return error.name === 'NotSupportedError' && told.startsWith(name + ' is not in a native game: ');
    });
    assert.match(told, /\. Instead, [^]+\.$/);
    // The names that it tells to use are there.
    for (const [, other] of told.matchAll(/(?<![.\w])([a-z]\w*)\(\)/g))
      assert.ok(['fetch', 'wingPlay', 'wingPlay3d', ...PACKAGED].includes(other) || (typeof egret[other] === 'function' && !absent.includes(other)), `${name}: ${other}`);
  }
});

test('a game that was packed without custom shaders is told so by each of their names', async () => {
  const [egret, shaded] = [await givenNames('2d', {shaders:undefined}), await givenNames('2d')];
  assert.deepEqual(Object.keys(egret).sort(), Object.keys(shaded).sort());
  for (const name of Object.keys(await import('./wing-shaders.mjs'))) {
    assert.notEqual(egret[name], shaded[name]);
    assert.throws(() => new egret[name](), error => error.name === 'NotSupportedError' && error.message.startsWith(name + ' is not in'));
  }
});

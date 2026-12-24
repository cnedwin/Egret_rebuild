// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url)), sources = path.join(here, 'project/entry/src/main/cpp');
const headers = path.join(path.dirname(path.dirname(process.execPath)), 'include/node');
const compiler = ['clang++', 'g++'].find(name => spawnSync(name, ['--version'], { stdio: 'ignore' }).status === 0);
const skip = compiler === undefined ? 'no C++ compiler on this machine' : !existsSync(path.join(headers, 'node_api.h')) && 'this Node came without its headers';

/** Compiles the packaged JsScene.cpp for Node, and runs commands of the native host in a process of their own. */
async function build(t) {
  const folder = await mkdtemp(path.join(tmpdir(), 'egret-harmony-scene-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  for (const name of ['JsScene.cpp', 'JsScene.h', 'RuntimeProfile.h', 'ShaderBindings.cpp', 'ShaderBindings.h', 'LogBindings.cpp', 'LogBindings.h']) await cp(path.join(sources, name), path.join(folder, name));
  await cp(path.join(here, 'js-scene.fixture.cpp'), path.join(folder, 'js-scene.fixture.cpp'));
  for (const name of ['ark_runtime', 'hilog']) await mkdir(path.join(folder, name));
  for (const name of ['ark_runtime/jsvm.h', 'SaveBindings.h', 'RasterBindings.h', 'AudioBindings.h'])
    await writeFile(path.join(folder, name), '#include "js-scene.fixture.cpp"\n');
  await writeFile(path.join(folder, 'hilog/log.h'), `#pragma once
#include <string>
#include <vector>
enum LogType { LOG_APP };
enum LogLevel { LOG_DEBUG = 3, LOG_INFO, LOG_WARN, LOG_ERROR };
inline std::vector<std::string> systemLog;
inline int OH_LOG_Print(LogType, LogLevel level, unsigned, const char* tag, const char*, const char* text) {
    systemLog.push_back(std::to_string(level) + ' ' + tag + ' ' + text);
    return 0;
}
`);
  await writeFile(path.join(folder, 'addon.cpp'), '#define EGRET_SCENE_ADDON 1\n#include "js-scene.fixture.cpp"\n');
  const made = spawnSync(compiler, ['-std=c++17', '-DEGRET_HARMONY_LOG=1', '-shared', '-fPIC', ...(process.platform === 'darwin' ? ['-undefined', 'dynamic_lookup'] : []),
    '-I', folder, '-I', headers, '-I', path.join(here, '../native/include'), path.join(folder, 'addon.cpp'), path.join(folder, 'JsScene.cpp'), path.join(folder, 'ShaderBindings.cpp'), path.join(folder, 'LogBindings.cpp'),
    '-o', path.join(folder, 'scene.node')], { encoding: 'utf8' });
  assert.equal(made.status, 0, made.stderr);
  await writeFile(path.join(folder, 'run.cjs'), `const command = require('./scene.node'), answers = [];
    for (const [name, ...values] of JSON.parse(require('node:fs').readFileSync(0, 'utf8')))
      try { answers.push(command(name, ...values.map(value => value?.bytes === undefined ? value : Buffer.from(value.bytes)))); }
      catch (error) { answers.push('error: ' + error.message); }
    console.log(JSON.stringify(answers.map(value => Array.isArray(value) ? value.map(one => Buffer.isBuffer(one) ? one.toString('latin1') : one) : value ?? null)));`);
  return (...commands) => {
    const run = spawnSync(process.execPath, ['--allow-natives-syntax', path.join(folder, 'run.cjs')], { input: JSON.stringify(commands), encoding: 'utf8' });
    assert.equal(run.status, 0, run.stderr);
    return JSON.parse(run.stdout);
  };
}

/** A scene that hands out what the test tells, and notes what it hears. */
function sceneOf(answers) {
  return `const heard = [], bytes = size => new ArrayBuffer(size), note = name => (...values) => { heard.push([name, ...values]); };
    const frame = text => Uint8Array.from(text.padEnd(20), letter => letter.charCodeAt(0)).buffer;
    const status = globalThis.EgretHarmonyStatus = {state:'opening'};
    globalThis.EgretHarmonyHasAssets = true;
    globalThis.EgretHarmonyHasNetwork = false;
    for (const name of ['Viewport', 'Tick', 'Pointer', 'Cancel', 'Pause', 'Resume', 'EditorEvent', 'EditorResult', 'LayerFramePresented'])
      globalThis['EgretHarmony' + name] = note(name);
    globalThis.EgretHarmonyReadResult = (id, data) => heard.push(['ReadResult', id, data?.byteLength]);
    globalThis.EgretHarmonyEditorRequests = () => JSON.stringify(heard);
    Object.assign(globalThis, {${answers}});`;
}

test('the bridge between the HarmonyOS host and the script of a game', { skip }, async t => {
  const host = await build(t);

  await t.test('a script that fails says why in its own words, the beginning of them where there are many', () => {
    const opened = script => host(['open', script, true])[0];
    assert.equal(opened('throw new Error("no such picture")'), 'error: Harmony JSVM run packaged scene: 9, Error: no such picture');
    assert.match(opened('let 1 = 2'), /^error: Harmony JSVM run packaged scene: 9, SyntaxError: /);
    assert.equal(opened('throw {toString() { throw 1; }}'), 'error: Harmony JSVM run packaged scene: 9');
    assert.match(opened('throw "\u753b".repeat(9000)'), /^error: Harmony JSVM run packaged scene: 9, \u753b{682}$/);
    const failed = sceneOf(`EgretHarmonyClose() { status.message = '\u753b'.repeat(9000); }`) + `status.state = 'error'; status.message = 'The game could not open';`;
    assert.deepEqual(host(['open', failed, true], ['ready'], ['close']), [null, 'error: The game could not open', 'error: ' + '\u753b'.repeat(682)]);
  });
  await t.test('the script hears the surface, the touches, the parts of files and what is typed', () => {
    const [, ...answers] = host(['open', sceneOf(`EgretHarmonyClose() { Promise.resolve().then(() => { status.state = 'closed'; }); }, EgretHarmonyReadRequests: most => [{id:most, resource:'asset-a.data'}],
      EgretHarmonyPlace: () => '{"top":114}'`), true],
      ['viewport', 3, 1260, 2720, 3.5, 1, 133, 2, 98], ['advance', 16.5], ['ready'], ['pointer', 'down', 1, 4.5, 7], ['cancel'], ['reads'], ['read', 8, { bytes: [1, 2, 3] }],
      ['typed', 1, 'change', '\u5bc6\u7801'], ['edited', 1, true, '\u5bc6\u7801'], ['editors'], ['place'], ['close'], ['editors']);
    assert.deepEqual([answers[2], answers[5]], [false, [8, 'asset-a.data']]);
    assert.deepEqual(JSON.parse(answers[9]), [['Viewport', 3, 1260, 2720, 3.5, 1, 133, 2, 98], ['Tick', 16.5], ['Pointer', 'down', 1, 4.5, 7], ['Cancel'],
      ['ReadResult', 8, 3], ['EditorEvent', 1, 'change', '\u5bc6\u7801'], ['EditorResult', 1, true, '\u5bc6\u7801']]);
    assert.deepEqual(answers.slice(10, 12), ['{"top":114}', null]);
  });
  await t.test('pages reach the device once each, given back before others come, and no more than 256 MiB of them', () => {
    const scene = sceneOf(`EgretHarmonyPages: fresh => fresh ? [{slot:1, width:2, height:3, data:bytes(24)}] : Array.from({length:17}, (_, i) => ({slot:i + 1, width:2048, height:2048, data:bytes(1 << 24)})),
      EgretHarmonyFrame: tick => tick === 0 ? frame('EGR8') : {pages:[{slot:1, release:true}, {slot:1, width:4, height:1, data:bytes(16)}], packet:frame('EGR5')}`);
    const [, whole, first, second, seen, over, ...rest] = host(['open', scene, true], ['publish', true], ['frame', 0, 1], ['frame', 1, 1], ['presented', 1], ['publish', false], ['editors']);
    assert.deepEqual([whole, first, second, seen], [['1:2x3'], ['EGR8'.padEnd(20)], ['1', '1:4x1', 'EGR5'.padEnd(20)], null]);
    assert.equal(over, 'error: Invalid Harmony page');
    assert.deepEqual(JSON.parse(rest[0]), [['LayerFramePresented', 1]]);
  });
  await t.test('the script knows what the phone keeps of pictures, and hears of a page without room and of little memory', () => {
    const scene = sceneOf(`EgretHarmonyPages: () => [{slot:1, width:2, height:3, data:bytes(24)}, {slot:2, width:2048, height:2048, data:bytes(1 << 24)}, {slot:3, width:1, height:1, data:bytes(4)}],
      EgretHarmonyTextureRefused: slot => { heard.push(['Refused', slot]); return slot === 2; }, EgretHarmonyMemoryPressure: note('Memory')`) +
      `heard.push([globalThis.EgretHarmonyTextureLimit, globalThis.EgretHarmonyTextureBudget % (1 << 24), globalThis.EgretHarmonyTextureBudget >= 1 << 26]);`;
    const [, whole, , pages, gaveWay, again, , first, stays, , ...rest] = host(['open', scene, true], ['publish', true], ['refuse', 2], ['publish', true],
      ['gaveWay'], ['gaveWay'], ['refuse', 1], ['publish', true], ['gaveWay'], ['memory', 'critical'], ['editors']);
    assert.deepEqual([whole, pages, first], [['1:2x3', '2:2048x2048', '3:1x1'], ['1:2x3', '2:2048x2048'], ['1:2x3']]);
    assert.deepEqual([gaveWay, again, stays], [true, false, false]);
    assert.deepEqual(JSON.parse(rest[0]), [[1 << 28, 0, true], ['Refused', 2], ['Refused', 1], ['Memory', 'critical']]);
    // A package from before hears of neither.
    assert.deepEqual(host(['open', sceneOf(''), true], ['memory', 'moderate'], ['close']).slice(1, 2), [null]);
  });
  await t.test('a script registers its shaders, asks for them and hears why one failed, in any language', () => {
    const scene = sceneOf('') + `const shaders = globalThis.EgretHarmonyShaders, attempt = call => { try { return call(); } catch (error) { return error.message; } };
      globalThis.EgretHarmonyPause = () => heard.push(shaders.version, shaders.state(5, 1), shaders.log(5), shaders.register(5, '{"name":"\u6ce2"}'), shaders.state(5, 1), shaders.log(5),
        attempt(() => shaders.register(6)), attempt(() => shaders.state('5', 0)));
      globalThis.EgretHarmonyResume = () => { shaders.release(5); heard.length = 0; heard.push(shaders.state(5, 1)); };`;
    const [, none, , some, first, , last, , closed] = host(['open', scene, true], ['hasShaders'], ['pause'], ['hasShaders'], ['editors'], ['resume'], ['editors'], ['close'], ['hasShaders']);
    assert.deepEqual([none, some, closed], [false, true, false]);
    assert.deepEqual(JSON.parse(first), [1, 2, '', true, 1, '{"name":"\u6ce2"}', 'Invalid Harmony shader arguments', 'Invalid Harmony shader call']);
    assert.deepEqual(JSON.parse(last), [2]);
  });
  await t.test('a package for tests writes the console of the game to the log of the system, line by line', () => {
    const scene = sceneOf('') + `const log = globalThis.EgretHarmonyLog;
      log('warn', 'Harmony raster exceeds pixel budget\\n    at label'); log('info', ''); log('error', '\u706f'.repeat(1500)); log('debug', 'a\\n\\nb'); log('odd');`;
    const [, said] = host(['open', scene, true], ['log']);
    assert.deepEqual(said.map(line => line.slice(0, 48)), ['5 EgretGame Harmony raster exceeds pixel budget', '5 EgretGame     at label',
      '6 EgretGame ' + '\u706f'.repeat(36), '6 EgretGame ' + '\u706f'.repeat(36), '3 EgretGame a', '3 EgretGame b']);
    assert.deepEqual(said.slice(2, 4).map(line => line.length - 12), [1000, 500]);
  });
  await t.test('the packaged script defines every function that the bridge calls', async () => {
    const bridge = await readFile(path.join(sources, 'JsScene.cpp'), 'utf8'), entry = await readFile(path.join(here, 'entry.mjs'), 'utf8');
    const names = new Set([...bridge.matchAll(/\b(?:Call|Global)\("(EgretHarmony\w+)"/g)].map(([, name]) => name));
    assert.ok(names.size > 20);
    assert.deepEqual([...names].filter(name => !entry.includes(name)), []);
  });
});

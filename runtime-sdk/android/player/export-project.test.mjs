// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { access, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { exportProject } from './export-project.mjs';

test('large emitted scripts use V8 code caching unless the game chooses otherwise', {
  skip: !process.env.EGRET_PLAYER_ESBUILD && 'Supply esbuild 0.28.2 to export a game.'
}, async t => {
  const project = await mkdtemp(path.join(os.tmpdir(), 'egret-v8-auto-'));
  t.after(() => rm(project, {recursive:true, force:true}));
  await writeFile(path.join(project, 'index.html'), '<script src="game.js"></script>');
  const manifest = {width:64, height:64, entry:'index.html', pages:[]};
  for (const [name, size, choice, expected] of [
    ['small', 64, undefined, undefined], ['large', 256 << 10, undefined, true],
    ['optOut', 256 << 10, false, false], ['optIn', 64, true, true]
  ]) {
    const text = JSON.stringify({...manifest, v8CodeCache:choice});
    await writeFile(path.join(project, 'project.json'), text);
    await writeFile(path.join(project, 'main.mjs'), 'globalThis.desc="' + 'x'.repeat(size) + '";');
    const output = path.join(project, name);
    await exportProject(project, output, process.env.EGRET_PLAYER_ESBUILD);
    const game = JSON.parse(await readFile(path.join(output, 'project.json'), 'utf8'));
    assert.equal(game.v8CodeCache, expected);
    assert.equal(await readFile(path.join(project, 'project.json'), 'utf8'), text);
  }
});

test('Android leaves the offline Metal plan in the shared input and budgets only the shipped manifest', {
  skip: !process.env.EGRET_PLAYER_ESBUILD && 'Supply esbuild 0.28.2 to export a game.'
}, async t => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'egret-android-metal-'));
  t.after(() => rm(dir, {recursive:true, force:true}));
  const out = path.join(dir, 'out');
  const game = {width:64, height:64, entry:'index.html', pages:[], options:{nativeMetal:'game data'}};
  const signature = 'float4 customSurface(float4 c,float3 p,float3 n,float2 uv,float4 tint,float3 eye,constant float4* parameters)';
  const materials = Array.from({length:20}, (_, i) => ({
    shader:{key:'surface-' + i, msl:signature + '{return c * .' + i + 'f;}' + ' '.repeat(3300)},
    variants:[1]
  }));
  const source = JSON.stringify({...game, script:'main.mjs', nativeMetal:{materials}});
  await writeFile(path.join(dir, 'project.json'), source);
  await writeFile(path.join(dir, 'index.html'), '<script src="game.js"></script>');
  await writeFile(path.join(dir, 'main.mjs'), 'globalThis.ready=true;');
  assert.deepEqual(await exportProject(dir, out, process.env.EGRET_PLAYER_ESBUILD), game);
  assert.deepEqual(JSON.parse(await readFile(path.join(out, 'project.json'), 'utf8')), game);
  assert.equal(await readFile(path.join(dir, 'project.json'), 'utf8'), source);
});

test('automatic cache metadata respects the manifest byte limit and source-map builds', {
  skip: !process.env.EGRET_PLAYER_ESBUILD && 'Supply esbuild 0.28.2 to export a game.'
}, async t => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'egret-v8-size-'));
  t.after(() => rm(dir, {recursive:true, force:true}));
  const game = {width:64, height:64, entry:'index.html', pages:[], name:'山海'};
  const emit = async (name, options) => {
    await writeFile(path.join(dir, 'project.json'), JSON.stringify(game));
    const out = path.join(dir, name);
    const result = await exportProject(dir, out, process.env.EGRET_PLAYER_ESBUILD, options);
    assert.equal(result.v8CodeCache, undefined);
    return readFile(path.join(out, 'project.json'));
  };
  await writeFile(path.join(dir, 'index.html'), '<script src="game.js"></script>');
  await writeFile(path.join(dir, 'main.mjs'), 'globalThis.desc="' + 'x'.repeat(256 << 10) + '";');
  await emit('debug', {sourcemap:true});
  game.name += 'x'.repeat(65536 - Buffer.byteLength(JSON.stringify(game, null, 2) + '\n'));
  assert.equal((await emit('full')).length, 65536);
  game.name += 'x';
  await assert.rejects(emit('over'), /manifest exceeds 64 KiB/);
  await assert.rejects(access(path.join(dir, 'over')), {code:'ENOENT'});
});

test('Android export lowers Unicode property literals for trimmed V8, not standard V8', {
  skip: !process.env.EGRET_PLAYER_ESBUILD && 'Supply esbuild 0.28.2 to export a game.'
}, async t => {
  const project = await mkdtemp(path.join(os.tmpdir(), 'egret-unicode-export-'));
  t.after(() => rm(project, { recursive: true, force: true }));
  const manifest = { width: 64, height: 64, entry: 'index.html', pages: [] };
  await writeFile(path.join(project, 'index.html'), '<script src="game.js"></script>');
  await writeFile(path.join(project, 'main.mjs'), String.raw`globalThis.words = '青山 A 𠀀'.match(/[\p{Script=Han}]|[^\s\p{Script=Han}]+|\s+/gu);`);
  for (const [profile, patch] of [['trimmed', {}], ['standard', { requiredV8Features: ['Intl'] }]]) {
    await writeFile(path.join(project, 'project.json'), JSON.stringify({ ...manifest, ...patch }));
    const output = path.join(project, profile);
    await exportProject(project, output, process.env.EGRET_PLAYER_ESBUILD);
    const code = await readFile(path.join(output, 'game.js'), 'utf8');
    assert.equal(code.includes(String.raw`\p{Script=Han}`), profile === 'standard');
    const context = {};
    vm.runInNewContext(code, context);
    assert.deepEqual(Array.from(context.words), ['青', '山', ' ', 'A', ' ', '𠀀']);
  }
});

test('standalone window controls require an explicit boolean opt-in before export',async t=>{
  const source=await mkdtemp(path.join(os.tmpdir(),'egret-native-window-'));
  t.after(()=>rm(source,{recursive:true,force:true}));
  const base={width:320,height:180,entry:'index.html',script:'main.mjs',pages:[],assets:[]};
  for(const [patch,expected] of [[{nativeWindowControls:'true'},/boolean/],[{nativeCapabilities:{required:['host.windowControls']}},/nativeWindowControls: true/],[{nativeWindowControls:false,nativeCapabilities:{required:['input.keyboard']}},/nativeWindowControls: true/]]){
    await writeFile(path.join(source,'project.json'),JSON.stringify({...base,...patch}));
    await assert.rejects(exportProject(source,path.join(source,'out'),'unused'),expected);
  }
});

test('adaptive Android cadence is explicitly opted in and mutually exclusive with a fixed cap',async t=>{
  const source=await mkdtemp(path.join(os.tmpdir(),'egret-native-adaptive-'));
  t.after(()=>rm(source,{recursive:true,force:true}));
  const base={width:320,height:180,entry:'index.html',script:'main.mjs',pages:[],assets:[]};
  for(const [patch,expected] of [[{androidAdaptiveFrames:'true'},/boolean/],[{androidAdaptiveFrames:null},/boolean/],
    [{androidAdaptiveFrames:true,nativeFrameRate:60},/mutually exclusive/]]){
    await writeFile(path.join(source,'project.json'),JSON.stringify({...base,...patch}));
    await assert.rejects(exportProject(source,path.join(source,'out'),'unused'),expected);
  }
});
test('project export refuses unsupported page IDs, filename collisions and asset paths before bundling', async t => {
  const project = await mkdtemp(path.join(os.tmpdir(), 'egret-export-test-'));
  t.after(() => rm(project, {recursive:true, force:true}));
  const run = async (id, assets, error) => {
    const manifest = {width:360, height:640, entry:'index.html', pages:[{id,src:'page.png',width:1,height:1}], assets};
    await writeFile(path.join(project, 'project.json'), JSON.stringify(manifest));
    await assert.rejects(exportProject(project, path.join(project,'out'), 'unused'), error);
  };
  await run(256, [], /Invalid or duplicate texture page/);
  await run(255, ['..\/unlisted.dat'], /portable project-relative filename/);
  await run(255, ['PAGE.png'], /Conflicting project asset/);
  await run(255, ['Game.js'], /Conflicting project asset/);
});

test('external Android games resolve the same optional Spine runtime and package its original notice', {
  skip: !process.env.EGRET_PLAYER_ESBUILD && 'Supply the external esbuild 0.28.2 module to run the bundler integration.'
}, async t => {
  const project = await mkdtemp(path.join(os.tmpdir(), 'egret-external-spine-'));
  t.after(() => rm(project, {recursive: true, force: true}));
  const output = path.join(project, 'out');
  const notice = 'spine-core-4.3.13.LICENSE';
  await writeFile(path.join(project, 'index.html'), '<script src="game.js"></script>');
  const manifest = {width: 960, height: 540, entry: 'index.html', pages: [], assets: []};
  const saveManifest = () => writeFile(path.join(project, 'project.json'), JSON.stringify(manifest));
  await saveManifest();
  await writeFile(path.join(project, 'main.mjs'), 'globalThis.three = 3;');
  await exportProject(project, output, process.env.EGRET_PLAYER_ESBUILD);
  await assert.rejects(access(path.join(output, notice)), {code: 'ENOENT'});
  await rm(output, {recursive: true});

  await writeFile(path.join(project, 'main.mjs'), [
    "import { createSpineDisplay } from '@egret/spine';",
    "import { Skeleton } from '@esotericsoftware/spine-core';",
    'globalThis.optIn = [createSpineDisplay, Skeleton];'
  ].join('\n'));
  await exportProject(project, output, process.env.EGRET_PLAYER_ESBUILD);
  assert.deepEqual(await readFile(path.join(output, notice)),
    await readFile(new URL('../../../third-party/' + notice, import.meta.url)));
  await rm(output, {recursive: true});
  await writeFile(path.join(project, notice), 'project asset');
  manifest.assets.push(notice);
  await saveManifest();
  await assert.rejects(exportProject(project, output, process.env.EGRET_PLAYER_ESBUILD), /Conflicting.*notice/);
  await assert.rejects(access(output), {code: 'ENOENT'});
});

test('the Android exporter rejects unbounded, ambiguous or non-classic V8 script declarations', async t => {
  const project = await mkdtemp(path.join(os.tmpdir(), 'egret-v8-script-input-'));
  t.after(() => rm(project, {recursive: true, force: true}));
  const manifest = {width: 64, height: 64, entry: 'index.html', pages: []};
  async function refuses(v8Scripts, message) {
    await writeFile(path.join(project, 'project.json'), JSON.stringify({...manifest, v8Scripts}));
    await assert.rejects(exportProject(project, path.join(project, 'out'), 'unused'), message);
  }
  for (const invalid of [null, true, 'module']) {
    await writeFile(path.join(project, 'project.json'), JSON.stringify({...manifest, v8ScriptMode: invalid}));
    await assert.rejects(exportProject(project, path.join(project,'out'), 'unused'), /strict or classic/);
  }
  await refuses(null, /Invalid v8Scripts/);
  await refuses({unknown: []}, /Invalid v8Scripts/);
  await refuses({groups: {battle: []}}, /Invalid V8 script group/);
  await refuses({startup: ['../outside.js']}, /portable project-relative filename/);
  await refuses({startup: ['main.mjs']}, /classic .js/);
  await refuses({startup: ['global.js'], groups: {battle: ['Global.js']}}, /Conflicting project asset/);
  await refuses({startup: ['game.js']}, /Conflicting project asset/);
  manifest.script = 'entry.js';
  await writeFile(path.join(project, 'entry.js'), 'globalThis.entry = true;');
  await refuses({startup: ['entry.js']}, /Bundled entry cannot also be a classic V8 script/);
  await refuses({startup: Array.from({length: 4096}, (_, i) => i + '.js')}, /exceeds 4096 scripts/);
  await assert.rejects(access(path.join(project, 'out')), {code: 'ENOENT'});
});

test('the exporter preserves classic bytes and startup order across the old 16 MiB aggregate boundary', {
  skip: !process.env.EGRET_PLAYER_ESBUILD && 'Supply esbuild 0.28.2 to export a game.'
}, async t => {
  const project = await mkdtemp(path.join(os.tmpdir(), 'egret-v8-script-export-'));
  t.after(() => rm(project, {recursive: true, force: true}));
  const v8Scripts = {startup: ['globals.js', 'skin.js'], groups: {battle: ['battle.js']}};
  const manifest = {width: 64, height: 64, entry: 'index.html', pages: [], v8ScriptMode: 'classic', v8Scripts};
  await writeFile(path.join(project, 'project.json'), JSON.stringify(manifest));
  await writeFile(path.join(project, 'index.html'), '<script src="globals.js"></script><script src="skin.js"></script><script src="game.js"></script>');
  await writeFile(path.join(project, 'main.mjs'), 'globalThis.ready = true;');
  const source = '/*' + 'x'.repeat(8 << 20) + '*/\n';
  await writeFile(path.join(project, 'globals.js'), source + 'var order = [1];');
  await writeFile(path.join(project, 'skin.js'), source + '"use strict"; order.push(2);');
  await writeFile(path.join(project, 'battle.js'), 'order.push(3);');
  const out = path.join(project, 'out');
  await exportProject(project, out, process.env.EGRET_PLAYER_ESBUILD);
  const packed = JSON.parse(await readFile(path.join(out, 'project.json'), 'utf8'));
  assert.deepEqual(packed.v8Scripts, v8Scripts);
  assert.equal(packed.v8ScriptMode, 'classic');
  for (const name of [...v8Scripts.startup, ...v8Scripts.groups.battle]) {
    assert.deepEqual(await readFile(path.join(out, name)), await readFile(path.join(project, name)));
  }
  const invalid = path.join(project, 'bad');
  await writeFile(path.join(project, 'battle.js'), Buffer.from([0xff]));
  await assert.rejects(exportProject(project, invalid, process.env.EGRET_PLAYER_ESBUILD), /UTF-8|utf-8/i);
  await assert.rejects(access(invalid), {code: 'ENOENT'});
  await writeFile(path.join(project, 'battle.js'), Buffer.alloc((16 << 20) + 1, 32));
  await assert.rejects(exportProject(project, invalid, process.env.EGRET_PLAYER_ESBUILD), /exceeds 16 MiB: battle.js/);
  await assert.rejects(access(invalid), {code: 'ENOENT'});
});

test('a handoff refuses modules resolved outside the delivery and leaves no partial export', {
  skip: !process.env.EGRET_PLAYER_ESBUILD && 'Requires the pinned exporter'
}, async t => {
  const {mkdir} = await import('node:fs/promises');
  const root = await mkdtemp(path.join(os.tmpdir(), 'egret-rebuild-inputs-'));
  t.after(() => rm(root, {recursive: true, force: true}));
  const game = path.join(root, 'game');
  const dependency = path.join(root, 'node_modules', 'outside-game');
  await mkdir(game);
  await mkdir(dependency, {recursive: true});
  await writeFile(path.join(dependency, 'package.json'), '{"name":"outside-game","main":"index.js"}');
  await writeFile(path.join(dependency, 'index.js'), 'module.exports = 42;');
  await writeFile(path.join(game, 'project.json'), JSON.stringify({width: 32, height: 32, entry: 'index.html', pages: []}));
  await writeFile(path.join(game, 'index.html'), '<script src="game.js"></script>');
  await writeFile(path.join(game, 'main.mjs'), 'import id from "outside-game"; globalThis.testId = id;');
  const output = path.join(root, 'out');
  await assert.rejects(exportProject(game, output, process.env.EGRET_PLAYER_ESBUILD, {verifyDeliveryInputs: true}),
    /outside the handoff/);
  await assert.rejects(access(output), {code: 'ENOENT'});
  await exportProject(game, output, process.env.EGRET_PLAYER_ESBUILD);
});

test('external Android portable game resolves the shared native engine project', {
  skip: !process.env.EGRET_PLAYER_ESBUILD && 'Requires the pinned exporter'
}, async t => {
  const project = await mkdtemp(path.join(os.tmpdir(), 'egret-portable-project-export-'));
  t.after(() => rm(project, {recursive: true, force: true}));
  const output = path.join(project, 'out');
  await writeFile(path.join(project, 'project.json'), JSON.stringify({width: 960, height: 540, entry: 'index.html', pages: []}));
  await writeFile(path.join(project, 'index.html'), '<script src="game.js"></script>');
  await writeFile(path.join(project, 'main.mjs'), [
    "import { installAndroidPortableProject } from '@egret/android-player-portable';",
    "import { openEngineProject } from '@egret/native-engine-project';",
    "import { createPlayerNetwork } from '@egret/native-player-network';",
    'globalThis.factory = [installAndroidPortableProject, openEngineProject, createPlayerNetwork];'
  ].join('\n'));
  await exportProject(project, output, process.env.EGRET_PLAYER_ESBUILD);
  const prodCode = await readFile(path.join(output, 'game.js'), 'utf8');
  assert.ok(prodCode.includes('globalThis.factory'));
  assert.equal(prodCode.includes('sourceMappingURL=data:application/json;base64,'), false);
  await assert.rejects(exportProject(project, path.join(project, 'bad-map'), 'unused', {sourcemap: 'inline'}), /sourcemap boolean/);
  const debugOut = path.join(project, 'out-debug');
  await exportProject(project, debugOut, process.env.EGRET_PLAYER_ESBUILD, {sourcemap: true});
  assert.ok((await readFile(path.join(debugOut, 'game.js'), 'utf8')).includes('sourceMappingURL=data:application/json;base64,'));
});

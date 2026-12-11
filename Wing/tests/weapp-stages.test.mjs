// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { exportWechatMiniGameZip } from '../server/exporter.mjs';
import { createWechatPacks } from '../server/weapp-loading.mjs';
import { accountWechatStartup } from '../server/weapp-delivery.mjs';
import { inspectWechatExport } from '../server/weapp-inspection.mjs';
import { encodeRgbaToPng } from '../server/atlas-baker.mjs';
import { verifyWeappBundleInJsvmSandbox as verify } from '../server/weapp-adapter.mjs';

function project(t) {
  const wing = path.resolve(import.meta.dirname, '..');
  const projectDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-levels-'));
  t.after(() => fs.rmSync(projectDir, { recursive: true, force: true }));
  const write = (p, v) => {
    const file = path.join(projectDir, p);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, ArrayBuffer.isView(v) || typeof v === 'string' ? v : JSON.stringify(v));
  };
  write('wing.project.json', { id: 'levels', mode: '2d', title: 'Layers', aspect: '9:16' });
  const slots = ['cover', 'cave', 'castle', 'shared', 'fallback', 'levels/boss/mask', 'castle-copy', 'map'].map(
    (id, i) => {
      const file = 'assets/' + id + '.png';
      write(file, encodeRgbaToPng(1, 1, new Uint8Array([i === 6 ? 0 : i, 60, 100, 255])));
      return { id, file, kind: 'sprite2d' };
    }
  );
  write('slots.json', { slots });
  write('tables.json', {
    stages: {
      rows: [
        { id: 'one', backdrop: 'cover' },
        { id: 'two', backdrop: 'castle' }
      ]
    }
  });
  write(
    'src/main.ts',
    `import {wingPlay} from '@egret/wing/runtime';
  await wingPlay({width:360,height:640, async setup(g,w) {
    w.scenes.register('menu',{async setup(g,w){ await g.image(w.asset('cover'),{x:5,y:5,width:25,height:25}); w.asset('shared'); }});
    w.scenes.register('mine',{setup(g,w){ w.asset('cave'); w.asset('shared'); }});
    await w.scenes.start('menu',g);
  }});`
  );
  return {
    write,
    build: () =>
      exportWechatMiniGameZip({
        projectDir,
        vendorDir: path.join(wing, 'vendor'),
        sdkPath: path.join(wing, 'public/runtime/wing-sdk.mjs')
      })
  };
}
const json = b => JSON.parse(strFromU8(b));
test('the exported title starts before later levels and a first read joins the correct group', async t => {
  const { build, write } = project(t);
  write('wechat.loading.json', {
    version: 1,
    stages: { two: ['castle-copy'], map: ['map'] },
    cdnBaseUrl: 'https://cdn.example.org/v1/'
  });
  const bytes = build(),
    entries = unzipSync(bytes),
    inspect = inspectWechatExport(bytes, { delivery: true });
  const plan = inspect.loading;
  assert.ok(plan?.startup.bytes > 0);
  const slots = json(entries['slots.weapp.json']).slots;
  const stage = id => plan.parts.find(p => slots[id].startsWith(p.root)).stage;
  for (const id of ['cover', 'shared', 'fallback', 'castle-copy']) assert.equal(stage(id), 'startup', id);
  assert.equal(stage('cave'), 'mine');
  assert.equal(stage('castle'), 'two');
  assert.equal(stage('map'), 'map');
  assert.equal(stage('levels/boss/mask'), 'boss');
  assert.equal(plan.cdn.mode, 'plan-only');
  assert.ok(plan.cdn.files.some(f => f.path === slots.cave));
  assert.equal(plan.startup.bytes + plan.stages.reduce((n, x) => n + x.bytes, 0), inspect.assetBytes);
  const check = await verify(bytes);
  assert.ok(check.ok, JSON.stringify(check.errors));
  assert.deepEqual(check.startupPackages, plan.startup.packages);
  assert.deepEqual(check.gameplayPackages, plan.startup.packages);
  assert.ok(check.startupAssets.includes(slots.cover));
  assert.equal(check.loadedSubpackages.length, plan.parts.length);
  const bundle = strFromU8(entries['wing-bundle.js']);
  entries['wing-bundle.js'] = strToU8(
    bundle +
      `
 module.exports=Promise.resolve(module.exports).then(async()=>{
   const host=GameGlobal.__WING_WECHAT_HOST__;
   const url=host.__WING_INLINE_BOOT__.slots.cave;
   const image=new host.Image();
   const loaded=new Promise((resolve,reject)=>{image.onload=resolve;image.onerror=reject;image.src=url;});
   const response=await host.fetch(url);
   await loaded;
   if(!(await response.arrayBuffer()).byteLength) throw Error('empty');
   await host.__WING_WECHAT_PACKS__.preload('two');
 });`
  );
  const lazy = await verify(zipSync(entries, { level: 0 }));
  assert.ok(lazy.ok, JSON.stringify(lazy.errors));
  assert.ok(lazy.gameplayPackages.includes(plan.stages.find(s => s.id === 'mine').packages[0]));
  assert.ok(!lazy.gameplayPackages.includes(plan.stages.find(s => s.id === 'boss').packages[0]));
  assert.ok(
    lazy.warnings.some(line => line.includes('mine')),
    JSON.stringify(lazy.warnings)
  );
  accountWechatStartup(inspect, lazy);
  assert.ok(plan.early.bytes > 0);
  assert.ok(!plan.cdn.files.some(f => f.path === slots.cave));
  const late = plan.parts.find(p => p.stage === 'boss');
  entries[late.root + 'game.js'] = strToU8('throw Error("bad level")');
  const broken = await verify(zipSync(entries, { level: 0 }));
  assert.equal(broken.ok, false);
  assert.match(broken.errors.join(), /bad level/);
});
test('invalid loading plans fail before delivery', t => {
  const { write, build } = project(t);
  for (const bad of [
    { version: 1, stages: { foo: ['unknown'] } },
    { version: 1, startup: ['../other'] },
    { version: 1, stages: { '../': [] } },
    { version: 1, cdnBaseUrl: 'http://cdn.example.org' }
  ]) {
    write('wechat.loading.json', bad);
    assert.throws(build);
  }
});

test('a failed lazy download can retry without stale callbacks or a second concurrent copy', async () => {
  const pending = [];
  const packs = createWechatPacks(
    {
      loadSubpackage(r) {
        pending.push(r);
      }
    },
    [
      { name: 'one', root: 'subpackages/a/', stage: 'forest' },
      { name: 'two', root: 'subpackages/b/', stage: 'forest' },
      { name: 'three', root: 'subpackages/c/', stage: 'forest' }
    ]
  );
  const round = packs.preload('forest');
  const read = packs.wait('subpackages/a/tree.png');
  assert.equal(pending.length, 2);
  pending[0].fail({ errMsg: 'network unavailable' });
  await Promise.all([assert.rejects(round, /network/), assert.rejects(read, /network/)]);
  pending[1].success();
  pending[2].success();
  const retry = packs.preload('forest');
  pending[0].success();
  pending[0].complete();
  assert.equal(pending.length, 4);
  pending[3].success();
  await retry;
  assert.equal(packs.wait('subpackages/a/tree.png'), undefined);
  await packs.preload('forest');
  assert.equal(pending.length, 4);
  await assert.rejects(packs.preload('not-a-stage'), /Unknown/);
});

test('a mismatched level root or eager bundle cannot pass the startup gate', async t => {
  const { build } = project(t);
  const entries = unzipSync(build());
  const game = json(entries['game.json']);
  const [, a, b] = game.subpackages;
  [a.root, b.root] = [b.root, a.root];
  const tamper = changes => verify(zipSync({ ...entries, ...changes }, { level: 0 }));
  const swapped = await tamper({ 'game.json': strToU8(JSON.stringify(game)) });
  assert.equal(swapped.ok, false);
  const start = strFromU8(entries['game.js']);
  const eager = start.replace(
    'const packs = globalThis.__WING_WECHAT_PACKS__',
    'for(const p of parts)p.stage="startup"; const packs = globalThis.__WING_WECHAT_PACKS__'
  );
  assert.notEqual(eager, start);
  assert.equal((await tamper({ 'game.js': strToU8(eager) })).ok, false);
});
test('one request can stop waiting, a reused image cannot report the old file and a failed native clip rejects play', async t => {
  const { build } = project(t);
  const entries = unzipSync(build());
  const bundle = strFromU8(entries['wing-bundle.js']);
  entries['wing-bundle.js'] = strToU8(
    bundle +
      `
 module.exports=Promise.resolve(module.exports).then(async()=>{
   const host=GameGlobal.__WING_WECHAT_HOST__;
   const slots=host.__WING_INLINE_BOOT__.slots;
   const events=[];
   const image=new host.Image();
   image.src=slots.cover;
   image.onload=()=>events.push(image.src);
   image.src=slots.cave;
   const last=[];
   const other=new host.Image();
   other.src=slots.cover;
   other.src=slots.cave;
   other.onload=()=>last.push(other.src);
   const reason=Error("stop");
   const already={aborted:true,reason};
   if(await host.fetch(slots['levels/boss/mask'],{signal:already}).catch(e=>e)!==reason)throw Error('ignored abort');
   const pack=host.__WING_WECHAT_PACKS__;
   const wait=pack.wait;
   let unlock;
   pack.wait=()=>new Promise(resolve=>{unlock=resolve});
   let handler;
   const signal={aborted:false,reason,addEventListener(name,fn){handler=fn},removeEventListener(){handler=null}};
   const pending=host.fetch(slots.castle,{signal}).catch(e=>e);
   signal.aborted=true;
   if(!handler)throw Error('no abort listener');
   handler();
   if(await pending!==reason||handler)throw Error('cancellation leak');
   unlock();
   pack.wait=wait;
   signal.aborted=false;
   const reading=host.fetch(slots.cover,{signal}).catch(e=>e);
   signal.aborted=true;
   handler?.();
   if(await reading!==reason||handler)throw Error('cancelled local read');
   const native=host.wx.createInnerAudioContext;
   host.wx.createInnerAudioContext=()=>{throw Error('allocation refused')};
   const sound=new host.Audio(slots.castle);
   let errors=0;
   sound.onerror=()=>errors++;
   const failure=await sound.play().catch(e=>e);
   host.wx.createInnerAudioContext=native;
   if(errors!==1||failure?.message!=='allocation refused')throw Error('lost audio error');
   if(last.length!==1||last[0]!==slots.cave)throw Error('late onload '+last.join());
   if(events.length!==1||events[0]!==slots.cave)throw Error('superseded image '+events.join());
 });`
  );
  const report = await verify(zipSync(entries, { level: 0 }));
  assert.equal(report.ok, true, JSON.stringify(report.errors));
  assert.ok(
    !report.gameplayPackages.includes(json(entries['wing-loading.json']).parts.find(p => p.stage === 'boss').name)
  );
});
test('unscoped startup calls, CDN prefixes and relative glTF siblings survive planning', t => {
  const { build, write } = project(t);
  write(
    'src/main.ts',
    `import { wingPlay } from '@egret/wing/runtime';
 await wingPlay({width:300,height:400,setup(g,w){w.asset('castle');w.asset('model');}});`
  );
  write('slots.json', {
    slots: [
      { id: 'castle', file: 'assets/castle.png', kind: 'sprite2d' },
      { id: 'model', file: 'assets/models/unit.gltf', kind: 'model3d' }
    ]
  });
  write('assets/models/unit.gltf', {
    asset: { version: '2.0' },
    images: [{ uri: 'tiles/unit.png' }],
    buffers: [{ uri: 'mesh.bin' }]
  });
  write('assets/models/tiles/unit.png', encodeRgbaToPng(1, 1, new Uint8Array([0, 60, 100, 255])));
  write('assets/models/mesh.bin', new Uint8Array([1, 3]));
  write('wechat.loading.json', {
    version: 1,
    stages: { army: ['model'] },
    cdnBaseUrl: 'https://static.example.org/Season%201'
  });
  const bytes = build();
  const entries = unzipSync(bytes),
    slots = json(entries['slots.weapp.json']).slots;
  assert.ok(slots.castle.startsWith('subpackages/assets/'));
  const root = path.posix.dirname(slots.model) + '/';
  assert.ok(entries[root + 'tiles/unit.png'] && entries[root + 'mesh.bin']);
  assert.ok(slots.model.startsWith('subpackages/assets_'));
  assert.equal(inspectWechatExport(bytes, { delivery: true }).loading.cdn.files.length, 0);
  write('wechat.loading.json', { version: 1, cdnBaseUrl: 'https://static.example.org/a//b' });
  assert.throws(build);
});

test('literal helper and prefetch-list references protect the first screen', t => {
  const { write, build } = project(t);
  write(
    'src/main.ts',
    `import {wingPlay} from '@egret/wing/runtime';
  await wingPlay({width:360,height:640,setup(g,w){
    const list=['cave','castle'];for(const id of list)w.asset(id);
    w.scenes.register('mine',{setup(g,w){w.asset('cave')}});
  }});`
  );
  const files = unzipSync(build()),
    slots = json(files['slots.weapp.json']).slots;
  assert.ok(slots.cave.startsWith('subpackages/assets/'));
  assert.ok(slots.castle.startsWith('subpackages/assets/'));
});

// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import {mkdir, mkdtemp, readFile, readdir, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {stageIosAssets} from './prepare-media.mjs';
import {readProject, stageAssets, writeReferenceAssets} from './packaged-assets.mjs';
import {createIosScene} from './scene.mjs';
import {openGame as openAssets} from './examples/packaged-assets.mjs';
import {createPlayerAssets} from '../project/player-text-assets.mjs';

test('native games can request portrait or landscape and the whole surface for the generated app', async () => {
  const source=await mkdtemp(path.join(tmpdir(),'egret-orientation-'));
  try {
    await writeFile(path.join(source,'main.mjs'),'export const entry=1;');
    for (const orientation of ['landscape','portrait',undefined]) {
      await writeFile(path.join(source,'project.json'),JSON.stringify({orientation}));
      assert.equal((await readProject(source)).orientation,orientation);
    }
    await writeFile(path.join(source,'project.json'),JSON.stringify({orientation:'diagonal'}));
    await assert.rejects(readProject(source),/orientation/);
    for (const dynamicViewport of [true,false,undefined]) {
      await writeFile(path.join(source,'project.json'),JSON.stringify({dynamicViewport}));
      assert.equal((await readProject(source)).dynamicViewport,dynamicViewport);
    }
    await writeFile(path.join(source,'project.json'),JSON.stringify({dynamicViewport:1}));
    await assert.rejects(readProject(source),/dynamicViewport/);
  } finally { await rm(source,{recursive:true,force:true}); }
});

test('prepare enumerates exact allowlisted assets and prevents path/case-conflicting staging', async () => {
  const dir=await mkdtemp(path.join(tmpdir(),'egret-ios-assets-'));
  try {
    const source=path.join(dir,'source'), target=path.join(dir,'target');
    await mkdir(source); await mkdir(target); await mkdir(path.join(source,'data'));
    await writeFile(path.join(source,'main.mjs'),'export const marker = true;');
    const files={'data/level.json':Buffer.from('白鹭😀'),'payload.bin':Buffer.alloc(270000,23)};
    for(const [name,bytes] of Object.entries(files)) await writeFile(path.join(source,name),bytes);
    const manifest=path.join(source,'project.json');
    const project = assets => writeFile(manifest,JSON.stringify({script:'main.mjs',assets}));
    await project(Object.keys(files));
    const plan=await readProject(source);
    assert.equal(plan.entry,path.join(source,'main.mjs'));
    await stageAssets(target,plan.assets);
    const table=JSON.parse(await readFile(path.join(target,'assets.json'),'utf8'));
    assert.deepEqual(Object.keys(table),Object.keys(files));
    for(const [name,bytes] of Object.entries(files)){
      const info=table[name];
      assert.equal(info.bytes,bytes.length);
      assert.equal(info.sha256,createHash('sha256').update(bytes).digest('hex'));
      assert.match(info.resource,/^asset-[a-f0-9]{64}\.data$/);
      assert.deepEqual(await readFile(path.join(target,info.resource)),bytes);
    }
    for(const names of [['../x'],['data/Level.json'],['payload.bin','PAYLOAD.BIN'],['main.mjs'],['project.json'],['con.txt']]){
      await project(names); await assert.rejects(readProject(source));
    }
  } finally {await rm(dir,{recursive:true,force:true});}
});

test('one immutable physical file serves identical aliases and model preparation requires explicit GLB names',async t=>{
  const root=await mkdtemp(path.join(tmpdir(),'egret-alias-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const out=path.join(root,'out');
  await mkdir(out);
  const names=['a.glb','b.bin','copy.glb'];
  for (const key of ['main.mjs',...names]) await writeFile(path.join(root,key),'opaque bytes');
  const project=async nativeModels=>{
    await writeFile(path.join(root,'project.json'),JSON.stringify({assets:names,nativeModels}));
    return readProject(root,true);
  };
  for (const names of [['a.glb','a.glb'],['A.glb'],['b.bin'],[3],{}]) await assert.rejects(project(names));
  assert.equal((await project(undefined)).nativeModels,undefined);
  await assert.rejects(project(null));
  const {assets}=await project(['a.glb']);
  assert.equal((await readProject(root)).nativeModels,undefined);
  assert.deepEqual(assets.map(row=>Boolean(row.model)),[true,false,false]);
  await stageIosAssets(out,assets);
  const manifest=JSON.parse(await readFile(path.join(out,'assets.json')));
  assert.deepEqual(Object.keys(manifest),names);
  const digest=createHash('sha256').update('opaque bytes').digest('hex');
  assert.deepEqual((await readdir(out)).sort(),['asset-'+digest+'.data','assets.json']);
  for (const row of Object.values(manifest)) {
    assert.equal(row.resource,'asset-'+digest+'.data');
    assert.equal(row.sha256,digest);
    assert.equal(await readFile(path.join(out,row.resource),'utf8'),'opaque bytes');
  }
});

function harness(files){
  let scene;
  const values=new Map(), held=new Map(), canceled=[];
  const native={
    upload(){throw Error('No upload expected');},
    readText(id,name){return read(id,name,'text');},
    readBytes(id,name){return read(id,name,'bytes');},
    openChunks(id,name){held.set(id,{name,offset:0}); return chunk(id);},
    nextChunk:chunk,
    takeTextResult(id){const value=values.get(id); values.delete(id);return value;},
    cancelReadText(id){canceled.push(id);held.delete(id);values.delete(id);}
  };
  function read(id,name,kind){
    setImmediate(()=>{
      if(canceled.includes(id))return;
      const bytes=files[name];
      if(!bytes) return scene.textResult(id,'NotFoundError');
      if(bytes.length>256*1024) return scene.textResult(id,'RangeError');
      values.set(id,kind==='text'?bytes.toString('utf8'):bytes.toString('base64'));scene.textResult(id,'');
    });return true;
  }
  function chunk(id){
    setImmediate(()=>{
      const r=held.get(id);
      if(!r)return;
      const bytes=files[r.name];
      if(!bytes){held.delete(id);return scene.textResult(id,'NotFoundError');}
      if(r.offset===bytes.length){held.delete(id);return scene.textResult(id,'eof');}
      const part=bytes.subarray(r.offset,r.offset+65536); r.offset+=part.length;
      values.set(id,part.toString('base64'));scene.textResult(id,'');
    });return true;
  }
  return {native,canceled,held,scene(open){scene=createIosScene(native,open);return scene;}};
}

test('asset-driven game opens and captures EGR2 with level bytes, manifest errors and cancellation use the shared host',async()=>{
  const dir=await mkdtemp(path.join(tmpdir(),'egret-ios-reference-'));
  try {
    await writeReferenceAssets(dir);
    const table=JSON.parse(await readFile(path.join(dir,'assets.json'),'utf8'));
    const files=Object.fromEntries(await Promise.all(Object.entries(table).map(async ([name,meta])=>[name,await readFile(path.join(dir,meta.resource))])));
    const h=harness(files), scene=h.scene(openAssets);
    await scene.start();assert.equal(scene.publish(),true);
    assert.equal(Buffer.from(scene.frame(0)).subarray(0,4).toString(),'EGR2');
    const closed=await scene.close();
    assert.equal(closed.assetReceipt.label,'白鹭😀');
    assert.equal(closed.assetReceipt.bytes,262147);
    assert.equal(closed.assetReceipt.chunks,5);
    assert.equal(closed.assetReceipt.missing,true);
    assert.equal(closed.assetReceipt.retried,true);
    assert.equal(h.held.size,0);
    assert.ok(h.canceled.length>=2);
  } finally {await rm(dir,{recursive:true,force:true});}
});

test('closing while an asset read is active rejects the opening and retires the request',async()=>{
  const h=harness({'sample':Buffer.from('test')});
  let readStarted;
  const started=new Promise(resolve=>{readStarted=resolve;});
  const scene=h.scene(async host=>{
    const read=host.assets.readBytes('sample'); readStarted(); await read;
    throw Error('Late read should not settle');
  });
  const opening=scene.start(); await started;const closing=scene.close();
  await Promise.all([assert.rejects(opening,error=>error.name==='AbortError'),assert.rejects(closing,error=>error.name==='AbortError')]);
  assert.equal(h.canceled.length,1);
  scene.textResult(1,''); // stale native completion cannot open a retired game
});

test('JSC without atob or the modern typed array codec decodes bounded bytes',async()=>{
  const previous=globalThis.atob, modern=Uint8Array.fromBase64;
  const lifetime=new AbortController();
  try{
    globalThis.atob=undefined; Uint8Array.fromBase64=undefined;
    const {assets,textResult}=createPlayerAssets({readBytes(){return true;},takeTextResult(){return 'ABP/gA==';},cancelReadText(){}},lifetime.signal);
    const pending=assets.readBytes('sample');textResult(1,'');
    assert.deepEqual(await pending,new Uint8Array([0,19,255,128]));
  } finally {globalThis.atob=previous; Uint8Array.fromBase64=modern;}
});

// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { Scene3D, createPerspectiveCamera3D, loadGltf3D } from '@egret/engine/world3d';
import { makeGateGlb } from '../examples/portable-model/prepare.mjs';
import { preparePortableGlb, preparePortableGlbFile } from './prepare-portable-glb.mjs';
import { loadPortableGlb } from './portable-model.mjs';
import { createPortableWorld3D } from './portable-world3d.mjs';
import { createPortableScene } from './portable-scene.mjs';

const source = makeGateGlb();
const compiled = preparePortableGlb(source);
const assetName = 'gate.egret-model';
const hash = bytes => createHash('sha256').update(bytes).digest('hex');

function editDocument(glb, edit) {
  const jsonSize = glb.readUInt32LE(12);
  const doc = JSON.parse(glb.subarray(20, 20 + jsonSize));
  edit(doc);
  const json = Buffer.from(JSON.stringify(doc));
  const size = Math.ceil(json.length / 4) * 4;
  const out = Buffer.concat([glb.subarray(0,20), json, Buffer.alloc(size - json.length,32), glb.subarray(20 + jsonSize)]);
  out.writeUInt32LE(out.length,8);
  out.writeUInt32LE(size,12);
  return out;
}

function withSampler(glb, sampler) {
  return editDocument(glb, doc => {
    doc.samplers = [sampler];
    doc.textures[0].sampler = 0;
  });
}

test('offline JPEG decoding is opt-in, budgeted and preserves the decoded page bytes', async () => {
  // The injected decoder stands in for the build host. The full duel uses real JPEGs.
  const input = editDocument(source, doc => { doc.images[0].mimeType = 'image/jpeg'; });
  const original = hash(input);
  assert.throws(() => preparePortableGlb(input), /offline decoder/);
  const pixels = Uint8Array.of(128, 64, 192, 255);
  let calls = 0;
  const bytes = preparePortableGlb(input, { decodeJpeg(encoded, budget) {
    calls++;
    assert.ok(encoded.length > 0 && budget > 4 && budget < 8 * 1024 * 1024);
    return { width: 1, height: 1, rgba: pixels };
  } });
  assert.equal(calls, 1);
  assert.equal(hash(input), original);
  const model = await loadPortableGlb({ async *readChunks() { yield bytes; } }, assetName);
  try { assert.deepEqual([...model.pages[0].pixels()], [...pixels]); }
  finally { model.dispose(); }
  for (const [width, height, rgba] of [[4097, 1, pixels], [2, 1, pixels], [0, 0, new Uint8Array()]]) {
    assert.throws(() => preparePortableGlb(input, { decodeJpeg: () => ({ width, height, rgba }) }), /invalid or oversized/);
  }
});

test('reject unsupported samplers during preparation and loading, before first draw', async () => {
  const sampler = {wrapS:33071};
  assert.throws(() => preparePortableGlb(withSampler(source,sampler)), /texture sampler/);
  const obsolete = withSampler(compiled,sampler);
  await assert.rejects(loadPortableGlb({async *readChunks() { yield obsolete; }},assetName), /texture sampler/);
  assert.doesNotThrow(() => preparePortableGlb(withSampler(source,{wrapS:10497,wrapT:10497,magFilter:9729,minFilter:9987})));
});

test('v8 explicit GLB sampler admission preserves the authored texture use and original strict defaults',async()=>{
  const changed=withSampler(source,{wrapS:33071,wrapT:33648,magFilter:9728,minFilter:9728});
  const bytes=preparePortableGlb(changed,{composableSamplers:true});
  await assert.rejects(loadPortableGlb({async *readChunks(){yield bytes;}},assetName),/texture sampler/);
  const model=await loadPortableGlb({async *readChunks(){yield bytes;}},assetName,{composableSamplers:true});
  try{
    const texture=model.textures[0];assert.equal(texture.wrapS,'clamp');assert.equal(texture.wrapT,'mirror');
    assert.equal(texture.magFilter,'nearest');assert.equal(texture.minFilter,'nearest');assert.equal(texture.mipmaps,false);
  }finally{model.dispose();}
  assert.throws(()=>preparePortableGlb(withSampler(source,{wrapS:0}),{composableSamplers:true}),/texture sampler/);
});
test('v15 GLB preparation and loading admit only a finite authored base-color UV0 transform',async()=>{
  const khr='KHR_texture_transform',extension={offset:[0.25,-0.125],scale:[2,1.5],rotation:0.5,texCoord:0};
  const input=editDocument(source,doc=>{
    doc.extensionsUsed=[khr];doc.extensionsRequired=[khr];
    doc.materials[0].pbrMetallicRoughness.baseColorTexture.extensions={[khr]:extension};
  });
  assert.throws(()=>preparePortableGlb(input),/extensions.*outside/);
  const prepared=preparePortableGlb(input,{composableUvTransform:true});
  const assets={async *readChunks(){yield prepared;}};
  await assert.rejects(loadPortableGlb(assets,assetName),/texture sampler/);
  const model=await loadPortableGlb(assets,assetName,{composableUvTransform:true});
  try{
    const map=model.materials.find(material=>material.map).map;
    assert.deepEqual(Array.from(map.offset),extension.offset);
    assert.deepEqual(Array.from(map.repeat),extension.scale);
    assert.equal(map.rotation,-extension.rotation);
    assert.ok(model.pages.some(page=>page.source===map.source));
    const scene=new Scene3D(),camera=createPerspectiveCamera3D({aspect:1.5}).setPosition(0,0,4);
    scene.addChild(model.scene);
    const packet=new Uint8Array(24),v=new DataView(packet.buffer);
    [0x32524745,0,320,192,0,0].forEach((n,i)=>v.setUint32(4*i,n,true));
    const pages=new Map(model.pages.map(page=>[page.source,page.slot]));
    const world=createPortableWorld3D(()=>({scene,camera}),{composableWorld3D:true,residentGeometry:true,streamGeometry:true,composableUvTransform:true});
    const encoded=world.encode(packet,pages,1,-1),header=new DataView(encoded.buffer),aux=header.getUint32(16,true)>>>16;
    const start=encoded.byteLength-header.getUint32(8,true)-aux;
    assert.equal(header.getUint32(start+16,true),0x31545655);
  }finally{model.dispose();}
  for(const patch of [{scale:[1,2,3]},{offset:[null,0]},{texCoord:1},{texCoord:null},{rotation:Infinity},{unsupported:true}]){
    const invalid=editDocument(input,doc=>Object.assign(doc.materials[0].pbrMetallicRoughness.baseColorTexture.extensions[khr],patch));
    assert.throws(()=>preparePortableGlb(invalid,{composableUvTransform:true}),/UV0|base-color.*transform/);
  }
  assert.doesNotThrow(()=>preparePortableGlb(editDocument(source,doc=>{doc.materials[0].pbrMetallicRoughness.baseColorTexture.extensions={};})));
  const secondary=editDocument(input,doc=>{
    doc.materials[0].normalTexture={index:0,extensions:{[khr]:{offset:[.2,.3]}}};
  });
  assert.throws(()=>preparePortableGlb(secondary,{composableUvTransform:true}),/secondary.*transform/);
  const forged=editDocument(prepared,doc=>{
    doc.materials[0].normalTexture={index:0,extensions:{[khr]:{offset:[.2,.3]}}};
  });
  await assert.rejects(loadPortableGlb({async *readChunks(){yield forged;}},assetName,{streamGeometry:true,composableUvTransform:true}),/secondary.*transform/);
});
test('the exported model scene and original material draw directly through the portable profile', async () => {
  const model = await loadPortableGlb({async *readChunks() { yield compiled; }},assetName);
  try {
    const scene = new Scene3D();
    scene.addChild(model.scene);
    const camera = createPerspectiveCamera3D();
    camera.setPosition(0,0,4);
    const hud = Buffer.alloc(24);
    hud.write('EGR2'); hud.writeUInt32LE(160,8); hud.writeUInt32LE(120,12);
    const bindings = new Map(model.pages.map(page => [page.source,page.slot]));
    const packet = createPortableWorld3D(() => ({scene,camera})).encode(hud,bindings);
    assert.equal(Buffer.from(packet).toString('ascii',0,4),'E3D2');
  } finally { model.dispose(); }
});

test('a live model releases its transient input and load session', { skip: !globalThis.gc }, async () => {
  const references = {};
  async function open() {
    const bytes = new Uint8Array(compiled);
    references.input = new WeakRef(bytes.buffer);
    references.control = new WeakRef(new ArrayBuffer(bytes.length));
    const gltf = await loadGltf3D(bytes,{decodeImage({bytes: image}) {
      return {width:8,height:8,data:image.slice(12)};
    }});
    const signal = new AbortController().signal;
    references.signal = new WeakRef(signal);
    const portable = await loadPortableGlb({async *readChunks() { yield compiled; }},assetName,{signal});
    return [gltf,portable];
  }
  const models = await open();
  try {
    for (let attempt = 0; attempt < 8; attempt++) {
      await new Promise(resolve => setImmediate(resolve));
      globalThis.gc();
    }
    for (const [name, ref] of Object.entries(references)) assert.equal(ref.deref(),undefined,name);
    for (const model of models) assert.equal(model.geometries[0].vertexCount,9409);
    assert.equal(models[1].pages[0].pixels().length,256);
  } finally { for (const model of models) model.dispose(); }
});

function nativeFile(bytes, completion, holdAt) {
  const active = new Map(), rejected = [];
  let held;
  function pull(request) {
    request.inFlight = true;
    if (holdAt === request.offset) { held?.(); return true; }
    setImmediate(() => {
      request.inFlight = false;
      if (!active.has(request.id)) { completion(request.id, ''); return; }
      const part = bytes.subarray(request.offset, request.offset + 65536);
      request.offset += part.length;
      request.result = part.toString('base64');
      if (!part.length) active.delete(request.id);
      completion(request.id, part.length ? '' : 'eof');
    });
    return true;
  }
  return { active, rejected, whenHeld: new Promise(resolve => { held = resolve; }), bridge: {
    openChunks(id, name) {
      assert.equal(name, assetName);
      const request = { id, offset: 0 };
      active.set(id, request);
      return pull(request);
    },
    nextChunk(id) { return pull(active.get(id)); },
    takeTextResult(id) { return active.get(id)?.result; },
    cancelReadText(id) {
      const request = active.get(id);
      if (request) rejected.push([request.offset, request.inFlight]);
      active.delete(id);
    }
  } };
}

test('preparing a model preserves source bytes, replaces embedded PNG and produces a single bounded input', async () => {
  assert.ok(source.length > 256*1024);
  assert.ok(compiled.length > 256*1024);
  assert.equal(compiled.includes(Buffer.from('89504e470d0a1a0a','hex')), false);
  assert.deepEqual(preparePortableGlb(source), compiled);
  const dir = await mkdtemp(path.join(tmpdir(), 'egret-prepared-model-'));
  try {
    const original = path.join(dir, 'gate.glb'), output = path.join(dir,assetName);
    await writeFile(original, source);
    assert.deepEqual(await preparePortableGlbFile(original,output), {
      assets: [assetName], bytes: compiled.length, sha256: hash(compiled), sourceSha256: hash(source)
    });
    await assert.rejects(preparePortableGlbFile(original,output), {code:'EEXIST'});
    assert.deepEqual(await readFile(original),source);
    assert.deepEqual(await readFile(output),compiled);
    const bad = source.slice().map(value => value);
    const marker = Buffer.from('image/png'), offset = bad.indexOf(marker);
    bad.write('image/jpg',offset);
    assert.throws(() => preparePortableGlb(bad), /embedded PNG/);
    assert.throws(() => preparePortableGlb(source.subarray(0,source.length-3)), /GLB/);
  } finally { await rm(dir,{recursive:true,force:true}); }
});

test('cancel the outstanding third pull, retry and close the actual textured GLB owner', async () => {
  let scene, model, progress = [];
  const file = nativeFile(compiled,(id,status) => scene.textResult(id,status));
  const uploads = [];
  scene = createPortableScene({ ...file.bridge, upload(slot,w,h,buffer,worldColor) {
    uploads.push([slot,w,h,new Uint8Array(buffer).slice(0,4).join(','),worldColor]); return true;
  } }, async ({assets}) => {
    const cancel = new AbortController(), reason = new Error('Leave model');
    await assert.rejects(loadPortableGlb(assets,assetName,{ signal:cancel.signal,onProgress(count) {
      if (count === 131072) Promise.resolve().then(() => cancel.abort(reason));
    } }), cause => cause === reason);
    model = await loadPortableGlb(assets,assetName,{firstPage:17,onProgress:(read,total) => progress.push([read,total])});
    return {width:160,height:120,pages:model.pages,capture() {},close:() => model.dispose()};
  });
  await scene.start();
  try {
    assert.deepEqual(file.rejected,[[131072,true]]);
    assert.equal(file.active.size,0);
    assert.equal(progress.length, Math.ceil(compiled.length/65536));
    assert.deepEqual(progress.at(-1),[compiled.length,compiled.length]);
    assert.equal(model.geometries[0].vertexCount,9409);
    assert.equal(model.geometries[0].drawCount,55296);
    assert.equal(model.materials[0].map.source,model.pages[0].source);
    assert.equal(scene.publish(),true);
    assert.deepEqual(uploads,[[17,8,8,'232,40,24,255',true]]);
  } finally { await scene.close(); }
  assert.ok(model.geometries[0].isDisposed && model.textures[0].isDisposed);
  assert.throws(() => model.pages[0].pixels(),/disposed/);
  model.dispose();
});

test('closing while reading the second segment drops an in-flight model before page publication', async () => {
  let scene;
  const file = nativeFile(compiled,(id,status) => scene.textResult(id,status),65536);
  scene = createPortableScene({ ...file.bridge, upload() { assert.fail('closing model published'); } },
    async ({assets}) => { await loadPortableGlb(assets,assetName); assert.fail('closing model opened'); });
  const opening = scene.start();
  await file.whenHeld;
  const closing = scene.close();
  await Promise.all([assert.rejects(opening,{name:'AbortError'}),assert.rejects(closing,{name:'AbortError'})]);
  scene.textResult(1,''); // Late vendor callback after the session closed.
  assert.deepEqual(file.rejected,[[65536,true]]);
  assert.equal(file.active.size,0);
  assert.throws(() => scene.publish(), /unavailable/);
});

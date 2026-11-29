// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {Bitmap, copyImageData2DPixels, createAssetRef, createAssetType, createEngine,
  createImageData2D, createTexture, isImageData2D, isTexture} from '@egret/engine';
import {createIosScene} from './scene.mjs';

test('iOS decode takes only the encoded view and publishes owned engine pixels', async () => {
  let images, calls=0;
  const decoded = Uint8Array.of(200,120,60,127);
  const scene = createIosScene({decodeImage(buffer) {
    calls++;
    assert.deepEqual([...new Uint8Array(buffer)],[1,2]);
    return {width:1,height:1,pixels:decoded};
  }}, host => {
    images=host.images;
    return {width:8,height:8,pages:[],capture(){},close(){}};
  });
  await scene.start();
  try {
    assert.ok(images, 'the decoder must be available on the portable host');
    const result = images.decode(Uint8Array.of(9,1,2,8).subarray(1,3));
    decoded.fill(0);
    assert.ok(isImageData2D(result));
    assert.deepEqual([...copyImageData2DPixels(result)],[200,120,60,127]);
    assert.equal(result.alphaMode,'straight');
    assert.equal(result.origin,'top-left');
    assert.throws(()=>images.decode('file:///image.png'),TypeError);
    assert.throws(()=>images.decode(new Uint8Array()),RangeError);
    assert.throws(()=>images.decode(new Uint8Array(16*1024*1024+1)),RangeError);
    const abort=new AbortController();
    abort.abort();
    assert.throws(()=>images.decode(Uint8Array.of(1),abort.signal),error => error === abort.signal.reason);
    assert.equal(calls,1);
  } finally { await scene.close(); }
  assert.throws(()=>images.decode(Uint8Array.of(1)),{name:'AbortError'});
  assert.equal(calls,1);
});

test('page revisions bind genuine bitmap leases, preserve previous bytes and restore the latest pixels', async () => {
  const seed=createImageData2D({width:2,height:2,pixels:Uint8Array.from({length:16},(_,i)=>i)});
  const patch=createImageData2D({width:1,height:2,pixels:Uint8Array.of(21,22,23,24,31,32,33,34)});
  const expected=[0,1,2,3,21,22,23,24,8,9,10,11,31,32,33,34];
  let images, first, revised, change, disposals=0;
  const uploads=[];
  const scene=createIosScene({
    decodeImage:()=>null, release:()=>true,
    upload(slot,width,height,buffer) {uploads.push({slot,width,height,bytes:[...new Uint8Array(buffer)]}); return true;}
  },async host=>{
    images=host.images;
    assert.ok(images, 'a portable game must be able to publish immutable page revisions');
    first=images.page(7,seed);
    assert.throws(()=>images.page(0,seed));
    assert.throws(()=>images.page(7,{...seed}));
    assert.throws(()=>images.updateRegion(first,2,0,patch));
    assert.throws(()=>images.updateRegion(first,0,0.5,patch));
    revised=images.updateRegion(first,1,0,patch);
    assert.ok(isImageData2D(revised.source));
    assert.notEqual(first.source,revised.source);
    assert.deepEqual([...revised.pixels()],expected);
    revised.pixels().fill(255);
    assert.deepEqual([...first.pixels()],Array.from({length:16},(_,i)=>i));
    const engine=await createEngine({host});
    const scope=engine.createScope(), type=createAssetType('ios.dynamic.image',isTexture);
    engine.assets.register(type,{load(ref){return createTexture(ref.id==='initial'?first.source:revised.source);},
      dispose(texture){texture.dispose(); disposals++;}});
    const [a,b]=await engine.createAssetGroup(scope,['initial','revised'].map(key=>createAssetRef(type,key))).ready;
    const sprite=scope.use(new Bitmap(a));
    engine.stage.addChild(sprite);
    let pages=Object.freeze([first]);
    change=()=>{sprite.textureLease=b; pages=Object.freeze([revised]);};
    return {width:8,height:8,pages,currentPages:()=>pages,
      capture:()=>engine.captureSharedFrame({width:8,height:8,clearAlpha:1}),
      async close(){try {scope.dispose();} finally {await engine.dispose();}}};
  });
  try {
    await scene.start();
    assert.ok(scene.publish());
    assert.equal(new Uint8Array(scene.frame(0))[24],7);
    change();
    assert.equal(new Uint8Array(scene.frame(1))[24],7);
    scene.pause();
    assert.ok(scene.publish());
    scene.resume();
    assert.equal(new Uint8Array(scene.frame(2))[24],7);
    assert.deepEqual(uploads,[
      {slot:7,width:2,height:2,bytes:Array.from({length:16},(_,i)=>i)},
      {slot:7,width:2,height:2,bytes:expected},{slot:7,width:2,height:2,bytes:expected}
    ]);
  } finally { await scene.close(); }
  assert.equal(disposals,2);
  assert.throws(()=>images.updateRegion(first,0,0,patch),{name:'AbortError'});
});

test('ImageIO decodes original PNG and oriented JPEG fixtures and refuses invalid images',
  {skip:process.platform!=='darwin'},()=>{
    const folder=mkdtempSync(join(tmpdir(),'egret-imageio-'));
    try {
      const executable=join(folder,'image-test');
      execFileSync('xcrun',['--sdk','macosx','clang','-fobjc-arc','-Wall','-Werror',
        'test-image-decoder.m','app/ImageDecoder.m','-framework','ImageIO','-framework','CoreGraphics',
        '-framework','Foundation','-framework','Accelerate','-framework','JavaScriptCore','-o',executable],{cwd:import.meta.dirname});
      execFileSync(executable);
    } finally { rmSync(folder,{recursive:true,force:true}); }
  });

// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {mkdir,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {PNG} from 'pngjs';
import {CubeTexture3D,Scene3D,Texture3D,loadGltf3D} from '@egret/engine/world3d';
import {createNativeWorldPageRegistry} from '../project/native-world-pages.mjs';
import {createPortableScene} from '../project/portable-scene.mjs';
import {baseColors} from './prepare-astc.mjs';
import {model,writeAstcFixtures} from './astc-metal-fixtures.mjs';

test('only internal GLB base colors are considered, independently of mesh buffers',()=>{
  const {file}=model();
  const rewrite=(from,to)=>{
    const input=Buffer.from(file);
    const offset=input.indexOf(from);
    assert.ok(offset>=0);
    input.write(to,offset);
    return input;
  };
  const [{offset,length}]=baseColors(file);
  assert.equal(file.toString('ascii',offset+1,offset+4),'PNG');
  assert.ok(length>0);
  assert.deepEqual(baseColors(file.subarray(0,-1)),[]);
  assert.deepEqual(baseColors(rewrite('"bufferView":2','"bufferView":8')),[]);
  assert.deepEqual(baseColors(rewrite('"buffer":0,"byteOffset":60','"buffer":1,"byteOffset":60')),[]);
  assert.deepEqual(baseColors(rewrite('"byteOffset":60','"byteOffset":99')),[]);
  assert.deepEqual(baseColors(rewrite('"baseColorTexture"','"otherTextureHere"')),[]);
});

test('the iOS cache sees only registry-owned exclusive base colors, including after role changes',async()=>{
  const {file,data}=model(),registry=createNativeWorldPageRegistry({exclusiveWorld:true});
  const gltf=await loadGltf3D(new Uint8Array(file),{decodeImage({bytes}){
    const image=PNG.sync.read(Buffer.from(bytes));
    return {width:image.width,height:image.height,data:new Uint8Array(image.data)};
  }});
  const scene=new Scene3D();
  scene.addChild(gltf.scene);
  const material=gltf.materials[0],source=material.map.source;
  const cube=new CubeTexture3D(Array(6).fill(source));
  const linear=new Texture3D(source,{colorSpace:'linear'});
  const calls=[];
  const bridge={
    uploadMaterial(slot,w,h,bytes){
      assert.deepEqual([slot,w,h],[1,256,256]);
      assert.deepEqual(Buffer.from(bytes),data);
      calls.push('astc');
      return 87408;
    },
    upload(slot){calls.push('raw'+slot);return true;},
    release(){return true;}
  };
  const player=async(platform,host,owner=registry)=>{
    const game=createPortableScene(host,async()=>({width:32,height:32,
      pages:[...owner.capture(scene),{slot:2,width:256,height:256,source:{},worldColor:true,pixels:()=>data}],
      capture(){},close(){}}),platform);
    try{await game.start();assert.ok(game.publish());}
    finally{await game.close();}
    return calls.splice(0);
  };
  try{
    const shared=createNativeWorldPageRegistry();
    try {
      // Without separate HUD slots the same source can be sampled in 2D.
      assert.equal(shared.capture(scene)[0].source,source);
      assert.deepEqual(await player('iOS',bridge,shared),['raw1','raw2']);
    } finally {shared.dispose();}
    assert.deepEqual(await player('iOS',bridge),['astc','raw2']);
    assert.deepEqual(await player('Android',bridge),['raw1','raw2']);
    assert.deepEqual(await player('iOS',{...bridge,uploadMaterial:undefined}),['raw1','raw2']);
    scene.environment=cube;
    assert.deepEqual(await player('iOS',bridge),['raw1','raw2']);
    scene.environment=undefined;
    material.normalMap=linear;
    assert.deepEqual(await player('iOS',bridge),['raw1','raw2']);
    material.normalMap=undefined;
    assert.deepEqual(await player('iOS',bridge),['astc','raw2']);
  }finally{registry.dispose();cube.dispose();linear.dispose();gltf.dispose();}
});

test('macOS produces complete bounded ASTC chains and independent Wing base hashes',
    {skip:process.platform!=='darwin'},async()=>{
  const dir=await mkdtemp(join(tmpdir(),'egret-astc-test-'));
  try{
    const resources=join(dir,'resources');
    await mkdir(resources);
    await writeAstcFixtures(dir,resources);
  }finally{await rm(dir,{recursive:true,force:true});}
});

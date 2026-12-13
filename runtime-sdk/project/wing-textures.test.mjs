// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import { Geometry3D, Mesh3D, Scene3D, Texture3D, createStandardMaterial3D } from '@egret/engine/world3d';
import { createWingTextures } from './wing-textures.mjs';

function texture(width,colorSpace) {
  const data=new Uint8Array(width*width*4);
  return new Texture3D({width,height:width,data},{colorSpace});
}

test('Wing reserves mip and linear data views before publishing the world and restores full detail when it fits',()=>{
  const events=new Set(),scene=new Scene3D();
  const use=createWingTextures(name=>events.add(name));
  function add() {
    const material=createStandardMaterial3D({
      map:texture(1536,'srgb'),normalMap:texture(1024,'linear'),metallicRoughnessMap:texture(1024,'linear')
    });
    return scene.addChild(new Mesh3D(new Geometry3D(),material));
  }
  const a=add(),b=add(),shared=a.material.normalMap;
  const copy=scene.addChild(new Mesh3D(a.geometry,a.material.clone()));
  const changes=new Map();
  const record=(material,key,value)=>{
    if (!changes.has(material)) changes.set(material,new Map());
    changes.get(material).set(key,value);
  };
  try {
    // The raw 34 MiB fits. Its full-resolution native views cost over 61 MiB.
    use.plan(scene,record);
    assert.deepEqual([...events],['texture-mip-budget']);
    const mip=changes.get(a.material).get('normalMap');
    assert.equal(mip.source.width,512);
    assert.equal(mip.colorSpace,'linear');
    assert.equal(changes.get(copy.material).get('normalMap'),mip);
    assert.equal(a.material.normalMap,shared);
    assert.equal(shared.source.width,1024);
    changes.clear();
    use.apply(record);
    assert.equal(changes.get(a.material).get('normalMap'),mip);
    changes.clear();
    use.plan(scene,record);
    assert.equal(changes.get(a.material).get('normalMap'),mip);
    shared.source.data.fill(220);
    shared.touch();
    changes.clear();
    use.plan(scene,record);
    const updated=changes.get(a.material).get('normalMap');
    assert.notEqual(updated.source,mip.source);
    assert.equal(updated.source.data[0],220);
    scene.removeChild(b);
    changes.clear();
    use.plan(scene,record);
    assert.equal(changes.size,0);
  } finally {
    for (const node of [a,b,copy]) {
      const {map,normalMap,metallicRoughnessMap}=node.material;
      for (const resource of [node.geometry,node.material,map,normalMap,metallicRoughnessMap])
        if (!resource.isDisposed) resource.dispose();
    }
  }
});

test('Wing encodes dynamic linear color as sRGB while sharing raw data and preserving alpha',()=>{
  const events=new Set(),scene=new Scene3D(),adapter=createWingTextures(key=>events.add(key));
  const fog=texture(1,'linear');
  fog.source.data.set([0,64,255,73]);
  fog.offset.set([.25,.5]);
  const material=createStandardMaterial3D({map:fog,emissiveMap:fog,normalMap:fog});
  const mesh=scene.addChild(new Mesh3D(new Geometry3D(),material));
  const swaps=new Map();
  const record=(_,key,value)=>swaps.set(key,value);
  try {
    adapter.plan(scene,record);
    const converted=swaps.get('map');
    assert.equal(converted.colorSpace,'srgb');
    assert.equal(swaps.get('emissiveMap'),converted);
    assert.equal(swaps.has('normalMap'),false);
    assert.deepEqual([...converted.source.data],[0,137,255,73]);
    assert.deepEqual([...converted.offset],[.25,.5]);
    assert.equal(fog.colorSpace,'linear');
    assert.deepEqual([...fog.source.data],[0,64,255,73]);
    const version=converted.version;
    adapter.plan(scene,record);
    assert.equal(swaps.get('map'),converted);
    assert.equal(converted.version,version);
    fog.source.data.set([128,0,0,139]);
    fog.touch();
    swaps.clear();
    adapter.plan(scene,record);
    assert.equal(swaps.get('map'),converted);
    assert.ok(converted.version>version);
    assert.deepEqual([...converted.source.data],[188,0,0,139]);
    assert.ok(events.has('linear-color-to-srgb'));
  } finally {
    mesh.geometry.dispose();
    material.dispose();
    fog.dispose();
  }
});

test('Wing fits each native page before converting linear mip pixels to sRGB',()=>{
  const scene=new Scene3D(),events=new Set(),adapter=createWingTextures(key=>events.add(key));
  const image={width:4096,height:1025,data:new Uint8Array(4096*1025*4)};
  image.data.fill(255,0,4);
  const color=new Texture3D(image,{colorSpace:'linear'});
  const clone=new Texture3D(image,{colorSpace:'linear'});
  const normal=new Texture3D({width:4097,height:1,data:new Uint8Array(4097*4)});
  const material=createStandardMaterial3D({map:color,emissiveMap:clone,normalMap:normal});
  const mesh=scene.addChild(new Mesh3D(new Geometry3D(),material));
  const swaps=new Map();
  try {
    adapter.plan(scene,(_,key,value)=>swaps.set(key,value));
    const mip=swaps.get('map').source;
    assert.equal(mip.width,2048);
    assert.equal(mip.height,512);
    assert.deepEqual([...mip.data.subarray(0,4)],[137,137,137,64]);
    assert.equal(swaps.get('emissiveMap').source,mip);
    assert.equal(swaps.get('normalMap').source.width,2048);
    assert.equal(swaps.get('normalMap').source.height,1);
    assert.equal(swaps.get('normalMap').colorSpace,'linear');
    assert.equal(normal.colorSpace,'srgb');
    assert.equal(color.source,image);
    assert.equal(image.data[0],255);
    assert.ok(events.has('texture-mip-budget'));
  } finally {
    mesh.geometry.dispose();
    material.dispose();
    color.dispose();
    clone.dispose();
    normal.dispose();
  }
});

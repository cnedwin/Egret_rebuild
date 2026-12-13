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

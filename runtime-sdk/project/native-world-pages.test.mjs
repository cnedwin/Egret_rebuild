// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import {Geometry3D,Material3D,Mesh3D,Scene3D,Texture3D} from '@egret/engine/world3d';
import {createNativeWorldPageRegistry} from './native-world-pages.mjs';

const pixel=(r=10,g=20,b=30)=>({width:1,height:1,data:Uint8Array.of(r,g,b,255)});
function mesh(material) {return new Mesh3D(new Geometry3D(),material);}

test('world pages track actual material texture source identity with both color/data uses and stable slots',()=>{
  const lifetime=new AbortController(),registry=createNativeWorldPageRegistry({signal:lifetime.signal,firstSlot:5,lastSlot:8});
  const scene=new Scene3D(),source=pixel();
  const color=new Texture3D(source),normal=new Texture3D(source,{colorSpace:'linear'});
  const material=new Material3D('standard',{map:color,normalMap:normal});
  const first=mesh(material);
  scene.addChild(first);
  const pages=registry.capture(scene);
  assert.equal(pages.length,1);
  assert.equal(pages[0].source,source);
  assert.equal(pages[0].slot,5);
  assert.equal(pages[0].worldColor,true);
  assert.equal(pages[0].worldData,true);
  assert.equal(registry.capture(scene),pages);
  const copy=pages[0].pixels();copy[0]=0;
  assert.equal(pages[0].pixels()[0],10);
  source.data[0]=77;color.touch();
  const updated=registry.capture(scene);
  assert.notEqual(updated,pages);
  assert.equal(updated[0].slot,5);
  assert.equal(updated[0].pixels()[0],77);
  assert.equal(pages[0].pixels()[0],10,'prior snapshot remains immutable across a retry');
  const replacement=pixel(99);
  material.map=new Texture3D(replacement);
  const split=registry.capture(scene);
  assert.equal(split.find(page=>page.source===source).slot,5);
  assert.equal(split.find(page=>page.source===source).worldColor,false);
  assert.equal(split.find(page=>page.source===replacement).slot,6);
  scene.removeChild(first);
  assert.deepEqual(registry.capture(scene),[]);
  lifetime.abort();
  assert.throws(()=>registry.capture(scene),{name:'AbortError'});
  assert.throws(()=>pages[0].pixels(),{name:'AbortError'});
});

test('registry refuses overflow or opaque resources without committing a partial source table',()=>{
  const registry=createNativeWorldPageRegistry({firstSlot:1,lastSlot:2,maxBytes:8});
  const scene=new Scene3D(),m=new Material3D('standard',{map:new Texture3D(pixel())});
  scene.addChild(mesh(m));const before=registry.capture(scene);
  const second=mesh(new Material3D('standard',{map:new Texture3D(pixel(9))}));
  scene.addChild(second);
  const both=registry.capture(scene);assert.equal(both.length,2);
  assert.equal(both[0],before[0]);
  const third=mesh(new Material3D('standard',{map:new Texture3D(pixel(7))}));
  scene.addChild(third);assert.throws(()=>registry.capture(scene),/page slot|byte budget/);
  assert.equal(registry.pages,both);
  scene.removeChild(third);
  second.material.map=new Texture3D({width:1,height:1});assert.throws(()=>registry.capture(scene),/CPU RGBA/);
  assert.equal(registry.pages,both);
  registry.dispose();
  assert.throws(()=>registry.capture(scene),/closed/);
});

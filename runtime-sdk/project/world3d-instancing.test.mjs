// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  InstancedMesh3D, Mesh3D, Scene3D, createBoxGeometry3D, createPerspectiveCamera3D, createStandardMaterial3D, createDirectionalLight3D
} from '@egret/engine/world3d';
import {createWorldProjectEncoder} from './world3d-frame.mjs';
import {createPortableWorld3D} from './portable-world3d.mjs';
import {createPortableScene} from './portable-scene.mjs';
import {createEngine} from '@egret/engine';
import {createAndroidPortableProject} from './portable-android.mjs';
import {createIosScene} from '../ios/scene.mjs';
import {createHarmonySession} from '../harmonyos/session.mjs';

const E3D9=0x39443345;
function hud(id) {
  const data=new Uint8Array(24),view=new DataView(data.buffer);
  [0x32524745,id,160,120,0,0].forEach((value,index)=>view.setUint32(index*4,value,true));
  return data;
}
function instancePacket(data) {
  const view=new DataView(data.buffer,data.byteOffset,data.byteLength);
  assert.equal(view.getUint32(0,true),E3D9);
  const u32=offset=>view.getUint32(offset,true);
  const sectionEnd=176+u32(172), count=u32(176);
  let cursor=180;
  const rows=[];
  for(let i=0;i<count;i++) {
    const [id,geometry,active,flags,matrixStart,matrixCount,colorStart,colorCount]=Array.from({length:8},(_,j)=>u32(cursor+j*4));
    cursor+=32;
    const floats=n=>Array.from({length:n},()=>{const value=view.getFloat32(cursor,true);cursor+=4;return value;});
    rows.push({id,geometry,active,flags,matrixStart,matrixCount,colorStart,colorCount,
      matrices:floats(matrixCount*16),colors:floats(colorCount*4)});
  }
  assert.equal(cursor,sectionEnd);
  const draws=u32(16)&65535,aux=u32(16)>>>16;
  const drawOffset=data.byteLength-u32(8)-aux-132*draws;
  assert.equal(drawOffset,sectionEnd+4+u32(sectionEnd));
  return {rowCount:count,rows,flags:u32(160),base:u32(164),batches:u32(168),draws,lightingBytes:aux,
    drawGroups:Array.from({length:draws},(_,i)=>u32(drawOffset+132*i+128))};
}
function sceneFixture(colorSize=4) {
  const scene=new Scene3D(),camera=createPerspectiveCamera3D({fov:60,near:.1,far:40}).setPosition(0,0,5);
  const geometry=createBoxGeometry3D(1,1,1),material=createStandardMaterial3D();
  const mesh=new InstancedMesh3D(geometry,material,4,colorSize);
  mesh.count=3;
  mesh.setTransformAt(0,[-1,0,0]);mesh.setTransformAt(1,[0,0,0]);mesh.setTransformAt(2,[1,0,0]);mesh.setTransformAt(3,[2,0,0]);
  mesh.setColorAt(1,.25,.5,.75);
  scene.addChild(mesh);
  const rigid=new Mesh3D(geometry,material);
  rigid.setPosition(0,-2,0);
  scene.addChild(rigid);
  return {scene,camera,mesh,rigid,geometry,material};
}

test('E3D9 sends separate bounded active changes and restores the exact rejected snapshot',()=>{
  const fixture=sceneFixture(),{scene,camera,mesh,geometry}=fixture;
  const encode=createWorldProjectEncoder({allowInstancing:true,allowStreaming:true});
  const first=instancePacket(encode(fixture,hud(0),new Map(),1,-1));
  assert.equal(first.flags&1,1);
  assert.equal(first.batches,1,'the rigid mesh and group share one geometry definition');
  assert.equal(first.rowCount,1);
  assert.equal(first.rows[0].id,mesh.id);
  assert.equal(first.rows[0].geometry,geometry.id);
  assert.equal(first.rows[0].active,3);
  assert.equal(first.rows[0].matrixCount,3);
  assert.equal(first.rows[0].colorCount,3);
  assert.deepEqual(first.rows[0].colors.slice(4,8),[.25,.5,.75,1]);
  assert.ok(first.drawGroups.includes(mesh.id) && first.drawGroups.includes(0));
  camera.setPosition(0,0,5.5);
  const cameraOnly=instancePacket(encode(fixture,hud(1),new Map(),1,0));
  assert.equal(cameraOnly.batches,0);
  assert.equal(cameraOnly.flags&1,0);
  assert.deepEqual([cameraOnly.rows[0].matrixStart,cameraOnly.rows[0].matrixCount,cameraOnly.rows[0].colorStart,cameraOnly.rows[0].colorCount],[0,0,0,0]);
  mesh.setTransformAt(1,[.25,0,0]);
  const m=instancePacket(encode(fixture,hud(2),new Map(),1,1)).rows[0];
  assert.deepEqual([m.matrixStart,m.matrixCount,m.colorCount],[1,1,0]);
  mesh.setColorAt(2,.5,.25,1);
  const c=instancePacket(encode(fixture,hud(3),new Map(),1,2)).rows[0];
  assert.deepEqual([c.matrixCount,c.colorStart,c.colorCount],[0,2,1]);
  mesh.count=4;
  const grow=instancePacket(encode(fixture,hud(4),new Map(),1,3)).rows[0];
  assert.deepEqual([grow.active,grow.matrixStart,grow.matrixCount,grow.colorStart,grow.colorCount],[4,3,1,3,1]);
  mesh.count=2;
  const shrink=instancePacket(encode(fixture,hud(5),new Map(),1,4)).rows[0];
  assert.deepEqual([shrink.active,shrink.matrixCount,shrink.colorCount],[2,0,0]);
  mesh.setTransformAt(0,[-.75,0,0]);
  encode(fixture,hud(6),new Map(),1,5);
  mesh.setTransformAt(0,[-3,0,0]); // must not leak into the held recovery tick
  const recovery=instancePacket(encode.recover(1,6));
  assert.equal(recovery.flags&1,1);
  assert.equal(recovery.base,0);
  assert.equal(recovery.rows[0].matrixCount,2);
  assert.equal(recovery.rows[0].colorCount,2);
  assert.equal(recovery.rows[0].matrices[12],-.75);
  assert.equal(recovery.batches,1);
  assert.ok(encode.geometryBatch(1,6,0).byteLength<=2*1024*1024);
  mesh.visible=false;
  const hidden=instancePacket(encode(fixture,hud(7),new Map(),1,6));
  assert.equal(hidden.rowCount,0);
  mesh.visible=true;
  const reentry=instancePacket(encode(fixture,hud(8),new Map(),1,7)).rows[0];
  assert.equal(reentry.matrixCount,2);
  assert.equal(reentry.colorCount,2);
  mesh.count=0;
  const empty=instancePacket(encode(fixture,hud(9),new Map(),1,8));
  assert.equal(empty.rowCount,0);
  assert.equal(empty.draws,1);
  assert.deepEqual(empty.drawGroups,[0]);
});

test('instancing is opt-in, bounded and rejects unsupported alpha',()=>{
  const fixture=sceneFixture(),{mesh}=fixture;
  assert.throws(()=>createWorldProjectEncoder()(fixture,hud(0),new Map()),/whole indexed mesh/);
  assert.throws(()=>createPortableWorld3D(()=>fixture,{instancing:true}),/residentGeometry|streamGeometry/i);
  const encode=createWorldProjectEncoder({allowInstancing:true,allowStreaming:true});
  // count keeps what was written; like the browser renderers, the encoder draws no more than the capacity.
  mesh.count=5;
  assert.equal(mesh.count,5);
  const bounded=instancePacket(createWorldProjectEncoder({allowInstancing:true,allowStreaming:true})(fixture,hud(0),new Map(),1,-1)).rows[0];
  assert.deepEqual([bounded.active,bounded.matrixCount,bounded.colorCount],[mesh.capacity,mesh.capacity,mesh.capacity]);
  mesh.count=2;
  mesh.setColorAt(0,1,1,1,.5);
  assert.throws(()=>encode(fixture,hud(0),new Map(),1,-1),/instance color/i);
  mesh.setColorAt(0,1,1,1,1);
  assert.throws(()=>encode(fixture,hud(0),new Map()),/device epoch/i);
});

test('portable scene refuses an unnegotiated instance profile, and admits it independently of effects',async()=>{
  const fixture=sceneFixture(3);
  async function openGame(host){
    const engine=await createEngine({host});
    return {width:160,height:120,pages:[],world3D:createPortableWorld3D(()=>fixture,{instancing:true,residentGeometry:true,streamGeometry:true}),
      capture:()=>engine.captureSharedFrame({width:160,height:120,clearAlpha:0}),close:()=>engine.dispose()};
  }
  const unsupported=createPortableScene({},openGame,'Legacy');
  await assert.rejects(unsupported.start(),/instancing.*not enabled/i);
  await unsupported.close().catch(()=>{});
  const supported=createPortableScene({},openGame,'Instanced',{instancedWorld3D:true});
  await supported.start();
  try{
    assert.equal(supported.publish(),true);
    const packet=instancePacket(new Uint8Array(supported.frame(0,1,-1)));
    assert.equal(packet.rowCount,1);
    assert.equal(packet.rows[0].colors[7],1);
  }finally{await supported.close();}
});

test('instance color presence changes and device resets do not resend unchanged matrix lanes',()=>{
  const fixture=sceneFixture(3),{mesh}=fixture;
  mesh.instanceColors=undefined;
  const encode=createWorldProjectEncoder({allowInstancing:true,allowStreaming:true});
  const first=instancePacket(encode(fixture,hud(0),new Map(),1,-1)).rows[0];
  assert.deepEqual([first.flags,first.matrixCount,first.colorCount],[0,3,0]);
  mesh.setColorAt(0,.25,.5,.75);
  const tinted=instancePacket(encode(fixture,hud(1),new Map(),1,0)).rows[0];
  assert.deepEqual([tinted.flags,tinted.matrixCount,tinted.colorStart,tinted.colorCount],[1,0,0,3]);
  mesh.instanceColors=undefined;
  const plain=instancePacket(encode(fixture,hud(2),new Map(),1,1)).rows[0];
  assert.deepEqual([plain.flags,plain.matrixCount,plain.colorCount],[0,0,0]);
  const reset=instancePacket(encode(fixture,hud(3),new Map(),2,2));
  assert.equal(reset.flags&1,1);
  assert.equal(reset.rows[0].matrixCount,3);
  assert.equal(reset.rows[0].colorCount,0);
  assert.equal(reset.batches,1);
});

test('large active counts and groups refuse before wire allocation, including hidden LOD candidates',()=>{
  const fixture=sceneFixture(),{scene,geometry,material,mesh}=fixture;
  mesh.visible=false;
  const encode=createWorldProjectEncoder({allowInstancing:true,allowStreaming:true});
  const large=new InstancedMesh3D(geometry,material,4097);
  large.visible=false;
  scene.addChild(large);
  assert.throws(()=>encode(fixture,hud(0),new Map(),1,-1),/instance count/);
  large.count=0;
  const groups=[];
  for(let i=0;i<3;i++) {
    const group=new InstancedMesh3D(geometry,material,3000);
    scene.addChild(group);groups.push(group);
  }
  assert.throws(()=>encode(fixture,hud(0),new Map(),1,-1),/row budget/);
  groups.forEach(group=>scene.removeChild(group));
  for(let i=0;i<65;i++) scene.addChild(new InstancedMesh3D(geometry,material,1));
  assert.throws(()=>encode(fixture,hud(0),new Map(),1,-1),/group or row budget/);
});

test('advanced GLES directional shadows keep instance groups and remove zero-count casters',()=>{
  const fixture=sceneFixture(),{scene,mesh,rigid}=fixture;
  rigid.castShadow=false;
  mesh.castShadow=true;
  const light=createDirectionalLight3D({color:0xffffff,intensity:1});
  light.castShadow=true;
  light.setPosition(2,3,4);
  scene.addChild(light);
  const encode=createWorldProjectEncoder({allowInstancing:true,allowStreaming:true,advancedStream:true});
  const withShadow=instancePacket(encode({...fixture,shadows:{mapSize:128}},hud(0),new Map(),1,-1));
  assert.equal(withShadow.rowCount,1);
  assert.ok(withShadow.lightingBytes>0,'native shadow policy is encoded as LIT1');
  mesh.count=0;
  const empty=instancePacket(encode({...fixture,shadows:{mapSize:128}},hud(1),new Map(),1,0));
  assert.equal(empty.rowCount,0);
  assert.deepEqual(empty.drawGroups,[0]);
});

test('the encoder reads count as the browser renderers do, in the main and the shadow draws',()=>{
  // A larger value counts as the capacity, a fraction as its whole part, a negative value or NaN as 0.
  for(const [written,shown] of [[9,4],[Infinity,4],[4.5,4],[2.9,2],[.5,0],[-1,0],[-Infinity,0],[NaN,0]]) {
    const fixture=sceneFixture(),{scene,mesh,rigid}=fixture;
    rigid.castShadow=false;
    mesh.castShadow=true;
    const light=createDirectionalLight3D({color:0xffffff,intensity:1});
    light.castShadow=true;
    light.setPosition(2,3,4);
    scene.addChild(light);
    mesh.count=written;
    const encode=createWorldProjectEncoder({allowInstancing:true,allowStreaming:true,advancedStream:true});
    const packet=instancePacket(encode({...fixture,shadows:{mapSize:128}},hud(0),new Map(),1,-1));
    assert.equal(mesh.count,written);
    if(shown) {
      assert.deepEqual([packet.rowCount,packet.rows[0].active,packet.rows[0].matrixCount,packet.rows[0].colorCount],[1,shown,shown,shown],String(written));
      assert.ok(packet.drawGroups.includes(mesh.id),String(written));
    } else {
      assert.equal(packet.rowCount,0,String(written));
      assert.deepEqual(packet.drawGroups,[0],String(written));
    }
  }
});

test('instance colors shorter than count limit the draw as in the browser renderers, in the main and the shadow draws',()=>{
  // The browsers draw only the rows the assigned colors hold; with none, the mesh draws nothing.
  for(const [colorSize,rows,shown] of [[4,2,2],[3,2,2],[4,1.5,1],[3,0,0]]) {
    const fixture=sceneFixture(colorSize),{scene,mesh,rigid}=fixture;
    rigid.castShadow=false;
    mesh.castShadow=true;
    const light=createDirectionalLight3D({color:0xffffff,intensity:1});
    light.castShadow=true;
    light.setPosition(2,3,4);
    scene.addChild(light);
    // Opaque rows: gray, with alpha 1 when the mesh carries it.
    mesh.instanceColors=Float32Array.from({length:Math.round(rows*colorSize)},(_,i)=>i%colorSize===3?1:.5);
    const encode=createWorldProjectEncoder({allowInstancing:true,allowStreaming:true,advancedStream:true});
    const packet=instancePacket(encode({...fixture,shadows:{mapSize:128}},hud(0),new Map(),1,-1));
    const label=colorSize+' x '+rows;
    assert.equal(mesh.count,3);
    if(shown) {
      assert.deepEqual([packet.rowCount,packet.rows[0].active,packet.rows[0].matrixCount,packet.rows[0].colorCount],[1,shown,shown,shown],label);
      assert.deepEqual(packet.rows[0].colors.slice(0,4),[.5,.5,.5,1],label);
      assert.ok(packet.drawGroups.includes(mesh.id),label);
    } else {
      assert.equal(packet.rowCount,0,label);
      assert.deepEqual(packet.drawGroups,[0],label);
    }
  }
});

test('three native hosts advertise instancing only after the separate renderer probe',async()=>{
  const profiles={};
  const open=name=>async host=>{
    profiles[name]=host.sharedGameCapabilities;
    return {width:1,height:1,pages:[],capture(){},close(){}};
  };
  const android=createAndroidPortableProject({width:1,height:1,openGame:open('android')},{
    projectFrameVersion:()=>6,portableWorldVersion:()=>10,page(){},releasePage(){}
  });
  const nativeAndroid=createAndroidPortableProject({width:1,height:1,openGame:open('android-new')},{
    projectFrameVersion:()=>6,portableWorldVersion:()=>10,worldInstancingVersion:()=>1,page(){},releasePage(){}
  });
  const ios=createIosScene({},open('ios'));
  const nativeIos=createIosScene({worldInstancingVersion:()=>1},open('ios-new'));
  const harmony=createHarmonySession(open('harmony'),{},undefined,{advancedWorld3D:true});
  const nativeHarmony=createHarmonySession(open('harmony-new'),{},undefined,{instancedWorld3D:true});
  await Promise.all([android.start(),nativeAndroid.start(),ios.start(),nativeIos.start(),harmony.ready,nativeHarmony.ready]);
  try{
    for(const platform of ['android','ios','harmony']) {
      assert.ok(!profiles[platform].includes('world3d.instancing'));
      assert.ok(profiles[platform+'-new'].includes('world3d.instancing'));
    }
    assert.ok(!profiles['harmony-new'].includes('world3d.customFragment'));
    assert.ok(!profiles['harmony-new'].includes('world3d.planarReflection'));
    assert.ok(!profiles['ios-new'].includes('world3d.advanced'));
  }finally{
    await Promise.all([android.close(),nativeAndroid.close(),ios.close(),nativeIos.close(),harmony.close(),nativeHarmony.close()]);
  }
});

test('frustum and active-count bounds use the original group culling, including re-entry and geometry replacement',()=>{
  const fixture=sceneFixture(),{mesh}=fixture;
  const encode=createWorldProjectEncoder({allowInstancing:true,allowStreaming:true});
  mesh.count=1;mesh.setTransformAt(0,[200,0,0]);mesh.setTransformAt(1,[0,0,0]);
  const culled=instancePacket(encode(fixture,hud(0),new Map(),1,-1));
  assert.equal(culled.rowCount,0);
  mesh.count=2; // The now-active second row brings the original group back into view.
  const visible=instancePacket(encode(fixture,hud(1),new Map(),1,0));
  assert.equal(visible.rowCount,1);
  assert.equal(visible.rows[0].active,2);
  assert.equal(visible.rows[0].matrixCount,2);
  assert.equal(visible.batches,0,'unchanged geometry was already used by the rigid mesh');
  mesh.geometry=createBoxGeometry3D(2,1,1);
  const replaced=instancePacket(encode(fixture,hud(2),new Map(),1,1));
  assert.equal(replaced.rows[0].geometry,mesh.geometry.id);
  assert.equal(replaced.rows[0].matrixCount,2,'a changed geometry identity cannot inherit an old instance group');
  assert.equal(replaced.rows[0].colorCount,2);
  assert.equal(replaced.batches,1);
});

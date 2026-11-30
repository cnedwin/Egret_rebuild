// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  InstancedMesh3D, Mesh3D, RenderList3D, Scene3D, createBoxGeometry3D,
  createDirectionalLight3D, createOrthographicCamera3D, createPerspectiveCamera3D,
  createPointLight3D, createSpotLight3D, createStandardMaterial3D, createUnlitMaterial3D, planShadowAtlas3D
} from '@egret/engine/world3d';
import { planAdvancedWorldShadows, extendAdvancedWorldShadows, encodeAdvancedShadowPlan,
  shadowFogPolicies, SHD2_MAGIC, SHD2_NONE } from './world3d-advanced-shadows.mjs';

const shadows = {mapSize: 1024};
const all = list => [...list.opaque, ...list.transparent];
function setup({kind='cascade', auto=0, projection='perspective'}={}) {
  const scene=new Scene3D();
  const camera=projection==='orthographic'
    ?createOrthographicCamera3D({height:20,aspect:1,near:0.5,far:64})
    :createPerspectiveCamera3D({fov:70,aspect:1,near:0.5,far:64});
  camera.setPosition(0,5,12).lookAt(0,0,-5);
  camera.layerMask=1;
  scene.addChild(camera);
  let light;
  if(kind==='point') {
    scene.addChild(createPointLight3D({range:8}).setPosition(6,5,5));
    light=createPointLight3D({range:36,castShadow:true});
  } else {
    light=createDirectionalLight3D({castShadow:true});
    light.shadow.cascades=kind==='single'?1:4;
    light.shadow.cascadeDistance=48;
  }
  light.setPosition(5,10,6).lookAt(0,0,-5);
  scene.addChild(light);
  const geometry=createBoxGeometry3D({width:2,height:2,depth:2});
  const material=createStandardMaterial3D({});
  const mesh=(xyz,options={})=>{
    const m=new Mesh3D(geometry,options.material??material);
    m.setPosition(...xyz);
    m.layers=options.layers??1;
    m.castShadow=options.castShadow??true;
    m.receiveShadow=options.receiveShadow??true;
    scene.addChild(m);
    return m;
  };
  const a=mesh([0,0,-2]),b=mesh([3,0,-5]);
  // This layer is absent from the main color pass but remains a scene shadow caster.
  const hidden=mesh([0,3,-4],{layers:2});
  const receiver=mesh([-3,0,-2],{castShadow:false});
  const list=new RenderList3D();list.autoInstanceThreshold=auto;
  const build=()=>list.build(scene,camera);
  const plan=()=>planAdvancedWorldShadows({list,camera,shadows,items:all(list)});
  build();
  return {scene,camera,light,geometry,material,mesh,a,b,hidden,receiver,list,build,plan};
}
const view=bytes=>new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
const words=(bytes,offset,count)=>Array.from({length:count},(_,i)=>view(bytes).getUint32(offset+4*i,true));
const floats=(bytes,offset,count)=>Array.from({length:count},(_,i)=>view(bytes).getFloat32(offset+4*i,true));

test('SHD2 matches the shared cascades, full atlas sizing, depth plane, and final per-row caster masks',()=>{
  for(const projection of ['perspective','orthographic']){
    const f=setup({projection});
    const plan=f.plan(),raw=planShadowAtlas3D(f.list,shadows.mapSize,true,f.camera);
    assert.equal(plan.kind,1);assert.equal(plan.mainPointIndex,SHD2_NONE);
    assert.equal(plan.mirrorPointIndex,SHD2_NONE);assert.equal(plan.tiles.length,4);
    assert.deepEqual(plan.splits,raw.cascade.splits);assert.equal(plan.blend,0.1);
    assert.deepEqual(plan.viewDepthPlane,[2,6,10,14].map(i=>-f.camera.viewMatrix[i]));
    assert.equal(plan.cameraNear,f.camera.near);
    assert.equal(plan.items.length,all(f.list).length+1);
    const hiddenIndex=plan.items.findIndex(item=>item.mesh===f.hidden);
    const receiverIndex=plan.items.findIndex(item=>item.mesh===f.receiver);
    assert.ok(plan.shadowOnly.has(hiddenIndex));
    assert.equal(plan.rows[hiddenIndex].shadowOnly,true);
    assert.ok(plan.rows[hiddenIndex].casterMask>0);
    assert.equal(plan.rows[receiverIndex].casterMask,0);
    assert.equal(plan.rows[receiverIndex].receive,true);
    for(let i=0;i<plan.items.length;i++){
      const mesh=plan.items[i].mesh;
      assert.equal(plan.rows[i].casterMask,raw.tiles.reduce((bits,tile,k)=>
        bits|(tile.casters.includes(mesh)?1<<k:0),0));
    }
    assert.deepEqual(words(plan.bytes,0,9),[SHD2_MAGIC,plan.bytes.length,1024,4,1,SHD2_NONE,SHD2_NONE,0,plan.items.length]);
    assert.equal(view(plan.bytes).getFloat32(36,true),Math.fround(f.camera.near));
    assert.deepEqual(floats(plan.bytes,40,4),raw.cascade.splits.map(Math.fround));
    assert.deepEqual(floats(plan.bytes,56,4),plan.viewDepthPlane.map(Math.fround));
    assert.equal(view(plan.bytes).getFloat32(72,true),Math.fround(0.1));
    assert.equal(view(plan.bytes).getUint32(76,true),0);
    for(let i=0;i<4;i++){
      const tile=raw.tiles[i],offset=80+80*i;
      assert.deepEqual(floats(plan.bytes,offset,16),Array.from(tile.matrix));
      assert.deepEqual(floats(plan.bytes,offset+64,3),[tile.bias,tile.normalBias,tile.radiusPixels].map(Math.fround));
      assert.equal(view(plan.bytes).getUint32(offset+76,true),0);
    }
    assert.deepEqual(words(plan.bytes,400,plan.items.length),plan.rows.map(row=>
      row.casterMask|(row.receive?16:0)|(row.shadowOnly?32:0)));
    assert.deepEqual(plan.bytes,encodeAdvancedShadowPlan(plan));
    assert.ok(shadowFogPolicies({fog:{}},plan.items).every((flag,i)=>flag===(plan.items[i].material.fog?4:0)));
  }
});

test('automatic color and depth batch roles remain separate: only the original caster batch is tagged',()=>{
  const f=setup({auto:2});
  const raw=planShadowAtlas3D(f.list,shadows.mapSize,true,f.camera);
  const color=all(f.list).find(item=>item.mesh instanceof InstancedMesh3D);
  const caster=raw.tiles.flatMap(tile=>tile.casters).find(mesh=>mesh instanceof InstancedMesh3D);
  assert.ok(color && caster);
  assert.notEqual(color.mesh,caster);
  assert.equal(color.geometry,caster.geometry);
  const plan=f.plan(),colorIndex=plan.items.findIndex(item=>item.mesh===color.mesh);
  const castIndex=plan.items.findIndex(item=>item.mesh===caster);
  assert.equal(plan.rows[colorIndex].casterMask,0);
  assert.equal(plan.rows[colorIndex].shadowOnly,false);
  assert.ok(plan.rows[castIndex].casterMask>0);
  assert.ok(plan.rows[castIndex].shadowOnly);
  assert.equal(plan.items.filter(item=>item.mesh===caster).length,1);
});

test('point tetrahedral shadow names the actual ranked direct light and can share the immutable atlas with a mirror',()=>{
  const f=setup({kind:'point'}),plan=f.plan();
  assert.equal(plan.kind,2);assert.equal(plan.pointLight,f.light);
  assert.equal(plan.mainPointIndex,f.list.pointLights.indexOf(f.light));
  assert.equal(plan.tiles.length,4);
  assert.equal(plan.cameraNear,0);assert.deepEqual(plan.splits,[]);assert.equal(plan.blend,0);
  assert.deepEqual(plan.viewDepthPlane,[0,0,0,0]);
  assert.deepEqual(floats(plan.bytes,36,10),Array(10).fill(0));
  assert.equal(view(plan.bytes).getUint32(24,true),SHD2_NONE);

  const extra={mesh:new Mesh3D(f.geometry,f.material),geometry:f.geometry,material:f.material,start:0,count:f.geometry.drawCount};
  const mirrorPoints=[f.light,...f.list.pointLights.filter(light=>light!==f.light)];
  const shared=extendAdvancedWorldShadows(plan,{items:[...plan.items,extra],mirrorShadows:true,mirrorPoints});
  assert.equal(shared.mirrorPointIndex,0);
  assert.equal(view(shared.bytes).getUint32(24,true),0);
  assert.deepEqual(shared.rows.at(-1),{casterMask:0,receive:true,shadowOnly:false});
  assert.deepEqual(shared.bytes,encodeAdvancedShadowPlan(shared));
  assert.equal(plan.rows.length+1,shared.rows.length);
  assert.throws(()=>extendAdvancedWorldShadows(plan,{items:plan.items,mirrorShadows:true,mirrorPoints:[]}),/ranked direct mirror/);
  assert.throws(()=>extendAdvancedWorldShadows(plan,{items:plan.items.slice(1),mirrorShadows:false}),/main draw order/);
});

test('cascades with mirror shadows, simultaneous shadows, tiled-shadow points and malformed inputs fail closed',()=>{
  const f=setup(),plan=f.plan();
  assert.doesNotThrow(()=>extendAdvancedWorldShadows(plan,{items:plan.items,mirrorShadows:false}));
  assert.throws(()=>extendAdvancedWorldShadows(plan,{items:plan.items,mirrorShadows:true}),/cascade.*mirror/);
  f.scene.addChild(createPointLight3D({range:20,castShadow:true}));f.build();
  assert.throws(f.plan,/one advanced shadow light/);
  const point=setup({kind:'point'});
  point.list.tiledPointLights.push(createPointLight3D({castShadow:true}));
  assert.throws(point.plan,/tiled.*shadow/);
  const secondary=setup();
  secondary.scene.addChild(createDirectionalLight3D({castShadow:true}));secondary.build();
  assert.throws(secondary.plan,/one advanced shadow light/);
  const spot=setup();
  spot.scene.addChild(createSpotLight3D({castShadow:true}));spot.build();
  assert.throws(spot.plan,/one advanced shadow light/);
  const bad=setup();
  assert.throws(()=>planAdvancedWorldShadows({list:bad.list,camera:bad.camera,shadows:{mapSize:32},items:all(bad.list)}),/atlas/);
  bad.light.shadow.radius=300;
  assert.throws(bad.plan,/filter radius/);
  const malformed=setup().plan();
  const mutate=(key,value)=>({...malformed,[key]:value});
  for(const broken of [mutate('mainPointIndex',0),mutate('kind',3),mutate('atlasSize',123),
    mutate('splits',[2,1,10,40]),mutate('blend',1),mutate('viewDepthPlane',[0,0,0,1]),
    mutate('cameraNear',NaN),mutate('tiles',malformed.tiles.slice(0,1)),
    mutate('rows',malformed.rows.map((row,i)=>i===0?{...row,casterMask:-1}:row)),
    mutate('rows',malformed.rows.map((row,i)=>i===0?{...row,casterMask:16}:row)),
    mutate('rows',malformed.rows.map((row,i)=>i===0?{casterMask:0,receive:false,shadowOnly:true}:row))]){
    assert.throws(()=>encodeAdvancedShadowPlan(broken),RangeError);
  }
});

test('disabled and legacy single directional paths remain untouched; an empty admitted point has no fake atlas',()=>{
  const ordinary=setup({kind:'single'});
  assert.equal(ordinary.plan(),undefined);
  const point=setup({kind:'point'});
  assert.equal(planAdvancedWorldShadows({list:point.list,camera:point.camera,shadows:false,items:all(point.list)}),undefined);
  point.list.shadowCasters.length=0;
  const empty=point.plan();
  assert.equal(empty.bytes,undefined);
  assert.equal(empty.pointLight,point.light);
  assert.equal(empty.tiles.length,0);assert.equal(empty.shadowOnly.size,0);
  assert.ok(empty.rows.every(row=>row.casterMask===0&&!row.receive&&!row.shadowOnly));
});

test('two cascades preserve cutout casters and reject unsupported depth draws without widening the native geometry contract',()=>{
  const f=setup();
  f.light.shadow.cascades=2;
  const cutout=f.mesh([0,0,-3],{material:createStandardMaterial3D({alphaMode:'mask',alphaCutoff:0.4})});
  const unlit=f.mesh([0,0,-4],{material:createUnlitMaterial3D({})});
  f.build();
  const plan=f.plan(),cutoutIndex=plan.items.findIndex(item=>item.mesh===cutout),unlitIndex=plan.items.findIndex(item=>item.mesh===unlit);
  assert.equal(plan.tiles.length,2);
  assert.ok(plan.rows[cutoutIndex].casterMask>0);
  assert.ok(plan.rows[cutoutIndex].receive);
  assert.ok(plan.rows[unlitIndex].casterMask>0);
  assert.equal(plan.rows[unlitIndex].receive,false);
  assert.deepEqual(floats(plan.bytes,48,2),[0,0]);
  assert.ok(plan.rows.every(row=>row.casterMask<=3));
  const transparent=f.mesh([1,0,-3],{material:createStandardMaterial3D({alphaMode:'blend',opacity:0.5,depthWrite:false})});
  f.build();
  assert.throws(f.plan,/transparent depth caster/);
  transparent.castShadow=false;
  f.build();
  assert.doesNotThrow(f.plan);
  const groupedGeometry=createBoxGeometry3D({width:2,height:2,depth:2});
  groupedGeometry.addGroup(0,3,0);
  const grouped=new Mesh3D(groupedGeometry,[f.material]);
  grouped.layers=2;grouped.setPosition(0,0,-4);f.scene.addChild(grouped);
  f.build();
  assert.throws(f.plan,/grouped or partial shadow geometry/);
});

// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  InstancedMesh3D, Mesh3D, PlanarReflection3D, RenderList3D, Scene3D, createBoxGeometry3D,
  createDirectionalLight3D, createOrthographicCamera3D, createPerspectiveCamera3D,
  createPointLight3D, createSpotLight3D, createStandardMaterial3D, createUnlitMaterial3D, planShadowAtlas3D
} from '@egret/engine/world3d';
import { planAdvancedWorldShadows, extendAdvancedWorldShadows, encodeAdvancedShadowPlan,
  shadowFogPolicies, SHD2_MAGIC, SHD2_NONE } from './world3d-advanced-shadows.mjs';

import {createPortableWorld3D} from './portable-world3d.mjs';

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

test('an instanced caster adds a shadow draw only when its count draws an instance, as in the browsers',()=>{
  // A larger value, Infinity included, casts the capacity, a fraction its whole part, a negative value or NaN nothing.
  for(const [written,casts] of [[2,true],[9,true],[Infinity,true],[2.5,true],[0,false],[.5,false],[-1,false],[NaN,false]]){
    const f=setup();
    const crowd=new InstancedMesh3D(f.geometry,f.material,4);
    // Like the hidden mesh: absent from the main color pass, but a scene shadow caster.
    crowd.layers=2;
    crowd.castShadow=true;
    for(let i=0;i<4;i++)crowd.setTransformAt(i,[i*2-3,0,-3]);
    crowd.count=written;
    f.scene.addChild(crowd);
    f.build();
    assert.ok(f.list.shadowCasters.includes(crowd),String(written));
    assert.equal(f.plan().items.some(item=>item.mesh===crowd),casts,String(written));
    assert.ok(Object.is(crowd.count,written));
  }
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

const options={composableWorld3D:true,residentGeometry:true,streamGeometry:true,composableLighting:true,composableShadows:true};
function hud(id){const bytes=new Uint8Array(24),v=new DataView(bytes.buffer);[0x32524745,id,320,192,0,0].forEach((n,i)=>v.setUint32(4*i,n,true));return bytes;}
function lanes(packet){
  const v=view(packet),count=v.getUint32(16,true)>>>16,start=packet.length-v.getUint32(8,true)-count;
  if(!count)return new Map();
  if(v.getUint32(start,true)!==0x31584657)return new Map([[v.getUint32(start,true),packet.slice(start,start+count)]]);
  const data=new Map();
  for(let at=start+16;at<start+count;){const kind=v.getUint32(at,true),size=v.getUint32(at+4,true);data.set(kind,packet.slice(at+8,at+8+size));at+=8+size;}
  return data;
}

test('E3DB SHD2 is opt-in, keeps legacy LIT1 zero shadow fields and recovers immutable captured matrices',()=>{
  const f=setup();
  f.scene.fog={kind:'exponential',color:[.2,.3,.4],density:.01};
  const current=()=>({scene:f.scene,camera:f.camera,shadows});
  assert.throws(()=>createPortableWorld3D(current,options).encode(hud(0),new Map(),1,-1),/shadow projection/);
  assert.throws(()=>createPortableWorld3D(current,{...options,composableShadows:false,composableAdvancedShadows:true}),/advanced shadows/i);
  assert.throws(()=>createPortableWorld3D(current,{...options,composableAdvancedShadows:1}),/advanced shadows/i);
  const world=createPortableWorld3D(current,{...options,composableAdvancedShadows:true});
  assert.equal(world.composableAdvancedShadows,true);
  const first=lanes(world.encode(hud(0),new Map(),1,-1));
  assert.deepEqual([...first.keys()],[0x3154494c,SHD2_MAGIC]);
  const lit=first.get(0x3154494c),shd=first.get(SHD2_MAGIC);
  assert.ok(lit.slice(28,104).every(n=>n===0));
  assert.equal(words(lit,8,1)[0],0);
  const drawCount=words(shd,32,1)[0];
  assert.ok(lit.slice(128,128+drawCount).every(n=>n===4||n===0));
  f.camera.setPosition(1,5,12).lookAt(0,0,-5);
  const replay=lanes(world.recover(1,0));
  assert.deepEqual(replay.get(SHD2_MAGIC),shd);
  const next=world.encode(hud(1),new Map(),1,0);
  assert.equal(view(next).getUint32(168,true),0);
  assert.notDeepEqual(lanes(next).get(SHD2_MAGIC),shd);
  f.light.shadow.cascades=1;
  const legacy=lanes(world.encode(hud(2),new Map(),1,1));
  assert.equal(legacy.has(SHD2_MAGIC),false);
  assert.equal(words(legacy.get(0x3154494c),8,1)[0],1024);
});

test('actual E3DB mirror excludes SHD2 shadow-only batches and only the point atlas can share mirror shadows',()=>{
  for(const kind of ['point','cascade']){
    const f=setup({kind});
    const mirror=new PlanarReflection3D({width:64,height:64});mirror.toneMapping='none';mirror.shadows=true;
    const groundMaterial=createStandardMaterial3D({});groundMaterial.reflectionMap=mirror.texture;groundMaterial.reflectionStrength=.5;
    const ground=f.mesh([0,-1,-4],{material:groundMaterial,castShadow:false});
    const current=()=>({scene:f.scene,camera:f.camera,shadows,reflection:{mirror,plane:[0,1,0,0],hidden:[ground]}});
    const world=createPortableWorld3D(current,{...options,composableAdvancedShadows:true,composableReflection:true,composableTiledLights:true});
    if(kind==='cascade'){
      assert.throws(()=>world.encode(hud(0),new Map(),1,-1),/cascade.*mirror/);
      mirror.shadows=false;
    }
    const payload=world.encode(hud(0),new Map(),1,-1),data=lanes(payload);
    const ref=data.get(0x31464552),shd=data.get(SHD2_MAGIC),lit=data.get(0x3154494c);
    assert.ok(ref&&shd&&lit);
    const mainCount=words(ref,32,1)[0],mirrorCount=words(ref,36,1)[0],drawCount=words(shd,32,1)[0];
    const masks=words(shd,80+80*words(shd,12,1)[0],drawCount),indices=words(ref,128,mirrorCount);
    assert.ok(indices.every(index=>(masks[index]&32)===0));
    assert.ok(masks.slice(mainCount).every(mask=>(mask&15)===0));
    assert.equal(words(ref,28,1)[0]&2,kind==='point'?2:0);
    assert.equal(words(shd,24,1)[0]===SHD2_NONE,kind!=='point');
    assert.ok(lit.slice(128+28*words(lit,4,1)[0],128+28*words(lit,4,1)[0]+drawCount).every(n=>(n&11)===0));
    mirror.dispose();
  }
});

test('TIL1 uses the real ranked mirror direct point row, while disabling authored shadows deliberately clears SHD2',()=>{
  const f=setup({kind:'point'});
  f.light.setPosition(0,0,8);f.light.intensity=12;
  for(let i=0;i<12;i++){
    const lamp=createPointLight3D({intensity:2,range:30});
    lamp.setPosition((i%3-1)*2,i<6?6:-6,8+Math.floor((i%6)/3));f.scene.addChild(lamp);
  }
  const mirror=new PlanarReflection3D({width:64,height:64});mirror.toneMapping='none';mirror.shadows=true;
  const groundMaterial=createStandardMaterial3D({});groundMaterial.reflectionMap=mirror.texture;groundMaterial.reflectionStrength=.5;
  const ground=f.mesh([0,-1,-4],{material:groundMaterial,castShadow:false});
  let currentShadows=shadows;
  const world=createPortableWorld3D(()=>({scene:f.scene,camera:f.camera,shadows:currentShadows,
    reflection:{mirror,plane:[0,1,0,0],hidden:[ground]}}),{...options,composableAdvancedShadows:true,composableReflection:true,composableTiledLights:true});
  const data=lanes(world.encode(hud(0),new Map(),1,-1)),shd=data.get(SHD2_MAGIC),til=data.get(0x314c4954),lit=data.get(0x3154494c);
  assert.ok(til&&shd);
  const main=words(shd,20,1)[0],reflected=words(shd,24,1)[0],overflow=words(til,4,1)[0];
  assert.deepEqual(floats(lit,128+28*main,7),floats(til,20+28*overflow+28*reflected,7));
  assert.equal(words(til,12,1)[0],8);
  currentShadows=false;
  const disabled=lanes(world.encode(hud(1),new Map(),1,0));
  assert.equal(disabled.has(SHD2_MAGIC),false);
  assert.equal(words(disabled.get(0x3154494c),4,1)[0],8);
  assert.equal(words(disabled.get(0x31464552),28,1)[0]&2,0);
  currentShadows=shadows;
  assert.ok(lanes(world.encode(hud(2),new Map(),1,1)).has(SHD2_MAGIC));
  mirror.dispose();
});

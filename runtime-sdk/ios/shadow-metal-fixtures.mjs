// SPDX-License-Identifier: Apache-2.0
// An authored alpha-cutout caster casts no shadow when all texels fail the cutoff.
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {InstancedMesh3D,Mesh3D,Scene3D,Texture3D,createPlaneGeometry3D,createPerspectiveCamera3D,
  createStandardMaterial3D,createUnlitMaterial3D,createDirectionalLight3D,createAmbientLight3D} from '@egret/engine/world3d';
import {createPortableWorld3D} from '../project/portable-world3d.mjs';

export function writeShadowFixtures(dir) {
  const scene=new Scene3D(),camera=createPerspectiveCamera3D({aspect:1.5,fov:60,near:.1,far:40}).setPosition(0,0,6);
  scene.background=[.05,.05,.05];
  const ambient=createAmbientLight3D({intensity:.1});scene.addChild(ambient);
  const light=createDirectionalLight3D({intensity:1.5,castShadow:true});
  light.setPosition(4,0,6).lookAt(0,0,0);
  Object.assign(light.shadow,{extent:5,near:.1,far:20,normalBias:.005,bias:.001,radius:1});scene.addChild(light);
  const receiver=new Mesh3D(createPlaneGeometry3D({width:8,height:4}),createStandardMaterial3D({color:[.8,.8,.8],roughness:1}));
  receiver.castShadow=false;receiver.receiveShadow=true;scene.addChild(receiver);
  const pixels=new Uint8Array([255,255,255,64,255,255,255,192,255,255,255,64,255,255,255,192]);
  const source={width:2,height:2,data:pixels},map=new Texture3D(source,{flipY:false});
  writeFileSync(join(dir,'shadow-alpha.rgba'),pixels);
  const material=createUnlitMaterial3D({color:[1,.2,.1],map,alphaMode:'mask',alphaCutoff:.9,side:'double'});
  const caster=new InstancedMesh3D(createPlaneGeometry3D({width:1.6,height:2.4}),material,1);
  caster.setTransformAt(0,[0,0,1]);caster.receiveShadow=false;caster.castShadow=false;scene.addChild(caster);
  const pages=new Map([[map.source,1]]);
  const world=createPortableWorld3D(()=>({scene,camera,shadows:{mapSize:128}}),{
    composableWorld3D:true,composableLighting:true,composableShadows:true,residentGeometry:true,streamGeometry:true
  });
  const cases=[];
  function write(name,bytes,id){
    const packet=Buffer.from(bytes);assert.equal(packet.toString('ascii',0,4),'E3DB');
    const batches=packet.readUInt32LE(168);
    for(let i=0;i<batches;i++)writeFileSync(join(dir,name+'.batch'+i),world.geometryBatch(1,id,i));
    writeFileSync(join(dir,name+'.bin'),packet);return batches;
  }
  function save(name,id,recover=false){
    const hud=new Uint8Array(24),v=new DataView(hud.buffer);
    [0x32524745,id,144,96,0,0].forEach((word,i)=>v.setUint32(i*4,word,true));
    const bytes=world.encode(hud,pages,1,id-1),batches=write(name,bytes,id);
    const recoveryBatches=recover?write(name+'.recover',world.recover(1,id),id):undefined;
    cases.push({name,batches,recover,recoveryBatches});
  }
  save('shadow-empty-no-cast',1);
  caster.castShadow=true;save('shadow-empty-cast',2);
  material.alphaCutoff=.5;caster.castShadow=false;save('shadow-visible-no-cast',3);
  caster.castShadow=true;save('shadow-visible-cast',4,true);
  caster.castShadow=false;save('shadow-visible-clear',5);
  writeFileSync(join(dir,'world-shadow-composable.json'),JSON.stringify(cases));
}

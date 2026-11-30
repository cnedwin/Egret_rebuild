// SPDX-License-Identifier: Apache-2.0
// Equivalent real direct/tiled point contributions in partial-edge tiles, with
// independently ranked main/mirror views and immutable same-tick recovery.
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {Mesh3D,Scene3D,PlanarReflection3D,createPlaneGeometry3D,createBoxGeometry3D,createPerspectiveCamera3D,createStandardMaterial3D,createPointLight3D} from '@egret/engine/world3d';
import {createPortableWorld3D} from '../project/portable-world3d.mjs';
const width=145,height=97;
const options={composableWorld3D:true,composableLighting:true,composableTiledLights:true,residentGeometry:true,streamGeometry:true};
function blocker(scene,x,y,z){return scene.addChild(createPointLight3D({color:[1,1,1],range:.1,intensity:1})).setPosition(x,y,z);}
function capture(dir,world,cases,name,id,{compareTo,differenceFrom,recover=false}={}){
  const hud=new Uint8Array(24),v=new DataView(hud.buffer);[0x32524745,id,width,height,0,0].forEach((n,i)=>v.setUint32(4*i,n,true));
  const write=(stem,data)=>{const packet=Buffer.from(data),batches=packet.readUInt32LE(168);assert.equal(packet.toString('ascii',0,4),'E3DB');
    for(let i=0;i<batches;i++)writeFileSync(join(dir,stem+'.batch'+i),world.geometryBatch(1,id,i));writeFileSync(join(dir,stem+'.bin'),packet);return batches;};
  const packet=world.encode(hud,new Map(),1,id-1),batches=write(name,packet);
  const recoveryBatches=recover?write(name+'.recover',world.recover(1,id)):undefined;
  cases.push({name,batches,compareTo,differenceFrom,recover,recoveryBatches});
}
export function writeTiledLightFixtures(dir){
  const suites=[];
  {
    const scene=new Scene3D(),camera=createPerspectiveCamera3D({fov:60,near:.1,far:40}).setPosition(0,0,6);
    scene.background=[0,0,0];scene.addChild(new Mesh3D(createPlaneGeometry3D({width:5,height:4}),createStandardMaterial3D({color:[.8,.6,.4],roughness:.85})));
    const lights=Array.from({length:8},()=>blocker(scene,0,0,6));for(const l of lights)l.visible=false;
    const point=scene.addChild(createPointLight3D({range:3,intensity:9,color:[1,.8,.6]})).setPosition(0,.8,2);
    const world=createPortableWorld3D(()=>({scene,camera}),options),cases=[];
    capture(dir,world,cases,'tile-direct',1);
    for(const l of lights)l.visible=true;capture(dir,world,cases,'tile-overflow',2,{compareTo:'tile-direct',recover:true});
    point.setPosition(1.5,-.7,2);point.range=2.4;capture(dir,world,cases,'tile-moved',3,{differenceFrom:'tile-overflow',recover:true});
    for(const l of lights)l.visible=false;capture(dir,world,cases,'tile-moved-direct',4,{compareTo:'tile-moved'});
    point.visible=false;capture(dir,world,cases,'tile-clear',5,{differenceFrom:'tile-moved'});
    point.visible=true;for(const l of lights)l.visible=true;capture(dir,world,cases,'tile-reentry',6,{compareTo:'tile-moved',recover:true});
    suites.push(cases);
  }
  {
    const scene=new Scene3D(),camera=createPerspectiveCamera3D({fov:55,near:.1,far:50}).setPosition(0,3.5,6).lookAt(0,0,0);
    scene.background=[0,0,0];
    const mirror=new PlanarReflection3D({width:81,height:65});mirror.toneMapping='none';mirror.interval=1;
    const groundMaterial=createStandardMaterial3D({color:[.14,.14,.14],roughness:.25,metallic:.75,side:'double'});
    groundMaterial.reflectionMap=mirror.texture;groundMaterial.reflectionStrength=.8;
    const ground=scene.addChild(new Mesh3D(createPlaneGeometry3D({width:10,height:10}),groundMaterial)).setRotation(-Math.PI/2,0,0);
    ground.castShadow=false;
    const cube=scene.addChild(new Mesh3D(createBoxGeometry3D(.9,1.5,.9),createStandardMaterial3D({color:[.9,.4,.2],roughness:.8}))).setPosition(0,1,0);
    cube.castShadow=false;
    const point=scene.addChild(createPointLight3D({range:4,intensity:10,color:[1,.8,.5]})).setPosition(0,2,3);
    const lights=[...Array.from({length:8},()=>blocker(scene,0,3.5,6)),...Array.from({length:8},()=>blocker(scene,0,-3.5,6))];
    for(const l of lights)l.visible=false;
    const world=createPortableWorld3D(()=>({scene,camera,reflection:{mirror,plane:[0,1,0,0],hidden:[ground]}}),{...options,composableReflection:true});
    const cases=[];capture(dir,world,cases,'tile-mirror-direct',1);
    for(const l of lights)l.visible=true;capture(dir,world,cases,'tile-mirror-overflow',2,{compareTo:'tile-mirror-direct',recover:true});
    point.visible=false;capture(dir,world,cases,'tile-mirror-clear',3,{differenceFrom:'tile-mirror-overflow'});
    point.visible=true;capture(dir,world,cases,'tile-mirror-reentry',4,{compareTo:'tile-mirror-overflow',recover:true});
    suites.push(cases);
  }
  writeFileSync(join(dir,'world-tiled-lights-composable.json'),JSON.stringify({width,height,suites}));
}

// SPDX-License-Identifier: Apache-2.0
// Exercise actual camera-specific REF1 composition with a resident instance
// group, an ordered transparent draw, and target-content reuse/recovery.
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {InstancedMesh3D,Mesh3D,Scene3D,Texture3D,PlanarReflection3D,createBoxGeometry3D,createPlaneGeometry3D,
  createPerspectiveCamera3D,createStandardMaterial3D,createUnlitMaterial3D,createAmbientLight3D} from '@egret/engine/world3d';
import {createPortableWorld3D} from '../project/portable-world3d.mjs';

export function writeReflectionFixtures(dir) {
  const scene=new Scene3D(),camera=createPerspectiveCamera3D({aspect:1.5,fov:55,near:.1,far:50});
  camera.setPosition(0,3.5,6).lookAt(0,0,0);scene.background=[.06,.09,.13];
  scene.addChild(createAmbientLight3D({intensity:.3}));
  const mirror=new PlanarReflection3D({width:144,height:96});
  mirror.toneMapping='none';mirror.interval=4;mirror.layerMask=~2;
  const groundMaterial=createStandardMaterial3D({color:[.15,.15,.15],roughness:.25,metallic:.75,side:'double'});
  groundMaterial.reflectionMap=mirror.texture;groundMaterial.reflectionDistortion=.008;
  groundMaterial.reflectionStrength=0;
  const ground=new Mesh3D(createPlaneGeometry3D({width:10,height:10}),groundMaterial).setRotation(-Math.PI/2,0,0);
  ground.castShadow=false;scene.addChild(ground);
  const geometry=createBoxGeometry3D(.9,1.5,.9);
  const colorSource={width:1,height:1,data:new Uint8Array([240,80,32,255])};
  const colorMap=new Texture3D(colorSource,{flipY:false,colorSpace:'srgb'});
  const material=createStandardMaterial3D({color:[.6,.5,.3],emissive:[1,.65,.35],emissiveMap:colorMap});
  const group=new InstancedMesh3D(geometry,material,2);
  group.setTransformAt(0,[-1,1,0]);group.setTransformAt(1,[1,1,0]);scene.addChild(group);
  const transparent=new Mesh3D(createPlaneGeometry3D({width:.9,height:.9}),
    createUnlitMaterial3D({color:[.1,.7,1],alphaMode:'blend',opacity:.4,depthWrite:false,side:'double',blending:'additive'}));
  transparent.setPosition(0,1.6,0);transparent.castShadow=false;scene.addChild(transparent);
  const descriptor={mirror,plane:[0,1,0,0],hidden:[ground]};
  const world=createPortableWorld3D(()=>({scene,camera,reflection:descriptor}),{
    composableWorld3D:true,composableLighting:true,composablePbrMaps:true,composableReflection:true,
    residentGeometry:true,streamGeometry:true
  });
  const pages=new Map([[colorSource,1]]);
  writeFileSync(join(dir,'reflection-emission.rgba'),colorSource.data);
  const cases=[];
  function save(name,id,{recover=false}={}) {
    const hud=new Uint8Array(24),h=new DataView(hud.buffer);
    [0x32524745,id,144,96,0,0].forEach((v,i)=>h.setUint32(i*4,v,true));
    function write(stem,bytes){
      const packet=Buffer.from(bytes),batches=packet.readUInt32LE(168);
      assert.equal(packet.toString('ascii',0,4),'E3DB');
      for(let i=0;i<batches;i++)writeFileSync(join(dir,stem+'.batch'+i),world.geometryBatch(1,id,i));
      writeFileSync(join(dir,stem+'.bin'),packet);return batches;
    }
    const batches=write(name,world.encode(hud,pages,1,id-1));
    const recoveryBatches=recover?write(name+'.recover',world.recover(1,id)):undefined;
    cases.push({name,batches,recover,recoveryBatches});
  }
  save('mirror-off',1);
  groundMaterial.reflectionStrength=.8;save('mirror-on',2);
  save('mirror-reuse',3,{recover:true});
  groundMaterial.reflectionStrength=0;save('mirror-clear',4);
  groundMaterial.reflectionStrength=.8;save('mirror-reenter',5);
  writeFileSync(join(dir,'world-reflection-composable.json'),JSON.stringify(cases));
}

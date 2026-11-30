// SPDX-License-Identifier: Apache-2.0
// Probe sRGB emission and linear ambient-only occlusion against analytical
// pixels, using the public material properties and the real native encoder.
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {InstancedMesh3D,Mesh3D,Scene3D,Texture3D,createPlaneGeometry3D,createPerspectiveCamera3D,
  createStandardMaterial3D,createAmbientLight3D,createDirectionalLight3D} from '@egret/engine/world3d';
import {createPortableWorld3D} from '../project/portable-world3d.mjs';

export function writePbrMapFixtures(dir) {
  const scene=new Scene3D(),camera=createPerspectiveCamera3D({aspect:1.5,fov:60,near:.1,far:30}).setPosition(0,0,6);
  scene.background=[0,0,0];
  const geometry=createPlaneGeometry3D({width:2.5,height:3});
  const material=()=>createStandardMaterial3D({color:[.5,.5,.5],roughness:1,metallic:0,emissive:[.3,.2,.1]});
  const mapped=material(),plain=material();
  const left=new InstancedMesh3D(geometry,mapped,1);
  left.setTransformAt(0,[-1.5,0,0]);scene.addChild(left);
  scene.addChild(new Mesh3D(geometry,plain).setPosition(1.5,0,0));
  const ambient=createAmbientLight3D({intensity:.4,color:[1,1,1]});
  scene.addChild(ambient);
  const direct=createDirectionalLight3D({intensity:1});
  direct.setPosition(0,0,4).lookAt(0,0,0);
  const oldEmission=[128,64,32,255],newEmission=[32,128,64,255],occlusion=[128,0,0,255];
  const texture=(values,colorSpace)=>new Texture3D({width:1,height:1,data:new Uint8Array(values)},{flipY:false,colorSpace});
  const emission=texture(oldEmission,'srgb'),ao=texture(occlusion,'linear');
  for(const [name,bytes] of [['pbr-emission',oldEmission],['pbr-emission-replacement',newEmission],['pbr-occlusion',occlusion]])
    writeFileSync(join(dir,name+'.rgba'),new Uint8Array(bytes));
  const pages=new Map([[emission.source,1]]),dataPages=new Map([[ao.source,2]]);
  const world=createPortableWorld3D(()=>({scene,camera}),{
    composableWorld3D:true,composablePbrMaps:true,residentGeometry:true,streamGeometry:true
  });
  const toLinear=value=>value/255<=.04045 ? value/255/12.92 : ((value/255+.055)/1.055)**2.4;
  const aces=t=>Math.max(0,Math.min(1,t*(2.51*t+.03)/(t*(2.43*t+.59)+.14)));
  const toByte=t=>Math.round(255*(t<=.0031308?t*12.92:1.055*t**(1/2.4)-.055));
  const probe=(x,ambientLight,values=[255,255,255],strength=0)=>[x,48,
    ...[.3,.2,.1].map((factor,i)=>toByte(aces(ambientLight*(1-strength+strength*occlusion[0]/255)+factor*toLinear(values[i])))),3];
  const cases=[];
  function save(name,id,{replace=false,recover=false,expected=[]}={}) {
    const hud=new Uint8Array(24),h=new DataView(hud.buffer);
    [0x32524745,id,144,96,0,0].forEach((v,i)=>h.setUint32(i*4,v,true));
    function write(stem,bytes) {
      const packet=Buffer.from(bytes),batches=packet.readUInt32LE(168);
      assert.equal(packet.toString('ascii',0,4),'E3DB');
      for(let i=0;i<batches;i++)writeFileSync(join(dir,stem+'.batch'+i),world.geometryBatch(1,id,i));
      writeFileSync(join(dir,stem+'.bin'),packet);return batches;
    }
    const batches=write(name,world.encode(hud,pages,1,id-1,dataPages));
    const recoveryBatches=recover?write(name+'.recover',world.recover(1,id)):undefined;
    cases.push({name,batches,replace,recover,recoveryBatches,expected});
  }
  const baseline=[probe(51,.2),probe(93,.2)];
  save('pbr-none',1,{expected:baseline});
  mapped.emissiveMap=emission;mapped.occlusionMap=ao;mapped.occlusionStrength=.5;
  save('pbr-mapped',2,{expected:[probe(51,.2,oldEmission,.5),baseline[1]]});
  // The page's slot and geometry are unchanged when the native texture is revised.
  save('pbr-replacement',3,{replace:true,recover:true,expected:[probe(51,.2,newEmission,.5),baseline[1]]});
  mapped.emissiveMap=undefined;mapped.occlusionMap=undefined;
  save('pbr-clear',4,{expected:baseline});
  scene.removeChild(ambient);scene.addChild(direct);
  save('pbr-direct',5);
  mapped.occlusionMap=ao;mapped.occlusionStrength=1;
  save('pbr-direct-occlusion',6);
  writeFileSync(join(dir,'world-pbr-composable.json'),JSON.stringify(cases));
}

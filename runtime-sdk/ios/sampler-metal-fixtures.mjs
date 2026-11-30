// SPDX-License-Identifier: Apache-2.0
// Same resident image sampled by material slots and adjacent draws with
// different addressing. Constant out-of-range UVs give analytical probes.
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {Attribute3D,Mesh3D,Scene3D,Texture3D,createPlaneGeometry3D,createPerspectiveCamera3D,
  createAmbientLight3D,createStandardMaterial3D,createUnlitMaterial3D} from '@egret/engine/world3d';
import {createPortableWorld3D} from '../project/portable-world3d.mjs';

export function writeSamplerFixtures(dir) {
  const scene=new Scene3D();scene.background=[0,0,0];
  scene.addChild(createAmbientLight3D({intensity:.2,color:[1,1,1]}));
  const camera=createPerspectiveCamera3D({aspect:1.5,fov:60,near:.1,far:30}).setPosition(0,0,6);
  const pixels=new Uint8Array([255,0,0,255,0,255,0,255]);
  const source={width:2,height:1,data:pixels};
  const base=new Texture3D(source,{wrapS:'clamp',wrapT:'clamp',anisotropy:2});
  const emission=new Texture3D(source,{wrapS:'mirror',magFilter:'nearest',minFilter:'nearest',mipmaps:false});
  const occlusion=new Texture3D(source,{colorSpace:'linear',wrapS:'mirror',magFilter:'nearest',minFilter:'nearest',mipmaps:false});
  const repeat=new Texture3D(source);
  const rightMap=new Texture3D(source,{wrapS:'mirror',magFilter:'nearest',minFilter:'nearest',mipmaps:false});
  const left=createStandardMaterial3D({map:base,emissive:[.4,.4,.4],emissiveMap:emission,
    occlusionMap:occlusion,occlusionStrength:.5,roughness:1,metallic:0});
  function panel(x,u,material){
    const shape=createPlaneGeometry3D({width:1.8,height:2});
    const uv=new Float32Array(shape.getAttribute('position').count*2);
    for(let i=0;i<uv.length;i+=2){uv[i]=u;uv[i+1]=.5;}
    shape.setAttribute('uv',new Attribute3D(uv,2));
    const mesh=scene.addChild(new Mesh3D(shape,material)).setPosition(x,0,0);
    mesh.castShadow=false;
  }
  panel(-2,1.75,left);
  panel(0,1.25,createUnlitMaterial3D({map:repeat}));
  panel(2,1.75,createUnlitMaterial3D({map:rightMap}));
  const pages=new Map([[source,1]]);
  const world=createPortableWorld3D(()=>({scene,camera}),{
    composableWorld3D:true,composablePbrMaps:true,composableSamplers:true,residentGeometry:true,streamGeometry:true
  });
  writeFileSync(join(dir,'sampler-atlas.rgba'),pixels);
  const aces=t=>t*(2.51*t+.03)/(t*(2.43*t+.59)+.14);
  const byte=x=>{const t=aces(x);return Math.round(255*(t<=.0031308?t*12.92:1.055*t**(1/2.4)-.055));};
  const probe=(x,r,g,b)=>[x,48,byte(r),byte(g),byte(b),3];
  const cases=[];
  function save(name,id,expected,recover=false){
    const hud=new Uint8Array(24),h=new DataView(hud.buffer);
    [0x32524745,id,144,96,0,0].forEach((v,i)=>h.setUint32(i*4,v,true));
    function write(stem,bytes){
      const packet=Buffer.from(bytes),batches=packet.readUInt32LE(168);
      assert.equal(packet.toString('ascii',0,4),'E3DB');
      for(let i=0;i<batches;i++)writeFileSync(join(dir,stem+'.batch'+i),world.geometryBatch(1,id,i));
      writeFileSync(join(dir,stem+'.bin'),packet);return batches;
    }
    const batches=write(name,world.encode(hud,pages,1,id-1,pages));
    const recoveryBatches=recover?write(name+'.recover',world.recover(1,id)):undefined;
    cases.push({name,batches,recover,recoveryBatches,probes:expected});
  }
  save('sampler-distinct',1,[probe(44,.4,.2,0),probe(72,1,0,0),probe(100,1,0,0)]);
  base.wrapS='mirror';base.anisotropy=1;base.magFilter=base.minFilter='nearest';base.mipmaps=false;
  emission.wrapS=occlusion.wrapS=rightMap.wrapS='clamp';
  save('sampler-swap',2,[probe(44,.1,.4,0),probe(72,1,0,0),probe(100,0,1,0)],true);
  for(const t of [base,emission,occlusion,rightMap]){
    t.wrapS=t.wrapT='repeat';t.magFilter=t.minFilter='linear';t.mipmaps=true;t.anisotropy=1;
  }
  save('sampler-default',3,[probe(44,0,.5,0),probe(72,1,0,0),probe(100,0,1,0)],true);
  writeFileSync(join(dir,'world-samplers-composable.json'),JSON.stringify(cases));
}

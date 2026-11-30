// SPDX-License-Identifier: Apache-2.0
// Exercise the real E3DA encoder with predictable lit colors. Pixel probes below
// are independent analytical alpha/depth oracles, not a copy of the renderer.
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {Attribute3D,Scene3D,Mesh3D,InstancedMesh3D,Texture3D,createBoxGeometry3D,createPlaneGeometry3D,
  createPerspectiveCamera3D,createAmbientLight3D,createStandardMaterial3D} from '@egret/engine/world3d';
import {createPortableWorld3D} from '../project/portable-world3d.mjs';

export function writeMixedFixtures(dir) {
  const width=144,height=96,scene=new Scene3D(),reference=new Scene3D();
  const camera=createPerspectiveCamera3D({fov:55,aspect:1.5,near:.1,far:40});
  camera.setPosition(0,0,8).lookAt(0,0,0);
  for(const s of [scene,reference]){
    s.background=[0,0,0];
    s.addChild(createAmbientLight3D({color:[1,1,1],intensity:1}));
  }
  const box=createBoxGeometry3D(1.2,1.2,1.2),opaque=createStandardMaterial3D({color:[0,1,0]});
  const instances=new InstancedMesh3D(box,opaque,2);
  scene.addChild(instances);
  const separate=[new Mesh3D(box,opaque),new Mesh3D(box,opaque)];
  for(const n of separate)reference.addChild(n);
  function pose(i,at){instances.setTransformAt(i,at);separate[i].setPosition(...at);}
  pose(0,[0,0,0]);pose(1,[2.8,2,0]);
  const farGeometry=createPlaneGeometry3D({width:9,height:5});
  const nearGeometry=createPlaneGeometry3D({width:9,height:5});
  // Texture alpha and packed vertex alpha must both multiply the material factor.
  const colors=new Float32Array(nearGeometry.getAttribute('position').count*4).fill(1);
  for(let i=3;i<colors.length;i+=4)colors[i]=.5;
  nearGeometry.setAttribute('color',new Attribute3D(colors,4));
  const texels=new Uint8Array([255,255,255,128]);
  const texture=new Texture3D({width:1,height:1,data:texels},{flipY:false});
  writeFileSync(join(dir,'mixed-alpha.rgba'),texels);
  const pages=new Map([[texture.source,1]]);
  const nearMaterial=createStandardMaterial3D({color:[0,0,1],map:texture,vertexColors:true,alphaMode:'blend',opacity:.75});
  const farMaterial=createStandardMaterial3D({color:[1,0,0],alphaMode:'blend',opacity:.5});
  function planes(s){
    // Insert the near draw first; the normal depth order must reverse this.
    const near=new Mesh3D(nearGeometry,nearMaterial).setPosition(0,0,-1);
    const far=new Mesh3D(farGeometry,farMaterial).setPosition(0,0,-2);
    near.castShadow=far.castShadow=false;
    s.addChild(near);s.addChild(far);
    return {near,far};
  }
  const layers=planes(scene),plainLayers=planes(reference);
  const options={instancing:true,transparentMaterials:true,residentGeometry:true,streamGeometry:true};
  const view=createPortableWorld3D(()=>({scene,camera}),options);
  // A second capture uses equivalent ordinary opaque draws, but identical transparent material semantics.
  const plain=createPortableWorld3D(()=>({scene:reference,camera}),options);
  let previous=-1,epoch=1,reversed=false,front=false;
  const cases=[];
  const aces=t=>t*(2.51*t+.03)/(t*(2.43*t+.59)+.14);
  const srgb=t=>Math.round(255*(t<=.0031308?t*12.92:1.055*Math.pow(t,1/2.4)-.055));
  const full=aces(1);
  function probe(x,y,r,g,b){return [x,y,srgb(r),srgb(g),srgb(b),3];}
  function add(name,upload,copy=0,discard=false,recover=false){
    const frameId=cases.length+1,hud=new Uint8Array(24),h=new DataView(hud.buffer);
    [0x32524745,frameId,width,height,0,0].forEach((v,i)=>h.setUint32(i*4,v,true));
    function save(prefix,packet,encoder){
      const bytes=Buffer.from(packet);
      assert.equal(bytes.toString('ascii',0,4),'E3DA');
      assert.equal(bytes.readUInt32LE(16)>>>16,0,'common simple light profile');
      const batches=bytes.readUInt32LE(168);
      for(let i=0;i<batches;i++)writeFileSync(join(dir,prefix+'.batch'+i),encoder.geometryBatch(epoch,frameId,i));
      writeFileSync(join(dir,prefix+'.bin'),bytes);
      return {bytes,batches};
    }
    const delta=save(name,view.encode(hud,pages,epoch,previous),view);
    const referenceFrame=save(name+'.plain',plain.encode(hud,pages,epoch,-1),plain);
    const {bytes,batches}=delta;const draws=bytes.readUInt32LE(16)&65535;
    assert.equal(draws,3);
    const drawAt=bytes.length-hud.length-draws*132;
    // The instance is first and ordinary blend draws are sorted by depth or explicit renderOrder.
    assert.notEqual(bytes.readUInt32LE(drawAt+128),0);
    assert.equal(bytes.readUInt32LE(drawAt+92)&4,0);
    assert.equal(bytes.readUInt32LE(drawAt+132),reversed?nearGeometry.id:farGeometry.id);
    assert.equal(bytes.readUInt32LE(drawAt+2*132),reversed?farGeometry.id:nearGeometry.id);
    for(let i=1;i<3;i++){
      assert.equal(bytes.readUInt32LE(drawAt+i*132+128),0);
      assert.equal(bytes.readUInt32LE(drawAt+i*132+92)&4,4);
    }
    const nearAlpha=nearMaterial.opacity*(128/255)*.5,farAlpha=farMaterial.opacity;
    const red=full*farAlpha*(reversed?1:1-nearAlpha),blue=full*nearAlpha*(reversed?1-farAlpha:1);
    const probes=[probe(47,48,red,0,blue),
      front?probe(72,48,0,full*(1-nearAlpha),full*nearAlpha):probe(72,48,0,full,0),
      probe(3,3,0,0,0)];
    let recoveryBatches;
    if(recover){
      const frozen=save(name+'.recover',view.recover(epoch,frameId),view);
      recoveryBatches=frozen.batches;
      assert.equal(frozen.bytes.readUInt32LE(160)&1,1);
    }
    cases.push({name,batches,plainBatches:referenceFrame.batches,upload,copy,discard,recover,recoveryBatches,
      residentBytes:128,group:1,draws:1,probes});
    previous=frameId;
  }
  add('mixed-reset',128);
  camera.setPosition(0,0,9).lookAt(0,0,0);add('mixed-camera',0);
  nearMaterial.opacity=.4;add('mixed-opacity',0);
  // Near plane is intentionally submitted first. The farther layer still has
  // to contribute because transparent draws depth-test but do not depth-write.
  layers.near.renderOrder=plainLayers.near.renderOrder=-1;reversed=true;add('mixed-order',0);
  pose(1,[2.7,2.2,0]);add('mixed-matrix',64,64,true);
  layers.near.renderOrder=plainLayers.near.renderOrder=0;reversed=false;
  layers.near.setPosition(0,0,1);plainLayers.near.setPosition(0,0,1);front=true;
  add('mixed-front',0);
  nearMaterial.opacity=.9;add('mixed-recover',0,0,false,true);
  writeFileSync(join(dir,'world-mixed.json'),JSON.stringify(cases));
}

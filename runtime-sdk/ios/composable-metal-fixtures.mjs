// SPDX-License-Identifier: Apache-2.0
// Original scene with an opaque depth-writing cutout instance, normal alpha
// and additive draws, plus a transparent EGR6 HUD over the same world target.
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {Attribute3D,Scene3D,Mesh3D,InstancedMesh3D,Texture3D,createPlaneGeometry3D,
  createPerspectiveCamera3D,createAmbientLight3D,createStandardMaterial3D,createUnlitMaterial3D} from '@egret/engine/world3d';
import {createPortableWorld3D} from '../project/portable-world3d.mjs';
import {encodeProjectFrame} from '../scene/project-frame.mjs';

export function writeComposableFixtures(dir) {
  const width=144,height=96,scene=new Scene3D();
  scene.background=[0,0,0];
  scene.addChild(createAmbientLight3D({color:[1,1,1],intensity:.25}));
  const camera=createPerspectiveCamera3D({fov:55,aspect:1.5,near:.1,far:40});
  camera.setPosition(0,0,8).lookAt(0,0,0);

  function plane(material,z) {
    const mesh=new Mesh3D(createPlaneGeometry3D({width:9,height:5}),material).setPosition(0,0,z);
    mesh.castShadow=false;
    scene.addChild(mesh);
    return mesh;
  }
  plane(createStandardMaterial3D({color:[0,1,0]}),-2);
  const texels=new Uint8Array([255,255,255,128]);
  const texture=new Texture3D({width:1,height:1,data:texels},{flipY:false});
  writeFileSync(join(dir,'composable-alpha.rgba'),texels);
  const pages=new Map([[texture.source,1]]);
  const geometry=createPlaneGeometry3D({width:2,height:2});
  const colors=new Float32Array(geometry.getAttribute('position').count*4).fill(1);
  for(let i=3;i<colors.length;i+=4)colors[i]=.75;
  geometry.setAttribute('color',new Attribute3D(colors,4));
  const cutout=createUnlitMaterial3D({color:[1,0,0],map:texture,vertexColors:true,alphaMode:'mask',alphaCutoff:.5});
  const instances=new InstancedMesh3D(geometry,cutout,2);
  instances.castShadow=false;
  instances.setTransformAt(0,[0,0,0]);
  instances.setTransformAt(1,[2.3,1.5,0]);
  scene.addChild(instances);

  const additive=createUnlitMaterial3D({color:[0,0,1],blending:'additive',opacity:.5});
  const normal=createUnlitMaterial3D({color:[0,1,0],alphaMode:'blend',opacity:.25});
  const front=plane(normal,1);
  const glow=plane(additive,-1);
  // Insert normal before additive, but both must follow the sorted world order.
  const view=createPortableWorld3D(()=>({scene,camera}),{
    composableWorld3D:true,instancing:true,transparentMaterials:true,residentGeometry:true,streamGeometry:true
  });

  const hudMaterials=[{light:[1,1,1,1],dark:[0,0,0],blend:'normal',filter:'nearest',
    magFilter:'nearest',minFilter:'nearest',addressU:'clamp-to-edge',addressV:'clamp-to-edge',
    mipLevel:0,maxAnisotropy:1}];
  const matrix={a:1,b:0,c:0,d:1,tx:0,ty:0};
  const redToBlue=[0,0,0,0,0, 0,0,0,0,0, 1,0,0,0,0, 0,0,0,1,0];
  function overlay(id,advanced) {
    const commands=advanced ? [
      {kind:'barrier',reason:'effect-enter',boundaryId:1,effect:{clips:[],blurRadius:0,colorMatrix:redToBlue}},
      {kind:'rect',rect:{x:4,y:4,width:8,height:8},fillColor:0xff0000,fillAlpha:1,materialIndex:0,opacity:1,matrix,clips:[]},
      {kind:'barrier',reason:'effect-exit',boundaryId:1}
    ] : [];
    const bytes=encodeProjectFrame({profile:'egret.shared-frame2d/1',colorRecipe:'egret.linear-srgb-pma/1',
      targetRepresentation:'egret.srgb-pma8-target/1',outputAlpha:'premultiplied',width,height,clearColor:0,
      clearAlpha:0,pages:[],regions:[],materials:hudMaterials,commands},id,new Map());
    assert.equal(Buffer.from(bytes).toString('ascii',0,4),advanced?'EGR6':'EGR2');
    return bytes;
  }

  const aces=t=>t*(2.51*t+.03)/(t*(2.43*t+.59)+.14);
  const srgb=t=>Math.round(255*(t<=.0031308?t*12.92:1.055*Math.pow(t,1/2.4)-.055));
  const g=aces(.25),full=aces(1),probe=(x,y,r,g,b)=>[x,y,srgb(r),srgb(g),srgb(b),3];
  let previous=-1;
  const epoch=1,cases=[];
  function save(name,packet,id) {
    const bytes=Buffer.from(packet);
    assert.equal(bytes.toString('ascii',0,4),'E3DB');
    const batches=bytes.readUInt32LE(168);
    for(let i=0;i<batches;i++)writeFileSync(join(dir,name+'.batch'+i),view.geometryBatch(epoch,id,i));
    writeFileSync(join(dir,name+'.bin'),bytes);
    return {batches,bytes};
  }
  function add(name,advanced,visible,additiveFirst,recover=false,discard=false) {
    const id=cases.length+1,hud=overlay(id,advanced);
    const result=save(name,view.encode(hud,pages,epoch,previous),id);
    const draws=result.bytes.readUInt32LE(16)&65535;
    assert.equal(draws,4);
    const drawAt=result.bytes.length-hud.length-draws*132;
    const lanes=Array.from({length:draws},(_,i)=>result.bytes.readUInt32LE(drawAt+i*132+92)&63);
    assert.equal(lanes.filter(flags=>(flags&8)!==0).length,1);
    assert.equal(lanes.filter(flags=>(flags&32)!==0).length,1);
    // Animate material state only; hidden/revealed pixels cannot cause a new
    // geometry allocation. The second draw order proves switching blend modes.
    const blue=full*.5*(additiveFirst ? .75 : 1),green=g*.75+full*.25;
    const probes=[probe(47,48,0,green,blue),
      visible?probe(72,48,full*.75,full*.25,0):probe(72,48,0,green,blue),
      advanced?probe(8,8,0,0,1):probe(8,8,0,0,0)];
    const recovery=recover?save(name+'.recover',view.recover(epoch,id),id):undefined;
    cases.push({name,batches:result.batches,probes,recover,discard,recoveryBatches:recovery?.batches,initial:id===1});
    previous=id;
  }
  add('composable-hidden',true,false,true);
  cutout.alphaCutoff=.25;add('composable-revealed',true,true,true,true,true);
  // Explicit order now runs normal alpha before additive. Additive must use its
  // own blend factors and must still fail against an opaque depth-writing cutout.
  front.renderOrder=-1;glow.renderOrder=1;
  add('composable-reverse',false,true,false,true);
  writeFileSync(join(dir,'world-composable.json'),JSON.stringify(cases));
}

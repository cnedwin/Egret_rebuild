// SPDX-License-Identifier: Apache-2.0
// Original analytical world and unchanged EGR6 HUD: compare per-draw ACES
// against real linear normal/additive blending followed by one post resolve.
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {InstancedMesh3D,Mesh3D,Scene3D,createPlaneGeometry3D,createPerspectiveCamera3D,
  createStandardMaterial3D,createUnlitMaterial3D} from '@egret/engine/world3d';
import {createPortableWorld3D} from '../project/portable-world3d.mjs';
import {encodeProjectFrame} from '../scene/project-frame.mjs';

export function writeHdrPostFixtures(dir) {
  const scene=new Scene3D(),camera=createPerspectiveCamera3D({aspect:1.5,fov:60,near:.1,far:30}).setPosition(0,0,6);
  scene.background=[0,0,0];
  const base=[.2,.4,.6],alpha=[.8,.1,.2],add=[0,.4,.8],geometry=createPlaneGeometry3D({width:2.5,height:3});
  function panel(material,z,order){
    const mesh=new Mesh3D(geometry,material).setPosition(-1.5,0,z);
    mesh.castShadow=false;mesh.renderOrder=order;scene.addChild(mesh);
  }
  panel(createUnlitMaterial3D({color:base}),0,0);
  panel(createUnlitMaterial3D({color:alpha,alphaMode:'blend',opacity:.5}),.2,1);
  panel(createUnlitMaterial3D({color:add,blending:'additive',opacity:.25}),.4,2);
  const bright=new InstancedMesh3D(createPlaneGeometry3D({width:1,height:1}),
    createStandardMaterial3D({color:[0,0,0],emissive:[1,.7,.3],emissiveIntensity:3,roughness:1}),1);
  bright.setTransformAt(0,[1.5,0,0],[0,0,Math.sin(.17),Math.cos(.17)]);bright.castShadow=false;scene.addChild(bright);
  let post;
  const world=createPortableWorld3D(()=>({scene,camera,post}),{composableWorld3D:true,composablePost:true,
    residentGeometry:true,streamGeometry:true});
  const materials=[{light:[1,1,1,1],dark:[0,0,0],blend:'normal',filter:'nearest',
    magFilter:'nearest',minFilter:'nearest',addressU:'clamp-to-edge',addressV:'clamp-to-edge',mipLevel:0,maxAnisotropy:1}];
  function hud(id){
    const commands=[
      {kind:'barrier',reason:'effect-enter',boundaryId:1,effect:{clips:[],blurRadius:0,
        colorMatrix:[0,0,0,0,0, 0,0,0,0,0, 1,0,0,0,0, 0,0,0,1,0]}},
      {kind:'rect',rect:{x:4,y:4,width:8,height:8},fillColor:0xff0000,fillAlpha:1,materialIndex:0,
        opacity:1,matrix:{a:1,b:0,c:0,d:1,tx:0,ty:0},clips:[]},
      {kind:'barrier',reason:'effect-exit',boundaryId:1}
    ];
    const packet=encodeProjectFrame({profile:'egret.shared-frame2d/1',colorRecipe:'egret.linear-srgb-pma/1',
      targetRepresentation:'egret.srgb-pma8-target/1',outputAlpha:'premultiplied',width:144,height:96,clearColor:0,
      clearAlpha:0,pages:[],regions:[],materials,commands},id,new Map());
    assert.equal(Buffer.from(packet).toString('ascii',0,4),'EGR6');return packet;
  }
  const clamp=x=>Math.max(0,Math.min(1,x));
  const aces=x=>clamp(x*(2.51*x+.03)/(x*(2.43*x+.59)+.14));
  const byte=x=>Math.round(255*(clamp(x)<=.0031308?clamp(x)*12.92:1.055*clamp(x)**(1/2.4)-.055));
  const linear=base.map((value,i)=>.5*value+.5*alpha[i]+.25*add[i]);
  const legacy=base.map((value,i)=>.5*aces(value)+.5*aces(alpha[i])+.25*aces(add[i]));
  const ambient=linear.map(aces);
  const graded0=linear.map(x=>aces(1.5*.8*x));
  const gray=graded0[0]*.2126+graded0[1]*.7152+graded0[2]*.0722;
  const graded=graded0.map(x=>(gray*.4+x*.6-.18)*1.1+.18);
  const probe=(rgb)=>[51,48,...rgb.map(byte),3];
  const cases=[];
  function save(name,id,{expected=[],recover=false,resized=false,targets=0,allocationDelta=0}={}){
    function write(stem,packet){
      const bytes=Buffer.from(packet),batches=bytes.readUInt32LE(168);
      assert.equal(bytes.toString('ascii',0,4),'E3DB');
      for(let i=0;i<batches;i++)writeFileSync(join(dir,stem+'.batch'+i),world.geometryBatch(1,id,i));
      writeFileSync(join(dir,stem+'.bin'),bytes);
      return batches;
    }
    const batches=write(name,world.encode(hud(id),new Map(),1,id-1));
    const recoveryBatches=recover?write(name+'.recover',world.recover(1,id)):undefined;
    cases.push({name,batches,expected,recover,recoveryBatches,resized,targets,allocationDelta});
  }
  save('hdr-legacy',1,{expected:[probe(legacy)]});
  post={};
  save('hdr-linear',2,{expected:[probe(ambient)],targets:1,allocationDelta:1});
  post={exposure:1.5,brightness:.8,contrast:1.1,saturation:.6,vignette:.3};
  save('hdr-grade',3,{expected:[probe(graded)],targets:1});
  post={fxaa:true};
  save('hdr-fxaa',4,{targets:2,allocationDelta:2,expected:[probe(ambient)]});
  post={bloom:{threshold:1,knee:.25,intensity:.8,levels:3},fxaa:true};
  save('hdr-bloom',5,{targets:5,allocationDelta:5});
  save('hdr-repeat',6,{targets:5});
  post=undefined;save('hdr-off',7,{expected:[probe(legacy)]});
  post={bloom:{threshold:1,knee:.25,intensity:.8,levels:3},fxaa:true};
  save('hdr-reenable',8,{targets:5,allocationDelta:5});
  post={...post,bloom:{...post.bloom,levels:6}}; // 96x64 fits five levels, not six.
  save('hdr-resize',9,{targets:7,allocationDelta:7,resized:true,recover:true});
  writeFileSync(join(dir,'world-post-composable.json'),JSON.stringify(cases));
}

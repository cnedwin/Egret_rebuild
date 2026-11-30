// SPDX-License-Identifier: Apache-2.0
// The same authored submerged floor and wave controls run on desktop and native hosts.
import {Scene3D,Water3D,Mesh3D,createBoxGeometry3D,createStandardMaterial3D,createPerspectiveCamera3D,createAmbientLight3D,createDirectionalLight3D} from '@egret/engine/world3d';

export function createWaterProbeScenario(){
  const width=144,height=96,scene=new Scene3D(),camera=createPerspectiveCamera3D({near:.3,far:80,fov:46});
  scene.background=[.08,.12,.2];camera.setPosition(0,3.8,7).lookAt(0,-.05,0);
  scene.addChild(createAmbientLight3D({intensity:.85}));
  const sun=scene.addChild(createDirectionalLight3D({intensity:.85}));sun.setPosition(4,7,3).lookAt(0,0,0);
  function cube(color,size,at,{blend=false}={}){
    const m=createStandardMaterial3D({color,roughness:.75});if(blend){m.alphaMode='blend';m.opacity=.65;m.depthWrite=false;}
    const mesh=new Mesh3D(createBoxGeometry3D({width:size[0],height:size[1],depth:size[2]}),m).setPosition(...at);mesh.castShadow=false;scene.addChild(mesh);return mesh;
  }
  const floor=cube(0xffa030,[7,.1,7],[0,-.42,0]);
  cube(0x7fb035,[1.8,.09,5],[-2.45,-.12,0]);
  cube(0x206bff,[.9,2,.9],[1.5,.9,-1.75]);
  const shallow=cube(0xe5d050,[.7,.35,.7],[-.6,-.23,-.6]);
  const transparent=cube(0xff00dd,[.35,.09,.35],[0,-.2,-.55],{blend:true});
  const front=cube(0x15ffad,[.5,.2,.5],[.4,.4,2.1],{blend:true});transparent.visible=front.visible=false;
  const water=new Water3D({width:6,depth:6,segments:32,color:0x3f9fb8,deepColor:0x1f5f7a,amplitude:.06,wavelength:7,clarity:.7,reflectionSize:64});
  water.reflection.interval=3;water.reflection.shadows=false;water.material.reflectionDistortion=.04;scene.addChild(water);
  let mirror=true,post,index=-1;
  const states=[
    ['water-original',()=>{}],
    ['water-steady',()=>{}],
    ['water-wave',()=>{water.time=2.1;},true],
    ['water-under-transparent',()=>{transparent.visible=true;}],
    ['water-front-transparent',()=>{transparent.visible=false;front.visible=true;}],
    ['water-opaque-replacement',()=>{front.visible=false;floor.material.setColor(0x35e780);}],
    ['water-mirror-none',()=>{water.reflection.toneMapping='none';},true],
    ['water-hdr',()=>{water.reflection.toneMapping=undefined;post={exposure:1,bloom:{threshold:1.25,knee:.4,intensity:.4},fxaa:true};},true],
    ['water-cleared',()=>{water.visible=false;mirror=false;},true],
    ['water-copy-control',()=>{water.visible=true;water.material.reflectionStrength=0;post=undefined;shallow.visible=false;floor.material.setColor(0xffa030);transparent.setPosition(.4,-.27,-.9);}],
    ['water-copy-hidden-blend',()=>{transparent.visible=true;}],
    ['water-copy-hidden-blend-color',()=>{transparent.material.setColor(0x00ff00);}],
    ['water-copy-opaque-color',()=>{transparent.visible=false;floor.material.setColor(0x35e780);},true]
  ];
  return {width,height,scene,camera,water,stepCount:states.length,
    step(id){if(id!==index+1||id>=states.length)throw RangeError('Water probe steps are sequential');index=id;const [name,apply,recover=false]=states[id];apply();return {id,name,recover};},
    view:()=>({scene,camera,...(mirror&&{reflection:{mirror:water.reflection,plane:[0,1,0,0],hidden:[water]}}),...(post&&{post})}),
    close(){water.reflection.dispose();}
  };
}

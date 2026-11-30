// SPDX-License-Identifier: Apache-2.0
// Original procedural thin dielectric scene; the same material settings are
// used by the Rally golden-bell dome, without importing game art or rules.
import {Scene3D,Mesh3D,createPlaneGeometry3D,createOrthographicCamera3D,createGlassMaterial3D,createUnlitMaterial3D,createStandardMaterial3D,PlanarReflection3D} from '@egret/engine/world3d';
import {createWaterProbeScenario} from './world3d-water-probe.mjs';
const W=144,H=96,background=[.12,.28,.42],tint=[1,.6795424818992615,.1441284716129303],emission=[.6,.45,.12];
const aces=t=>Math.max(0,Math.min(1,t*(2.51*t+.03)/(t*(2.43*t+.59)+.14)));
const srgb=t=>Math.round(255*(t<=.0031308?12.92*t:1.055*t**(1/2.4)-.055));
const blend=(source,destination,alpha)=>source.map((v,i)=>v*alpha+destination[i]*(1-alpha));
function material(){
 const m=createGlassMaterial3D({color:0xffd76a,roughness:.1,opacity:.4});
 m.setEmissive([1,.75,.2]);m.emissiveIntensity=.6;return m;
}
function sceneBase(){const scene=new Scene3D(),camera=createOrthographicCamera3D({aspect:1.5,height:6,near:.1,far:40}).setPosition(0,0,6);
 scene.background=[0,0,0];return {scene,camera};}
function mesh(scene,geometry,m,z,reverse=false){const node=new Mesh3D(geometry,m).setPosition(0,0,z);if(reverse)node.setRotation(0,Math.PI,0);node.castShadow=false;scene.addChild(node);return node;}
const glassResult=(opaque,linear)=>emission.map((v,i)=>Math.min(1,(linear?v:aces(v))+opaque[i]*tint[i]*.96));
const probe=(rgb,tol=5)=>[[72,48,...rgb.map(srgb),tol]];

export function createThinOnlyProbe({forceHdr=false}={}){
 const {scene,camera}=sceneBase(),large=createPlaneGeometry3D({width:10,height:7}),small=createPlaneGeometry3D({width:2.5,height:2.5});
 mesh(scene,large,createUnlitMaterial3D({color:background}),-3);
 const first=mesh(scene,small,material(),0),second=mesh(scene,small,material(),1);
 const ordinary=mesh(scene,small,createUnlitMaterial3D({color:[1,0,0],alphaMode:'blend',opacity:.5}),-1);
 first.visible=second.visible=ordinary.visible=false;let post=forceHdr?{}:undefined;
 const opaque=background.map(aces),glass=glassResult(opaque,false);
 function step(id){
  if(id===1)first.visible=true;
  else if(id===2)second.visible=true;
  else if(id===3)ordinary.visible=true;
  else if(id===4)post={exposure:2};
  else if(id===5){first.visible=second.visible=ordinary.visible=false;post=forceHdr?{}:undefined;}
  let rgb=opaque;
  if(id===1)rgb=blend(glass,opaque,.4);
  if(id===2)rgb=blend(glass,blend(glass,opaque,.4),.4);
  if(id===3)rgb=blend(glass,blend(glass,blend([aces(1),0,0],opaque,.5),.4),.4);
  if(id===4){const source=glassResult(background,true);rgb=blend(source,blend(source,blend([1,0,0],background,.5),.4),.4).map(v=>aces(v*2));}
  // Metal's readable main target preserves scene-linear samples until the
  // final tone map. Default direct probes retain their original GLES values.
  if(forceHdr&&id!==4){
    const source=glassResult(background,true);
    rgb=background;
    if(id===3)rgb=blend([1,0,0],rgb,.5);
    if(id>=1&&id<=3)rgb=blend(source,rgb,.4);
    if(id>=2&&id<=3)rgb=blend(source,rgb,.4);
    rgb=rgb.map(aces);
  }
  const names=['thin-control','thin-glass','thin-overlap','thin-unrelated-transparency','thin-hdr','thin-cleared'];
  return {name:names[id],expected:probe(rgb),...(id===5?{sameAs:names[0]}:id>0?{differentFrom:names[id-1],minDifferentPixels:100}:{}),recover:true};
 }
 return {width:W,height:H,scene,camera,stepCount:6,step,view:()=>({scene,camera,post}),close(){}};
}
export function createThinMirrorProbe(){
 const {scene,camera}=sceneBase(),large=createPlaneGeometry3D({width:10,height:7}),small=createPlaneGeometry3D({width:2.5,height:2.5});
 const mirror=new PlanarReflection3D({width:72,height:48});mirror.toneMapping='none';mirror.interval=3;mirror.shadows=false;
 const m=createStandardMaterial3D({color:[1,1,1],metallic:1,roughness:0,environmentIntensity:0});
 m.environmentIntensity=0;m.reflectionMap=mirror.texture;m.reflectionStrength=1;m.reflectionDistortion=0;
 const receiver=mesh(scene,large,m,-3);
 mesh(scene,large,createUnlitMaterial3D({color:background}),12,true);
 const glass=mesh(scene,small,material(),9,true);glass.visible=false;
 let refreshToken=0;
 function step(id){if(id===1){glass.visible=true;refreshToken=1;}
  if(id===3){glass.visible=false;refreshToken=2;}
  const names=['thin-mirror-control','thin-mirror-refresh','thin-mirror-reuse','thin-mirror-cleared'];
  const pixel=glass.visible?blend(glassResult(background,true),background,.4):background;
  return {name:names[id],expected:probe(pixel,7),...(id===2?{sameAs:names[1]}:id===3?{sameAs:names[0]}:id===1?{differentFrom:names[0],minDifferentPixels:30}:{}),recover:true};}
 return {width:W,height:H,scene,camera,stepCount:4,step,view:()=>({scene,camera,reflection:{mirror,plane:[0,0,1,3],hidden:[receiver],refreshToken}}),close:()=>mirror.dispose()};
}
export function createCombinedThinWaterProbe(){
 const original=createWaterProbeScenario();original.step(0);original.water.material.reflectionStrength=0;
 const glass=mesh(original.scene,createPlaneGeometry3D({width:2.3,height:1.5}),material(),1.5);glass.setPosition(0,1.2,1.5);glass.visible=false;
 function step(id){glass.visible=id===1;return {name:['combined-water-control','combined-water-glass','combined-water-restored'][id],expected:[],
   ...(id===1?{differentFrom:'combined-water-control',minDifferentPixels:30}:id===2?{sameAs:'combined-water-control'}:{}),recover:true};}
 return {...original,stepCount:3,step};
}

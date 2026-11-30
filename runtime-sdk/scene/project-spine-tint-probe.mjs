// SPDX-License-Identifier: Apache-2.0
// Host-neutral first-party two-color material/geometry oracle and scene.
import {Bitmap,Mesh2D,Sprite,createAssetRef,createAssetType,createEngine,createImageData2D,createSharedGeometry2D,createSharedMaterial2D,createSpriteSheet,createTexture,isTexture} from '@egret/engine';
import {captureHost} from './scene.mjs';

export const LOGICAL=[24,16];
export const BACKGROUND=[32,64,96];
export const RAW=[180,90,40,160];
const WHITE=[1,1,1,1], ZERO=[0,0,0];
const VL=[.8,.7,.6,.75], VD=[.25,.15,.45], ML=[.55,.8,.6,.875], MD=[.1,.3,.25];
const alpha=.8;
export const CASES=[
  {name:'neutral',kind:'neutral',format:'EGR2'},
  {name:'screen',kind:'screen',format:'EGR8'},
  {name:'material',kind:'material',format:'EGR8'},
  {name:'vertex',kind:'vertex',format:'EGR8'},
  {name:'both',kind:'both',format:'EGR8'},
  {name:'effect',kind:'effect',format:'EGR8'},
  {name:'affine-mapped',kind:'affine-mapped',format:'EGR8'},
  {name:'world-hud',kind:'world-hud',format:'E3DB',world:true}
];
const code=rgb=>rgb[0]*65536+rgb[1]*256+rgb[2];
const decode=b=>{const x=b/255;return x<=.04045?x/12.92:((x+.055)/1.055)**2.4;};
const encode=x=>Math.round(255*(x<=.0031308?12.92*x:1.055*x**(1/2.4)-.055));
const cap=a=>{let i=255;while(decode(i)>a)i--;return i;};
const pm=raw=>{const a=raw[3]/255;return raw.slice(0,3).map(v=>decode(Math.min(cap(a),encode(decode(v)*a))));};
export function tintOracle(raw,bg,{opacity=1,vertexLight=WHITE,vertexDark=ZERO,materialLight=WHITE,materialDark=ZERO,blend='normal'}={}){
 const a=raw[3]/255,p=pm(raw),factor=opacity*vertexLight[3]*materialLight[3];
 const channels=p.map((c,i)=>{const v=c*vertexLight[i]+(a-c)*vertexDark[i];return factor*(v*materialLight[i]+(a-v)*materialDark[i]);});
 return channels.map((c,i)=>encode(Math.min(1,c+decode(bg[i])*(1-(blend==='screen'?c:factor*a)))));
}
export function pixelSource(rgb){
 const p=new Uint8Array(16);for(let i=0;i<4;i++)p.set(rgb,4*i);return p;
}
function spec(kind){
 const withVertex=['vertex','both','effect','world-hud'].includes(kind);
 const withMaterial=['material','both','effect','affine-mapped','world-hud'].includes(kind);
 const blend=['screen','both','affine-mapped','world-hud'].includes(kind)?'screen':'normal';
 return {mesh:withVertex,opacity:kind==='neutral'?1:alpha,vertexLight:withVertex?VL:WHITE,vertexDark:withVertex?VD:ZERO,materialLight:withMaterial?ML:WHITE,materialDark:withMaterial?MD:ZERO,blend};
}
function probes(kind){
 const s=spec(kind),bg=kind==='effect'?[0,0,0]:BACKGROUND;
 // The identity group has a black opaque backing on the stage inside the group.
 const c=tintOracle(RAW,bg,s);
 return [[1,1,...(kind==='world-hud'?[255,255,0]:BACKGROUND),2],[9,7,...c,2],[13,9,...c,2],[23,15,...(kind==='world-hud'?[255,255,0]:BACKGROUND),2]];
}
export function spineTintProbes(kind){return probes(kind);}
export async function createSpineTintProbe(kind,{host=captureHost()}={}){
 const engine=await createEngine({host}),scope=engine.createScope(),pixels=pixelSource(RAW);
 const image=createImageData2D({width:2,height:2,pixels});
 const type=createAssetType('rsdk-spine-tint-probe',isTexture);
 engine.assets.register(type,{async load(){return createTexture(image);},dispose(v){v.dispose();}});
 const lease=scope.use(await engine.assets.acquire(createAssetRef(type,'source')));
 const s=spec(kind),world=kind==='world-hud';
 const fill=(node,rgb,x,y,w,h)=>node.graphics.beginFill(code(rgb)).drawRect(x,y,w,h).endFill();
 let parent=engine.stage;
 if(world){const background=parent.addChild(scope.use(new Sprite()));fill(background,BACKGROUND,4,4,16,8);}
 if(kind==='effect'){
  // A blur/matrix group composites its transparent children back onto the opaque stage.
  parent=parent.addChild(scope.use(new Sprite()));
  parent.renderEffect={colorMatrix:[1,0,0,0,0,0,1,0,0,0,0,0,1,0,0,0,0,0,1,0]};
  fill(parent,[0,0,0],4,4,16,8);
 }
 if(kind==='affine-mapped'){
  const clip=parent.addChild(scope.use(new Sprite()));Object.assign(clip,{x:12,y:8,rotation:20});
  clip.clipRect={x:-8,y:-6,width:16,height:12};parent=clip;
  const sheet=scope.use(createSpriteSheet(lease,[{name:'rotated',x:0,y:0,width:2,height:2,layout:{sourceWidth:2,sourceHeight:2,trimX:0,trimY:0,packedRotation:90}}],'trim-rotation-v1'));
  const bitmap=parent.addChild(scope.use(sheet.createBitmap('rotated')));
  Object.assign(bitmap,{x:-8,y:-6,scaleX:8,scaleY:6,alpha:s.opacity});
  bitmap.sharedMaterial=createSharedMaterial2D({blend:s.blend,light:s.materialLight,dark:s.materialDark,filter:'nearest',magFilter:'nearest',minFilter:'nearest'});
 }else{
  let node;
  if(s.mesh){
   const vertex=4,repeat=(value)=>new Float32Array(Array.from({length:vertex},()=>value).flat());
   const geometry=createSharedGeometry2D({positions:new Float32Array([4,4,20,4,20,12,4,12]),uvs:new Float32Array([0,0,1,0,1,1,0,1]),lightColors:repeat(s.vertexLight),darkColors:repeat(s.vertexDark),indices:new Uint16Array([0,1,2,0,2,3])});
   node=parent.addChild(scope.use(new Mesh2D(lease,geometry)));
  }else{
   node=parent.addChild(scope.use(new Bitmap(lease)));Object.assign(node,{x:4,y:4,scaleX:8,scaleY:4});
  }
  node.alpha=s.opacity;
  node.sharedMaterial=createSharedMaterial2D({blend:s.blend,light:s.materialLight,dark:s.materialDark,filter:'nearest',magFilter:'nearest',minFilter:'nearest'});
 }
 return {engine,pages:new Map([[image,1]]),uploads:[{slot:1,width:2,height:2,pixels}],
    capture(transparent=false){return engine.captureSharedFrame({width:LOGICAL[0],height:LOGICAL[1],clearColor:transparent?0:code(BACKGROUND),clearAlpha:transparent?0:1,outputAlpha:transparent?'premultiplied':'opaque'});},
    async close(){try{scope.dispose();}finally{await engine.dispose();}}};
}

// SPDX-License-Identifier: Apache-2.0
// Original self-contained public display-tree scenario. Its CPU oracle uses
// the authored transforms and local bounds, never the encoded clip table.
import {Bitmap,Sprite,createAssetRef,createAssetType,createEngine,createImageData2D,createSpriteSheet,createTexture,isTexture} from '@egret/engine';
import {captureHost} from './scene.mjs';

export const LOGICAL=[24,20];
export const CASES=[
  {name:'axis',kind:'axis',physical:[48,40],format:'EGR2'},
  {name:'rotated',kind:'rotated',physical:[48,40],format:'EGR7'},
  {name:'nested',kind:'nested',physical:[48,40],format:'EGR7'},
  {name:'nested-scaled',kind:'nested',physical:[48,31],format:'EGR7'},
  {name:'effect',kind:'effect',physical:[48,40],format:'EGR7'},
  {name:'effect-scaled',kind:'effect',physical:[48,31],format:'EGR7'},
  {name:'mapped',kind:'mapped',physical:[48,40],format:'EGR7'},
  {name:'world-hud',kind:'nested',physical:[48,40],format:'E3DB',world:true}
];
const red=[255,0,0],blue=[0,0,255],green=[0,255,0],black=[0,0,0];
const outerRect=[0,0,11,10],innerRect=[0,0,6,6];
const outerTransform={x:12,y:2,rotation:35,scaleX:1,scaleY:1,skewX:0,skewY:0};
const innerTransform={x:8,y:2,rotation:0,scaleX:-1,scaleY:1.18,skewX:-12,skewY:20};
const paintRed=[0,0,0,0,255,0,0,0,0,0,0,0,0,0,0,0,0,0,0,255];

function apply(node,transform){Object.assign(node,transform);return node;}
function attach(parent,scope){return parent.addChild(scope.use(new Sprite()));}
function rect(node,values){const [x,y,width,height]=values;node.clipRect={x,y,width,height};}
function fill(node,rgb,x,y,width,height){node.graphics.beginFill(rgb).drawRect(x,y,width,height).endFill();}
function inversePoint([x,y],v){
  const ax=(v.rotation+v.skewY)*Math.PI/180,ay=(v.rotation+v.skewX)*Math.PI/180;
  const a=Math.cos(ax)*v.scaleX,b=Math.sin(ax)*v.scaleX,c=-Math.sin(ay)*v.scaleY,d=Math.cos(ay)*v.scaleY;
  const det=a*d-b*c,dx=x-v.x,dy=y-v.y;
  return [(d*dx-c*dy)/det,(-b*dx+a*dy)/det];
}
function inside([x,y],[left,top,width,height]){
  return x>=left&&y>=top&&x<left+width&&y<top+height;
}
function edgeDistance([x,y],[left,top,width,height]){
  return Math.min(Math.abs(x-left),Math.abs(x-left-width),Math.abs(y-top),Math.abs(y-top-height));
}

export function affineClipOracle(kind,point){
  if(edgeDistance(point,[0,0,3,3])<.12)return undefined;
  if(inside(point,[0,0,3,3]))return green;
  const outer=inversePoint(point,kind==='axis'?{...outerTransform,x:4,rotation:0}:outerTransform);
  if(edgeDistance(outer,outerRect)<.12)return undefined;
  if(!inside(outer,outerRect))return black;
  if(kind==='nested'){
    const inner=inversePoint(outer,innerTransform);
    if(edgeDistance(inner,innerRect)<.12)return undefined;
    if(!inside(inner,innerRect))return black;
  }
  return kind==='mapped'?blue:red;
}

/** Select representative interior and exterior probes belonging to each color,
 * including invisible pixels inside the displaced clip's coarse screen box.
 */
export function affineClipProbes(kind,physical){
  const candidates=new Map();
  for(let y=0;y<physical[1];y++)for(let x=0;x<physical[0];x++){
    const point=[(x+.5)*LOGICAL[0]/physical[0],(y+.5)*LOGICAL[1]/physical[1]];
    const expected=affineClipOracle(kind,point);
    if(!expected)continue;
    const key=expected.join(',');let list=candidates.get(key);
    if(!list)candidates.set(key,list=[]);
    list.push([x,y,...expected,2]);
  }
  const selected=[];
  for(const list of candidates.values()){
    const count=Math.min(24,list.length);
    for(let i=0;i<count;i++)selected.push(list[Math.floor((i+.5)*list.length/count)]);
  }
  // A guaranteed coarse-AABB false-positive point in the rotated states.
  if(kind!=='axis'){
    const x=Math.floor(6.25*physical[0]/LOGICAL[0]),y=Math.floor(3.25*physical[1]/LOGICAL[1]);
    const expected=affineClipOracle(kind,[(x+.5)*LOGICAL[0]/physical[0],(y+.5)*LOGICAL[1]/physical[1]]);
    if(expected)selected.push([x,y,...expected,2]);
  }
  return selected;
}

export async function createAffineClipProbe(kind,{host=captureHost()}={}){
  const engine=await createEngine({host}),scope=engine.createScope(),pages=new Map(),uploads=[];
  const outer=attach(engine.stage,scope);
  apply(outer,kind==='axis'?{...outerTransform,x:4,rotation:0}:outerTransform);rect(outer,outerRect);
  if(kind==='nested'){
    const inner=attach(outer,scope);apply(inner,innerTransform);rect(inner,innerRect);
    fill(inner,0xff0000,-40,-40,80,80);
  }else if(kind==='effect'){
    // The constant-alpha matrix deliberately creates color outside the sparse
    // input graphic and after blur. The final clip must remove that output.
    const group=attach(outer,scope);group.renderEffect={colorMatrix:paintRed,blurRadius:1};
    fill(group,0xffffff,3,3,2,2);
  }else if(kind==='mapped'){
    const pixels=new Uint8Array(2*2*4);for(let i=0;i<4;i++)pixels.set([0,0,255,255],4*i);
    const image=createImageData2D({width:2,height:2,pixels});
    const type=createAssetType('rsdk-affine-clip-blue',isTexture);
    engine.assets.register(type,{async load(){return createTexture(image);},dispose(value){value.dispose();}});
    const lease=scope.use(await engine.assets.acquire(createAssetRef(type,'mapped')));
    const sheet=scope.use(createSpriteSheet(lease,[{name:'blue',x:0,y:0,width:2,height:2,layout:{sourceWidth:2,sourceHeight:2,trimX:0,trimY:0,packedRotation:90}}],'trim-rotation-v1'));
    const bitmap=outer.addChild(scope.use(sheet.createBitmap('blue')));bitmap.scaleX=bitmap.scaleY=8;
    pages.set(image,1);uploads.push({slot:1,width:2,height:2,pixels});
  }else{
    fill(outer,0xff0000,-40,-40,80,80);
  }
  const sibling=attach(engine.stage,scope);fill(sibling,0x00ff00,0,0,3,3);
  return {engine,pages,uploads,capture(transparent=false){return engine.captureSharedFrame({width:LOGICAL[0],height:LOGICAL[1],clearColor:0,clearAlpha:transparent?0:1,outputAlpha:transparent?'premultiplied':'opaque'});},
    async close(){try{scope.dispose();}finally{await engine.dispose();}}};
}

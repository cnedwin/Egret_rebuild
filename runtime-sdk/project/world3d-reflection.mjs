// SPDX-License-Identifier: Apache-2.0
import {reflectionInterval3D,reflectionRevision3D,reflectionGuard3D,setDetailTier3D} from './native-world3d-helpers.mjs';
import {nativeThinTransmissionRow} from './world3d-thin-transmission.mjs';
import {InstancedMesh3D,Lod3D,Object3D,PlanarReflection3D,RenderList3D,RenderTarget3D} from '@egret/engine/world3d';
import {activeInstanceCount} from './world3d-instances.mjs';

import {extendAdvancedWorldShadows} from './world3d-advanced-shadows.mjs';

// A single planar target is owned by the native device, not by the game's CPU page table.
const MAGIC=0x31464552, HEADER=128, MAX=4096;
function refuse(reason){throw new RangeError('Native planar reflection: '+reason);}
const u32=n=>Number.isInteger(n)&&n>=0&&n<=0xffffffff;
const count=n=>u32(n)&&n<=MAX;
const edge=n=>Number.isInteger(n)&&n>=1&&n<=2048;
const finite=n=>typeof n==='number'&&Number.isFinite(Math.fround(n));
function vector(value,length){
  return value?.length===length&&Array.from(value).every(finite);
}

/** Immutable REF1 block. Draws 0..mainCount are the ordinary light plan; appended
 * entries are mirror-only. The mirror pass references ordered draws without
 * ever sampling its own target; geometry remains in the common resident table. */
export function encodeReflectionPlan({frameId,targetId,targetVersion,size,contentFrame,update,shadows,
  mainCount,drawCount,viewProjection,eye,mirrorDraws,receivers}){
  if(![frameId,targetId,targetVersion,contentFrame].every(u32)||targetId===0||
     size?.length!==2||!Array.from(size).every(edge)||
     typeof update!=='boolean'||typeof shadows!=='boolean'||(contentFrame===frameId)!==update||
     !count(mainCount)||!count(drawCount)||mainCount===0||mainCount>drawCount||
     !vector(viewProjection,16)||!vector(eye,3)||
     !Array.isArray(mirrorDraws)||!count(mirrorDraws.length)||
     !Array.isArray(receivers)||!count(receivers.length)||receivers.length===0)
    refuse('invalid target, frame or draw descriptor');
  const mirror=new Set();
  for(const index of mirrorDraws){
    if(!u32(index)||index>=drawCount||mirror.has(index))refuse('invalid mirror draw index');
    mirror.add(index);
  }
  for(let i=mainCount;i<drawCount;i++)if(!mirror.has(i))refuse('unreferenced mirror-only draw');
  let previous=-1;
  for(const item of receivers){
    const {index,strength,distortion}=item??{};
    if(!u32(index)||index>=mainCount||index<=previous||mirror.has(index)||
       !finite(strength)||strength<0||strength>1||!finite(distortion)||distortion<0||distortion>0.25)
      refuse('invalid or self-sampling receiver');
    previous=index;
  }
  const length=HEADER+4*mirrorDraws.length+12*receivers.length;
  if(length>65532)refuse('mirror descriptor exceeds auxiliary budget');
  const bytes=new Uint8Array(length),v=new DataView(bytes.buffer);
  [MAGIC,length,targetId,targetVersion,...size,contentFrame,(update?1:0)|(shadows?2:0),
    mainCount,mirrorDraws.length,receivers.length,0].forEach((n,i)=>v.setUint32(i*4,n,true));
  Array.from(viewProjection).forEach((n,i)=>v.setFloat32(48+4*i,n,true));
  Array.from(eye).forEach((n,i)=>v.setFloat32(112+4*i,n,true));
  let offset=HEADER;
  for(const index of mirrorDraws){v.setUint32(offset,index,true);offset+=4;}
  for(const {index,strength,distortion} of receivers){
    v.setUint32(offset,index,true);v.setFloat32(offset+4,strength,true);v.setFloat32(offset+8,distortion,true);offset+=12;
  }
  return bytes;
}

const same=(a,b)=>a.length===b.length&&a.every((value,i)=>value===b[i]);
function descendant(node,ancestor) {
  for(let parent=node;parent;parent=parent.parent)if(parent===ancestor)return true;
  return false;
}
function supportedTarget(target) {
  const texture=target?.texture;
  return target instanceof RenderTarget3D && !target.isDisposed && target.format==='rgba8' && target.depth && !target.depthTexture &&
    edge(target.width)&&edge(target.height)&&texture&&!texture.isDisposed&&texture.source===target&&texture.colorSpace==='srgb'&&
    !texture.flipY&&!texture.hasTransform&&texture.channel===0&&texture.wrapS==='clamp'&&texture.wrapT==='clamp'&&
    texture.minFilter==='linear'&&texture.magFilter==='linear'&&!texture.mipmaps&&texture.anisotropy===1;
}
/** A disabled/rejected receiver does not consume a CPU image page or sample a native target. */
export function isNativeReflectionMap(material) {
  return Boolean(material.reflectionMap && supportedTarget(material.reflectionMap.source) &&
    material.reflectionMap===material.reflectionMap.source.texture);
}
export function isDisabledReflection(material) {
  return Boolean(material.reflectionStrength===0 && isNativeReflectionMap(material));
}
function sameLights(a,b,tiledLights=false) {
  return (tiledLights ? ['directionalLights','spotLights'] : ['directionalLights','pointLights','spotLights','tiledPointLights']).every(key=>same(a[key],b[key])) &&
    ['ambient','hemisphereSky','hemisphereGround'].every(key=>same(a[key],b[key]));
}
function sameConfig(a,b) {
  return a&&a.scene===b.scene&&a.target===b.target&&a.targetVersion===b.targetVersion&&
    a.tone===b.tone&&a.exposure===b.exposure&&a.layerMask===b.layerMask&&a.shadows===b.shadows&&a.shadowSize===b.shadowSize&&a.shadowKind===b.shadowKind&&a.clipBias===b.clipBias&&a.interval===b.interval&&
    (a.view===b.view||(a.view&&b.view&&same(a.view,b.view)))&&
    a.revision===b.revision&&a.refreshToken===b.refreshToken&&same(a.size,b.size)&&same(a.plane,b.plane)&&same(a.hidden,b.hidden);
}
function policyOffset(bytes) {return 128+new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength).getUint32(4,true)*28;}
function extendLighting(scene,lighting,mainCount,mirrorOnly,shadows) {
  if(!lighting||!mirrorOnly.length)return lighting;
  const start=policyOffset(lighting),bytes=new Uint8Array(start+Math.ceil((mainCount+mirrorOnly.length)/4)*4);
  bytes.set(lighting.subarray(0,start+mainCount));
  // Appended entries are never part of the main shadow pass. Mirror shadow
  // sampling borrows the already planned main map, not a second caster set.
  mirrorOnly.forEach(({mesh,material},i)=>{bytes[start+mainCount+i]=(shadows&&mesh.receiveShadow?2:0)|(scene.fog&&material.fog?4:0);});
  return bytes;
}
function sameDraw(a,b) {
  return a.mesh===b.mesh&&a.geometry===b.geometry&&a.material===b.material&&a.start===b.start&&a.count===b.count;
}

/** Capture a single planar reflector without mutating the main scene's visibility,
 * draw order or lighting. Only an acknowledged previous state may authorize reuse.
 * The refresh block is the same original tick for native geometry recovery. */
export function createWorldReflectionPlanner({composable=false,tiledLights=false,water=false,thinTransmission=false}={}) {
  // Separate camera-specific collectors own independent automatic groups; explicitly
  // authored draw identities can still share resident geometry, palettes and rows.
  const mirrorList=new RenderList3D();mirrorList.autoInstanceThreshold=composable?8:0;
  return function planWorldReflection({scene,camera,descriptor,main,frameId,prior,mainExposure=1,tier='high'}) {
    const mainItems=main.items,lighting=main.bytes,advancedShadow=main.advancedShadow,receivers=[];
    if(descriptor===undefined) return {items:mainItems,lighting,advancedShadow,receivers:new Set()};
    const {mirror,plane,hidden=[],refreshToken=0}=descriptor??{};
    if(!(mirror instanceof PlanarReflection3D)||!supportedTarget(mirror.target)||mirror.texture!==mirror.target.texture||
       (!water ? mirror.toneMapping!=='none' : ![undefined,'none','aces','reinhard'].includes(mirror.toneMapping))||!Number.isSafeInteger(mirror.interval)||mirror.interval<1||typeof mirror.shadows!=='boolean'||
       !Number.isFinite(mirror.clipBias)||!u32(refreshToken)||!vector(plane,4)||!Array.isArray(hidden)||
       new Set(hidden).size!==hidden.length||hidden.some(node=>!(node instanceof Object3D)||!descendant(node,scene)))
      refuse('unsupported reflector or target configuration');
    const mode=water?(mirror.toneMapping??'aces'):'none',tone={mode: mode==='none'?0:mode==='aces'?1:2, exposure:mode==='none'?1:mainExposure};
    const mainCount=mainItems.length,start=lighting?policyOffset(lighting):0;
    const shadowOnly=index=>Boolean(advancedShadow?.shadowOnly.has(index)||(lighting&&(lighting[start+index]&8)));
    for(let index=0;index<mainCount;index++) {
      const item=mainItems[index],material=item.material;
      if(shadowOnly(index)||!material.reflectionMap||isDisabledReflection(material))continue;
      if(material.reflectionMap!==mirror.texture||material.shading!=='standard'||material.alphaMode!=='opaque')
        refuse('only opaque Standard receivers of this target are supported');
      if(!hidden.some(node=>descendant(item.mesh,node)))refuse('reflection receiver must be in the hidden subtree list');
      receivers.push({index,strength:material.reflectionStrength,distortion:material.reflectionDistortion});
    }
    if(!receivers.length)return {items:mainItems,lighting,advancedShadow,receivers:new Set()};
    // Keep the existing portable contract for camera-dependent child groups.
    scene.traverse(node=>{if(node instanceof Lod3D)refuse('camera-dependent LOD in a reflection view');});
    if(!mirror.update(camera,plane))refuse('mirror camera is behind the plane or cannot represent the clip');
    const pass=mirror.createPass(camera,hidden);
    const target=mirror.target,size=[target.width,target.height],shadowSize=advancedShadow?.bytes?advancedShadow.atlasSize:lighting?
      new DataView(lighting.buffer,lighting.byteOffset,lighting.byteLength).getUint32(8,true):0;
    const shadows=Boolean(mirror.shadows&&shadowSize);
    // Only automatic reuse depends on the view. The mirror camera is mutable,
    // so the acknowledged state needs its own copy of the original projection.
    const interval=reflectionInterval3D(mirror,tier);
    const view=interval===mirror.interval?undefined:mirror.camera.viewProjectionMatrix;
    const config={scene,tone:tone.mode,exposure:tone.exposure,target,targetVersion:target.version,size,layerMask:pass.layerMask>>>0,shadows,shadowSize,shadowKind:advancedShadow?.bytes?advancedShadow.kind:undefined,
      clipBias:mirror.clipBias,interval,view,revision:reflectionRevision3D(mirror),refreshToken,plane:Array.from(plane),hidden:[...hidden]};
    const update=!(sameConfig(prior?.config,config)&&prior.age+1<interval&&(!view||prior.guard?.stable()));
    if(view)config.view=update?view.slice():prior.config.view;
    const guard=view?(update?reflectionGuard3D(pass,camera,scene):prior.guard):undefined;
    const state={config,guard,age:update?0:prior.age+1,contentFrame:update?frameId:prior.contentFrame};
    const refreshState={config,guard,age:0,contentFrame:frameId};
    setDetailTier3D(mirrorList,tier);
    mirrorList.build(scene,mirror.camera,pass);
    if(!composable&&mirrorList.transparent.length)refuse('transparent mirror draws are not supported');
    if(!sameLights(main.list,mirrorList,tiledLights))refuse('mirror must reuse the main lighting environment');
    const ordinary=new Map(),mirrorOnly=[],mirrorDraws=[];let mirrorOpaqueCount=0;
    for(let index=0;index<mainCount;index++) {
      if(shadowOnly(index))continue;
      const item=mainItems[index],entries=ordinary.get(item.mesh)??[];
      entries.push({index,item});ordinary.set(item.mesh,entries);
    }
    const mirrorItems=composable?[...mirrorList.opaque,...mirrorList.transparent]:mirrorList.opaque;
    const opaqueMirrorItems=new Set(mirrorList.opaque);
    for(const item of mirrorItems) {
      if(composable&&item.mesh instanceof InstancedMesh3D&&activeInstanceCount(item.mesh)===0)continue;
      if(item.material.reflectionMap&&!isDisabledReflection(item.material))refuse('reflection target feedback in mirror draw');
      if(water&&(item.material.transmission>0||item.material.softness>0)){
        if(!thinTransmission||!nativeThinTransmissionRow(item))refuse('transmitting water cannot sample its own mirror');
      }
      if(opaqueMirrorItems.has(item))mirrorOpaqueCount++;
      const existing=ordinary.get(item.mesh)?.find(entry=>sameDraw(entry.item,item));
      if(existing)mirrorDraws.push(existing.index);
      else {mirrorDraws.push(mainCount+mirrorOnly.length);mirrorOnly.push(item);}
    }
    const items=mirrorOnly.length?[...mainItems,...mirrorOnly]:mainItems;
    const extendedShadow=extendAdvancedWorldShadows(advancedShadow,{items,mirrorShadows:shadows,mirrorPoints:mirrorList.pointLights});
    const common={frameId,targetId:target.id,targetVersion:target.version,size,shadows,mainCount,drawCount:items.length,
      viewProjection:mirror.camera.viewProjectionMatrix,eye:mirror.camera.matrixWorld.subarray(12,15),mirrorDraws,receivers};
    const block=encodeReflectionPlan({...common,contentFrame:state.contentFrame,update});
    const refreshBlock=update?block:encodeReflectionPlan({...common,contentFrame:frameId,update:true});
    return {items,lighting:extendLighting(scene,lighting,mainCount,mirrorOnly,shadows&&!advancedShadow),advancedShadow:extendedShadow,receivers:new Set(receivers.map(r=>r.index)),
      block,refreshBlock,state,refreshState,shadows,tone,mirrorDraws,mirrorOpaqueCount,mirrorList,mirrorCamera:mirror.camera,pointList:tiledLights?mirrorList:undefined};
  };
}

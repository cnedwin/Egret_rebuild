// SPDX-License-Identifier: Apache-2.0
import {CODED_COLOR_MAGIC,codedColorBody} from '../scene/coded-color-frame.mjs';
import {LAYER_WORLD_HUD,layerWorldHudBody} from '../scene/project-static-layers.mjs';
import {SHADER_MAGIC} from '../scene/project-shaders.mjs';
import {encodeWorldPost} from './world3d-post.mjs';
import {createModelLevelSelector} from './portable-model-lod.mjs';
import {createAdaptiveQuality3D,setDetailTier3D,detailShadowTier3D,detailMaterial3D,detailMip3D,detailTexture3D} from './native-world3d-helpers.mjs';
import {encodeWorldSceneScale} from './world3d-scene-scale.mjs';
import {encodeWorldDepthPost} from './world3d-depth-post.mjs';
import {encodeWorldLinearFog,encodeWorldSky} from './world3d-fog-sky.mjs';
import {encodeWorldIbl} from './world3d-ibl.mjs';
import {encodeWorldUvTransforms} from './world3d-uv-transform.mjs';
import {encodeWorldBillboards} from './world3d-billboard.mjs';
import {encodeWorldWater} from './world3d-water.mjs';
import {encodeThinTransmissionPlan} from './world3d-thin-transmission.mjs';
import { InstancedMesh3D, MassInstances3D, RenderList3D } from '@egret/engine/world3d';

import { planWorldLighting, encodeTiledLightLane } from './world3d-lighting.mjs';
import { encodeWorldFx, WORLD_FX_MAX_BYTES } from './world3d-custom-fragment.mjs';
import { createWorldReflectionPlanner, isDisabledReflection, isNativeReflectionMap } from './world3d-reflection.mjs';
import {INSTANCE_MAGIC,MIXED_MAGIC,COMPOSABLE_MAGIC,INSTANCE_DRAW,activeInstanceCount,createInstancePlanner,isAdditiveParticleMaterial,encodeInstanceSection,fullInstanceSectionBytes} from './world3d-instances.mjs';

// Full packets are self-contained checkpoints. Deltas carry the complete draw list
// and only reference geometry retained by the acknowledged draw in the same device epoch.
const MAGIC = 0x31443345,
  TEXTURED_MAGIC = 0x32443345,
  DELTA_MAGIC = 0x33443345,
  TEXTURED_DELTA_MAGIC = 0x34443345,
  SKINNED_MAGIC = 0x35443345,
  SKINNED_DELTA_MAGIC = 0x36443345,
  STREAM_MAGIC = 0x37443345,
  FX_MAGIC = 0x38443345,
  BATCH_MAGIC = 0x31473345, SEGMENT_MAGIC=0x32473345;
const HEADER = 160,
  DRAW = 88,
  TEXTURED_DRAW = 96,
  SKINNED_DRAW = 128,
  MAX_JOINTS = 56,
  BYTE_LIMIT = 360472,
  TEXTURED_BYTE_LIMIT = 2 * 1024 * 1024,
  RESIDENT_LIMIT = 16 * 1024 * 1024,
  BATCH_HEADER = 24, SEGMENT_HEADER = 32,
  SEGMENT_PAYLOAD = TEXTURED_BYTE_LIMIT - SEGMENT_HEADER, SEGMENT_RESIDENT_LIMIT = 64 * 1024 * 1024,
  MAX_SEGMENT_BATCHES = 128;
const hudFormats = new Set([0x32524745, 0x33524745, 0x34524745, 0x35524745, 0x36524745]);

function reject(reason) {
  throw new RangeError('Android World3D profile: ' + reason);
}
function vector(view, offset, values, length) {
  for (let i = 0; i < length; i++) {
    const number = Math.fround(values[i]);
    if (!Number.isFinite(number)) reject('nonfinite vector');
    view.setFloat32(offset + 4 * i, number, true);
  }
}
function colorByte(linear) {
  if (!Number.isFinite(linear) || linear < 0 || linear > 1) reject('background component');
  return Math.round(255 * (linear <= 0.0031308 ? 12.92 * linear : 1.055 * linear ** (1 / 2.4) - 0.055));
}
function packGeometry(cache, geometry, texturedFormat, skinFormat, segmented) {
  const stride = skinFormat ? 68 : texturedFormat ? 32 : 24;
  const joints = skinFormat ? geometry.getAttribute('joints') : undefined;
  const weights = skinFormat ? geometry.getAttribute('weights') : undefined;
  const colors = skinFormat ? geometry.getAttribute('color') : undefined;
  const uv = texturedFormat ? geometry.getAttribute('uv') : undefined;
  const positions = geometry.getAttribute('position'),
    normals = geometry.getAttribute('normal'),
    index = geometry.index;
  if (
    geometry.isDisposed ||
    geometry.topology !== 'triangles' ||
    geometry.morphTargets.length ||
    positions?.itemSize !== 3 ||
    normals?.itemSize !== 3 ||
    !(positions.data instanceof Float32Array) ||
    !(normals.data instanceof Float32Array) ||
    normals.count !== positions.count ||
    index?.itemSize !== 1 ||
    !index.count ||
    index.count % 3 !== 0 ||
    positions.count < 3 ||
    !Number.isSafeInteger(geometry.id) ||
    geometry.id < 1 ||
    geometry.id > 0xffffffff
  )
    reject('indexed position/normal triangles required');
  if (uv && (uv.itemSize !== 2 || !(uv.data instanceof Float32Array) || uv.count !== positions.count))
    reject('invalid texture coordinates');
  if (Boolean(joints) !== Boolean(weights) || (joints && (joints.itemSize !== 4 || weights.itemSize !== 4 ||
      joints.count !== positions.count || weights.count !== positions.count)))
    reject('expected four joints and weights per vertex');
  if (colors && ((colors.itemSize !== 3 && colors.itemSize !== 4) || colors.count !== positions.count))
    reject('invalid vertex colors');
  const old = cache.get(geometry);
  if (
    old &&
    old.stride === stride &&
    old.uv === uv?.version &&
    old.joints === joints?.version &&
    old.weights === weights?.version &&
    old.colors === colors?.version &&
    old.layout === geometry.layoutVersion &&
    old.vertices === positions.version &&
    old.normals === normals.version &&
    old.indices === index.version
  )
    return old;
  const length = 12 + positions.count * stride + index.count * 4;
  if (
    length >
    (segmented ? RESIDENT_LIMIT : skinFormat ? TEXTURED_BYTE_LIMIT - BATCH_HEADER :
      (texturedFormat ? TEXTURED_BYTE_LIMIT : BYTE_LIMIT) - HEADER - (texturedFormat ? TEXTURED_DRAW : DRAW) - 24)
  )
    reject('geometry exceeds frame budget');
  const bytes = new Uint8Array(length),
    view = new DataView(bytes.buffer);
  view.setUint32(0, geometry.id, true);
  view.setUint32(4, positions.count, true);
  view.setUint32(8, index.count, true);
  let offset = 12, maxJoint = 0;
  for (let i = 0; i < positions.count; i++, offset += stride) {
    vector(view, offset, positions.data.subarray(3 * i, 3 * i + 3), 3);
    vector(view, offset + 12, normals.data.subarray(3 * i, 3 * i + 3), 3);
    if (uv) vector(view, offset + 24, uv.data.subarray(2 * i, 2 * i + 2), 2);
    if (skinFormat) {
      for (let channel = 0; channel < 4; channel++) {
        const joint = joints ? joints.data[i * 4 + channel] : 0;
        const weight = weights ? weights.data[i * 4 + channel] : Number(channel === 0);
        const color = colors && channel < colors.itemSize ? colors.data[i * colors.itemSize + channel] : 1;
        if (!Number.isInteger(joint) || joint < 0 || joint >= MAX_JOINTS ||
            !Number.isFinite(weight) || weight < 0 || weight > 1 ||
            !Number.isFinite(color) || color < 0 || color > 1) reject('invalid skin or color attribute');
        maxJoint = Math.max(maxJoint, joint);
        view.setUint8(offset + 32 + channel, joint);
        view.setFloat32(offset + 36 + channel * 4, weight, true);
        view.setFloat32(offset + 52 + channel * 4, color, true);
      }
    }
  }
  for (const value of index.data) {
    if (!Number.isInteger(value) || value < 0 || value >= positions.count) reject('index outside geometry');
    view.setUint32(offset, value, true);
    offset += 4;
  }
  const packed = {
    stride, maxJoint,
    joints: joints?.version,
    weights: weights?.version,
    colors: colors?.version,
    uv: uv?.version,
    layout: geometry.layoutVersion,
    vertices: positions.version,
    normals: normals.version,
    indices: index.version,
    bytes
  };
  cache.set(geometry, packed);
  return packed;
}

function supportedDraw({ mesh, material: m, geometry, start, count }, allowTransparent, allowCustom, allowReflectionMap, allowInstancing, composable, composablePbrMaps, composableParticles, composableAdvancedTransparency,hooked,composableBillboards,water=false,thin=false) {
  if ((!allowInstancing && mesh instanceof InstancedMesh3D) || start !== 0 || count !== geometry.index?.count)
    reject('expected whole indexed mesh');
  if (mesh instanceof InstancedMesh3D && ((m.alphaMode !== 'opaque' && !(composable && m.alphaMode === 'mask') && !(composableParticles && isAdditiveParticleMaterial(m)) && !(composableAdvancedTransparency && m.alphaMode==='blend')) || (m.shader&&!hooked) || m.reflectionMap || mesh.skeleton))
    reject('unsupported instanced material or skinning combination');
  if (mesh.skeleton && (!geometry.getAttribute('joints') || !geometry.getAttribute('weights')))
    reject('skinned mesh missing joint or weight attributes');
  // Normal-mapped meshes without authored tangents use the browser's UV derivative basis.
  if (m.normalMap && geometry.getAttribute('tangent')) reject('authored tangents with a normal map');
  if (m.vertexColors && !geometry.getAttribute('color')) reject('missing vertex color attribute');
  const blended=m.alphaMode === 'blend';
  const mask=composable && m.alphaMode === 'mask';
  if (mask && (!Number.isFinite(m.alphaCutoff) || m.alphaCutoff<0 || m.alphaCutoff>1 || m.opacity!==1 || !m.depthWrite))
    reject('unsupported alpha mask material');
  if (composable && m.shading==='unlit' && (m.normalMap || m.metallicRoughnessMap || m.emissive.some(x=>x!==0) || m.emissiveMap || m.occlusionMap))
    reject('unlit material requires base-color inputs');
  if (blended && (!allowTransparent || (!composableAdvancedTransparency && m.depthWrite) || typeof m.depthWrite!=='boolean' || (mesh.castShadow&&!(composableBillboards&&m.billboard)) ||
      !Number.isFinite(m.opacity) || m.opacity<0 || m.opacity>1 || m.softness))
    reject('unsupported transparent Standard material (requires opt-in, enabled depth policy and castShadow=false)');
  if (
    (m.shading !== 'standard' && !(composable && m.shading==='unlit')) ||
    (m.side !== 'front' && m.side !== 'double') ||
    (!blended && !mask && (m.alphaMode !== 'opaque' || (!composableAdvancedTransparency && m.opacity !== 1) || !Number.isFinite(m.opacity) || m.opacity<0 || m.opacity>1 || !m.depthWrite)) ||
    !m.depthTest ||
    (m.blending !== 'normal' && !(composable && blended && m.blending==='additive')) ||
    !m.toneMapped ||
    m.flatShading ||
    m.wireframe ||
    (!composablePbrMaps && (m.occlusionMap || m.emissiveMap)) ||
    m.lightMap ||
    m.splat ||
    (m.shader && !allowCustom && !hooked && !water) ||
    (m.reflectionMap && !allowReflectionMap) ||
    m.sheen ||
    (m.transmission && !water && !thin) ||
    m.clearcoat ||
    (m.billboard&&!composableBillboards) ||
    m.screenSpace ||
    m.polygonOffset
  )
    reject('unsupported Standard material');
  if ([m.roughness, m.metallic].some((x) => !Number.isFinite(x) || x < 0 || x > 1) ||
      m.color.some(x=>!Number.isFinite(x) || x<0 || x>((composableAdvancedTransparency && blended)||(hooked&&m.shader)?16:1)))
    reject('invalid material parameters');
}

// Default state encodes as zero; only an opted-in native draw can name a
// different sampler. Base UV transforms require their own independent admission;
// orientation and coordinate set remain strict.
function samplerCode(map) {
  const wrap=['repeat','clamp','mirror'],s=wrap.indexOf(map.wrapS),t=wrap.indexOf(map.wrapT);
  const {magFilter:mag,minFilter:min,mipmaps,anisotropy}=map;
  if(s<0||t<0||!['nearest','linear'].includes(mag)||!['nearest','linear'].includes(min)||
    typeof mipmaps!=='boolean'||!Number.isInteger(anisotropy)||anisotropy<1||anisotropy>16||
    (anisotropy>1&&(mag!=='linear'||min!=='linear'||!mipmaps)))return undefined;
  return s|(t<<2)|(mag==='nearest'?16:0)|(min==='nearest'?32:0)|(!mipmaps?64:0)|((anisotropy-1)<<7);
}
export function supportsWorldTexture(map, colorSpace, allowSamplers=false,allowUvTransform=false) {
  const code=samplerCode(map);
  return !map.isDisposed && map.colorSpace === colorSpace && !map.flipY &&
    map.channel === 0 && (!map.hasTransform||allowUvTransform) && (allowSamplers ? code!==undefined : code===0);
}

// Image identity is shared with the 2D page registry. A replacement invalidates the
// old binding even when the numerical page ID is immediately reused.
function texturePage(map, geometry, pages, colorSpace, allowSamplers=false,allowUvTransform=false) {
  if (!map) return 0;
  if (!supportsWorldTexture(map, colorSpace, allowSamplers,allowUvTransform)) reject('unsupported texture sampler');
  if (!geometry.getAttribute('uv')) reject('texture requires UVs');
  const page = pages?.get(map.source);
  if (!Number.isInteger(page) || page < 1 || page > 255) reject('texture has no live page');
  return page;
}

// MAT1 follows the exact final draw order (including shadow-only rows).
// Color and data views may share an authored source but never the transfer function.
function encodeSurfaceMaps(items,pages,dataPages,allowSamplers=false) {
  if (!items.some(({material})=>material.emissiveMap || material.occlusionMap)) return undefined;
  const bytes=new Uint8Array(8+12*items.length),view=new DataView(bytes.buffer);
  view.setUint32(0,0x3154414d,true);view.setUint32(4,items.length,true);
  items.forEach(({material:m,geometry},i)=>{
    if ((m.emissiveMap || m.occlusionMap) && m.shading!=='standard') reject('unlit material requires base-color inputs');
    const strength=m.occlusionMap ? m.occlusionStrength : 1;
    if (!Number.isFinite(strength) || strength<0 || strength>1) reject('invalid occlusion strength');
    const at=8+i*12;
    view.setUint32(at,texturePage(m.emissiveMap,geometry,pages,'srgb',allowSamplers),true);
    view.setUint32(at+4,texturePage(m.occlusionMap,geometry,dataPages,'linear',allowSamplers),true);
    view.setFloat32(at+8,strength,true);
  });
  return bytes;
}

// ETC2 world pages have no automatic sampler floor. Take the finest demand across the
// complete draw table, including shadow, mirror and shared colour/data consumers.
function requestTextureLevel(requests, map, requested) {
  if (!map) return;
  const before = requests.get(map.source);
  if (before === undefined || before === 0) return;
  const first = requested && map.version === 1 && detailTexture3D(map) &&
    map.wrapS === 'repeat' && map.wrapT === 'repeat' ? requested : 0;
  requests.set(map.source, before < 0 ? first : Math.min(first, before));
}
function requestTextureLevels(requests, items, tier, list, mirrorList) {
  const level = tier === 'low' ? 2 : tier === 'medium' ? 1 : 0;
  for (const {material} of items) {
    const first = level && detailMaterial3D(material, list, mirrorList) ? level : 0;
    requestTextureLevel(requests, material.map, first);
    requestTextureLevel(requests, material.normalMap, first);
    requestTextureLevel(requests, material.metallicRoughnessMap, first);
    requestTextureLevel(requests, material.occlusionMap, first);
    requestTextureLevel(requests, material.emissiveMap, first);
  }
}

// SMP1 is sparse and sorted: one immutable sampler state for each actual
// texture semantic, even when two uses share the same resident image page.
function encodeSamplers(items,owner,available,mipEdges,mirrorList,adaptiveAnisotropy) {
  const rows=[],states=new Set();
  for(const [draw,{material:m}] of items.entries()){
    const adaptive=owner && detailMaterial3D(m,owner,mirrorList);
    for(const [semantic,map] of [m.map,m.metallicRoughnessMap,m.normalMap,m.emissiveMap,m.occlusionMap].entries()){
      if(!map)continue;
      let code=samplerCode(map);
      if(code===undefined)reject('unsupported texture sampler');
      // Mark only a valid anisotropic state. An unsupported strict request
      // must still fail, and the independent mip floor has its own bits.
      if(adaptiveAnisotropy && code&0x780)code |= 0x2000;
      if(adaptive && detailTexture3D(map)){
        const edge=mipEdges.get(map.source);
        if(edge)code |= detailMip3D(owner,edge,edge,2)<<11;
      }
      if(code){rows.push([draw,semantic,code]);states.add(code);}
      if(owner && (rows.length>1024 || states.size>64 || 8+12*rows.length>available)) {
        // Drop only the optional floors. Recheck the entire authored lane at its original limits.
        return encodeSamplers(items,undefined,undefined,undefined,undefined,adaptiveAnisotropy);
      }
      if(rows.length>1024||states.size>64)reject('native texture sampler budget exceeded');
    }
  }
  if(!rows.length)return undefined;
  const bytes=new Uint8Array(8+12*rows.length),view=new DataView(bytes.buffer);
  view.setUint32(0,0x31504d53,true);view.setUint32(4,rows.length,true);
  rows.forEach((row,index)=>row.forEach((word,lane)=>view.setUint32(8+12*index+4*lane,word,true)));
  return bytes;
}

// Batches reference immutable definitions until requested by a host; no combined checkpoint is allocated.
function planBatches(geometries, acknowledged, segmented=false) {
  const batches = [];
  let batch;
  for (const [geometry, bytes] of geometries) {
    if (acknowledged?.get(geometry.id) === bytes) continue;
    if (segmented) {
      // One exact original definition per sequence; bounded wire chunks do not
      // rewrite topology, IDs, vertex layout, skin or index order.
      for(let offset=0;offset<bytes.length-12;offset+=SEGMENT_PAYLOAD) {
        const length=Math.min(SEGMENT_PAYLOAD,bytes.length-12-offset);
        batches.push({definition:bytes,offset,length:SEGMENT_HEADER+length});
      }
      if(batches.length>MAX_SEGMENT_BATCHES)reject('segmented geometry packet count');
      continue;
    }
    if (!batch || batch.length + bytes.length > TEXTURED_BYTE_LIMIT) {
      batch = { length: BATCH_HEADER, definitions: [] };
      batches.push(batch);
    }
    batch.definitions.push(bytes);
    batch.length += bytes.length;
  }
  return batches;
}

// Remember only immutable wire images, never an invisible mesh, geometry owner or its scene.
function mergeStreamDefinitions(visible, base) {
  let retained = base;
  for (const [geometry, bytes] of visible) {
    if (retained?.get(geometry.id) === bytes) continue;
    if (retained === base) retained = new Map(base);
    retained.set(geometry.id,bytes);
  }
  return retained ?? new Map();
}

export function createWorldProjectEncoder({ portableSkin = false, allowStreaming = true, advancedStream = false, allowTransparent = false, customRegistry, allowReflection = false, allowInstancing = false, composable = false, composableLighting = false, composableShadows = false, composablePbrMaps = false, composableParticles = false, composableReflection = false, composablePost = false, composableSamplers = false, adaptiveAnisotropy = false, composableAdvancedTransparency = false,hookRegistry, composableTiledLights = false, composableSsao = false, composableCustomPost = false,composableMetalPost=false,composableLargeInstances = false,composableHdrInstances = false, composableSceneScale = false,segmentedGeometry=false,composableIbl=false,composableAdvancedShadows=false,composableUvTransform=false,composableBillboards=false,composableLayeredHud=false,composableSrgbHud=false,composableLinearFog=false,composableSkyCube=false,composableWater=false,composableThinTransmission=false } = {}) {
  if(typeof composableLinearFog!=='boolean'||(composableLinearFog&&!(composable&&composableLighting)))reject('linear fog requires composable lighting');
  if(typeof composableSkyCube!=='boolean'||(composableSkyCube&&!(composable&&composableIbl)))reject('sky cube requires composable IBL');
  if(typeof composableThinTransmission!=='boolean'||(composableThinTransmission&&!composable))reject('thin transmission requires an explicit composable frame');
  if(typeof composableWater!=='boolean'||(composableWater&&!composable))reject('water requires an explicit composable frame');
  if(typeof composableUvTransform!=='boolean'||(composableUvTransform&&!composable))reject('UV transform requires an explicit composable frame');
  if(typeof composableBillboards!=='boolean'||(composableBillboards&&!composable))reject('billboards require an explicit composable frame');
  if(typeof composableAdvancedShadows!=='boolean'||(composableAdvancedShadows&&!(composable&&composableLighting&&composableShadows)))reject('advanced shadows require composable lighting and shadows');
  if(typeof composableIbl!=='boolean'||(composableIbl&&!composable))reject('IBL requires an explicit composable frame');
  if(typeof segmentedGeometry!=='boolean'||(segmentedGeometry&&!composable))reject('segmented geometry requires an explicit composable frame');
  const residentLimit=segmentedGeometry?SEGMENT_RESIDENT_LIMIT:RESIDENT_LIMIT;
  // Every E3G2 mesh needs at least one packet. Recovery must fit the same packet ceiling.
  const meshLimit=segmentedGeometry?MAX_SEGMENT_BATCHES:64;
  if(hookRegistry&&!composable)reject('GLSL hooks require composable World3D');
  if(typeof composableHdrInstances!=='boolean'||(composableHdrInstances&&!composable))reject('HDR instance colors require an explicit composable frame');
  if(typeof composableLargeInstances!=='boolean'||(composableLargeInstances&&!composable))reject('large instances require an explicit composable frame');
  if (typeof composableLighting!=='boolean' || (composableLighting && !composable))
    reject('composable lighting requires the composable frame');
  if (typeof composableShadows!=='boolean' || (composableShadows && !composableLighting))
    reject('composable shadows require the direct lighting lane');
  if (typeof composablePbrMaps!=='boolean' || (composablePbrMaps && !composable))
    reject('composable PBR maps require the composable frame');
  if (typeof composableParticles!=='boolean' || (composableParticles && !composable))
    reject('composable particles require the composable frame');
  if (typeof composableReflection!=='boolean' || (composableReflection && (!composable||!allowReflection)))
    reject('composable reflection requires its own admitted lane');
  if (typeof composablePost!=='boolean' || (composablePost && !composable)) reject('composable post requires the composable frame');
  if (typeof composableSsao!=='boolean' || typeof composableCustomPost!=='boolean' || ((composableSsao||composableCustomPost)&&!composablePost)) reject('depth post requires the composable post frame');
  if(typeof composableSceneScale!=='boolean'||(composableSceneScale&&!composablePost))reject('scene scale requires composable post');
  if (typeof composableSamplers!=='boolean' || (composableSamplers && !composable))
    reject('composable samplers require the composable frame');
  if (typeof composableAdvancedTransparency!=='boolean' || (composableAdvancedTransparency && !composable))
    reject('composable advanced transparency requires the composable frame');
  if(typeof composableTiledLights!=='boolean' || (composableTiledLights && !composableLighting))
    reject('composable tiled lights require composable direct lighting');
  if (composable && (!allowStreaming || !allowInstancing || !allowTransparent || advancedStream || customRegistry || (allowReflection&&!composableReflection)))
    reject('composable frame requires resident instance and material lanes without advanced effects');
  const mixed = !composable && allowInstancing && allowTransparent;
  // A distinct wire profile lets old native decoders keep E3D9 opaque-only.
  if (mixed && (advancedStream || portableSkin || customRegistry || allowReflection || !allowStreaming))
    reject('mixed materials require the simple rigid streamed profile without advanced lighting or effects');
  if (allowInstancing && (!allowStreaming || customRegistry || (allowReflection&&!composableReflection)))
    reject('instancing requires its explicit streamed profile without custom fragments or planar reflection');
  if (!composable && !mixed && allowTransparent && (!advancedStream || !allowStreaming || portableSkin))
    reject('transparent materials require the advanced streamed profile');
  if (customRegistry && (!advancedStream || !allowStreaming || portableSkin))
    reject('custom fragment materials require the advanced streamed profile');
  if (allowReflection && !composableReflection && (!advancedStream || !allowStreaming || portableSkin)) reject('planar reflection requires the advanced streamed profile');
  const reflectionPlanner=allowReflection ? createWorldReflectionPlanner({composable:composableReflection,tiledLights:composableTiledLights,water:composableWater,thinTransmission:composableThinTransmission}) : undefined;
  const effectProfile=!composable&&Boolean(customRegistry || allowReflection);
  const catalog=customRegistry?.catalog(),hookCatalog=hookRegistry?.catalog();
  const instances=allowInstancing ? createInstancePlanner(composableParticles,composableAdvancedTransparency,composableLargeInstances,composableHdrInstances) : undefined;
  const streamFormat=composable ? COMPOSABLE_MAGIC : allowInstancing ? (mixed ? MIXED_MAGIC : INSTANCE_MAGIC) : STREAM_MAGIC;
  const cache = new WeakMap(),
    list = new RenderList3D();
  // New composable frames reuse the browser collector's bounded automatic batches.
  // Legacy profiles preserve their explicit-group behavior.
  list.autoInstanceThreshold = composable ? 8 : 0;
  const selectLevels = composable && !allowReflection ? createModelLevelSelector() : undefined;
  let previous;
  let trimRequested = false;
  function encode({ scene, camera, shadows, reflection, post, sceneScale, defaultBloomLevels = 4 }, hud, pages, epoch, previousFrameId, dataPages = pages, sample = undefined) {
    if (!(hud instanceof Uint8Array) || hud.byteLength < 24) reject('HUD length');
    const outer=new DataView(hud.buffer,hud.byteOffset,hud.byteLength);
    const layered=outer.getUint32(0,true)===LAYER_WORLD_HUD;
    if(layered&&(!composable||!composableLayeredHud))reject('layered HUD is not admitted');
    const coded=outer.getUint32(0,true)===CODED_COLOR_MAGIC;
    if(coded&&(!composable||!composableSrgbHud))reject('sRGB-coded HUD is not admitted');
    const body=layered?layerWorldHudBody(hud):coded?codedColorBody(hud,0):hud;
    if(body.byteLength>BYTE_LIMIT)reject('HUD length');
    const h=new DataView(body.buffer,body.byteOffset,body.byteLength);
    if ((!hudFormats.has(h.getUint32(0, true)) && !(composable && [0x37524745, 0x38524745, SHADER_MAGIC].includes(h.getUint32(0, true)))) || h.getUint8(16) !== 0) reject('transparent HUD required');
    if (mixed && h.getUint32(0,true)!==0x32524745) reject('mixed materials require a transparent EGR2 HUD');
    if (
      (scene.environment!==undefined&&!composableIbl) ||
      scene.clippingPlanes.length
    )
      reject('unsupported scene settings (environment requires IBL opt-in)');
    const hasCubeBackground=scene.background!==undefined&&!Array.isArray(scene.background);
    if(hasCubeBackground&&!composableSkyCube)reject('cube background requires its explicit sky capability');
    const skyLane=hasCubeBackground?encodeWorldSky(scene):undefined;
    if(scene.fog?.kind==='linear'&&!composableLinearFog)reject('linear fog requires its explicit capability');
    const linearFogLane=scene.fog?.kind==='linear'?encodeWorldLinearFog(scene.fog):undefined;
    // The Android view fits its surface to the logical stage. Match the browser
    // host before building the list so culling and drawing use the same lens.
    const width = h.getUint32(8, true),
      height = h.getUint32(12, true);
    if (!width || width > 16384 || !height || height > 16384) reject('HUD dimensions');
    const frameId = h.getUint32(4, true);
    const tracked = Number.isSafeInteger(epoch) && epoch >= 0;
    // Only an acknowledged predecessor establishes geometry and mirror content.
    const acknowledged = tracked && previous?.epoch === epoch && previous.id === previousFrameId &&
      frameId === ((previousFrameId + 1) >>> 0) ? previous.geometry : undefined;
    if (reflection!==undefined && !reflectionPlanner) reject('planar reflection opt-in required');
    if (post!==undefined && !composablePost) reject('scene-linear post opt-in required');
    if(post!==undefined && (!post||typeof post!=='object'||Array.isArray(post)))reject('invalid post options');
    if(sceneScale!==undefined&&(!composableSceneScale||post===undefined))reject('scene scale requires its admitted post profile');
    const sceneScaleLane=sceneScale===undefined?undefined:encodeWorldSceneScale(sceneScale);
    const {ssao,custom,...basePost}=post??{};
    if(ssao!==undefined&&!composableSsao)reject('SSAO post opt-in required');
    if(custom!==undefined&&!composableCustomPost&&!composableMetalPost)reject('custom depth post opt-in required');
    // Only a continuous, acknowledged foreground session in this scene can
    // supply frame intervals. A fixed pass breaks the chain. Retain the ID,
    // not the scene, and use the frame ID only for continuity, never duration.
    const timing = tracked && sceneScale === undefined && custom === undefined ? sample : undefined;
    const sceneId = timing && scene.id;
    let controller;
    if (timing && previous?.timing === timing && previous.sceneId === sceneId) {
      if (acknowledged) {
        controller = previous.controller ?? createAdaptiveQuality3D(timing.profile);
        if(timing.readFrameStatus && (!previous.controller || timing.ms>=timing.nextStatusMs || timing.ms<previous.sampleMs)){
          timing.readFrameStatus(controller);
          timing.nextStatusMs=timing.ms+1000;
        }
        controller.update((timing.ms - previous.sampleMs) / 1000,timing.captureMs,timing.encodeMs);
      } else if (previous.epoch === epoch && previous.id === frameId) {
        controller = previous.controller;
      }
    }
    const tier = controller?.level ?? 'high';
    const postLane=post===undefined ? undefined : encodeWorldPost(basePost, tier === 'low' ? 2 : tier === 'medium' ? 3 : defaultBloomLevels);
    camera.aspect = width / height;
    if(ssao!==undefined||custom!==undefined)camera.updateProjectionMatrix();
    const depthPostLane=encodeWorldDepthPost(camera,ssao,custom,{metal:composableMetalPost});
    instances?.validateScene(scene);
    setDetailTier3D(list,tier);
    list.build(scene, camera);
    if (list.opaque.some(item => item.mass) || list.shadowCasters.some(mesh => mesh instanceof MassInstances3D))
      reject('a mass of instances; createPlainMass3D() stands ordinary instances in for one');
    if (instances) {
      // RenderList3D can retain a zero-sized group because an empty sphere
      // bypasses frustum culling. No main or shadow draw owns such a group.
      for (const rows of [list.opaque,list.transparent]) {
        for (let i=rows.length-1;i>=0;i--) {
          if (rows[i].mesh instanceof InstancedMesh3D && activeInstanceCount(rows[i].mesh)===0) rows.splice(i,1);
        }
      }
      for (let i=list.shadowCasters.length-1;i>=0;i--) {
        const mesh=list.shadowCasters[i];
        if (mesh instanceof InstancedMesh3D && activeInstanceCount(mesh)===0) list.shadowCasters.splice(i,1);
      }
    }
    if (
      (!allowTransparent && list.transparent.length) ||
      list.opaque.length + list.transparent.length > 4096
    )
      reject('unsupported lights or draws');
    // The native atlas admits only whole quarters. Keep them together for foreground shadows.
    const shadowTier=reflection===undefined?detailShadowTier3D(list):'high';
    const main=planWorldLighting(scene,list,shadows,allowTransparent,composableTiledLights,composableAdvancedShadows,camera,composableLinearFog,shadowTier);
    const reflected=reflectionPlanner?.({scene,camera,descriptor:reflection,main:{...main,list},frameId,tier,
      prior:acknowledged ? previous.reflectionState : undefined,mainExposure:basePost.exposure??1});
    const items=reflected?.items??main.items,lighting=reflected?.lighting??main.bytes;
    const selected = selectLevels && tracked && !shadows && sceneScale === undefined && custom === undefined
      ? selectLevels(items, camera) : undefined;
    const advancedShadow=reflected?.advancedShadow??main.advancedShadow,shadowLane=advancedShadow?.bytes;
    let reflectionState=reflected?.state;
    let auxiliary = lighting, lightingBytes = lighting?.byteLength ?? 0;
    if ((mixed || (composable && !composableLighting)) && lightingBytes)
      reject('mixed/composable materials require simple lighting without an admitted lighting lane');
    if (composableLighting && !composableShadows && lightingBytes && new DataView(lighting.buffer,lighting.byteOffset,lighting.byteLength).getUint32(8,true)!==0)
      reject('composable direct lighting does not admit shadow maps');
    if (composableShadows && lightingBytes) {
      const view=new DataView(lighting.buffer,lighting.byteOffset,lighting.byteLength),size=view.getUint32(8,true);
      const radius = view.getFloat32(36,true);
      if (size && radius>size/2) reject('composable shadow radius exceeds half the tile size');
      // A single directional map owns this LIT1 record. Its matrix is independent
      // of resolution. Shared reflection atlases stay fixed. SHD2 refits its own matrices.
      if (size && shadowTier !== 'high' && !advancedShadow) {
        const cap = shadowTier === 'low' && radius <= 256 ? 512 : 1024;
        if (size > cap && radius <= cap / 2) view.setUint32(8, cap, true);
      }
    }
    const streamedMaterials = portableSkin && items.some(({ material }) => material.vertexColors ||
      material.normalMap || material.metallicRoughnessMap || material.emissive.some(value => value !== 0));
    if (!composable && portableSkin && (lightingBytes || (streamedMaterials && !allowStreaming)))
      reject('portable skin profile supports base-color materials and simple lighting');
    // The opt-in general GLES profile can use the same skin-width geometry batches even for rigid meshes.
    const retainStream = (portableSkin || advancedStream || allowInstancing) && allowStreaming;
    const retainHidden = retainStream && !trimRequested;
    const continuedStream = retainStream && previous?.epoch === epoch && previous?.format === streamFormat;
    const skinFormat = allowInstancing || advancedStream || continuedStream || items.some(({ mesh, material }) =>
      mesh.skeleton || material.vertexColors || material.normalMap || material.metallicRoughnessMap ||
      material.emissive.some((component) => component !== 0));
    const extended = skinFormat || items.some(({ material }) => material.map || material.side === 'double');
    const format = skinFormat ? SKINNED_MAGIC : extended ? TEXTURED_MAGIC : MAGIC;

    // Source bytes are carried only when the host has not confirmed this catalog.
    // Recovery keeps the original tick's uniform bytes but restores the full catalog.
    const iblLane=composableIbl?encodeWorldIbl(scene,items,pages,dataPages):undefined;
    const uvTransformLane=composableUvTransform?encodeWorldUvTransforms(items):undefined;
    const billboardLane=composableBillboards?encodeWorldBillboards(items,camera,reflected?.mirrorCamera):undefined;
    const waterPlan=composableWater?encodeWorldWater(items,list.opaque.length,list.opaque.length+list.transparent.length,camera,reflected?.tone,composableThinTransmission):undefined;
    const waterLane=waterPlan?.bytes;
    const thinPlan=composableThinTransmission?encodeThinTransmissionPlan(items,list.opaque.length,list.opaque.length+list.transparent.length,reflected?.mirrorDraws,reflected?.mirrorOpaqueCount,waterPlan?.rows):undefined;
    const thinLane=thinPlan?.bytes;
    const materialLane=composablePbrMaps ? encodeSurfaceMaps(items,pages,dataPages,composableSamplers) : undefined;
    const hookDraws=hookRegistry?.draws(items.length,Boolean(lighting),items.flatMap((item,index)=>item.material.shader&&!waterPlan?.rows.has(index)?[{index,material:item.material,instance:item.mesh instanceof InstancedMesh3D}]:[]));
    let recoveryAux;
    if (effectProfile) {
      const fragments=customRegistry?.draws(items.length,(skinFormat?1:0)|(lighting?2:0),
        items.flatMap((item,index)=>item.material.shader ? [{index,material:item.material}] : []));
      recoveryAux=encodeWorldFx({lighting,catalog,fragments,reflection:reflected?.refreshBlock});
      auxiliary=acknowledged ? encodeWorldFx({lighting,fragments,reflection:reflected?.block}) : recoveryAux;
      lightingBytes=auxiliary.length;
      if(!acknowledged)reflectionState=reflected?.refreshState;
    }
    const tiledLane=composableTiledLights ? encodeTiledLightLane(list,reflected?.pointList,advancedShadow?.pointLight,reflected?.shadows,composableAdvancedShadows&&!shadows) : undefined;
    const drawBytes = allowInstancing ? INSTANCE_DRAW : skinFormat ? SKINNED_DRAW : extended ? TEXTURED_DRAW : DRAW;
    const palettes = new Map();
    let paletteBytes = 0;
    const limit = extended ? TEXTURED_BYTE_LIMIT : BYTE_LIMIT;
    const geometryBytes = new Map();
    let size = HEADER + (skinFormat ? 4 : 0) + drawBytes * items.length + lightingBytes + hud.byteLength;
    // Refuse an over-budget segmented visible set before allocating any new
    // packed definition. The legacy profile retains its historical admission.
    if(segmentedGeometry) {
      const unique=new Set();let charged=0, segments=0;
      for(const {geometry} of items) {
        if(unique.has(geometry))continue;
        unique.add(geometry);
        const length=12+68*(geometry.getAttribute('position')?.count??NaN)+4*(geometry.index?.count??NaN);
        if(!Number.isSafeInteger(length)||length>RESIDENT_LIMIT)reject('geometry exceeds frame budget');
        charged+=length;
        segments+=Math.ceil((length-12)/SEGMENT_PAYLOAD);
        if(unique.size>meshLimit)reject('more than '+meshLimit+' distinct visible geometries in the frame');
        if(charged>residentLimit)reject('visible geometry exceeds residency budget');
        // Count the complete reset even when this delta reuses old definitions.
        if(segments>MAX_SEGMENT_BATCHES)reject('segmented geometry packet count');
      }
    }
    let totalGeometry = 0;
    let reusedCount = 0, reusedBytes = 0;
    const base = previous?.format === format ? acknowledged : undefined;
    const policyStart=lighting ? 128+new DataView(lighting.buffer,lighting.byteOffset,lighting.byteLength).getUint32(4,true)*28 : 0;
    for (const [index,item] of items.entries()) {
      const reflectionMap=allowReflection && (reflected?.receivers.has(index)||isDisabledReflection(item.material)||
        ((advancedShadow?.shadowOnly.has(index)||(lighting&&(lighting[policyStart+index]&8))) && isNativeReflectionMap(item.material)));
      supportedDraw(item,allowTransparent,Boolean(customRegistry),reflectionMap,allowInstancing,composable,composablePbrMaps,composableParticles,composableAdvancedTransparency,Boolean(hookRegistry),composableBillboards,waterPlan?.rows.has(index),thinPlan?.rows.has(index));
      const geometry = selected ? selected(item.geometry) : item.geometry;
      const packed = packGeometry(cache, geometry, extended, skinFormat, segmentedGeometry);
      const skeleton = item.mesh.skeleton;
      if (allowInstancing && skeleton && !portableSkin && !advancedStream)
        reject('ordinary skinning still requires its explicit profile');
      if (skeleton) {
        const count = skeleton.bones.length;
        if (!count || count > MAX_JOINTS || packed.maxJoint >= count) reject('joint outside skin palette');
        if (!palettes.has(skeleton)) {
          palettes.set(skeleton, palettes.size + 1);
          paletteBytes += 4 + 64 * count;
        }
      }
      if (!geometryBytes.has(geometry)) {
        const bytes = packed.bytes;
        size += bytes.length;
        totalGeometry += bytes.length;
        if (totalGeometry > residentLimit) reject('visible geometry exceeds residency budget');
        if (geometryBytes.size >= meshLimit) reject('more than '+meshLimit+' distinct visible geometries in the frame');
        geometryBytes.set(geometry, bytes);
        if (base?.get(geometry) === bytes) {
          reusedCount++;
          reusedBytes += bytes.length;
        }
      }
    }
    size += paletteBytes;
    // Keep a streamed scene in its resident profile when culling briefly shrinks the visible set.
    const stream = allowStreaming && skinFormat && (allowInstancing || advancedStream || size > limit || streamedMaterials ||
      (tracked && previous?.epoch === epoch && previous.format === streamFormat));
    if (!stream && size > limit) reject('HUD and draws exceed ' + limit + ' frame bytes (' + size + ')');
    if (stream && !tracked) reject('streamed geometry requires a device epoch');
    let streamBase = previous?.format === streamFormat && acknowledged ? previous.retained : undefined;
    let retained;
    if (stream) {
      retained = mergeStreamDefinitions(geometryBytes, retainHidden ? streamBase : undefined);
      if (streamBase && retainHidden && retained !== streamBase) {
        let length = 0;
        for (const definition of retained.values()) length += definition.byteLength;
        if (retained.size > meshLimit || length > residentLimit) {
          // Atomic rollover. Reset the receiver to this tick's visible set before acknowledging it.
          streamBase = undefined;
          retained = mergeStreamDefinitions(geometryBytes);
        }
      }
    }
    if (recoveryAux && !streamBase && auxiliary!==recoveryAux) {
      size+=recoveryAux.length-auxiliary.length;
      auxiliary=recoveryAux;lightingBytes=auxiliary.length;reflectionState=reflected?.refreshState;
    }
    const instanceGroups=instances?.groups(items,previous?.format===streamFormat && acknowledged ? previous.instances : undefined);
    const instanceSection=instanceGroups && encodeInstanceSection(instanceGroups,streamBase ? previous.instances : undefined,composableLargeInstances,composableHdrInstances);
    if (instanceSection) size+=4+instanceSection.byteLength;
    const batches = stream ? planBatches(geometryBytes, streamBase, segmentedGeometry) : undefined;
    const delta = !stream && reusedCount > 0;
    let packetSize = stream ? size - totalGeometry + 12 : delta ? size - reusedBytes + 4 : size;
    let recoverySize=packetSize+(recoveryAux ? recoveryAux.length-lightingBytes : 0)+
      (instanceSection ? fullInstanceSectionBytes(instanceGroups)-instanceSection.byteLength : 0);
    if(composable) {
      // A composable frame always uses the streamed profile. Reserve both the current and
      // full recovery payloads before adding optional per-use sampler rows to either.
      const blocks={lighting,reflection:reflected?.refreshBlock,materials:materialLane,post:postLane,
        hookCatalog:hookDraws?hookCatalog:undefined,hookDraws,tiled:tiledLane,depthPost:depthPostLane,
        sceneScale:sceneScaleLane,ibl:iblLane,advancedShadows:shadowLane,uvTransform:uvTransformLane,
        billboards:billboardLane,linearFog:linearFogLane,skyCube:skyLane,water:waterLane,thinTransmission:thinLane};
      const owner=timing?.adaptiveSamplers===true && timing.mipEdges && tier!=='high' ? list : undefined;
      let available;
      if(owner){
        // WFX1 header, one record header for SMP1, and all authored recovery blocks.
        let reserved=16+8;
        for(const lane of Object.values(blocks))if(lane)reserved+=8+lane.byteLength;
        available=Math.min(WORLD_FX_MAX_BYTES,limit-recoverySize+lightingBytes)-reserved;
      }
      const samplers=composableSamplers || owner ? encodeSamplers(items,owner,available,timing?.mipEdges,reflected?.mirrorList,adaptiveAnisotropy) : undefined;
      if(materialLane||reflected?.block||postLane||samplers||hookDraws||tiledLane||depthPostLane||sceneScaleLane||
          iblLane||shadowLane||uvTransformLane||billboardLane||linearFogLane||skyLane||waterLane||thinLane) {
        recoveryAux=encodeWorldFx({...blocks,samplers});
        const reuse=acknowledged && streamBase;
        auxiliary=reuse && (blocks.hookCatalog || reflected?.block!==blocks.reflection)
          ? encodeWorldFx({...blocks,samplers,reflection:reflected?.block,hookCatalog:undefined}) : recoveryAux;
        if(!reuse)reflectionState=reflected?.refreshState;
        packetSize+=auxiliary.length-lightingBytes;
        recoverySize+=recoveryAux.length-lightingBytes;
        lightingBytes=auxiliary.length;
      }
    }
    if (packetSize > limit || recoverySize > limit) reject('draw/recovery packet exceeds frame budget');
    const bytes = new Uint8Array(packetSize),
      v = new DataView(bytes.buffer);
    const bg = Array.isArray(scene.background)?scene.background:[0, 0, 0];
    const rgba = ((colorByte(bg[0]) * 256 + colorByte(bg[1])) * 256 + colorByte(bg[2])) * 256 + 255;
    [
      stream ? (allowInstancing ? streamFormat : effectProfile ? FX_MAGIC : STREAM_MAGIC) : delta ? (skinFormat ? SKINNED_DELTA_MAGIC : extended ? TEXTURED_DELTA_MAGIC : DELTA_MAGIC) : format,
      frameId,
      hud.byteLength,
      stream ? 0 : geometryBytes.size - reusedCount,
      (lightingBytes << 16) | items.length,
      rgba
    ].forEach((n, i) => v.setUint32(i * 4, n, true));
    vector(v, 24, camera.viewProjectionMatrix, 16);
    vector(v, 88, camera.matrixWorld.subarray(12, 15), 3);
    const sun = list.directionalLights[0];
    if (sun) {
      // Local -Z is the direction of travel of the light. The shader wants the direction toward it.
      const m = sun.matrixWorld,
        len = Math.hypot(m[8], m[9], m[10]);
      if (!(len > 0)) reject('directional light has no direction');
      vector(v, 100, [m[8] / len, m[9] / len, m[10] / len], 3);
      vector(
        v,
        112,
        sun.color.map((x) => x * sun.intensity),
        3
      );
    } else vector(v, 100, [0, 1, 0], 3);
    vector(v, 124, list.hemisphereSky, 3);
    vector(v, 136, list.hemisphereGround, 3);
    vector(v, 148, list.ambient, 3);
    let offset = HEADER;
    if (stream) {
      v.setUint32(offset, (streamBase ? 0 : 1) | (retainHidden ? 2 : 0) | (segmentedGeometry ? 4 : 0), true);
      v.setUint32(offset + 4, streamBase ? previousFrameId : 0, true);
      v.setUint32(offset + 8, batches.length, true);
      offset += 12;
    } else if (delta) {
      v.setUint32(offset, previousFrameId, true);
      offset += 4;
    }
    if (instanceSection) {
      v.setUint32(offset,instanceSection.byteLength,true);
      bytes.set(instanceSection,offset+4);
      offset+=4+instanceSection.byteLength;
    }
    if (skinFormat) {
      v.setUint32(offset, paletteBytes, true);
      offset += 4;
    }
    for (const [geometry, packed] of geometryBytes) {
      if (stream || base?.get(geometry) === packed) continue;
      bytes.set(packed, offset);
      offset += packed.length;
    }
    // All primitives sharing a skeleton reference the same pose. Definitions stay resident.
    const tailOffset = offset;
    for (const skeleton of palettes.keys()) {
      v.setUint32(offset, skeleton.bones.length, true);
      vector(v, offset + 4, skeleton.boneMatrices, skeleton.boneMatrices.length);
      offset += 4 + skeleton.boneMatrices.byteLength;
    }
    for (const item of items) {
      v.setUint32(offset, (selected ? selected(item.geometry) : item.geometry).id, true);
      // The palette already contains world transforms. Apply only the original mesh bind matrix.
      vector(v, offset + 4, item.mesh.skeleton ? item.mesh.bindMatrix : item.mesh.matrixWorld, 16);
      vector(v, offset + 68, item.material.color, 3);
      v.setFloat32(offset + 80, item.material.roughness, true);
      v.setFloat32(offset + 84, item.material.metallic, true);
      if (extended) {
        v.setUint32(offset + 88, texturePage(item.material.map, item.geometry, pages, 'srgb', composableSamplers,composableUvTransform), true);
        // v8 reserves flag bit 2 for normal blending and high 24 bits for
        // UNORM opacity in E3D7/E3D8 and the independently admitted E3DA.
        // Existing opaque draws keep their bytes.
        const m=item.material;
        const alpha = m.alphaMode==='blend' ? 4 | (Math.round(m.opacity * 0xffffff) << 8) :
          composable && m.alphaMode==='mask' ? 8 | (Math.round(m.alphaCutoff*0xffffff)<<8) : 0;
        const modes=composable ? (m.shading==='unlit'?16:0)|(m.blending==='additive'?32:0) : 0;
        // v9 marks every opted-in blended draw; depth writes are not tied to blend mode.
        const transparency=composableAdvancedTransparency && m.alphaMode==='blend' ? 64|(m.depthWrite?128:0) : 0;
        v.setUint32(offset + 92, (m.side === 'double' ? 1 : 0) | (m.vertexColors ? 2 : 0) | alpha | modes | transparency, true);
      }
      if (skinFormat) {
        v.setUint32(offset + 96, texturePage(item.material.metallicRoughnessMap, item.geometry, dataPages, 'linear', composableSamplers), true);
        v.setUint32(offset + 100, texturePage(item.material.normalMap, item.geometry, dataPages, 'linear', composableSamplers), true);
        v.setUint32(offset + 104, palettes.get(item.mesh.skeleton) ?? 0, true);
        const {normalScale,invertNormalMapY} = item.material;
        vector(v, offset + 108, [normalScale, invertNormalMapY ? -normalScale : normalScale], 2);
        for (let lane = 0; lane < 3; lane++) {
          const emission = Math.fround(item.material.emissive[lane] * item.material.emissiveIntensity);
          if (!Number.isFinite(emission) || emission < 0) reject('invalid emissive color');
          v.setFloat32(offset + 116 + 4 * lane, emission, true);
        }
      }
      if (allowInstancing) v.setUint32(offset+128,item.mesh instanceof InstancedMesh3D ? item.mesh.id : 0,true);
      offset += drawBytes;
    }
    if (auxiliary) { bytes.set(auxiliary, offset); offset += lightingBytes; }
    bytes.set(hud, offset);
    if (sample?.textureDemand) requestTextureLevels(sample.textureDemand, items, tier, list, reflected?.mirrorList);
    previous = tracked ? {epoch, id: frameId, format: stream ? streamFormat : format, geometry: geometryBytes,
      timing, sceneId, controller, sampleMs: timing?.ms,
      streamDraw: stream ? bytes : undefined, batches, retained, instances:instanceGroups,
      recoveryAux,reflectionState,recoveryReflectionState:reflected?.refreshState,
      delta: delta ? bytes : undefined, tailOffset, paletteBytes, fullSize: size} : undefined;
    trimRequested = false;
    return bytes;
  }

  // Keep the acknowledged visible buffers, but drop offscreen definitions once
  // at a resource lifetime boundary. Ordinary culling remains reversible.
  encode.trimResidentGeometry = () => { trimRequested = true; };

  // A rejected delta still describes one precise game tick. Reconstruct its full wire
  // image from the original draw/HUD and immutable definitions, without advancing the game.
  encode.geometryBatch = (epoch, frameId, ordinal) => {
    if (previous?.epoch !== epoch || previous?.id !== frameId || !Number.isInteger(ordinal) ||
        !previous?.batches?.[ordinal]) reject('geometry batch unavailable');
    const batch = previous.batches[ordinal];
    const bytes = new Uint8Array(batch.length);
    const view = new DataView(bytes.buffer);
    if(segmentedGeometry) {
      const original=new DataView(batch.definition.buffer,batch.definition.byteOffset,12);
      [SEGMENT_MAGIC,frameId,ordinal,previous.batches.length,original.getUint32(0,true),
        original.getUint32(4,true),original.getUint32(8,true),batch.offset]
        .forEach((value,index)=>view.setUint32(index*4,value,true));
      bytes.set(batch.definition.subarray(12+batch.offset,12+batch.offset+batch.length-SEGMENT_HEADER),SEGMENT_HEADER);
      return bytes;
    }
    [BATCH_MAGIC, frameId, ordinal, previous.batches.length, batch.definitions.length, SKINNED_MAGIC]
      .forEach((value, index) => view.setUint32(index * 4, value, true));
    let offset = BATCH_HEADER;
    for (const definition of batch.definitions) {
      bytes.set(definition, offset);
      offset += definition.length;
    }
    return bytes;
  };

  encode.recover = (epoch, frameId) => {
    if (previous?.streamDraw && previous.epoch === epoch && previous.id === frameId) {
      previous.batches = planBatches(previous.geometry,undefined,segmentedGeometry);
      let source=previous.streamDraw;
      if (previous.instances) {
        // Rebuild the sidecar from the original captured active rows, never
        // from the live mesh (which may have changed after this submission).
        const oldLength=new DataView(source.buffer,source.byteOffset,source.byteLength).getUint32(172,true);
        const fullRows=encodeInstanceSection(previous.instances,undefined,composableLargeInstances,composableHdrInstances);
        const replacement=new Uint8Array(source.byteLength-oldLength+fullRows.byteLength);
        replacement.set(source.subarray(0,172));
        new DataView(replacement.buffer).setUint32(172,fullRows.byteLength,true);
        replacement.set(fullRows,176);
        replacement.set(source.subarray(176+oldLength),176+fullRows.byteLength);
        source=replacement;
      }
      const header=new DataView(source.buffer,source.byteOffset,source.byteLength);
      const auxLength=header.getUint32(16,true)>>>16;
      const auxOffset=source.length-header.getUint32(8,true)-auxLength;
      const full=previous.recoveryAux;
      const bytes=full && full.length!==auxLength ? new Uint8Array(source.length+full.length-auxLength) : source.slice();
      if (full) {
        // A reuse-only REF1 can have the same byte count as its refresh; replace it even then.
        bytes.set(source.subarray(0,auxOffset));bytes.set(full,auxOffset);
        bytes.set(source.subarray(auxOffset+auxLength),auxOffset+full.length);
        new DataView(bytes.buffer).setUint32(16,(full.length<<16)|(header.getUint32(16,true)&0xffff),true);
        previous.reflectionState=previous.recoveryReflectionState;
      }
      const view = new DataView(bytes.buffer);
      view.setUint32(160, view.getUint32(160,true) | 1, true);
      view.setUint32(164, 0, true);
      view.setUint32(168, previous.batches.length, true);
      previous.retained = mergeStreamDefinitions(previous.geometry);
      return bytes;
    }
    if (!previous?.delta || previous.epoch !== epoch || previous.id !== frameId)
      reject('recovery frame unavailable');
    const {delta, tailOffset, format, geometry, fullSize, paletteBytes} = previous;
    const full = new Uint8Array(fullSize);
    full.set(delta.subarray(0, HEADER));
    const view = new DataView(full.buffer);
    view.setUint32(0, format, true);
    view.setUint32(12, geometry.size, true);
    let offset = HEADER;
    if (format === SKINNED_MAGIC) {
      view.setUint32(offset, paletteBytes, true);
      offset += 4;
    }
    for (const definition of geometry.values()) {
      full.set(definition, offset);
      offset += definition.length;
    }
    full.set(delta.subarray(tailOffset), offset);
    return full;
  };
  return encode;
}

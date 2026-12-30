// SPDX-License-Identifier: Apache-2.0
import {CODED_COLOR_MAGIC} from '../scene/coded-color-frame.mjs';
import {LAYER_WORLD_HUD} from '../scene/project-static-layers.mjs';
import {SHADER_MAGIC} from '../scene/project-shaders.mjs';
import { createWorldProjectEncoder } from './world3d-frame.mjs';
import { createPortableFragmentRegistry } from './world3d-custom-fragment.mjs';
import {createComposableGlslRegistry,createComposableMetalRegistry} from './world3d-glsl-hooks.mjs';
import { INSTANCE_MAGIC,MIXED_MAGIC,COMPOSABLE_MAGIC } from './world3d-instances.mjs';
export {createComposableGlslRegistry,createComposableMetalRegistry} from './world3d-glsl-hooks.mjs';
export {planScreen,createDynamicResolution3D,createPostProcessSettings3D,createCustomPost3D,TextureStreamingSettings3D} from './native-world3d-helpers.mjs';
export {nativeWorldSceneScale} from './world3d-scene-scale.mjs';
export { loadPortableGlb } from './portable-model.mjs';
export {createPortableCompressedPage,loadPortableKtx2Page} from './world-etc2-resource.mjs';

function catalogBase64(bytes){
  if(typeof bytes.toBase64==='function')return bytes.toBase64();
  // Trimmed/native JS hosts do not necessarily expose browser btoa.
  const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  let encoded='';
  for(let i=0;i<bytes.length;i+=3){
    const a=bytes[i],b=bytes[i+1]??0,c=bytes[i+2]??0;
    encoded+=alphabet[a>>2]+alphabet[(a&3)<<4|b>>4]+(i+1<bytes.length?alphabet[(b&15)<<2|c>>6]:'=')+(i+2<bytes.length?alphabet[c&63]:'=');
  }
  return encoded;
}

/** Optional actual native warmup. The same declarations must be passed to the frame encoder. */
export async function prepareNativeWorldPrograms(host,declarations,{signal}={}){
  if(!host?.sharedGameCapabilities?.includes('world3d.nativeProgramPrewarm')||typeof host.host?.call!=='function')
    throw new Error('Native World3D program prewarm unavailable');
  signal?.throwIfAborted();
  const bytes=declarations===undefined?new Uint8Array():createComposableGlslRegistry(declarations).catalog();
  if(bytes.length>49120)throw new RangeError('Native prewarm catalog exceeds 49,120 bytes');
  const result=await host.host.call('egret.prepareWorldPrograms',{catalog:catalogBase64(bytes)},signal);
  if(!Number.isInteger(result?.preparedPrograms)||result.preparedPrograms<8||result.preparedPrograms>72)
    throw new Error('Invalid native program preparation response');
  return Object.freeze({preparedPrograms:result.preparedPrograms});
}

const SOLID_FRAME = 0x31443345;
const TEXTURED_FRAME = 0x32443345;
const SOLID_DELTA = 0x33443345;
const TEXTURED_DELTA = 0x34443345;
const SKINNED_FRAME = 0x35443345;
const SKINNED_DELTA = 0x36443345;
const STREAM_FRAME = 0x37443345, EFFECT_STREAM_FRAME = 0x38443345;
const PORTABLE_HUD = 0x32524745;

/** Opt in per game. A 2D-only bundle never needs to import the World3D renderer. */
export function createPortableWorld3D(currentView, { skinning = false, residentGeometry = false, streamGeometry = false, advancedWorld3D = false, transparentMaterials = false, customFragmentPrograms, planarReflection = false, instancing = false, composableWorld3D = false, composableLighting = false, composableShadows = false, composablePbrMaps = false, composableParticles = false, composableReflection = false, composablePost = false, composableSamplers = false, adaptiveAnisotropy = false, composableAdvancedTransparency = false, composableGlslHooks,composableMetalHooks, composableTiledLights = false, composableSsao = false, composableCustomPost = false,composableMetalPost=false,composableLargeInstances = false,composableHdrInstances = false, composableSceneScale = false, segmentedGeometry=false,composableIbl=false,composableAdvancedShadows=false,composableUvTransform=false,composableBillboards=false,composableLayeredHud=false,composableSrgbHud=false,composableLinearFog=false,composableSkyCube=false,composableWater=false,composableThinTransmission=false } = {}) {
  if(typeof composableLinearFog!=='boolean'||(composableLinearFog&&!composableLighting))throw new TypeError('linear fog requires composableLighting');
  if(typeof composableSkyCube!=='boolean'||(composableSkyCube&&!composableIbl))throw new TypeError('sky cube requires composableIbl');
  if(typeof composableUvTransform!=='boolean'||(composableUvTransform&&!composableWorld3D))throw new TypeError('UV transform requires composableWorld3D');
  if(typeof composableBillboards!=='boolean'||(composableBillboards&&!composableWorld3D))throw new TypeError('billboards require composableWorld3D');
  if(typeof composableAdvancedShadows!=='boolean'||(composableAdvancedShadows&&!(composableWorld3D&&composableLighting&&composableShadows)))throw new TypeError('advanced shadows require composableLighting and composableShadows');
  if(typeof composableIbl!=='boolean'||(composableIbl&&!composableWorld3D))throw new TypeError('composableIbl requires composableWorld3D');
  if(typeof composableThinTransmission!=='boolean'||(composableThinTransmission&&!composableWorld3D))throw new TypeError('composableThinTransmission requires composableWorld3D');
  if(typeof composableWater!=='boolean'||(composableWater&&!composableWorld3D))throw new TypeError('composableWater requires composableWorld3D');
  if(typeof composableSrgbHud!=='boolean'||(composableSrgbHud&&(!composableWorld3D||composableLayeredHud)))throw new TypeError('composableSrgbHud requires composableWorld3D without retained HUD layers');
  if(typeof composableLayeredHud!=='boolean'||(composableLayeredHud&&!composableWorld3D))throw new TypeError('composableLayeredHud requires composableWorld3D');
  if(typeof segmentedGeometry!=='boolean'||(segmentedGeometry&&!composableWorld3D))throw new TypeError('segmentedGeometry requires composableWorld3D');
  if (typeof instancing!=='boolean' || typeof transparentMaterials!=='boolean') throw new TypeError('Expected boolean world material options');
  if (typeof composableWorld3D!=='boolean') throw new TypeError('Expected boolean composableWorld3D option');
  if (typeof composableLighting!=='boolean') throw new TypeError('Expected boolean composableLighting option');
  if (composableLighting && !composableWorld3D) throw new TypeError('composableLighting requires composableWorld3D');
  if (typeof composableShadows!=='boolean') throw new TypeError('Expected boolean composableShadows option');
  if (composableShadows && !composableLighting) throw new TypeError('composableShadows requires composableLighting');
  if (typeof composablePbrMaps!=='boolean') throw new TypeError('Expected boolean composablePbrMaps option');
  if (composablePbrMaps && !composableWorld3D) throw new TypeError('composablePbrMaps requires composableWorld3D');
  if (typeof composableParticles!=='boolean' || (composableParticles && !composableWorld3D))
    throw new TypeError('composableParticles requires composableWorld3D and a boolean opt-in');
  if (typeof composableReflection!=='boolean' || (composableReflection&&!composableWorld3D)) throw new TypeError('composableReflection requires composableWorld3D');
  if (typeof composablePost!=='boolean' || (composablePost && !composableWorld3D)) throw new TypeError('composablePost requires composableWorld3D');
  if(typeof composableSsao!=='boolean'||typeof composableCustomPost!=='boolean'||(typeof composableMetalPost!=='boolean'||(composableMetalPost&&composableCustomPost)||((composableSsao||composableCustomPost||composableMetalPost)&&!composablePost)))throw new TypeError('depth post requires composablePost');
  if (typeof adaptiveAnisotropy !== 'boolean' || (adaptiveAnisotropy && !composableSamplers))
    throw new TypeError('adaptiveAnisotropy requires composableSamplers and a boolean opt-in');
  if (typeof composableSamplers!=='boolean' || (composableSamplers && !composableWorld3D))
    throw new TypeError('composableSamplers requires composableWorld3D and a boolean opt-in');
  if (typeof composableAdvancedTransparency!=='boolean' || (composableAdvancedTransparency && !composableWorld3D))
    throw new TypeError('composableAdvancedTransparency requires composableWorld3D and a boolean opt-in');
  if(composableGlslHooks!==undefined&&!composableWorld3D)throw new TypeError('composableGlslHooks requires composableWorld3D');
  if(composableMetalHooks!==undefined&&(!composableWorld3D||composableGlslHooks!==undefined))throw new TypeError('Metal hooks require composableWorld3D and one explicit shader dialect');
  const hookRegistry=composableMetalHooks!==undefined?createComposableMetalRegistry(composableMetalHooks):composableGlslHooks===undefined?undefined:createComposableGlslRegistry(composableGlslHooks);
  if(typeof composableTiledLights!=='boolean' || (composableTiledLights && !composableLighting))
    throw new TypeError('composableTiledLights requires composableLighting and a boolean opt-in');
  if(typeof composableHdrInstances!=='boolean'||(composableHdrInstances&&!composableWorld3D))throw new TypeError('composableHdrInstances requires composableWorld3D');
  if(typeof composableLargeInstances!=='boolean'||(composableLargeInstances&&!composableWorld3D))throw new TypeError('composableLargeInstances requires composableWorld3D');
  if(typeof composableSceneScale!=='boolean'||(composableSceneScale&&!composablePost))throw new TypeError('scene scale requires composablePost');
  if (composableWorld3D) {
    if (!residentGeometry || !streamGeometry || advancedWorld3D || customFragmentPrograms!==undefined || planarReflection)
      throw new TypeError('composable World3D requires resident streamed geometry without advanced effects');
    instancing=true;transparentMaterials=true;
  }
  if (typeof currentView !== 'function') throw new TypeError('Expected a portable World3D view callback');
  if (typeof skinning !== 'boolean') throw new TypeError('Expected a boolean portable skinning option');
  if (typeof residentGeometry !== 'boolean') throw new TypeError('Expected a boolean residentGeometry option');
  if (typeof instancing !== 'boolean' || (instancing && !(residentGeometry && streamGeometry)))
    throw new TypeError('instancing requires both residentGeometry and streamGeometry');
  if (typeof advancedWorld3D !== 'boolean') throw new TypeError('Expected a boolean advancedWorld3D option');
  if (typeof transparentMaterials !== 'boolean') throw new TypeError('Expected a boolean transparentMaterials option');
  const mixedMaterials = !composableWorld3D && instancing && transparentMaterials;
  if (mixedMaterials && (advancedWorld3D || skinning || customFragmentPrograms!==undefined || planarReflection))
    throw new TypeError('mixed materials require simple rigid lighting without advanced lighting or effects');
  if (instancing && (customFragmentPrograms!==undefined || planarReflection))
    throw new TypeError('instancing requires the separate profile without custom fragments or planar reflection');
  if (!composableWorld3D && !mixedMaterials && transparentMaterials && !(advancedWorld3D && residentGeometry && streamGeometry))
    throw new TypeError('transparentMaterials requires advancedWorld3D, residentGeometry and streamGeometry');
  if (typeof streamGeometry !== 'boolean' || (streamGeometry && !(residentGeometry && (skinning || advancedWorld3D || instancing))))
    throw new TypeError('streamGeometry requires both residentGeometry and one of skinning, advancedWorld3D or instancing');
  if (typeof planarReflection!=='boolean' || (planarReflection && !(advancedWorld3D && residentGeometry && streamGeometry)))
    throw new TypeError('planarReflection requires advancedWorld3D, residentGeometry and streamGeometry');
  if (customFragmentPrograms!==undefined && !(advancedWorld3D && residentGeometry && streamGeometry))
    throw new TypeError('customFragmentPrograms requires advancedWorld3D, residentGeometry and streamGeometry');
  const customRegistry=customFragmentPrograms===undefined ? undefined : createPortableFragmentRegistry(customFragmentPrograms);
  const compose = createWorldProjectEncoder({portableSkin:skinning && !advancedWorld3D, allowStreaming:streamGeometry,
    advancedStream:advancedWorld3D && streamGeometry,allowTransparent:transparentMaterials,customRegistry,allowReflection:planarReflection||composableReflection,allowInstancing:instancing,composable:composableWorld3D,composableLighting,composableShadows,composablePbrMaps,composableParticles,composableReflection,composablePost,composableSamplers,adaptiveAnisotropy,composableAdvancedTransparency,hookRegistry,composableTiledLights,composableSsao,composableCustomPost,composableMetalPost,composableLargeInstances,composableHdrInstances,composableSceneScale,segmentedGeometry,composableIbl,composableAdvancedShadows,composableUvTransform,composableBillboards,composableLayeredHud,composableSrgbHud,composableLinearFog,composableSkyCube,composableWater,composableThinTransmission});
  let recoverable = false, streamed = false;
  return Object.freeze({
    ...(skinning && {skinning:true}),
    ...(instancing && {instancing:true}),
    ...(mixedMaterials && {mixedMaterials:true}),
    ...(composableWorld3D && {composableWorld3D:true}),
    ...(composableLayeredHud&&{composableLayeredHud:true}),
    ...(composableSrgbHud&&{composableSrgbHud:true}),
    ...(composableWater&&{composableWater:true}),
    ...(composableThinTransmission&&{composableThinTransmission:true}),
    ...(composableLighting && {composableLighting:true}),
    ...(composableShadows && {composableShadows:true}),
    ...(composableAdvancedShadows && {composableAdvancedShadows:true}),
    ...(composableUvTransform && {composableUvTransform:true}),
    ...(composableBillboards && {composableBillboards:true}),
    ...(composableLinearFog && {composableLinearFog:true}),
    ...(composableSkyCube && {composableSkyCube:true}),
    ...(composablePbrMaps && {composablePbrMaps:true}),
    ...(composableParticles && {composableParticles:true}),
    ...(composableReflection && {composableReflection:true}),
    ...(composablePost && {composablePost:true}),
    ...(composableSamplers && {composableSamplers:true}),
    ...(composableAdvancedTransparency && {composableAdvancedTransparency:true}),
    ...(composableGlslHooks!==undefined&&{composableGlslHooks:true}),
    ...(composableMetalHooks!==undefined&&{composableMetalHooks:true}),
    ...(composableTiledLights && {composableTiledLights:true}),
    ...(composableLargeInstances && {composableLargeInstances:true}),
    ...(composableHdrInstances && {composableHdrInstances:true}),
    ...(segmentedGeometry && {segmentedGeometry:true}),
    ...(composableIbl && {composableIbl:true}),
    ...(composableSsao && {composableSsao:true}),
    ...(composableCustomPost && {composableCustomPost:true}),
    ...(composableMetalPost&&{composableMetalPost:true}),
    ...(composableSceneScale && {composableSceneScale:true}),
    ...(advancedWorld3D && {advancedWorld3D:true}),
    ...(customRegistry && {customFragmentPrograms:true}),
    ...(planarReflection && {planarReflection:true}),
    ...(transparentMaterials && {transparentMaterials:true}),
    ...((customRegistry || planarReflection) && {requiredPortableWorldVersion:planarReflection ? 10 : 9}),
    encode(hud, pages, epoch, previousFrameId, dataPages, sample = undefined) {
      recoverable = false;
      streamed = false;
      const magic = hud instanceof Uint8Array && hud.byteLength >= 24 && new DataView(hud.buffer,hud.byteOffset,4).getUint32(0,true);
      if (magic !== PORTABLE_HUD && !(composableLayeredHud&&magic===LAYER_WORLD_HUD) && !(composableSrgbHud&&magic===CODED_COLOR_MAGIC) && !(composableWorld3D && (magic===0x37524745||magic===0x38524745||magic===SHADER_MAGIC)) && !((advancedWorld3D || composableWorld3D) && [0x33524745,0x34524745,0x35524745,0x36524745].includes(magic)))
        throw new RangeError('Portable World3D requires a transparent EGR2 HUD (or an advanced opt-in)');
      // Only a host that confirms the previous draw in this device generation
      // may reference its geometry. A legacy host still receives full frames.
      const view = currentView();
      const packet = compose(view, hud, pages, residentGeometry ? epoch : undefined, previousFrameId, dataPages, sample);
      const header = new DataView(packet.buffer, packet.byteOffset, packet.byteLength);
      const format = header.getUint32(0, true);
      const delta = residentGeometry && (format === SOLID_DELTA || format === TEXTURED_DELTA || ((skinning || advancedWorld3D) && format === SKINNED_DELTA));
      const full = format === SOLID_FRAME || format === TEXTURED_FRAME || ((skinning || advancedWorld3D) && format === SKINNED_FRAME);
      const stream = streamGeometry && format === (composableWorld3D ? COMPOSABLE_MAGIC : instancing ? (mixedMaterials ? MIXED_MAGIC : INSTANCE_MAGIC) : (customRegistry || planarReflection) ? EFFECT_STREAM_FRAME : STREAM_FRAME);
      if ((!full && !delta && !stream) || (!advancedWorld3D && !composableLighting && !composablePbrMaps && !composableReflection && !composablePost && !composableSamplers && !(composableWorld3D && sample?.adaptiveSamplers===true) && !composableIbl && !composableUvTransform && !composableBillboards && !composableWater && !composableThinTransmission && !hookRegistry && header.getUint32(16, true) >>> 16))
        throw new RangeError(instancing ? 'Portable World3D instancing requires its declared streamed profile without unadmitted lighting'
          : 'Portable World3D accepts full static E3D1/E3D2, opt-in E3D5 skinning and their acknowledged deltas, without extended lighting');
      streamed = stream;
      recoverable = delta || stream;
      return packet;
    },
    ...(residentGeometry && {
      recover(epoch, frameId) {
        if (!recoverable) throw new RangeError('Portable World3D recovery frame unavailable');
        return compose.recover(epoch, frameId);
      }
    }),
    ...(streamGeometry && {
      trimResidentGeometry: compose.trimResidentGeometry,
      geometryBatch(epoch, frameId, ordinal) {
        if (!streamed) throw new RangeError('Portable World3D geometry batch unavailable');
        return compose.geometryBatch(epoch,frameId,ordinal);
      }
    })
  });
}

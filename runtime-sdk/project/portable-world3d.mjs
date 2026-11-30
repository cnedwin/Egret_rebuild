// SPDX-License-Identifier: Apache-2.0
import { createWorldProjectEncoder } from './world3d-frame.mjs';
import { createPortableFragmentRegistry } from './world3d-custom-fragment.mjs';
export { loadPortableGlb } from './portable-model.mjs';

const SOLID_FRAME = 0x31443345;
const TEXTURED_FRAME = 0x32443345;
const SOLID_DELTA = 0x33443345;
const TEXTURED_DELTA = 0x34443345;
const SKINNED_FRAME = 0x35443345;
const SKINNED_DELTA = 0x36443345;
const STREAM_FRAME = 0x37443345, EFFECT_STREAM_FRAME = 0x38443345;
const PORTABLE_HUD = 0x32524745;

/** Opt in per game. A 2D-only bundle never needs to import the World3D renderer. */
export function createPortableWorld3D(currentView, { skinning = false, residentGeometry = false, streamGeometry = false, advancedWorld3D = false, transparentMaterials = false, customFragmentPrograms, planarReflection = false } = {}) {
  if (typeof currentView !== 'function') throw new TypeError('Expected a portable World3D view callback');
  if (typeof skinning !== 'boolean') throw new TypeError('Expected a boolean portable skinning option');
  if (typeof residentGeometry !== 'boolean') throw new TypeError('Expected a boolean residentGeometry option');
  if (typeof advancedWorld3D !== 'boolean') throw new TypeError('Expected a boolean advancedWorld3D option');
  if (typeof transparentMaterials !== 'boolean' || (transparentMaterials && !(advancedWorld3D && residentGeometry && streamGeometry)))
    throw new TypeError('transparentMaterials requires advancedWorld3D, residentGeometry and streamGeometry');
  if (typeof streamGeometry !== 'boolean' || (streamGeometry && !(residentGeometry && (skinning || advancedWorld3D))))
    throw new TypeError('streamGeometry requires both residentGeometry and either skinning or advancedWorld3D');
  if (typeof planarReflection!=='boolean' || (planarReflection && !(advancedWorld3D && residentGeometry && streamGeometry)))
    throw new TypeError('planarReflection requires advancedWorld3D, residentGeometry and streamGeometry');
  if (customFragmentPrograms!==undefined && !(advancedWorld3D && residentGeometry && streamGeometry))
    throw new TypeError('customFragmentPrograms requires advancedWorld3D, residentGeometry and streamGeometry');
  const customRegistry=customFragmentPrograms===undefined ? undefined : createPortableFragmentRegistry(customFragmentPrograms);
  const compose = createWorldProjectEncoder({portableSkin:skinning && !advancedWorld3D, allowStreaming:streamGeometry,
    advancedStream:advancedWorld3D && streamGeometry,allowTransparent:transparentMaterials,customRegistry,allowReflection:planarReflection});
  let recoverable = false, streamed = false;
  return Object.freeze({
    ...(skinning && {skinning:true}),
    ...(advancedWorld3D && {advancedWorld3D:true}),
    ...(customRegistry && {customFragmentPrograms:true}),
    ...(planarReflection && {planarReflection:true}),
    ...(transparentMaterials && {transparentMaterials:true}),
    ...((customRegistry || planarReflection) && {requiredPortableWorldVersion:planarReflection ? 10 : 9}),
    encode(hud, pages, epoch, previousFrameId, dataPages) {
      recoverable = false;
      streamed = false;
      const magic = hud instanceof Uint8Array && hud.byteLength >= 24 && new DataView(hud.buffer,hud.byteOffset,4).getUint32(0,true);
      if (magic !== PORTABLE_HUD && !(advancedWorld3D && [0x33524745,0x34524745,0x35524745,0x36524745].includes(magic)))
        throw new RangeError('Portable World3D requires a transparent EGR2 HUD (or an advanced opt-in)');
      // Only a host that confirms the previous draw in this device generation
      // may reference its geometry. A legacy host still receives full frames.
      const packet = compose(currentView(), hud, pages, residentGeometry ? epoch : undefined, previousFrameId, dataPages);
      const header = new DataView(packet.buffer, packet.byteOffset, packet.byteLength);
      const format = header.getUint32(0, true);
      const delta = residentGeometry && (format === SOLID_DELTA || format === TEXTURED_DELTA || ((skinning || advancedWorld3D) && format === SKINNED_DELTA));
      const full = format === SOLID_FRAME || format === TEXTURED_FRAME || ((skinning || advancedWorld3D) && format === SKINNED_FRAME);
      const stream = streamGeometry && format === ((customRegistry || planarReflection) ? EFFECT_STREAM_FRAME : STREAM_FRAME);
      if ((!full && !delta && !stream) || (!advancedWorld3D && header.getUint32(16, true) >>> 16))
        throw new RangeError('Portable World3D accepts full static E3D1/E3D2, opt-in E3D5 skinning and their acknowledged deltas, without extended lighting');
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

// SPDX-License-Identifier: Apache-2.0
import { createWorldProjectEncoder } from './world3d-frame.mjs';
export { loadPortableGlb } from './portable-model.mjs';

const SOLID_FRAME = 0x31443345;
const TEXTURED_FRAME = 0x32443345;
const SOLID_DELTA = 0x33443345;
const TEXTURED_DELTA = 0x34443345;
const SKINNED_FRAME = 0x35443345;
const SKINNED_DELTA = 0x36443345;
const STREAM_FRAME = 0x37443345;
const PORTABLE_HUD = 0x32524745;

/** Opt in per game. A 2D-only bundle never needs to import the World3D renderer. */
export function createPortableWorld3D(currentView, { skinning = false, residentGeometry = false, streamGeometry = false } = {}) {
  if (typeof currentView !== 'function') throw new TypeError('Expected a portable World3D view callback');
  if (typeof skinning !== 'boolean') throw new TypeError('Expected a boolean portable skinning option');
  if (typeof residentGeometry !== 'boolean') throw new TypeError('Expected a boolean residentGeometry option');
  if (typeof streamGeometry !== 'boolean' || (streamGeometry && !(skinning && residentGeometry)))
    throw new TypeError('streamGeometry requires both skinning and residentGeometry');
  const compose = createWorldProjectEncoder({portableSkin:skinning,allowStreaming:streamGeometry});
  let recoverable = false, streamed = false;
  return Object.freeze({
    encode(hud, pages, epoch, previousFrameId, dataPages) {
      recoverable = false;
      streamed = false;
      if (!(hud instanceof Uint8Array) || hud.byteLength < 24 ||
          new DataView(hud.buffer,hud.byteOffset,4).getUint32(0,true) !== PORTABLE_HUD)
        throw new RangeError('Portable World3D requires a transparent EGR2 HUD');
      // Only a host that confirms the previous draw in this device generation
      // may reference its geometry. A legacy host still receives full frames.
      const packet = compose(currentView(), hud, pages, residentGeometry ? epoch : undefined, previousFrameId, dataPages);
      const header = new DataView(packet.buffer, packet.byteOffset, packet.byteLength);
      const format = header.getUint32(0, true);
      const delta = residentGeometry && (format === SOLID_DELTA || format === TEXTURED_DELTA || (skinning && format === SKINNED_DELTA));
      const full = format === SOLID_FRAME || format === TEXTURED_FRAME || (skinning && format === SKINNED_FRAME);
      const stream = streamGeometry && format === STREAM_FRAME;
      if ((!full && !delta && !stream) || header.getUint32(16, true) >>> 16)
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

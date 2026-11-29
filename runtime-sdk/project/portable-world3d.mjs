// SPDX-License-Identifier: Apache-2.0
import { createWorldProjectEncoder } from './world3d-frame.mjs';
export { loadPortableGlb } from './portable-model.mjs';

const SOLID_FRAME = 0x31443345;
const TEXTURED_FRAME = 0x32443345;
const SKINNED_FRAME = 0x35443345;
const PORTABLE_HUD = 0x32524745;

/** Opt in per game. A 2D-only bundle never needs to import the World3D renderer. */
export function createPortableWorld3D(currentView, { skinning = false } = {}) {
  if (typeof currentView !== 'function') throw new TypeError('Expected a portable World3D view callback');
  if (typeof skinning !== 'boolean') throw new TypeError('Expected a boolean portable skinning option');
  const compose = createWorldProjectEncoder({portableSkin:skinning});
  return Object.freeze({
    encode(hud, pages) {
      if (!(hud instanceof Uint8Array) || hud.byteLength < 24 ||
          new DataView(hud.buffer,hud.byteOffset,4).getUint32(0,true) !== PORTABLE_HUD)
        throw new RangeError('Portable World3D requires a transparent EGR2 HUD');
      // No device acknowledgement is available on all hosts. Keep each packet
      // independently replayable after graphics loss, including geometry and HUD.
      const packet = compose(currentView(), hud, pages);
      const header = new DataView(packet.buffer, packet.byteOffset, packet.byteLength);
      const format = header.getUint32(0, true);
      if ((format !== SOLID_FRAME && format !== TEXTURED_FRAME && !(skinning && format === SKINNED_FRAME)) ||
          header.getUint32(16, true) >>> 16)
        throw new RangeError('Portable World3D requires a full static E3D1/E3D2 frame or opt-in E3D5 skinning without extended lighting');
      return packet;
    }
  });
}

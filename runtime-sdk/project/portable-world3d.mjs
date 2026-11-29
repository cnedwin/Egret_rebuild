// SPDX-License-Identifier: Apache-2.0
import { createWorldProjectEncoder } from './world3d-frame.mjs';
export { loadPortableGlb } from './portable-model.mjs';

const SOLID_FRAME = 0x31443345;
const TEXTURED_FRAME = 0x32443345;

/** Opt in per game. A 2D-only bundle never needs to import the World3D renderer. */
export function createPortableWorld3D(currentView) {
  if (typeof currentView !== 'function') throw new TypeError('Expected a portable World3D view callback');
  const compose = createWorldProjectEncoder();
  return Object.freeze({
    encode(hud, pages) {
      // No device acknowledgement is available on all hosts. Keep each packet
      // independently replayable after graphics loss, including geometry and HUD.
      const packet = compose(currentView(), hud, pages);
      const header = new DataView(packet.buffer, packet.byteOffset, packet.byteLength);
      const format = header.getUint32(0, true);
      if ((format !== SOLID_FRAME && format !== TEXTURED_FRAME) || header.getUint32(16, true) >>> 16)
        throw new RangeError('Portable World3D requires a full static E3D1/E3D2 frame without extended lighting');
      return packet;
    }
  });
}

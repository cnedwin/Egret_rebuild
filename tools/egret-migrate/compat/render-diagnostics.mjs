// SPDX-License-Identifier: Apache-2.0
// The browser can draw a frame with pages missing or smaller, or leave an earlier one on screen. Keep the evidence
// even when the next frame looks right. No frame, image, shader source or error object belongs in this summary.
const warnings = [
  'LEGACY_WEB_PIXEL_HIT_UNAVAILABLE',
  'BACKEND_FALLBACK',
  'TEXTURE_MEMORY_SHORT',
  'FRAME_SHADER_BUDGET',
  'SHADER2D_COMPILE_FAILED'
];

/** A Host counts returns for its lifetime. Missing and half-size pages and uploaded bytes describe one frame. */
export function createRenderDiagnostics({ everyFrame = false, warn = message => console.warn(message) } = {}) {
  const counts = {};
  const lastReturns = new WeakMap();
  let textureSamples = 0,
    peakMissing = 0,
    peakHalved = 0,
    peakUploadBytes = 0,
    returns = 0,
    skip = 0;
  return {
    warning({ code, message }) {
      if (!warnings.includes(code)) return;
      counts[code] = (counts[code] ?? 0) + 1;
      if (code === 'TEXTURE_MEMORY_SHORT') skip = 0;
      // Each compile warning names a different shader. Other repeated warnings only add to the count.
      if (counts[code] === 1 || code === 'SHADER2D_COMPILE_FAILED') warn(`[egret-migrate] ${code}: ${message}`);
    },
    frame(game) {
      // Reading the status walks the texture sources. Sample occasionally in play and on the first draw after a warning.
      const host = game.host;
      if (skip > 0 && lastReturns.has(host)) {
        skip--;
        return;
      }
      const current = host?.getTextureStatus?.();
      if (!current) return;
      const { missing, halved, bytes, returns: total } = current;
      if (![missing, halved, total, bytes?.uploaded].every(Number.isSafeInteger)) return;
      if (!everyFrame) skip = 59;
      textureSamples++;
      if (missing && !peakMissing) warn('[egret-migrate] Texture pages were left out. Draw fewer or smaller images.');
      if (halved && !peakHalved)
        warn('[egret-migrate] Texture pages were drawn at half size. Reduce the images on stage.');
      peakMissing = Math.max(peakMissing, missing);
      peakHalved = Math.max(peakHalved, halved);
      peakUploadBytes = Math.max(peakUploadBytes, bytes.uploaded);
      // A new page or changed pixels also add to bytes.uploaded. Only returns identify pages sent again after eviction.
      const previous = lastReturns.get(host) ?? 0;
      if (total && !returns)
        warn('[egret-migrate] Evicted textures returned within 300 frames. Check adjoining scenes.');
      returns += total < previous ? total : total - previous;
      lastReturns.set(host, total);
    },
    snapshot() {
      return { warnings: { ...counts }, textureSamples, peakMissing, peakHalved, peakUploadBytes, returns };
    }
  };
}

/** Pages opened in sequence have separate Hosts and separate totals. An older port has no such counters. */
export function combineDiagnostics(before, now) {
  if (!before || !now) return now ?? before;
  const combined = {};
  for (const code of warnings) {
    const count = (before.warnings[code] ?? 0) + (now.warnings[code] ?? 0);
    if (count) combined[code] = count;
  }
  return {
    warnings: combined,
    textureSamples: before.textureSamples + now.textureSamples,
    peakMissing: Math.max(before.peakMissing, now.peakMissing),
    peakHalved: Math.max(before.peakHalved, now.peakHalved),
    peakUploadBytes: Math.max(before.peakUploadBytes, now.peakUploadBytes),
    returns: before.returns + now.returns
  };
}

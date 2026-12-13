// SPDX-License-Identifier: Apache-2.0
// This private image payload lives inside the compiled .egret-model only.
export const PORTABLE_IMAGE = 'application/vnd.egret.rgba8';
export const IMAGE_HEADER = 12;
export const IMAGE_MAGIC = 0x31414745; // EGA1

// Optional trailing GLB chunk. Existing readers ignore unknown chunks.
// This checksum detects stale or damaged bytes, it does not authenticate a package.
export const LEVEL_MAGIC = 0x31444c45; // ELD1
export function levelChecksum(bytes) {
  let hash = 2166136261;
  for (let i = 0; i < bytes.length - 4; i++) hash = Math.imul(hash ^ bytes[i], 16777619);
  return hash >>> 0;
}

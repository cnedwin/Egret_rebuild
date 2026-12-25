// SPDX-License-Identifier: Apache-2.0
// Fresh conversions discover the target below. Rebuilds keep the original bundle and its recorded SHA-256.
export const MIGRATE_VERSION = '1.5.0';
export const TARGET_ENGINE_VERSION = '7.5.0';

/** The most pixels of one picture that an engine takes: 4096 by 4096 since 7.5.0, and a quarter of that before. */
export function largestPicture(engineVersion = TARGET_ENGINE_VERSION) {
  const [major, minor] = engineVersion.split('.').map(Number);
  return major > 7 || (major === 7 && minor >= 5) ? 16777216 : 4194304;
}

// The fixed PNG bindings of openLegacyAndroid only. Other native players have separate contracts.
export const legacyAndroidLimits = Object.freeze({ maxEdge: 4096, maxPixels: 1048576, firstPage: 1, lastPage: 223 });

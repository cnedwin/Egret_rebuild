// SPDX-License-Identifier: Apache-2.0
// How much of pictures a native player keeps on its graphics card. The host tells it from the memory of the device, and
// the page table, the session of a game and the native renderer all go by the same two numbers.
const MiB = 1024 * 1024, OLD = 64 * MiB, LARGEST = 1024 * MiB;

const isBytes = value => Number.isSafeInteger(value) && value > 0;

/**
 * What a player says it keeps: `budget` is how much stays there between frames, and `limit` how much one frame may need.
 * `page` is the largest picture, and `upload` how much goes there in a frame ahead of the frame that shows it. A player
 * from before tells nothing: it holds 64 MiB in pages of 16 MiB, and gets all that has room at once.
 */
export function textureMemoryOf(bridge) {
  const budget = bridge.textureBudget?.(), limit = bridge.textureLimit?.();
  if (!isBytes(budget) || !isBytes(limit)) return Object.freeze({managed:false, budget:OLD, limit:OLD, page:16 * MiB, upload:Infinity});
  const most = Math.min(LARGEST, Math.max(OLD, limit));
  // The largest picture that the engine takes is 4096 pixels on each side.
  return Object.freeze({managed:true, budget:Math.min(most, Math.max(OLD, budget)), limit:most, page:64 * MiB, upload:16 * MiB});
}

/** How short of memory a system says it is: `critical` where it ends programs next, and `moderate` in any other case. */
export const pressureOf = level => level === 'critical' ? level : 'moderate';

// SPDX-License-Identifier: Apache-2.0

export function identity(value: string): string {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(value)) throw new Error("INVALID_ID");
  return value;
}

/** Reject clock rollback instead of reopening closed polls or reviving expired tickets. */
export function createClock(now?: () => number) {
  const timer = (globalThis as { performance?: { now(): number } }).performance;
  let last = 0;
  return () => {
    const ms = now ? now() : Math.floor(timer?.now() ?? NaN);
    if (!Number.isSafeInteger(ms) || ms < last || ms > Number.MAX_SAFE_INTEGER - 60_000) {
      throw new Error("INVALID_CLOCK");
    }
    last = ms;
    return ms;
  };
}

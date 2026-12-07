import type { Run } from './state.ts';

/** Advance the saved voyage cursor once. Combat and the card deck share the same stream. */
export function random(run: Run): number {
  run.rng = (Math.imul(run.rng, 1664525) + 1013904223) >>> 0;
  return run.rng / 4294967296;
}

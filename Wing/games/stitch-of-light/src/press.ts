import { content, type Press } from './data.ts';

// The plate hangs from its lower edge. The painter and the damage box share this
// clock, including the idle gap. Resuming a checkpoint requires only the level clock.
export function pressAt(press: Press, seconds: number) {
  const { warn, drop, hold, rise, rest, width, height, clearance } = content.hazards[press.kind];
  const period = warn + drop + hold + rise + rest;
  let clock = (Math.max(0, seconds) + press.offset) % period;
  let phase: 'warn' | 'drop' | 'hold' | 'rise' | 'rest', progress = 0, depth = 0;
  if (clock < warn) {
    phase = 'warn'; progress = clock / warn;
  } else if ((clock -= warn) < drop) {
    phase = 'drop'; progress = clock / drop; depth = progress * progress;
  } else if ((clock -= drop) < hold) {
    phase = 'hold'; progress = clock / hold; depth = 1;
  } else if ((clock -= hold) < rise) {
    phase = 'rise'; progress = clock / rise;
    depth = 1 - progress * progress * (3 - 2 * progress);
  } else {
    phase = 'rest';
  }
  return { phase, progress, width, height, bottom: press.y - clearance * (1 - depth) };
}

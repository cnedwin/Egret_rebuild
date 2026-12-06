import { isFinalStage } from './data.ts';
import type { GameState, Side } from './state.ts';

export type LastGateCue = 'ferry-lamps' | 'ferry-glow';

export function lastGateCue(run:Pick<GameState,'stageIndex'|'outcome'>, side:Side, hp:number|undefined,
  reducedMotion:boolean):LastGateCue|null {
  if(side!=='foe' || hp!==0 || run.outcome!=='won' || !isFinalStage(run.stageIndex)) return null;
  return reducedMotion ? 'ferry-glow' : 'ferry-lamps';
}

/** Choose the presentation only after a card has resolved its elemental link. */
export const glowSeconds = .32;

export function generationCue(from:number|null, reducedMotion:boolean) {
  if (from === null) return null;
  return reducedMotion
    ? {kind:'glow' as const, seconds:glowSeconds}
    : {kind:'rings' as const, seconds:1.04, from};
}

export function glowOpacity(age:number) {
  if (age <= 0 || age >= glowSeconds) return 0;
  return .14 * Math.sin(Math.PI * age / glowSeconds) ** 2;
}

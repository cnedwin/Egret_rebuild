import type { WingContext } from '@egret/wing/runtime';
import type { GameState } from './state.ts';

// The size of the stage, in the game's units. Wing sets it to the stage the creator picked.
export const W = 450;
export const H = 800;

// A demonstration can start from the teaching hand without replacing a player's journey.
export const journeySlot = (wing:{readonly autoplay:boolean}) => wing.autoplay ? 'autoplay' : 'auto';

export function savedJourney(wing:WingContext) {
  return wing.progress.load<GameState>(journeySlot(wing)) ?? wing.progress.load<GameState>('autoplay');
}

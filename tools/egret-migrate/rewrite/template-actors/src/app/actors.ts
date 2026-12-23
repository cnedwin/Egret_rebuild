/**
 * The skeletons of the characters, by the names of their slots. Each is read once and serves every character that wears
 * it: `new Actor(rigOf('actor-…'))`, added to the `Cast` of its screen, which moves them all in `update`.
 */
import type { PlayGame } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { loadRig, type Rig } from '../kit/actor.ts';

const rigs = new Map<string, Rig>();

export async function loadRigs(game: PlayGame, wing: WingContext, slots: Iterable<string>): Promise<void> {
  await Promise.all(
    [...slots]
      .filter(slot => !rigs.has(slot))
      .map(async slot => {
        const file = wing.asset(slot);
        if (!file) throw new Error(`The game has no skeleton called ${slot}.`);
        rigs.set(slot, await loadRig(game, file));
      })
  );
}
export function rigOf(slot: string): Rig {
  const rig = rigs.get(slot);
  if (rig === undefined) throw new Error(`The skeleton ${slot} is asked for before it was loaded.`);
  return rig;
}

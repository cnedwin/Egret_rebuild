/**
 * The maps of the game, by the names of their slots. Each is read once, with its pictures, and serves every place that shows
 * it: `tilemap(ui, frame, { in: game, map: mapOf('yard') })`.
 */
import type { SkinUi } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { loadMap, type LoadedMap } from '../kit/tilemap.ts';

const maps = new Map<string, LoadedMap>();

export async function loadMaps(ui: SkinUi, wing: WingContext, slots: Iterable<string>): Promise<void> {
  await Promise.all(
    [...slots]
      .filter(slot => !maps.has(slot))
      .map(async slot => {
        const file = wing.asset(slot);
        if (!file) throw new Error(`The game has no map called ${slot}.`);
        maps.set(slot, await loadMap(ui, file));
      })
  );
}
export function mapOf(slot: string): LoadedMap {
  const map = maps.get(slot);
  if (map === undefined) throw new Error(`The map ${slot} is asked for before it was loaded.`);
  return map;
}

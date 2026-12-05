// The other factions: they play by the same rules as the player.
import { order, settleBattle } from './rules.ts';
import { region, state } from './state.ts';

/** One AI turn: each region strong enough attacks its weakest neighbour of another faction. */
export function aiTurn(owner: string): void {
  for (const source of state.regions.filter(entry => entry.owner === owner)) {
    const targets = source.links
      .map(id => region(id))
      .filter(entry => entry !== undefined && entry.owner !== owner)
      .sort((a, b) => (a?.troops || 0) - (b?.troops || 0));
    const target = targets[0];
    if (target && source.troops > target.troops * 1.6) {
      if (order(source.id, target.id) === 'battle') settleBattle();
    }
    if (state.winner) return;
  }
}

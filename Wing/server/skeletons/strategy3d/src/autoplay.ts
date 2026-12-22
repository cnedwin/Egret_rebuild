// The game playing itself, when Wing checks it (`wing.autoplay`): the player's faction is played by the same AI as
// the others, battles are settled by the rules, and the turns run on until the game ends. A new system keeps it
// playing: its choices are made here too.
import type { Play3DGame } from '@egret/3d';
import type { WingContext } from '@egret/wing/runtime';
import { aiTurn } from './ai.ts';
import { endTurn, order, settleBattle } from './rules.ts';
import { region, state } from './state.ts';

let wait = 0;
/** The turn on which the player's side last fought a battle on its screen: one each turn, the rest settled at once. */
let foughtOn = 0;

export function autoplay(seconds: number, game: Play3DGame, wing: WingContext<Play3DGame>): void {
  if (!wing.autoplay) return;
  game.timeScale = 3;
  wait -= seconds;
  if (wait > 0) return;
  wait = 0.5;
  const scene = wing.scenes.current;
  if (scene === 'title') {
    foughtOn = 0;
    void wing.scenes.goto('map');
  } else if (scene === 'battle') {
    settleBattle();
    void wing.scenes.goto(state.winner ? 'end' : 'map');
  } else if (scene === 'map' && !state.winner) {
    // Once a turn, the player's strongest army that outnumbers a neighbour of another faction attacks it, and the
    // battle is fought on the battle screen, as a player's would be. Then the player's side plays as the AI does.
    if (foughtOn !== state.turn) {
      foughtOn = state.turn;
      const attack = state.regions
        .filter(entry => entry.owner === state.player && entry.troops >= 4)
        .flatMap(entry => entry.links.map(id => ({ from: entry, to: region(id) })))
        .filter(({ from, to }) => to !== undefined && to.owner !== state.player && from.troops > to.troops)
        .sort((a, b) => b.from.troops - a.from.troops)[0];
      if (attack?.to && order(attack.from.id, attack.to.id) === 'battle') {
        void wing.scenes.goto('battle');
        return;
      }
    }
    aiTurn(state.player);
    endTurn(aiTurn);
    if (state.winner) void wing.scenes.goto('end');
  }
}

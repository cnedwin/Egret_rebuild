// The game's content, as tables the creator can edit in Wing. These rows stand in until the game has its own.
import type { Play3DGame } from '@egret/3d';
import type { WingContext } from '@egret/wing/runtime';
import { state, type Wave } from './state.ts';

const WAVES: Wave[] = [
  { id: '1', name: '前哨', count: 3, speed: 2, hp: 2 },
  { id: '2', name: '大殿', count: 5, speed: 2.5, hp: 3 },
  { id: '3', name: '守护者', count: 1, speed: 1.6, hp: 14 }
];

/** Fills the state from the tables, as a new game starts. */
export function loadData(wing: WingContext<Play3DGame>): void {
  state.waves = wing.table<Wave>('waves', WAVES).map(row => ({ ...row }));
  state.wave = 0;
  state.maxHp = wing.tune('heroHp', 10);
  state.hp = state.maxHp;
  state.score = 0;
  state.defeated = 0;
  state.outcome = 'playing';
}

// The game's content, as tables the creator can edit in Wing. These rows stand in until the game has its own.
import type { Play3DGame } from '@egret/3d';
import type { WingContext } from '@egret/wing/runtime';
import { type Cover, type FoeKind, type Objective, state, type Wave } from './state.ts';

const OBJECTIVES: Objective[] = [
  { name: '堆场终端', x: -16, z: -8 },
  { name: '厂房终端', x: 14, z: -24 },
  { name: '办公楼终端', x: -4, z: -38 }
];

const COVER: Cover[] = [
  { x: -10, z: 0, size: 2 },
  { x: 8, z: -6, size: 2.5 },
  { x: -20, z: -16, size: 2 },
  { x: 4, z: -18, size: 3 },
  { x: 20, z: -30, size: 2 },
  { x: -12, z: -30, size: 2.5 },
  { x: 6, z: -44, size: 2 }
];

const FOE_KINDS: FoeKind[] = [
  { id: 'rifle', name: '步枪兵', hp: 30, speed: 2.4, damage: 4, range: 14, cooldown: 1.4, color: 0x8d6e63 },
  { id: 'assault', name: '突击兵', hp: 22, speed: 3.6, damage: 3, range: 9, cooldown: 0.8, color: 0xbf360c },
  { id: 'heavy', name: '重装兵', hp: 80, speed: 1.5, damage: 8, range: 16, cooldown: 2.2, color: 0x37474f }
];

const WAVES: Wave[] = [
  { at: 0, kind: 'rifle', count: 2 },
  { at: 12, kind: 'assault', count: 3 },
  { at: 26, kind: 'rifle', count: 3 },
  { at: 40, kind: 'heavy', count: 2 },
  { at: 55, kind: 'assault', count: 4 }
];

/** Fills the state from the tables, as a new mission starts; the record is kept across missions. */
export function loadData(wing: WingContext<Play3DGame>): void {
  state.objectives = wing.table<Objective>('objectives', OBJECTIVES).map(row => ({ ...row }));
  state.cover = wing.table<Cover>('cover', COVER).map(row => ({ ...row }));
  state.foeKinds = wing.table<FoeKind>('foes', FOE_KINDS).map(row => ({ ...row }));
  state.waves = wing.table<Wave>('waves', WAVES).map(row => ({ ...row }));
  state.holdSeconds = wing.tune('holdSeconds', 3);
  state.maxHp = wing.tune('playerHp', 100);
  state.clip = wing.tune('clip', 30);
  state.outcome = 'playing';
}

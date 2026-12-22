// The game's content, as tables the creator can edit in Wing. These rows stand in until the game has its own.
import type { WingContext } from '@egret/wing/runtime';
import { state, type Wave, type Weapon } from './state.ts';

const WEAPONS: Weapon[] = [
  { id: 'spear', name: '火尖枪', kind: 'bolt', damage: 8, cooldown: 0.5, range: 260, price: 6, color: 0xe63946 },
  { id: 'ring', name: '乾坤圈', kind: 'orbit', damage: 6, cooldown: 0.5, range: 70, price: 8, color: 0xffd166 },
  { id: 'ribbon', name: '混天绫', kind: 'nova', damage: 5, cooldown: 1.4, range: 120, price: 8, color: 0xef476f },
  { id: 'brick', name: '金砖', kind: 'bolt', damage: 18, cooldown: 1.5, range: 320, price: 10, color: 0xf4a261 }
];

const WAVES: Wave[] = [
  { name: '虾兵', count: 24, hp: 10, speed: 70, boss: false },
  { name: '蟹将', count: 40, hp: 14, speed: 75, boss: false },
  { name: '夜叉', count: 40, hp: 18, speed: 70, boss: true },
  { name: '龙宫大军', count: 70, hp: 22, speed: 75, boss: true }
];

/**
 * Fills the state from the tables, as a new run starts; the record is kept across runs. A rule test hands it the rows
 * and numbers written here: `loadData({ table: (_id, rows) => rows, tune: (_key, value) => value })`.
 */
export function loadData(wing: WingContext): void {
  state.weapons = wing.table<Weapon>('weapons', WEAPONS).map(row => ({ ...row }));
  state.waves = wing.table<Wave>('waves', WAVES).map(row => ({ ...row }));
  state.starter = state.weapons[0]?.id ?? '';
  state.waveLength = wing.tune('waveSeconds', 15);
  state.maxHp = wing.tune('heroHp', 100);
  state.speed = wing.tune('speed', 180);
  state.maxFoes = wing.tune('maxFoes', 120);
  state.rerollPrice = wing.tune('rerollPrice', 2);
  state.outcome = 'playing';
  state.log = [];
}

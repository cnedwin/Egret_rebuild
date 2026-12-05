// The game's content, as tables the creator can edit in Wing. These rows stand in until the game has its own.
import type { WingContext } from '@egret/wing/runtime';
import { state, type Foe, type Place, type Quest } from './state.ts';

const PLACES: Place[] = [
  { id: 'village', name: '村庄', x: 180, y: 380, links: ['forest'], foe: '' },
  { id: 'forest', name: '森林', x: 380, y: 260, links: ['village', 'cave', 'ruins'], foe: 'wolf' },
  { id: 'cave', name: '山洞', x: 600, y: 380, links: ['forest'], foe: 'bat' },
  { id: 'ruins', name: '遗迹', x: 720, y: 160, links: ['forest'], foe: 'guardian' }
];

const FOES: Foe[] = [
  { id: 'wolf', name: '灰狼', hp: 18, attack: 4, xp: 10, gold: 6, color: 0x8d99ae },
  { id: 'bat', name: '洞蝠', hp: 24, attack: 6, xp: 16, gold: 10, color: 0x6d597a },
  { id: 'guardian', name: '遗迹守卫', hp: 60, attack: 9, xp: 50, gold: 40, color: 0xbc4749 }
];

const QUESTS: Quest[] = [
  { id: 'q1', name: '赶走森林里的灰狼', foe: 'wolf' },
  { id: 'q2', name: '清理山洞', foe: 'bat' },
  { id: 'q3', name: '击败遗迹守卫', foe: 'guardian' }
];

/** Fills the state from the tables, as a new game starts. */
export function loadData(wing: WingContext): void {
  state.places = wing.table<Place>('places', PLACES).map(row => ({ ...row, links: [...row.links] }));
  state.foes = wing.table<Foe>('foes', FOES).map(row => ({ ...row }));
  state.quests = wing.table<Quest>('quests', QUESTS).map(row => ({ ...row }));
  const hp = wing.tune('heroHp', 40);
  state.hero = { name: '旅人', hp, maxHp: hp, attack: wing.tune('heroAttack', 6), level: 1, xp: 0, gold: 0 };
  state.place = state.places[0]?.id || '';
  state.done = [];
  state.fight = null;
  state.outcome = 'playing';
  state.log = [];
}

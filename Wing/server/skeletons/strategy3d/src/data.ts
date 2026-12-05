// The game's content, as tables the creator can edit in Wing. These rows stand in until the game has its own.
import type { Play3DGame } from '@egret/3d';
import type { WingContext } from '@egret/wing/runtime';
import { state, type Faction, type Leader, type Region } from './state.ts';

const FACTIONS: Faction[] = [
  { id: 'red', name: '赤军', color: 0xd9534f, ai: false },
  { id: 'blue', name: '青军', color: 0x4a90d9, ai: true },
  { id: 'gold', name: '黄军', color: 0xe0b33a, ai: true }
];

const REGIONS: Region[] = [
  { id: 'a', name: '北城', x: 300, y: 130, owner: 'blue', food: 40, troops: 30, links: ['b', 'c'] },
  { id: 'b', name: '东关', x: 560, y: 150, owner: 'blue', food: 30, troops: 25, links: ['a', 'd', 'e'] },
  { id: 'c', name: '西川', x: 220, y: 300, owner: 'red', food: 50, troops: 35, links: ['a', 'd'] },
  { id: 'd', name: '中原', x: 450, y: 290, owner: 'red', food: 40, troops: 30, links: ['b', 'c', 'e', 'f'] },
  { id: 'e', name: '江东', x: 700, y: 330, owner: 'gold', food: 45, troops: 30, links: ['b', 'd', 'f'] },
  { id: 'f', name: '南郡', x: 520, y: 440, owner: 'gold', food: 35, troops: 25, links: ['d', 'e'] }
];

const LEADERS: Leader[] = [
  { id: 'l1', name: '赤将', faction: 'red', region: 'c', might: 7 },
  { id: 'l2', name: '青将', faction: 'blue', region: 'a', might: 6 },
  { id: 'l3', name: '黄将', faction: 'gold', region: 'e', might: 6 }
];

/** Fills the state from the tables, as a new game starts. */
export function loadData(wing: WingContext<Play3DGame>): void {
  const copy = <Row>(rows: Row[]): Row[] => rows.map(row => ({ ...row }));
  state.factions = copy(wing.table<Faction>('factions', FACTIONS));
  state.regions = copy(wing.table<Region>('regions', REGIONS)).map(entry => ({ ...entry, links: [...entry.links] }));
  state.leaders = copy(wing.table<Leader>('leaders', LEADERS));
  state.player = state.factions.find(entry => !entry.ai)?.id || state.factions[0]?.id || '';
  state.turn = 1;
  state.maxTurns = wing.tune('maxTurns', 30);
  state.selected = null;
  state.battle = null;
  state.winner = null;
  state.log = [];
}

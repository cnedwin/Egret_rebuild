// The game's content, as tables the creator can edit in Wing. These levels stand in until the game has its own.
import type { WingContext } from '@egret/wing/runtime';
import { state, type Level } from './state.ts';

const LEVELS: Level[] = [
  {
    id: '1',
    name: '第一关',
    map: [
      '##############',
      '#P...o....o..#',
      '#.####.####..#',
      '#..o....x....#',
      '#.##..e...##.#',
      '#....o...o..G#',
      '##############'
    ]
  },
  {
    id: '2',
    name: '第二关',
    map: [
      '##############',
      '#P..x...o....#',
      '#.##.###.###.#',
      '#.o..e...o...#',
      '#.####.##.##.#',
      '#..o..x..e..G#',
      '##############'
    ]
  }
];

/** Fills the state from the tables, as a new game starts. */
export function loadData(wing: WingContext): void {
  state.levels = wing.table<Level>('levels', LEVELS).map(row => ({ ...row, map: [...row.map] }));
  state.level = 0;
  state.lives = wing.tune('lives', 3);
  state.score = 0;
  state.picked = 0;
  state.outcome = 'playing';
}

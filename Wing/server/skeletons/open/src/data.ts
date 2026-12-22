// The game's content, as tables the creator can edit in Wing. These rows stand in until the game has its own: a table
// of the same id in tables.json is read in place of all of them.
import type { WingContext } from '@egret/wing/runtime';
import { state, type GameState } from './state.ts';

/** Every word the player reads, in both languages: `wing.text('start')` shows one, and `{n}` in it is filled in. */
const WORDS = [
  { id: 'title', zh: '新游戏', en: 'New game' },
  { id: 'howTo', zh: '时间用完前，点圆圈把进度加满', en: 'Tap the dot to fill the bar in time' },
  { id: 'start', zh: '开始', en: 'Start' },
  { id: 'act', zh: '点圆圈', en: 'Tap the dot' },
  { id: 'hint', zh: '点圆圈，或按空格键', en: 'Tap the dot, or press Space' },
  { id: 'timeLeft', zh: '还剩 {n} 秒', en: '{n} s left' },
  { id: 'won', zh: '成功了', en: 'You made it' },
  { id: 'lost', zh: '时间到了', en: 'Out of time' },
  { id: 'record', zh: '玩过 {runs} 次，成功 {wins} 次', en: '{wins} of {runs} runs won' },
  { id: 'again', zh: '再来一次', en: 'Play again' },
  { id: 'toTitle', zh: '回到标题', en: 'Back to the title' }
];

/**
 * Fills the state from the tables, as a new run starts; the record is kept. What the game is made of goes in the same
 * way: its rows above, `state.items = wing.table<Item>('items', ITEMS).map(row => ({ ...row }))` here, and the numbers
 * the creator may turn from `wing.tune`.
 */
export function loadData(wing: WingContext): void {
  wing.table('strings', WORDS);
  state.amount = 0;
  state.goal = wing.tune('goal', 20);
  state.timeLeft = wing.tune('seconds', 30);
  state.outcome = 'playing';
  state.record = wing.progress.load<GameState>('auto')?.record ?? state.record;
}

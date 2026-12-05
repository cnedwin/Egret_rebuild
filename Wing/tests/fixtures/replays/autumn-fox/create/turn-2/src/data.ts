import type { WingContext } from '@egret/wing/runtime';
import { state, type Level } from './state.ts';
export const LEVELS: Level[] = [
  {
    id: 'leaf-path', name: '落叶小径', available: true, width: 2880,
    start: { x: 110, y: 426 }, goal: { x: 2730, y: 448 },
    platforms: [
      { x: 0, y: 448, w: 2880, h: 150 },
      { x: 390, y: 366, w: 170, h: 30 },
      { x: 980, y: 376, w: 190, h: 30 },
      { x: 1570, y: 350, w: 180, h: 30 },
      { x: 2210, y: 370, w: 180, h: 30 }
    ],
    spikes: [
      { x: 700, y: 424, w: 66, h: 24 },
      { x: 1320, y: 424, w: 72, h: 24 },
      { x: 1960, y: 424, w: 72, h: 24 }
    ],
    fruits: [
      { id: 'a', x: 230, y: 414 }, { id: 'b', x: 320, y: 405 },
      { id: 'c', x: 435, y: 333 }, { id: 'd', x: 515, y: 333 },
      { id: 'e', x: 734, y: 315 }, { id: 'f', x: 880, y: 413 },
      { id: 'g', x: 1020, y: 342 }, { id: 'h', x: 1120, y: 342 },
      { id: 'i', x: 1356, y: 315 }, { id: 'j', x: 1490, y: 410 },
      { id: 'k', x: 1620, y: 317 }, { id: 'l', x: 1710, y: 317 },
      { id: 'm', x: 1850, y: 413 }, { id: 'n', x: 1996, y: 310 },
      { id: 'o', x: 2260, y: 336 }, { id: 'p', x: 2350, y: 336 },
      { id: 'q', x: 2500, y: 412 }, { id: 'r', x: 2600, y: 412 }
    ], boars: []
  },
  { id: 'woodland-rise', name: '林间坡地', available: false, width: 0,
    start: { x: 0, y: 0 }, goal: { x: 0, y: 0 }, platforms: [], spikes: [], fruits: [], boars: [] },
  { id: 'dusk-home', name: '暮色归途', available: false, width: 0,
    start: { x: 0, y: 0 }, goal: { x: 0, y: 0 }, platforms: [], spikes: [], fruits: [], boars: [] }
];
export function loadData(wing: WingContext): void {
  state.levels = wing.table<Level>('levels', LEVELS);
  state.level = 0; state.lives = wing.tune('lives', 3);
  state.score = 0; state.picked = 0; state.outcome = 'playing';
  state.collected = []; state.clearedLevels = 0; state.jumps = 0; state.hits = 0;
  state.audioCues = 0; state.autoplayActions = 0; state.boarTurns = 0; state.elapsed = 0;
}

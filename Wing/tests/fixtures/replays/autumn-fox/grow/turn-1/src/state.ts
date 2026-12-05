export interface Rect { x: number; y: number; w: number; h: number }
export interface Fruit { id: string; x: number; y: number }
export interface Level {
  id: string; name: string; available: boolean; width: number;
  start: { x: number; y: number }; goal: { x: number; y: number };
  platforms: Rect[]; spikes: Rect[]; fruits: Fruit[];
  boars: { x: number; y: number; left: number; right: number }[];
}
export interface Player {
  x: number; y: number; vx: number; vy: number; facing: number;
  grounded: boolean; coyote: number; buffer: number; safe: number;
}
export interface Boar { x: number; y: number; vx: number; vy: number; facing: number; grounded: boolean; left: number; right: number; turns: number }
export const state = {
  levels: [] as Level[], level: 0, lives: 3, score: 0, picked: 0,
  outcome: 'playing' as 'playing' | 'won' | 'lost',
  player: { x: 110, y: 426, vx: 0, vy: 0, facing: 1, grounded: true, coyote: 0, buffer: 0, safe: 0 } as Player,
  collected: [] as string[], clearedLevels: 0, jumps: 0, hits: 0,
  boars: [] as Boar[], boarTurns: 0, audioCues: 0, autoplayActions: 0, elapsed: 0
};
export function currentLevel(): Level { return state.levels[state.level]; }
export function report(): Record<string, unknown> {
  return { level: state.level + 1, levels: state.levels.filter(l => l.available).length,
    lives: state.lives, score: state.score, picked: state.picked, outcome: state.outcome,
    jumps: state.jumps, hits: state.hits, clearedLevels: state.clearedLevels,
    boarTurns: state.boarTurns, audioCues: state.audioCues, autoplayActions: state.autoplayActions,
    playerX: Math.round(state.player.x), playerY: Math.round(state.player.y),
    grounded: state.player.grounded, elapsed: state.elapsed,
    enemies: state.boars.map(b => ({ x: b.x, y: b.y, facing: b.facing, turns: b.turns })),
    boars: state.boars.map(b => ({ x: b.x, y: b.y, facing: b.facing, turns: b.turns })) };
}

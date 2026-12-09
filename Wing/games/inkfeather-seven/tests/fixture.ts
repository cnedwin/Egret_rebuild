import { readFileSync } from 'node:fs';
import { compileContent } from '../src/content.ts';
import { newRun, type Enemy } from '../src/state.ts';
export const tables = JSON.parse(readFileSync(new URL('../tables.json', import.meta.url), 'utf8').replace(/^\uFEFF/, ''));
export const content = compileContent(id => tables[id].rows);
export const start = (seed = 1) => newRun(content, seed, 'lake-' + seed);
export const still = { x: 0, z: 0 };
export function ant(id: number, x: number, z: number): Enemy {
  return { id, kind: 'ant', x, z, hp: content.ant.hp, maxHp: content.ant.hp, facing: 0, windup: 0,
    targetX: x, targetZ: z, readyAt: 0, recoverUntil: 0 };
}

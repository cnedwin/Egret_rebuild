import { readFileSync } from 'node:fs';
import { loadData } from '../src/data.ts';
import { startRun } from '../src/rules.ts';
import { restore, snapshot } from '../src/state.ts';

export const idle = { x: 0, y: 0 };
export const tick = 1 / 30;
const newPlayer = snapshot();

export function launch(seed = 1) {
  restore(newPlayer);
  return nextVoyage(seed);
}

export function readCatalog() {
  const book = JSON.parse(readFileSync(new URL('../tables.json', import.meta.url), 'utf8'));
  const sliders=JSON.parse(readFileSync(new URL('../tuning.json',import.meta.url),'utf8')).parameters;
  return {tables:book,tuning:Object.fromEntries(sliders.map(({key,value})=>[key,value]))};
}

export function nextVoyage(seed = 1) {
  loadData({table:(_key,rows)=>rows,tune:(_key,value)=>value},readCatalog());
  return startRun(seed);
}

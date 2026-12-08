import {lootKind} from '../src/data.ts';
import type {GameState} from '../src/state.ts';
import { createState } from '../src/state.ts';
import { startRun, step } from '../src/rules.ts';
export function game(seed = 1) {
  const s = createState();
  startRun(s, seed);
  return s;
}
export function advance(s: ReturnType<typeof game>, seconds: number) {
  for (let i = 0; i < Math.round(seconds * 30); i++)
    step(s, {});
}
export function searchFirst(s: ReturnType<typeof game>) {
  const c = s.crates[0];
  Object.assign(s.player, { x: c.x, z: c.z });
  step(s, { interact: true });
  advance(s, 1.1);
  step(s, { interact: true });
  return c;
}

/** 为整备测试放入带实物编号的库存。 */
export function stock(s:GameState,quantities:Record<string,number>){
  for(const [kind,n] of Object.entries(quantities)){
    const {w,h,grams}=lootKind(kind);
    for(let i=0;i<n;i++)s.stockItems.push({id:'stock-'+s.stockItems.length,kind,w,h,grams,col:0,row:0,origin:'locker'});
    s.warehouse[kind]=(s.warehouse[kind]??0)+n;
  }
}

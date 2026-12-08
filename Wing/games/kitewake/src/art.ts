import type { Play3DGame } from '@egret/3d';
import type { WingContext } from '@egret/wing/runtime';

/** A creator-supplied replacement takes precedence over the illustration packaged with the game. */
export function picture(w:WingContext<Play3DGame>,id:string){
  return w.asset(id) || new URL('../assets/'+id+'.png',import.meta.url).href;
}

import type { Play3DGame } from '@egret/3d';
import type { WingContext } from '@egret/wing/runtime';

/** The pictures packaged as JPEGs: opaque paintings and maps. Every other picture is a PNG. */
const JPEG = new Set(['back-grid','back-atlas','back-ledger','back-podium',
  'map-silk','map-fir','map-lamp','map-tile','map-shuttle','map-cloud']);

/** A creator-supplied replacement takes precedence over the illustration packaged with the game. */
export function picture(w:WingContext<Play3DGame>,id:string){
  return w.asset(id) || new URL('../assets/'+id+(JPEG.has(id)?'.jpg':'.png'),import.meta.url).href;
}

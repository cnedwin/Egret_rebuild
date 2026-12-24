import type { PlayGame } from '@egret/2d';
import { H, W } from '../stage.ts';

/** The water that the window shows, in the sea's own units. The rules know a stage of 960 by 540. A long phone shows
 * more of the sea on either side of it and a tablet more above and below: what is left out because nobody sees it, and
 * what is held at an edge, asks here where that edge is. */
export interface Sight { left:number; right:number; top:number; bottom:number }
const sight:Sight={left:0,right:W,top:0,bottom:H};
export function sightOf({view,screen}:Pick<PlayGame,'view'|'screen'>):Sight {
  sight.left=view.x+screen.x;sight.right=sight.left+screen.width;
  sight.top=view.y+screen.y;sight.bottom=sight.top+screen.height;
  return sight;
}
export function inSight(sea:Sight,x:number,y:number,margin:number):boolean {
  return x>=sea.left-margin && x<sea.right+margin && y>=sea.top-margin && y<sea.bottom+margin;
}

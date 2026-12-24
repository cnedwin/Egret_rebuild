import type { Graphics } from '@egret/2d';

/** Edges fade over half a unit, about one pixel of a phone. At 0 a slanted or a round edge is a stair of pixels. */
const edge=.5;

/**
 * Gives a drawing smooth edges: `game.sprite(fine(g=>g.drawCircle(0,0,9)))`. A node that is drawn later takes `fine()`:
 * `clear()` keeps the setting.
 */
export const fine=(draw?:(g:Graphics)=>void)=>(g:Graphics)=>{
  g.smoothing=edge;
  draw?.(g);
};

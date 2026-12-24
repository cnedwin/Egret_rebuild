import type { Graphics } from '@egret/2d';

/** Edges fade over half a unit, about one pixel of a phone. At 0 a slanted or a round edge is a stair of pixels. */
const edge=.5;

/**
 * Gives a drawing smooth edges: `game.sprite(fine(g=>g.drawCircle(0,0,9)))`. A node that is drawn later takes `fine()`:
 * `clear()` keeps the setting. It is for marks and frames on a page at rest. A smooth edge takes four times the triangles,
 * and a frame in which anything moves sends all of them again, so a duel goes without.
 */
export const fine=(draw?:(g:Graphics)=>void)=>(g:Graphics)=>{
  g.smoothing=edge;
  draw?.(g);
};

/**
 * A round box with a border, drawn as a box in a box: `fill` begins the inner one, which has to hide what is under it.
 * An outline around a round box takes four times the triangles of a filled one, and a hand of cards has a dozen.
 */
export function framed(p:Graphics, x:number, y:number, width:number, height:number, corner:number, line:number,
    border:number, fill:(p:Graphics)=>Graphics) {
  const half=line/2;
  p.beginFill(border).drawRoundRect(x-half,y-half,width+line,height+line,corner+line).endFill();
  fill(p).drawRoundRect(x+half,y+half,width-line,height-line,Math.max(0,corner-line)).endFill();
}

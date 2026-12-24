import { createSharedMaterial2D, type Graphics } from '@egret/2d';

/** Edges fade over half a unit, about one pixel of a phone. At 0 a slanted or a round edge is a stair of pixels. */
const edge=.5;

/**
 * Gives a drawing smooth edges: `game.sprite(fine(g=>g.drawCircle(0,0,9)))`. It is for buttons, rims, paper
 * and the crane, which stay on screen. A smooth edge takes four times the triangles, so petals, sparks and brush
 * strokes that fly by go without.
 */
export const fine=(draw?:(g:Graphics)=>void)=>(g:Graphics)=>{
  g.smoothing=edge;
  draw?.(g);
};

/** The same drawing as it is, for one that may be either. */
export const plain=(draw:(g:Graphics)=>void)=>draw;

/**
 * Soft edges for a picture or a bitmap number shown larger, smaller or tilted: `bitmap.sharedMaterial=soft`. A Bitmap
 * made by hand takes the nearest point of its picture without it, which leaves steps. `game.image` is soft by itself.
 */
export const soft=createSharedMaterial2D({filter:'linear-srgb'});

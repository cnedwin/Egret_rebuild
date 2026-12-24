import type { Graphics, PlayGame, Sprite } from '@egret/2d';
import { room } from './room.ts';

const pens=new WeakMap<PlayGame,PlayGame>(),plains=new WeakMap<PlayGame,PlayGame>();

/** How wide the soft edge of a drawn shape is. No screen shows less than half a unit, and a finer edge costs corners in every frame. */
export const edge=()=>Math.max(.5,room.pixel*.7);

/** The same game with a finer pen: what is drawn through it has smooth edges, not a stair of pixels. */
export function finePen(game:PlayGame):PlayGame {
  let fine=pens.get(game);
  if(!fine) {
    const sprite=(draw?:(g:Graphics)=>void,layer?:Sprite)=>
      game.sprite(g=>{g.smoothing=edge();draw?.(g);},layer);
    fine=Object.create(game,{
      sprite:{value:sprite},
      circle:{value:(x:number,y:number,radius:number,color:number,layer?:Sprite)=>{
        const dot=sprite(g=>g.beginFill(color).drawCircle(0,0,radius).endFill(),layer);
        dot.x=x;dot.y=y;
        return dot;
      }},
    }) as PlayGame;
    pens.set(game,fine);
    pens.set(fine,fine);
    plains.set(fine,game);
  }
  return fine;
}

/**
 * The pen without soft edges, for small things that move, what is gone in half a second and what is out of focus. A soft
 * edge costs three times the corners. The engine works out every corner of a shape again in each frame in which it moves.
 */
export const plainPen=(game:PlayGame):PlayGame=>plains.get(game)??game;
/** The soft edge of what is drawn with this pen: none for a plain one. */
export const edgeOf=(game:PlayGame)=>plains.has(game)?edge():0;

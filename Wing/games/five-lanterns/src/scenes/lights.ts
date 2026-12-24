import type { Graphics, PlayGame, PlayText, Sprite } from '@egret/2d';
import { fine } from './pen.ts';

const ivory=0xfff6d8;

/**
 * How wide an outline around letters of this size is. In quarters of a unit, because a canvas keeps those exactly and
 * the engine refuses words whose outline came back rounded.
 */
export const rim=(size:number, share=.155)=>Math.max(2.5,Math.round(size*share*4)/4);

/** One round light: a hot centre, the colour, and nothing at the rim. Any size, no steps between its rings. */
export function glowDisc(p:Graphics, x:number, y:number, radius:number, color:number, strength=1) {
  p.beginRadialGradientFill(x,y,radius,[
    {offset:0,color:ivory,alpha:.9*strength},
    {offset:.2,color,alpha:.72*strength},
    {offset:.55,color,alpha:.24*strength},
    {offset:1,color,alpha:0}
  ]).drawCircle(x,y,radius).endFill();
}

/** The same light as a node that adds to what is under it. */
export function lightOf(game:PlayGame, layer:Sprite, color:number, radius:number) {
  const node=game.sprite(fine(p=>glowDisc(p,0,0,radius,color)),layer);
  node.blendMode='add';
  node.touchEnabled=false;
  return node;
}

export interface Saying { color:number; size:number; rise?:number; seconds?:number; light?:number }
/** Amounts that jump out of the duel. Their outline carries them over a bright portrait, in a browser and in a package. */
export function sayAmount(game:PlayGame, layer:Sprite, words:string, x:number, y:number, {color,size,rise=22,seconds=.78,light}:Saying) {
  const calm=game.reducedMotion;
  const root=game.sprite(undefined,layer);
  root.x=x; root.y=y;
  root.touchEnabled=root.touchChildren=false;
  if(light!==undefined && !calm) {
    const burst=lightOf(game,root,light,size*1.9);
    burst.scaleX=burst.scaleY=.4;
    game.tween(burst).to({scaleX:1.15,scaleY:1.15},.12,'quadOut').to({alpha:0},.3,'quadOut');
  }
  const label:PlayText=game.text(words,{x:0,y:0,layer:root,size,color,bold:true,align:'center',baseline:'middle',
    stroke:rim(size),strokeColor:0x2a0d08});
  if(calm) game.tween(root).wait(seconds*.7).to({alpha:0},seconds*.3,'linear');
  else {
    label.scaleX=label.scaleY=.45;
    game.tween(label).to({scaleX:1.22,scaleY:1.22},.09,'quadOut').to({scaleX:1,scaleY:1},.12,'quadOut');
    game.tween(root).wait(.12).to({y:y-rise},seconds-.12,'quadOut');
    game.after(seconds*.66,()=>{if(!root.isDisposed) game.tween(root).to({alpha:0},seconds*.34,'linear');});
  }
  game.after(seconds+.05,()=>{if(!root.isDisposed) game.remove(root);});
}

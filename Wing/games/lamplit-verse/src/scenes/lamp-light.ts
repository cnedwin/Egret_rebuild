import type { Graphics, PlayGame, PlayText, Sprite } from '@egret/2d';

/**
 * How wide an outline around letters of this size is. In quarters of a unit, because a canvas keeps those exactly and
 * the engine refuses words whose outline came back rounded.
 */
export const rim=(size:number, share=.13)=>Math.max(2,Math.round(size*share*4)/4);

/**
 * The light of a paper lamp: one colour that fades to nothing at the rim, at any size and without rings. It stays in
 * one colour because a gradient from one colour to another is cut into many more triangles.
 */
export function lampGlow(p:Graphics, x:number, y:number, radius:number, color:number, strength=1) {
  p.beginRadialGradientFill(x,y,radius,[
    {offset:0,color,alpha:.9*strength},{offset:.45,color,alpha:.42*strength},{offset:1,color,alpha:0}
  ]).drawCircle(x,y,radius).endFill();
}

/** The same light as a node that adds to what lies under it: `lampLight(game,layer,0xffb14a,70)`. */
export function lampLight(game:PlayGame, layer:Sprite, color:number, radius:number, strength=1) {
  const node=game.sprite(p=>lampGlow(p,0,0,radius,color,strength),layer);
  node.blendMode='add';
  node.touchEnabled=false;
  return node;
}

export interface Saying { color:number; size:number; rise?:number; seconds?:number }
/** Points that rise from a slip or a seal. The outline carries them over paper, wood and lettering alike. */
export function sayPoints(game:PlayGame, layer:Sprite, words:string, x:number, y:number, {color,size,rise=30,seconds=.72}:Saying) {
  const calm=game.reducedMotion;
  const root=game.sprite(undefined,layer);
  root.x=x; root.y=y;
  root.touchEnabled=root.touchChildren=false;
  const label:PlayText=game.text(words,{x:0,y:0,layer:root,size,color,bold:true,align:'center',baseline:'middle',
    stroke:rim(size,.17),strokeColor:0x1c0f0a});
  // Points said over the first or the last seal stay on the page, at the largest size they jump to.
  const half=label.width*.6+4;
  root.x=Math.max(half,Math.min(450-half,x));
  if(!calm) {
    label.scaleX=label.scaleY=.5;
    game.tween(label).to({scaleX:1.18,scaleY:1.18},.09,'quadOut').to({scaleX:1,scaleY:1},.1,'quadOut');
    game.tween(root).wait(.1).to({y:y-rise},seconds-.1,'quadOut');
  }
  game.after(seconds*.6,()=>{if(!root.isDisposed) game.tween(root).to({alpha:0},seconds*.4,'linear');});
  game.after(seconds+.05,()=>{if(!root.isDisposed) game.remove(root);});
}

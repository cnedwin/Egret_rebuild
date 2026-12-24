import type { Graphics, PlayGame, Sprite } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { H, W } from '../stage.ts';
import { art, night } from './paper.ts';

/** Runs `lay` now and whenever the window changes shape, for as long as the screen stands. */
export function onStage(g:PlayGame,w:WingContext,lay:()=>void):void {
  lay();
  w.scenes.scope.use({dispose:g.browser.onScreenChange(lay)});
}
/** What lies behind a page or over the sea, drawn out to the edges of the window. */
export function backdrop(g:PlayGame,w:WingContext,paint:(p:Graphics,s:PlayGame['screen'])=>void,layer:Sprite=g.ui):Sprite {
  const node=g.sprite(undefined,layer);
  node.touchEnabled=false;
  onStage(g,w,()=>{if(!node.isDisposed)paint(node.graphics.clear(),g.screen);});
  return node;
}
/** A layer that lies on a picture of the stage's size. The two grow about the middle until they cover the window, so
 * what is drawn in the layer stays on the lamp or the hull it was drawn for. */
export function pictureLayer(g:PlayGame,w:WingContext,parent:Sprite=g.world):Sprite {
  const layer=g.sprite(undefined,parent);
  onStage(g,w,()=>{
    if(layer.isDisposed)return;
    const {x,y,width,height}=g.screen,grow=Math.max(width/W,height/H);
    layer.scaleX=layer.scaleY=grow;
    layer.x=x+width/2-W/2*grow;
    layer.y=y+height/2-H/2*grow;
  });
  return layer;
}
/** A picture that covers the window, whatever its shape. */
export function coverArt(g:PlayGame,w:WingContext,id:string) {
  return art(g,w,id,W/2,H/2,W,H,pictureLayer(g,w));
}
/** A layer that keeps what is in it at the edges of `g.safe`, clear of a notch. `h` is -1 for the left edge and 1 for the
 * right one, `v` -1 for the top and 1 for the bottom; 0 leaves that direction where the design has it. */
export function edgeLayer(g:PlayGame,w:WingContext,h:-1|0|1,v:-1|0|1,parent:Sprite=g.ui):Sprite {
  const layer=g.sprite(undefined,parent);
  onStage(g,w,()=>{
    if(layer.isDisposed)return;
    const s=g.safe;
    layer.x=h<0?s.x:h>0?s.x+s.width-W:0;
    // The bar of a phone without a home button lies in the middle: half its height is enough at the bottom.
    layer.y=v<0?s.y:v>0?Math.max(-16,s.y+s.height-H):0;
  });
  return layer;
}
/** A layer for what stands between the head and the foot of a page. It rises with the foot, so that the two never meet. */
export function bodyLayer(g:PlayGame,w:WingContext,h:-1|0|1=0):Sprite {
  const layer=edgeLayer(g,w,h,0);
  onStage(g,w,()=>{if(!layer.isDisposed)layer.y=Math.max(-12,Math.min(0,g.safe.y+g.safe.height-H));});
  return layer;
}
/** A graded wash of night leaves the lit harbor visible on the right, and stands firmer under the buttons. */
export function scrim(g:PlayGame,w:WingContext):Sprite {
  return backdrop(g,w,(p,{x,y,width,height})=>{
    p.beginLinearGradientFill(x,0,x+width*.9,0,[{offset:0,color:night,alpha:.93},{offset:.5,color:night,alpha:.48},
      {offset:1,color:night,alpha:0}]).drawRect(x,y,width,height).endFill();
    footShade(p,g.screen,400);
  },g.world);
}
/** The head and the foot of a page sink into the night, so that its title and its buttons stand on quiet ground. */
export function pageShade(g:PlayGame,w:WingContext):Sprite {
  return backdrop(g,w,(p,s)=>{
    const head=106-s.y;
    p.beginLinearGradientFill(0,s.y,0,106,[{offset:0,color:night,alpha:.96},{offset:1-38/head,color:night,alpha:.9},
      {offset:1,color:night,alpha:0}]).drawRect(s.x,s.y,s.width,head).endFill();
    footShade(p,s,424);
  });
}
function footShade(p:Graphics,{x,y,width,height}:PlayGame['screen'],from:number) {
  const foot=y+height,rise=36/(foot-from);
  p.beginLinearGradientFill(0,from,0,foot,[{offset:0,color:night,alpha:0},{offset:rise,color:night,alpha:.8},
    {offset:1,color:night,alpha:.95}]).drawRect(x,from,width,foot-from).endFill();
}

import type { DisplayObject, PlayGame, Sprite } from '@egret/2d';
import { broad } from './pen.ts';
import { canBlur, deckLayer, fit, room } from './room.ts';

/**
 * A sheet that asks something over the workbench. It rises into its place while all that is behind goes out of focus,
 * and the board comes back into focus as it leaves. Calm players see it fade, over a softer blur.
 * `build` puts on it what it says, when it is first needed: most plates are cleared without it.
 */
export function createSheet(game:PlayGame,x:number,y:number,behind:readonly DisplayObject[],build:(body:Sprite)=>void) {
  let parts:{root:Sprite;veil:Sprite;card:Sprite}|undefined;
  let share=0,open=false,radius=0,device='',lift=0;
  function made() {
    const root=deckLayer(game);
    const veil=game.sprite(undefined,root);
    veil.touchEnabled=true;
    fit(game,veil,()=>{
      const {x:left,width,height}=room.screen,top=room.screen.y-room.drop;
      broad(veil.graphics.clear()).beginLinearGradientFill(0,top,0,top+height,[
        {offset:0,color:0x061036,alpha:.5},{offset:.45,color:0x061036,alpha:.62},{offset:1,color:0x030922,alpha:.86}
      ]).drawRect(left,top,width,height).endFill();
      veil.hitArea={x:left,y:top,width,height};
    });
    const card=game.sprite(undefined,root),body=game.sprite(undefined,card);
    // The card grows around its middle, and what is on it keeps the numbers of the design.
    body.x=-x;body.y=-y;
    root.visible=false;
    build(body);
    // A window that grows may have too many pixels for the blur.
    fit(game,root,show);
    return {root,veil,card};
  }
  function show() {
    const calm=game.reducedMotion,soft=share*(2-share);
    // The engine blurs by whole pixels, 8 at most.
    const next=canBlur()?Math.round((calm?2:5)*soft):0;
    if(next!==radius) {
      radius=next;
      for(const node of behind)if(!node.isDisposed)node.renderEffect=next?{blurRadius:next}:undefined;
    }
    if(!parts || parts.root.isDisposed)return;
    const {root,veil,card}=parts;
    // Past its place and back, as paper that is put down.
    const rise=calm?1:1+2.2*(share-1)**3+1.2*(share-1)**2;
    root.visible=share>0;
    veil.alpha=soft;
    card.alpha=Math.min(1,share*1.7);
    card.x=x;card.y=y+40*(1-rise);
    card.scaleX=card.scaleY=.93+.07*rise;
  }
  return {
    get open() {return open;},
    set(on:boolean) {
      open=on;
      if(on) {parts??=made();game.toFront(parts.root);}
      if(parts && !parts.root.isDisposed)parts.card.touchChildren=on;
    },
    /** Each frame, also while the board waits. */
    step(dt:number) {
      // The line of key hints is made anew, over all else, when the player takes up another device.
      if(game.device!==device) {device=game.device;lift=3;}
      if(open && lift>0 && parts && !parts.root.isDisposed) {lift--;game.toFront(parts.root);}
      const to=open?1:0;
      if(share===to)return;
      share=open?Math.min(1,share+dt/.28):Math.max(0,share-dt/.15);
      show();
    },
    /** At once, as when the page is left. The page may already be gone, but the world behind it stays and must come back into focus. */
    drop() {open=false;share=0;show();},
  };
}

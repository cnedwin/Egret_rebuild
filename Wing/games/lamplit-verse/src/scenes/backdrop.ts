import type { PlayGame, Sprite } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { H, W } from '../stage.ts';
import { viewArt } from './art-slots.ts';
import { sceneEffect } from './depth.ts';
import type { Stand } from './stand.ts';
import { revealWindow } from './window-weather.ts';

const night=0x152123, rail=0xb69a69;
/** How far a blurred picture reaches under the page: it fades at its own rim. */
const bleed=40;

/**
 * The picture behind a page, on every screen. It keeps its shape and covers the page, however tall the phone is; `slack`
 * leaves it room to drift in when the page opens. A window wider than the page shows the same picture out of focus on
 * both sides, darker towards the page, with a gilt line where the page begins.
 */
export function backdrop(game:PlayGame, wing:WingContext, parent:Sprite, id:string, slack=0) {
  const root=game.sprite(undefined,parent);
  root.touchEnabled=root.touchChildren=false;
  const paint=(layer:Sprite)=>viewArt(game,wing,id,{width:W,height:H,layer,role:'backdrop',
    fallbackDraw:g=>{g.beginFill(night).drawRect(-W/2,-H/2,W,H).endFill();}});
  const beside=game.sprite(undefined,root), view=game.sprite(undefined,root);
  const picture=paint(view);
  // The weather of the place is painted on the picture, in the picture's own units.
  const weather=game.sprite(undefined,view);
  weather.x=-W/2; weather.y=-H/2;
  revealWindow(game,weather,id);
  let under:Sprite | undefined, sides:Sprite[]=[], shade:Sprite | undefined;
  return {root, picture, place({screen}:Stand) {
    const {x,y,width,height}=screen, middle=y+height/2;
    view.x=W/2; view.y=middle;
    view.scaleX=view.scaleY=Math.max((W+slack)/W,(height+slack)/H);
    view.clipRect={x:-W/2/view.scaleX,y:-(height+slack)/2/view.scaleY,width:W/view.scaleX,height:(height+slack)/view.scaleY};
    beside.visible=width>W+2;
    if(!beside.visible) return;
    if(!under) {
      // Nothing is drawn beyond the window, so a blur fades along its edges as well. The plain picture shows through there.
      under=game.sprite(undefined,beside); paint(under);
      sides=[0,1].map(()=>{const side=game.sprite(undefined,beside); paint(side); return side;});
      shade=game.sprite(undefined,beside);
    }
    const scale=Math.max((width+2*bleed)/W,(height+2*bleed)/H);
    for(const node of [under,...sides]) {node.x=W/2; node.y=middle; node.scaleX=node.scaleY=scale;}
    sides.forEach((side,i)=>{
      const from=i ? W-bleed : x-bleed, to=i ? x+width+bleed : bleed;
      // Each side blurs only what is seen of it.
      side.clipRect={x:(from-W/2)/scale,y:-(height/2+bleed)/scale,width:(to-from)/scale,height:(height+2*bleed)/scale};
      sceneEffect(side,{blurRadius:8});
    });
    const pen=shade!.graphics.clear();
    for(const [far,near] of [[x,0],[x+width,W]]) pen.beginLinearGradientFill(far,0,near,0,[
      {offset:0,color:night,alpha:.45},{offset:1,color:0x070d0e,alpha:.92}])
      .drawRect(Math.min(far,near),y,Math.abs(near-far),height).endFill();
    pen.lineStyle(1.5,rail,.8).moveTo(-1,y).lineTo(-1,y+height).moveTo(W+1,y).lineTo(W+1,y+height);
  }};
}
export type Backdrop=ReturnType<typeof backdrop>;

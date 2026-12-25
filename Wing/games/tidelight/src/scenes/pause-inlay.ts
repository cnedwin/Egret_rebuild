import type {PlayGame} from '@egret/2d';
import type {WingContext} from '@egret/wing/runtime';
import { broad, edge } from './pen.ts';
import { pauseButton } from './room.ts';

/** Wing mounts its pause control after scene setup. Dress that same native
 * control: its dimensions, hit target, pause action and reader name stay owned by Wing. */
export function inlayNativePause(game:PlayGame,wing:WingContext) {
  if(wing.autoplay) return;
  const scene=wing.scenes.current;
  game.after(0,()=>{
    if(wing.scenes.current!==scene) return;
    const node=pauseButton();
    if(!node || !node.label.visible) return;
    node.scaleX=node.scaleY=54/48;
    node.hitArea={x:-26,y:-26,width:52,height:52};
    // A porthole of the same sea glass as the tools.
    const g=node.graphics.clear();
    broad(g).beginFill(0x040b28,.5).drawCircle(0,2.4,22.4).endFill();
    // Its rim is what shows of a brighter plate below the glass.
    g.smoothing=edge();
    g.beginFill(0xaee2ef).drawCircle(0,0,22).endFill();
    g.beginLinearGradientFill(0,-22,0,22,[{offset:0,color:0x4b95c4},{offset:.5,color:0x25609a},{offset:1,color:0x17407a}])
      .drawCircle(0,0,20.5).endFill();
    const seal=wing.slot2d('ui-pause',{width:13,height:19.5,layer:node,role:'pause-inlay',fallbackDraw(){}});
    seal.touchEnabled=false;seal.touchChildren=false;
    node.label.visible=false;
  });
}

import type {PlayButton,PlayGame} from '@egret/2d';
import type {WingContext} from '@egret/wing/runtime';

/** Wing mounts its pause control after scene setup. Dress that same native
 * control: its dimensions, hit target, pause action and reader name stay owned by Wing. */
export function inlayNativePause(game:PlayGame,wing:WingContext) {
  if(wing.autoplay) return;
  const scene=wing.scenes.current;
  game.after(0,()=>{
    if(wing.scenes.current!==scene) return;
    for(let i=0;i<game.ui.numChildren;i++) {
      const node=game.ui.getChildAt(i) as PlayButton;
      if(node.x!==414 || node.y!==36 || node.label?.text!=='II') continue;
      node.scaleX=node.scaleY=62/48;
      const seal=wing.slot2d('ui-pause',{width:18,height:27,layer:node,role:'pause-inlay',fallbackDraw(){}});
      seal.touchEnabled=false;seal.touchChildren=false;
      node.label.alpha=0;
      return;
    }
  });
}

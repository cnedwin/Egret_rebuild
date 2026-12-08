import type { PlayGame, Sprite } from '@egret/2d';
import { data, type Stage } from '../data.ts';

/** Fleeting light is confined to the view outside the desk. The painter's marks
 * drift once on entry and settle; reduced motion keeps the original still plate. */
export function revealWindow(game:PlayGame, layer:Sprite, view:string):void {
  const light=data.stages.find(stage=>stage.view===view)?.windowLight;
  if (!light || game.reducedMotion) return;
  const strokes: Record<NonNullable<Stage['windowLight']>['shape'],[number,number,number]> = {
    ripple:[12,1,-4], rain:[.9,10,12], down:[4,1.4,-30], petal:[2.2,3.2,28],
    silver:[7,.8,-12], snow:[2.6,2,18], smoke:[13,1.8,-20], ember:[1.7,3,13]
  };
  const [width,height,angle]=strokes[light.shape];
  for (let index=0;index<5;index++) {
    const mark=game.sprite(g=>{g.beginFill(light.tint).drawEllipse(-width/2,-height/2,width,height).endFill();},layer);
    mark.x=light.x+index*19;mark.y=light.y+(index*13%29);
    mark.rotation=angle;
    mark.alpha=0;
    const {x,y}=mark;
    game.tween(mark).wait(index*.14)
      .to({alpha:.54,x:x+light.dx*.22,y:y+light.dy*.22},.36,'quadOut')
      .to({alpha:0,x:x+light.dx,y:y+light.dy},1.35+index*.11,'quadInOut')
      .call(()=>{if(!mark.isDisposed)game.remove(mark);});
  }
}

import type { PlayGame, Sprite } from '@egret/2d';
import { W } from '../stage.ts';
import type { Backdrop, Gallery } from './board-view.ts';
import { sceneEffect } from './depth.ts';
import { lanternTheme } from './interface.ts';
import type { Stand } from './stand.ts';

const {surface,muted}=lanternTheme.palette;
const rim=40;

/**
 * What a window wider than the print shows on both sides of it: the scene's own picture out of focus, a shadow the
 * column throws on it, and a gilt edge. On a phone there is nothing beside the column, so nothing is made.
 */
export function surround(game:PlayGame, art:Gallery, picture:string, layer?:Sprite) {
  const root=game.sprite(undefined,layer);
  root.touchEnabled=root.touchChildren=false;
  const sides:Backdrop[]=[];
  let under:Backdrop | undefined, shade:Sprite | undefined, edge:Sprite | undefined;
  return (stand:Stand, from=stand.screen.y)=>{
    const {x,y,width,height}=stand.screen, bottom=y+height;
    root.visible=width>W+2;
    if(!root.visible) return;
    if(!under) {
      under=art.backdrop(root,picture);
      sides.push(art.backdrop(root,picture),art.backdrop(root,picture));
      shade=game.sprite(undefined,root);
      edge=game.sprite(undefined,root);
    }
    // Each side blurs only what is seen of it. Nothing is drawn beyond the window, so a blur fades along its edges, and
    // the plain picture below shows through there. The other rim lies under the column.
    const frame={x:x-rim,y:y-rim,width:width+2*rim,height:height+2*rim};
    under.place(frame,.5,.5,frame);
    sides.forEach(({node},i)=>{
      const from=i ? W-rim : frame.x, to=i ? frame.x+frame.width : rim;
      sides[i].place(frame,.5,.5,{...frame,x:from,width:to-from});
      sceneEffect(node,{blurRadius:8});
    });
    const dark=(p:Sprite['graphics'],x0:number,x1:number,near:number)=>p.beginLinearGradientFill(x0,0,x1,0,[
      {offset:0,color:surface,alpha:.42},{offset:1,color:0x01070b,alpha:near}])
      .drawRect(Math.min(x0,x1),y,Math.abs(x1-x0),height).endFill();
    const pen=shade!.graphics.clear();
    dark(pen,x,0,.9);
    dark(pen,x+width,W,.9);
    edge!.graphics.clear().beginFill(surface).drawRect(0,y,W,height).endFill()
      .lineStyle(1.6,muted,.75).moveTo(-1,from).lineTo(-1,bottom).moveTo(W+1,from).lineTo(W+1,bottom);
  };
}

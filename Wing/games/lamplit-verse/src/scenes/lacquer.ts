import type { Sprite } from '@egret/2d';
import type { WingContext, WingUiButton } from '@egret/wing/runtime';
import { fine } from './pen.ts';

const cut=10;
/** Half the height a face of each kind has unless it is told another. */
const halfOf=(main:boolean)=>main ? 33 : 26;

/**
 * The face of a button: vermilion lacquer with a gilt key pattern for what the player came to do, dark teal for the rest.
 * It is drawn over the face of a button of Wing's or of the skins alike, so what a press does stays theirs.
 */
export function lacquer(node:Sprite, width:number, main:boolean, height=2*halfOf(main)) {
  const g=node.graphics, x=width/2, h=height/2;
  g.clear();
  fine()(g);
  g.beginLinearGradientFill(0,-h,0,h,main ? [
    {offset:0,color:0xe86e3f},{offset:.15,color:0xc54424},{offset:1,color:0x822219}
  ] : [
    {offset:0,color:0x1f5153},{offset:.12,color:0x194345},{offset:1,color:0x0a2c31}
  ]).moveTo(-x+cut,-h).lineTo(x-cut,-h).lineTo(x,-h+cut).lineTo(x,h-cut)
    .lineTo(x-cut,h).lineTo(-x+cut,h).lineTo(-x,h-cut).lineTo(-x,-h+cut).lineTo(-x+cut,-h).endFill();
  g.smoothing=0;
  // The brush leaves its marks in the lacquer, all of them inside the face.
  if(main) for(let i=0;i<14;i++) {
    const long=33+(i*19)%Math.max(34,width*.3), left=-x+11+(i*137)%Math.max(1,width-long-22);
    const y=-h+4+(i*31)%(height-10), tip=long*.16;
    // Thin as it is, six corners make it: an ellipse of this length is cut into thirty.
    g.beginFill(i%3 ? 0x7c1609 : 0xfde89d,.11).moveTo(left,y+.65).lineTo(left+tip,y).lineTo(left+long-tip,y)
      .lineTo(left+long,y+.65).lineTo(left+long-tip,y+1.3).lineTo(left+tip,y+1.3).lineTo(left,y+.65).endFill();
  }
  g.lineStyle(1.2,main ? 0xffde8e : 0x92b5a9,main ? .9 : .52);
  for(const s of [-1,1]) {
    g.moveTo(s*x,0).lineTo(s*(x-5),0);
    for(const t of [-1,1]) {
      g.moveTo(0,t*(h-4)).lineTo(s*(x-13),t*(h-4)).lineTo(s*(x-5),t*(h-12)).lineTo(s*(x-5),0);
      if(main && h>=30) g.moveTo(s*(x-10),t*(h-5)).lineTo(s*(x-10),t*(h-15))
        .lineTo(s*(x-20),t*(h-15)).lineTo(s*(x-20),t*(h-10));
    }
    if(main && width>=300) g.moveTo(s*138,0).lineTo(s*129,-5).lineTo(s*120,0).lineTo(s*129,5).lineTo(s*138,0);
  }
}

type Look=NonNullable<Parameters<WingContext['ui']['button']>[1]>;
/** A button of Wing's, which is announced, focused and pressed as all of them are, in the lacquer of the desk. */
export function lacquered(wing:WingContext, words:string, look:Look & {x:number; y:number; width:number; role:'primary'|'secondary'}, tap:()=>void):WingUiButton {
  const main=look.role==='primary', height=Math.max(wing.ui.tokens.height[look.role],look.height ?? 0);
  const control=wing.ui.button(words,{...look,height},tap);
  // The edge of the lacquer separates this action from the slips above it.
  control.sprite.hitArea={x:-look.width/2,y:-height/2,width:look.width,height};
  control.sprite.touchChildren=false;
  lacquer(control.sprite,look.width,main,height);
  return control;
}

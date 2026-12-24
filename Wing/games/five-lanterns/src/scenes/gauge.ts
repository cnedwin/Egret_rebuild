import type { PlayGame, Sprite } from '@egret/2d';
import { fine } from './pen.ts';

const radius=(height:number)=>Math.min(8,height/2);

/**
 * A rounded health bar with a promised loss. The full bar is drawn once a size; what is left of it and what the chosen
 * card will take are clip rectangles, so a hit moves two numbers and builds no path.
 */
export class Gauge {
  readonly node:Sprite;
  private rail:Sprite;
  private loss:Sprite;
  private fill:Sprite;
  private height=0;
  private shown=1;
  private kept:number | undefined;
  /** The share the bar is on its way to. */
  goal=1;
  constructor(private game:PlayGame, layer:Sprite, readonly width:number, private color:{high:number;low:number}) {
    this.node=game.sprite(undefined,layer);
    this.rail=game.sprite(fine(),this.node);
    this.loss=game.sprite(fine(),this.node);
    this.fill=game.sprite(fine(),this.node);
  }
  resize(height:number) {
    if(height===this.height) return;
    this.height=height;
    const w=this.width, x=-w/2, y=-height/2, r=radius(height);
    this.rail.graphics.clear().beginFill(0x02090e,.92).drawRoundRect(x-1.5,y-1.5,w+3,height+3,r+1.5).endFill()
      .lineStyle(1,0xf1c780,.5).drawRoundRect(x-1.5,y-1.5,w+3,height+3,r+1.5);
    this.loss.graphics.clear().beginLinearGradientFill(0,y,0,-y,[
      {offset:0,color:0xfff3c4,alpha:1},{offset:1,color:0xf0b445,alpha:1}]).drawRoundRect(x,y,w,height,r).endFill();
    this.fill.graphics.clear().beginLinearGradientFill(0,y,0,-y,[
      {offset:0,color:this.color.high,alpha:1},{offset:.5,color:this.color.low,alpha:1},
      {offset:1,color:this.color.low,alpha:.72}]).drawRoundRect(x,y,w,height,r).endFill()
      .beginFill(0xffffff,.28).drawRoundRect(x+3,y+1.6,w-6,height*.24,height*.12).endFill();
    this.cut();
  }
  private cut() {
    const w=this.width, h=this.height, x=-w/2, y=-h/2;
    this.fill.clipRect={x,y,width:Math.max(0,w*this.shown),height:h};
    const end=this.kept;
    this.loss.visible=end!==undefined && end<this.shown;
    if(this.loss.visible) this.loss.clipRect={x:x+w*Math.max(0,end!),y,width:w*(this.shown-Math.max(0,end!)),height:h};
  }
  get share() {return this.shown;}
  set share(value:number) {this.shown=Math.max(0,Math.min(1,value)); this.cut();}
  moveTo(share:number) {
    if(share===this.goal) return;
    this.goal=share;
    if(this.game.reducedMotion) this.share=share;
    else this.game.tween(this as {share:number}).to({share},.15,'quadOut');
  }
  /** Shows in gold what would be lost if this share were left; without one, nothing. */
  promise(kept?:number) {
    if(kept===this.kept) return;
    this.kept=kept;
    this.cut();
  }
}

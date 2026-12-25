import type { PlayGame, Sprite } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import type { MarketData } from '../data.ts';
import { plainPen } from './pen.ts';
import { overlay } from './room.ts';
import { broad, star } from './widgets.ts';

// One short-lived reveal at a time, even if several pairs land in a single frame.
const reveals=new WeakMap<PlayGame,Sprite>();

export function liftLid(game:PlayGame,wing:WingContext,data:MarketData,point:{x:number;y:number},basket:boolean,pan:number) {
  if(game.reducedMotion || wing.settings.values.calm)return;
  const last=reveals.get(game);
  if(last && !last.isDisposed)game.remove(last);
  const root=game.sprite(undefined,overlay(game)), b=data.board;
  reveals.set(game,root);
  const quick=plainPen(game);
  root.touchEnabled=false;
  root.clipRect={x:b.x,y:b.y,width:b.cellWidth*b.columns,height:b.cellHeight*b.rows};
  const halo=game.sprite(g=>broad(g).beginRadialGradientFill(0,0,54,[
    {offset:0,color:0xffb02e,alpha:.5},{offset:.5,color:0xffb02e,alpha:.34},{offset:1,color:0xffb02e,alpha:0}
  ]).drawCircle(0,0,54).endFill(),root);
  halo.x=point.x;halo.y=point.y;halo.scaleX=halo.scaleY=.5;
  game.tween(halo).to({scaleX:1.25,scaleY:1.25},.2,'quadOut').to({scaleX:1.5,scaleY:1.5,alpha:0},.34,'quadOut');
  const ring=quick.sprite(g=>{
    g.lineStyle(2.8,0xc67119,.86).drawEllipse(-32,-27,64,54);
    g.lineStyle(1.8,0xfff5b7).drawEllipse(-30,-25,60,50);
    for(let i=0;i<8;i++){
      const angle=i*Math.PI/4;
      star(g,Math.cos(angle)*34,Math.sin(angle)*28,i%2?2:4,i%2?4:7,0xfff7c6);
    }
  },root);
  ring.x=point.x;ring.y=point.y;ring.scaleX=ring.scaleY=.6;
  game.tween(ring).to({scaleX:1,scaleY:1},.16,'quadOut')
    .to({scaleX:1.36,scaleY:1.36,alpha:0},.32,'quadOut');
  const side=point.x>b.x+b.cellWidth*b.columns/2?-1:1;
  const firstRow=point.y-b.y<b.cellHeight;
  if(basket){
    const lid=game.sprite(g=>{
      // Everybody looks at the lid, so its edges are soft. Each rim is a shape under a smaller face, as in `box`.
      g.beginFill(0x793513).drawEllipse(-31.8,-8.8,63.6,27.6).endFill().beginFill(0xbb601c).drawEllipse(-30.2,-7.2,60.4,24.4).endFill();
      g.beginFill(0x884017).drawEllipse(-31.8,-13.8,63.6,26.6).endFill().beginFill(0xffce73).drawEllipse(-30.2,-12.2,60.4,23.4).endFill();
      g.beginFill(0xbc6d22).drawEllipse(-26.6,-10.6,53.2,20.2).endFill().beginFill(0xe89b43).drawEllipse(-25.4,-9.4,50.8,17.8).endFill();
      for(let i=-3;i<=3;i++){
        const u=i*6,v=7-i*i*.48;
        g.lineStyle(2.4,0xffcd73).moveTo(u-5,-v).lineTo(u+5,v);
        g.lineStyle(1.2,0xb86a26).moveTo(u+4,-v).lineTo(u-4,v);
      }
      g.lineStyle(4,0x653014).moveTo(-7,-2).curveTo(0,-18,7,-2);
      g.lineStyle(2,0xffdc83).moveTo(-7,-3).curveTo(0,-19,7,-3);
    },root);
    lid.x=point.x;lid.y=point.y;
    game.tween(lid).to({x:point.x+side*17,y:point.y-(firstRow?7:32),rotation:side*24},.19,'quadOut')
      .call(()=>{
        if(root.isDisposed || !root.parent || wing.scenes.current!=='market')return;
        game.sfx.play('display',{volume:.48,pitch:1.32,pan});
      })
      .to({x:point.x+side*53,y:point.y+(firstRow?16:-43),rotation:side*54,alpha:0},.29,'quadOut');
    for(const i of [-1,0,1]){
      const steam=quick.sprite(g=>{
        for(const [width,alpha] of [[7,.23],[2.5,.93]]){
          g.lineStyle(width,0xfffce1,alpha).moveTo(0,0)
            .curveTo(-12,-10,0,-20).curveTo(9,-28,1,-36);
        }
      },root);
      steam.x=point.x+i*11;steam.y=point.y+6;steam.scaleY=.15;steam.alpha=0;
      game.tween(steam).wait(.07+Math.abs(i)*.08).to({alpha:.96,scaleY:.79,y:point.y-7},.22,'quadOut')
        .to({alpha:0,scaleY:1.36,x:point.x+i*19,y:point.y-32},.47,'quadOut');
    }
  }
  game.tween(root).wait(basket?.88:.5).call(()=>{if(!root.isDisposed)game.remove(root);});
}

import type { PlayGame, Sprite } from '@egret/2d';
import { content } from '../data.ts';
import { flowerStops, railPetal } from '../paper-beats.ts';
import { celadon, cinnabar, cut, cutRed, gilt, lake, ochre, pin, rice, rosette, soot } from './paper-cuts.ts';

// 两片风叶沿用真转轴。不画外环，叶尖和反弹边之间不多出一圈虚碰面。
export function mountVane(game:PlayGame){
  const {rotor}=content.arena;
  const hub=pin(game,game.world,rotor.x,rotor.y,g=>{
    for(const s of [-1,1]){
      const c=s<0?cinnabar:lake;
      cut(g,c,[s*4,-1,s*23,-6,s*34,-4,s*37,0,s*31,5,s*19,5],soot,1.4);
      cut(g,s<0?ochre:celadon,[s*6,0,s*24,-4,s*32,-3,s*23,0],gilt,.85);
      g.lineStyle(1.2,rice).moveTo(s*13,1).lineTo(s*27,3).lineTo(s*34,0);
      rosette(g,s*29,0,3.45,s<0?rice:gilt,cutRed);
    }
    g.lineStyle(1.4,soot).beginFill(ochre).drawCircle(0,0,6.8).endFill();
    rosette(g,0,0,5.5,rice,cutRed);
  });
  hub.scaleX=rotor.width/76;
  hub.scaleY=rotor.height/16;
  return hub;
}

export function mountBellows(game:PlayGame){
  const c=content.arena.corridor,limit=content.rules.maxBounces;
  const half=c.wallThickness*.5;
  const buds:Sprite[]=[];
  // 小风箱铆在木轨正中。纹样最大半宽为 7，收合与展开都不侵入两条碰撞面。
  for(let i=0;i<flowerStops;i++){
    const side=(i%2?1:-1)*c.direction;
    const x=side<0?c.left-half:c.right+half;
    const y=c.bottom-(i+.65)*(c.bottom-c.top)/flowerStops;
    const plate=pin(game,game.world,x,y,g=>{
      cut(g,soot,[0,-14,6,-6,6,6,0,14,-6,6,-6,-6],ochre,1);
      cut(g,cutRed,[0,-11,4,-5,0,9,-4,-5],gilt,.8);
      g.lineStyle(0).beginFill(gilt).drawCircle(0,0,2.1).endFill();
    });
    const flower=pin(game,plate,0,0,g=>{
      for(const s of [-1,1]){
        cut(g,cinnabar,[0,0,-5,-s*5,0,-s*12,5,-s*5],gilt,1);
        cut(g,rice,[0,0,-2,-s*5,0,-s*9,2,-s*5],gilt,.7);
      }
      cut(g,gilt,[-6,0,0,-4,6,0,0,4],soot,1);
      g.lineStyle(0).beginFill(cutRed).drawCircle(0,0,2.2).endFill();
    });
    plate.scaleX=Math.min(1,half/8);
    plate.scaleY=Math.min(1,(c.bottom-c.top)/(flowerStops*32));
    buds.push(flower);
  }
  const jaws=[-1,1].map(s=>{
    const hinge=pin(game,game.world,c.entryX+s*(c.entryWidth/2+7),c.entryY-1,g=>{
      cut(g,cutRed,[0,3,1,-8,8,-15,10,-8,6,0],soot,1.5);
      cut(g,gilt,[1,1,4,-8,8,-13,7,-6],ochre,.8);
      g.lineStyle(1.2,soot).beginFill(gilt).drawCircle(0,0,3.4).endFill();
    });
    hinge.scaleX=s;
    return hinge;
  });
  let last=-1,aperture=0;
  return (dt:number,count:number,selected:boolean,guided:boolean,available:boolean)=>{
    if(count!==last){
      last=count;
      for(let i=0;i<buds.length;i++){
        const b=buds[i],open=railPetal(i,count,limit);
        b.visible=open>0;
        b.scaleX=.58+.42*open;
        b.scaleY=.21+.79*open;
        b.alpha=.4+.6*open;
      }
    }
    const target=guided||selected?1:available?.43:0;
    aperture=game.reducedMotion||!dt?target:aperture+(target-aperture)*(1-Math.exp(-dt*22));
    for(let i=0;i<2;i++){
      jaws[i].rotation=(i?1:-1)*(-17+64*aperture);
      jaws[i].alpha=available||guided?1:.53;
    }
  };
}

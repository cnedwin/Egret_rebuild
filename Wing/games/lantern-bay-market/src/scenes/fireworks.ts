import { feel } from '../content.ts';
import type { PlayGame, Sprite } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import type { MarketData } from '../data.ts';
import { broad, star } from './widgets.ts';
import { celebrationMode, fireworkRoute } from '../rules/fireworks.ts';
import { plainPen } from './pen.ts';
import { watchFireworks } from './street.ts';
import { above, overlay } from './room.ts';

const lastFlight=new WeakMap<PlayGame,Sprite>();
export function fireworksPlaying(game:PlayGame):boolean {
  const flight=lastFlight.get(game);
  return !!flight && !flight.isDisposed && !!flight.parent;
}

/** The ember follows the same three landmarks at all tiers. Higher tiers add flowers along the flight. */
export function lightTheQuay(game:PlayGame,wing:WingContext,data:MarketData,origin:{x:number;y:number},flowers:number) {
  const mode=celebrationMode(flowers,game.reducedMotion || wing.settings.values.calm);
  if(mode==='none')return;
  const streetTop=50, h=data.street.height, width=data.street.width;
  // A long phone has more sky: the flowers open higher in it.
  const top=above(), high=Math.min(96,Math.max(0,-top)*.55);
  const root=game.sprite(undefined,overlay(game));
  lastFlight.set(game,root);
  const sky=game.sprite(undefined,root);
  sky.clipRect={x:0,y:top,width,height:streetTop+h-top};
  const wash=game.sprite(g=>broad(g).beginLinearGradientFill(0,top,0,streetTop+h,[
    {offset:0,color:0xffd8a1,alpha:.12},{offset:.52,color:0xffbd65,alpha:.4},{offset:1,color:0xffdd94,alpha:.5},
  ]).drawRect(0,top,width,streetTop+h-top).endFill(),sky);
  wash.blendMode='add';
  wash.alpha=0;
  const [rx,ry]=data.street.reflection;
  const quick=plainPen(game);
  const glints=quick.sprite(g=>{
    for(let i=0;i<8;i++){
      const half=16-i*2, x=rx+Math.sin(i*4)*2, y=streetTop+ry-i*2.1;
      g.lineStyle(2.2-i*.14,i%2?0xffefaf:0xffaa63,.99-i*.07)
        .moveTo(x-half,y).curveTo(x,y+1.5,x+half,y);
    }
  },sky);
  glints.name='quay-reflection';
  glints.alpha=0;
  if(mode==='glow'){
    game.sfx.play('bloom');
    game.tween(glints).to({alpha:.4},.26,'quadOut');
    game.tween(wash).to({alpha:.18},.26,'quadOut').wait(.36)
      .call(()=>{if(!root.isDisposed)game.tween(glints).to({alpha:0},.45,'quadOut');})
      .to({alpha:0},.45,'quadOut').call(()=>{if(!root.isDisposed)game.remove(root);});
    return;
  }
  const ember=game.sprite(g=>{
    broad(g).beginRadialGradientFill(0,0,13,[{offset:0,color:0xffd27a,alpha:.95},{offset:1,color:0xff8a2a,alpha:0}])
      .drawCircle(0,0,13).endFill();
    star(g,0,0,3.8,5.2,0xffffd3);
  },root);
  ember.blendMode='add';
  ember.name='quay-ember';
  ember.x=origin.x;ember.y=origin.y;
  const interval=feel('fireworkInterval');
  function bloom(x:number,y:number,index:number) {
    const hue=index%2?0xffac8c:0xffd378;
    // One halo that fades out lights the sky around each flower. Added to it, so it never greys what is behind.
    const halo=game.sprite(g=>broad(g).beginRadialGradientFill(0,0,74,[
      {offset:0,color:hue,alpha:.8},{offset:1,color:hue,alpha:0}
    ]).drawCircle(0,0,74).endFill(),sky);
    halo.blendMode='add';
    halo.x=x;halo.y=y;halo.scaleX=halo.scaleY=.3;
    game.tween(halo).to({scaleX:1,scaleY:1},.22,'quadOut').to({alpha:0},.62,'quadOut');
    const petals=quick.sprite(g=>{
      const rays=10+flowers*2;
      for(let i=0;i<rays;i++){
        const angle=(i+.35*index)*Math.PI*2/rays;
        const dx=Math.cos(angle),dy=Math.sin(angle), length=i%2?20:30;
        const tipX=dx*length,tipY=dy*length+2;
        g.lineStyle(3.3,i%2?0xbb503a:0xd97728,.76).moveTo(dx*4,dy*4)
          .curveTo(tipX*.68,tipY*.68-3,tipX,tipY);
        g.lineStyle(i%2?1.4:1.85,i%2?hue:0xfff4b7,1).moveTo(dx*5,dy*5)
          .curveTo(tipX*.68,tipY*.68-3,tipX,tipY);
        star(g,tipX,tipY,1.8,2.5,0xfff0bd);
      }
      g.lineStyle();star(g,0,0,4,7,0xffffd8);
    },sky);
    petals.name='quay-bloom-'+index;
    petals.x=x;petals.y=y;petals.scaleX=petals.scaleY=.16;
    game.tween(petals).to({scaleX:1,scaleY:1},.25,'quadOut').to({y:y+3,alpha:0},.52,'quadOut');
    game.burst(x,y,{color:hue,count:12,speed:43,gravity:34,life:.52,size:1.7});
    game.sfx.play('bloom',{pitch:1+index*.11});
    if(index===0) {
      watchFireworks(game);
      game.tween(wash).to({alpha:.63},.22,'quadOut')
        .wait(interval*(flowers-1)).to({alpha:0},.64,'quadOut');
    }
    if(index===flowers-1) {
      // The last flower lands over the east quay, then its light spreads across the water.
      glints.x=rx*.42;glints.scaleX=.58;
      game.tween(glints).to({x:0,scaleX:1,alpha:.95},.26,'quadOut')
        .wait(.16).to({alpha:0},.72,'quadOut');
    }
  }
  game.shake(1.6,.11);game.hitStop(.04);
  game.sfx.play('rocket');
  const flight=game.tween(ember);
  let previousBeat=-1;
  for(const stop of fireworkRoute(data.street.fireworks,flowers)){
    const x=stop.x,y=streetTop+stop.y-high;
    const duration=previousBeat<0?.46:interval*(stop.beat-previousBeat);
    flight.to({x,y},duration,'quadOut').call(()=>{
      if(root.isDisposed)return;
      const index=stop.bloom;
      if(index!==undefined)bloom(x,y,index);
      else game.burst(x,y,{count:5,color:0xffcd76,life:.26,speed:21,size:1.5});
    });
    previousBeat=stop.beat;
  }
  flight.to({alpha:0},.13,'quadOut').wait(1.2).call(()=>{if(!root.isDisposed)game.remove(root);});
}

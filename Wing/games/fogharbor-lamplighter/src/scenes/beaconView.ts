import type { PlayGame,Sprite } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { beacons, borrowRadius, crossingSeconds, guardLeft, litCount } from '../beacons.ts';
import { W,H } from '../stage.ts';
import type { Run } from '../state.ts';
import { print } from './harborPrint.ts';
import { beacon, invitation, firelight, ferry, bellwhale } from './crossingArt.ts';

const amber=0xffc065, seaGlass=0x95f7ef;
export function makeBeaconView(game:PlayGame,wing:WingContext,ground:Sprite){
  const crossing=game.sprite(undefined,ground);
  const whale=game.sprite(undefined,crossing);
  const boat=game.sprite(undefined,crossing);
  const lights=beacons.map(({x,y},i)=>{
    const root=game.sprite(undefined,ground);
    root.x=x;root.y=y;
    wing.tag(root,{id:'beacon-'+i,label:(wing.language==='zh'?'引航灯':'Beacon ')+(i+1),role:'landmark'});
    const cage=game.sprite(undefined,root),cold=game.sprite(undefined,root),lit=game.sprite(undefined,root);
    const glint=game.sprite(g=>{
      for(let j=0;j<7;j++){
        const u=13*Math.sin(j*4);
        g.beginFill(0xffdc79,.84).drawEllipse(u-6,13+j*6,10+j,1.6).endFill();
      }
    },root);
    return {root,cage,cold,lit,glint};
  });
  const ready=Promise.all([
    print(game,lights.map(v=>v.cage),152,176,beacon,-76,-96,node=>{
      node.graphics.lineStyle(2,amber).beginFill(0x062134).drawRect(-11,-43,22,40).endFill()
        .drawEllipse(-21,-6,42,12).endFill().drawCircle(0,-31,7).endFill();
    }),
    print(game,lights.map(v=>v.cold),152,176,invitation,-76,-96,node=>{
      node.graphics.lineStyle(2,seaGlass,.8).drawCircle(0,0,borrowRadius).endFill();
    }),
    print(game,lights.map(v=>v.lit),152,176,firelight,-76,-96,node=>{
      node.graphics.beginFill(amber).drawCircle(0,-31,12).endFill();
    }),
    print(game,[boat],248,188,ferry,-141,-126,node=>{
      const g=node.graphics;
      g.beginFill(0x371912).moveTo(-94,-24).lineTo(86,-24).lineTo(63,1).lineTo(-63,1).lineTo(-94,-24).endFill();
      g.lineStyle(2,amber).moveTo(-4,-20).lineTo(-4,-110);
      g.beginFill(0xa14720).moveTo(-10,-108).lineTo(-10,-32).lineTo(-78,-32).lineTo(-10,-108).endFill();
      for(let i=-4;i<=4;i++)g.beginFill(amber).drawRect(i*13,-18,8,9).endFill();
    }),
    print(game,[whale],680,216,bellwhale,-340,-108,node=>{
      const g=node.graphics;
      g.lineStyle(2,seaGlass,.6).beginFill(0x032236,.85).drawEllipse(-283,-67,465,129).endFill();
      g.beginFill(0x032236).moveTo(162,-6).lineTo(289,-71).lineTo(257,0).lineTo(294,50).lineTo(162,8).endFill();
      g.lineStyle().beginFill(amber).drawEllipse(-212,-14,18,5).endFill();
    })
  ]);
  const guide=game.sprite(undefined,ground);
  // One trail for the nearest cold socket. Keep the others open for a different route.
  const motes=Array.from({length:3},(_,i)=>game.sprite(g=>{
    const size=i===2?5:3;
    g.beginFill(0xffae3a,.17).drawCircle(0,0,size*2).endFill()
      .beginFill(i===2?0xfff7bd:amber).moveTo(-size,0).lineTo(0,-size*1.5)
      .lineTo(size,0).lineTo(0,size*1.5).lineTo(-size,0).endFill();
  },guide));

  function paint(r:Run,compact:boolean){
    const calm=game.reducedMotion, time=calm?0:r.time;
    let nearest=-1,distance=Infinity;
    for(let i=0;i<lights.length;i++){
      const {root,cold,lit,glint}=lights[i];
      const dx=root.x-r.x,dy=root.y-r.y,d2=dx*dx+dy*dy;
      const on=r.litAt[i]>0;
      root.visible=Math.abs(root.x-game.view.x-W/2)<W/2+76 && Math.abs(root.y-game.view.y-H/2)<H/2+96;
      if(!on && d2<distance){nearest=i;distance=d2;}
      if(!root.visible)continue;
      const pulse=calm?0:Math.sin(time*3.8+i);
      cold.visible=!on && r.ember;
      cold.alpha=.78+.2*pulse;
      lit.visible=on;
      lit.alpha=.92+.08*pulse;
      glint.visible=on && !compact;
      glint.x=calm?0:3*Math.sin(time*3+i);
      glint.alpha=.46+.38*pulse;
      root.alpha=compact?.64:1;
    }
    guide.visible=r.ember && nearest>=0 && distance>0;
    if(guide.visible){
      const target=beacons[nearest],span=Math.sqrt(distance);
      const dx=(target.x-r.x)/span,dy=(target.y-r.y)/span;
      const reach=Math.min(146,span-30);
      for(let i=0;i<motes.length;i++){
        const m=motes[i],u=(calm||compact) ? .6 : (time*.91)%1;
        const travel=32+Math.max(0,reach-32)*u-i*9;
        m.x=r.x+dx*travel;m.y=r.y-16+dy*travel;
        m.alpha=(calm||compact) ? .85 : .34+.66*Math.sin(u*Math.PI);
      }
    }
    const remaining=guardLeft(r);
    crossing.visible=remaining>0 && litCount(r)===beacons.length;
    if(!crossing.visible)return 0;
    // Anchor the crossing to the opening lane, but carry it with a distant camera on later tides.
    const p=calm?.5:Math.max(0,1-remaining/crossingSeconds);
    const reveal=calm?1:Math.min(1,p*6,(1-p)*6);
    const x=game.view.x+W/2,y=game.view.y+H/2;
    crossing.x=x-Math.max(-80,Math.min(80,x));
    crossing.y=y-Math.max(-80,Math.min(80,y));
    crossing.alpha=reveal*(compact?.64:.93);
    whale.x=749-1460*p;whale.y=81+15*Math.sin(p*Math.PI*2);whale.alpha=.83;
    boat.x=-613+1260*p;
    boat.y=-25+.18*boat.x+(calm?0:3*Math.sin(p*24));
    boat.rotation=calm?0:1.6*Math.sin(p*24);
    return reveal;
  }
  return {ready,paint};
}

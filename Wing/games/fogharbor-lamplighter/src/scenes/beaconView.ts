import type { PlayGame,Sprite } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { beacons, borrowRadius, crossingSeconds, guardLeft, litCount } from '../beacons.ts';
import { W,H } from '../stage.ts';
import { inSight, sightOf } from './sight.ts';
import { lamplight, softSpot } from './softLight.ts';
import type { Run } from '../state.ts';
import { print } from './harborPrint.ts';
import { beacon, invitation, firelight, ferry, bellwhale } from './crossingArt.ts';

const amber=0xffc065, seaGlass=0x95f7ef;

// Only a real ignition sends light through the banks of fog. Sample voyage time
// so pausing, resuming and walking away never restart or drag the light along.
export function beaconLight(r:Run,calm:boolean){
  const remaining=guardLeft(r);
  if(calm || !remaining || litCount(r)===beacons.length)return;
  const start=Math.max(...r.litAt),site=beacons[r.litAt.indexOf(start)];
  const age=r.time-start;
  function strengthAt(x:number,y:number){
    const distance=Math.hypot(x-site.x,y-site.y);
    const t=age-distance/480;
    if(t<=0 || t>=.54)return 0;
    const rise=Math.min(1,t/.12,(.54-t)/.42,remaining/.24);
    return rise*rise*(3-2*rise)*(1-distance/1200);
  }
  return {site,age,strengthAt};
}
export type BeaconLight=ReturnType<typeof beaconLight>;

export function makeBeaconView(game:PlayGame,wing:WingContext,ground:Sprite){
  const crossing=game.sprite(undefined,ground);
  const whale=game.sprite(undefined,crossing);
  const boat=game.sprite(undefined,crossing);
  // Her lanterns light the lane that she comes in by.
  softSpot(game,boat,lamplight,240,110,{strength:.55});
  const lights=beacons.map(({x,y},i)=>{
    const root=game.sprite(undefined,ground);
    root.x=x;root.y=y;
    wing.tag(root,{id:'beacon-'+i,label:(wing.language==='zh'?'引航灯':'Beacon ')+(i+1),role:'landmark'});
    // A lit lamp warms a wide ring of the water, and two beams turn slowly over it: one gradient each, with a soft
    // outline (`smoothing`), so nothing of them ends in an edge.
    const pool=game.sprite(undefined,root);
    softSpot(game,pool,lamplight,210,148,{strength:.62});
    const turn=game.sprite(undefined,root);turn.y=-20;turn.scaleY=.62;
    const beams=game.sprite(g=>{
      g.smoothing=8;
      for(const dir of [-1,1])g.beginLinearGradientFill(0,0,dir*330,0,[{offset:0,color:amber,alpha:.48},
        {offset:.4,color:amber,alpha:.24},{offset:1,color:amber,alpha:0}])
        .moveTo(dir*6,-4).lineTo(dir*330,-54).lineTo(dir*330,54).lineTo(dir*6,4).lineTo(dir*6,-4).endFill();
    },turn);
    const cage=game.sprite(undefined,root),cold=game.sprite(undefined,root),lit=game.sprite(undefined,root);
    softSpot(game,lit,0xff940c,88,88,{strength:.8}).y=-27;
    const glint=game.sprite(g=>{
      for(let j=0;j<7;j++){
        const u=(6+j*1.6)*Math.sin(j*4),width=13+5*Math.cos(j*2.6);
        g.beginFill(j%2?0xffbd56:0xffed9e,.94-.09*j)
          .drawEllipse(u-width/2,13+j*6,width,1.2+.34*(j%3)).endFill();
      }
    },root);
    return {root,pool,turn,beams,cage,cold,lit,glint};
  });
  const scope=wing.scenes.scope;
  const ready=Promise.all([
    print(game,scope,lights.map(v=>v.cage),152,176,beacon,-76,-96,node=>{
      node.graphics.lineStyle(2,amber).beginFill(0x062134).drawRect(-11,-43,22,40).endFill()
        .drawEllipse(-21,-6,42,12).endFill().drawCircle(0,-31,7).endFill();
    }),
    print(game,scope,lights.map(v=>v.cold),152,176,invitation,-76,-96,node=>{
      node.graphics.lineStyle(2,seaGlass,.8).drawCircle(0,0,borrowRadius).endFill();
    }),
    print(game,scope,lights.map(v=>v.lit),152,176,firelight,-76,-96,node=>{
      node.graphics.beginFill(amber).drawCircle(0,-31,12).endFill();
    }),
    print(game,scope,[boat],248,188,ferry,-141,-126,node=>{
      const g=node.graphics;
      g.beginFill(0x371912).moveTo(-94,-24).lineTo(86,-24).lineTo(63,1).lineTo(-63,1).lineTo(-94,-24).endFill();
      g.lineStyle(2,amber).moveTo(-4,-20).lineTo(-4,-110);
      g.beginFill(0xa14720).moveTo(-10,-108).lineTo(-10,-32).lineTo(-78,-32).lineTo(-10,-108).endFill();
      for(let i=-4;i<=4;i++)g.beginFill(amber).drawRect(i*13,-18,8,9).endFill();
    }),
    print(game,scope,[whale],680,216,bellwhale,-340,-108,node=>{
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

  let light:BeaconLight, lift=0, nearest=-1, span=0, quiet=false;
  // Read the actual wick after the keeper's joints have been posed. Both the
  // wrist and the camera can turn while the star is travelling to the glass.
  function guideFrom(r:Run,wick?:Sprite){
    if(!guide.visible)return;
    const target=beacons[nearest],reach=Math.min(146,span-30);
    const dx=(target.x-r.x)/span,dy=(target.y-r.y)/span;
    const drift=quiet?.6:(r.time*.91)%1;
    const tip=lift && wick ? wick.localToGlobal(0,-5) : undefined;
    const start=tip && ground.globalToLocal(tip.x,tip.y);
    const blend=Math.min(1,lift*9);
    for(let i=0;i<motes.length;i++){
      const m=motes[i],travel=32+Math.max(0,reach-32)*drift-i*9;
      m.x=r.x+dx*travel;m.y=r.y-16+dy*travel;
      m.alpha=quiet?.85:.34+.66*Math.sin(drift*Math.PI);
      if(!start)continue;
      const u=Math.max(0,lift-.17*(2-i));
      const x=start.x+(target.x-start.x)*u;
      const y=start.y+(target.y-29-start.y)*u-52*u*(1-u);
      m.x+=(x-m.x)*blend;
      m.y+=(y-m.y)*blend;
      m.alpha+=(.56+.22*i-m.alpha)*blend;
    }
  }

  function paint(r:Run,compact:boolean){
    const calm=game.reducedMotion, time=calm?0:r.time, sea=sightOf(game);
    light=beaconLight(r,calm);
    nearest=-1;
    let distance=Infinity;
    for(let i=0;i<lights.length;i++){
      const {root,pool,turn,beams,cold,lit,glint}=lights[i];
      const dx=root.x-r.x,dy=root.y-r.y,d2=dx*dx+dy*dy;
      const on=r.litAt[i]>0;
      root.visible=inSight(sea,root.x,root.y,on?300:96);
      if(!on && d2<distance){nearest=i;distance=d2;}
      if(!root.visible)continue;
      const pulse=calm?0:Math.sin(time*3.8+i);
      cold.visible=!on && r.ember;
      cold.alpha=.78+.2*pulse;
      const age=light?.site===beacons[i]?light.age:Infinity;
      const flare=Math.max(0,Math.min(1,.32+age*6,(.48-age)/.36));
      // Keep the hot core in the diamond while the reflected light spreads
      // later and wider across the water below the foot of the cage.
      lit.visible=pool.visible=on;
      pool.alpha=Math.min(1,.8+.1*pulse+.2*flare);
      pool.scaleX=pool.scaleY=1+.3*flare;
      // A calm screen, and one with a crowd on a slow phone, keep the ring of light and leave the beams out.
      turn.visible=on && !calm && !compact;
      beams.rotation=r.time*21+i*70;
      lit.scaleX=lit.scaleY=1+.42*flare;
      lit.y=29*(lit.scaleY-1);
      lit.alpha=Math.min(1,.92+.08*pulse+.16*flare);
      const wash=Math.max(0,Math.min(1,(age-.07)/.2,(.94-age)/.67));
      glint.scaleX=1+4.2*wash;
      glint.scaleY=1+1.25*wash;
      glint.visible=on && !compact;
      glint.x=calm?0:3*Math.sin(time*3+i);
      glint.alpha=Math.min(1,.46+.38*pulse+.74*wash);
      root.alpha=compact?.64:1;
    }
    guide.visible=r.ember && nearest>=0 && distance>0;
    span=Math.sqrt(distance);
    quiet=calm || compact;
    lift=guide.visible && !calm ? Math.max(0,Math.min(1,1-(span-borrowRadius)/78)) : 0;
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
  return {ready,paint,guideFrom,get lift(){return lift;},get light(){return light;}};
}

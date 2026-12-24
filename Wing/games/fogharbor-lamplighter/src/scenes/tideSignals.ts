import type { PlayGame,Sprite } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { data,enemyOf } from '../data.ts';
import type { Point,Run } from '../state.ts';
import { cream,gold,ink,mist,type } from './paper.ts';
import { inSight,sightOf } from './sight.ts';
import { edgeLayer } from './view.ts';
import { spriteSheetBatch } from './swarm.ts';
import { beacons } from '../beacons.ts';
import { effectTexture } from './effectTexture.ts';

export function makeTideSignals(game:PlayGame,wing:WingContext,layer:Sprite,chrome:Sprite) {
  const scope=game.scope;
  const warnings=game.sprite(undefined,layer);
  let faultBatch:ReturnType<typeof spriteSheetBatch>|undefined;
  // The 240 arrival marks have identical ink. Batch every enemy's actual warning
  // position as a quad, instead of tessellating hundreds of short paths per tick.
  const ready=effectTexture(game,64,16,brush=>{
    brush.strokeStyle='#ffbd78';brush.lineWidth=2.3;brush.lineJoin='round';
    brush.beginPath();brush.moveTo(1,8);brush.lineTo(26,4);brush.lineTo(32,12);brush.lineTo(63,6);brush.stroke();
  }).then(lease=>{
    if(!lease)return;
    if(scope.state!=='open'){lease.release();return;}
    faultBatch=spriteSheetBatch(game,warnings,scope.use(lease),data.rules.foeCap,undefined,true);
  });
  const lines=game.sprite(undefined,layer);
  // During the sparse first tide an arrival can still be behind a HUD plate.
  // Point to its real position until the body itself clears the plate.
  const arrivals=Array.from({length:6},()=>game.sprite(g=>{
    g.lineStyle(2,0x071928).beginFill(0xff9960)
      .moveTo(9,0).lineTo(-6,-7).lineTo(-3,0).lineTo(-6,7).lineTo(9,0).endFill()
      .lineStyle(1.5,0xffdf8b).moveTo(-10,-5).lineTo(-7,0).lineTo(-10,5).endFill();
  },layer));
  const badge=game.sprite(undefined,chrome);
  badge.x=480;badge.visible=false;
  const words=type(game,'',0,0,19,cream,true,badge,'center',3);
  const currentMap=game.sprite(undefined,edgeLayer(game,wing,1,-1,chrome));currentMap.x=806;currentMap.y=100;
  const panel=game.sprite(undefined,currentMap),dot=game.sprite(g=>g.beginFill(gold).drawCircle(0,0,2.8).endFill(),currentMap);
  const m=data.map,maxW=m.width+(m.rings-1)*m.expandWidth,maxH=m.height+(m.rings-1)*m.expandHeight;
  const scale=Math.min(140/maxW,52/maxH);
  let oldRing=0,until=0,clock=0,oldLights=-1;
  let origin:Point|undefined;
  const lanes=game.sprite(g=>{
    g.lineStyle(1.5,0xaff5df,.84);
    for(const side of [-1,1])for(let i=0;i<7;i++){
      const len=58+i*54;
      g.moveTo(side*(len-5),-4).lineTo(side*len,0).lineTo(side*(len-5),4);
      if(i<4)g.moveTo(-4,side*(len-5)).lineTo(0,side*len).lineTo(4,side*(len-5));
    }
    g.endFill();
  },layer);
  lanes.visible=false;
  function announce(message:string,at?:Point) {
    words.text=message;words.scaleX=1;
    const half=Math.max(130,Math.min(330,words.width/2+44));
    words.scaleX=Math.min(1,(half*2-60)/Math.max(1,words.width));
    // Firm under the words, and gone at both ends: the sea stays open beside it.
    const g=badge.graphics.clear();
    for(const side of [-1,1])g.beginLinearGradientFill(0,0,side*half,0,[{offset:0,color:ink,alpha:.95},
      {offset:.62,color:ink,alpha:.86},{offset:1,color:ink,alpha:0}]).drawRect(Math.min(0,side*half),-17,half,34).endFill()
      .beginLinearGradientFill(0,0,side*half,0,[{offset:0,color:gold,alpha:.95},{offset:1,color:gold,alpha:0}])
      .drawRect(Math.min(0,side*half),-17,half,1.4).drawRect(Math.min(0,side*half),15.6,half,1.4).endFill();
    badge.visible=true;badge.alpha=1;until=clock+2.2;
    if(at)origin={x:at.x,y:at.y};
  }
  function update(r:Run,dt:number) {
    clock+=dt;
    const whale=r.bossSpawned&&!r.bossDefeated;
    // The charge of what has evolved hangs beside it, so then the notice stands one line lower.
    const charging=data.evolutions.some(row=>row.chargeSeconds && r.charges[row.weapon]!==undefined);
    currentMap.y=whale?145:100;badge.y=whale?452:game.safe.y+(charging?132:92);
    if(badge.visible){badge.alpha=Math.max(0,Math.min(1,(until-clock)*3));badge.visible=clock<until;}
    const lights=Number(!!r.litAt[0])+2*Number(!!r.litAt[1])+4*Number(!!r.litAt[2])+8*Number(r.ember);
    if(oldRing!==r.ring || oldLights!==lights) {
      oldLights=lights;
      oldRing=r.ring;const g=panel.graphics.clear();
      g.lineStyle(1.2,0xc79c5c,.7).beginRadialGradientFill(0,0,58,[{offset:0,color:0x12394a,alpha:.94},
        {offset:1,color:ink,alpha:.86}]).drawRoundRect(-50,-31,100,62,9).endFill();
      for(let i=m.rings;i>0;i--){
        const w=(m.width+(i-1)*m.expandWidth)*scale,h=(m.height+(i-1)*m.expandHeight)*scale;
        g.lineStyle(i===r.ring?1.4:.7,i===r.ring?0xb9d9c4:0x526967,.95);
        if(i===r.ring)g.beginFill(0x416159,.49);
        g.drawRect(-w/2,-h/2,w,h).endFill();
      }
      for(const landmark of data.landmarks.filter(l=>l.ring<=r.ring)) {
        g.beginFill(mist).lineStyle().drawRect(landmark.x*scale-1,landmark.y*scale-1,2,2).endFill();
      }
      for(let i=0;i<beacons.length;i++){
        const x=beacons[i].x*scale,y=beacons[i].y*scale;
        const on=r.litAt[i]>0;
        g.lineStyle(1.2,on?gold:r.ember?0xe2fff6:mist).beginFill(on?gold:ink)
          .moveTo(x-3,y).lineTo(x,y-4).lineTo(x+3,y).lineTo(x,y+4).lineTo(x-3,y).endFill();
      }
    }
    dot.x=r.x*scale;dot.y=r.y*scale;
    const g=lines.graphics.clear(),sea=sightOf(game),{safe}=game;
    faultBatch?.begin();
    g.lineStyle(1.35,0xffbd78,.9);
    let count=0;
    for(const f of r.foes) {
      if(f.rank)continue;
      if(r.wave===1 && r.foes.length<=18 && count<arrivals.length){
        const x=f.x-game.view.x,y=f.y-game.view.y;
        const top=safe.y+(x>safe.x+safe.width-220?141:94);
        const px=Math.max(safe.x+23,Math.min(safe.x+safe.width-23,x)),py=Math.max(top,Math.min(safe.y+safe.height-55,y));
        if((x-px)**2+(y-py)**2>16**2){
          const mark=arrivals[count++];
          mark.visible=true;mark.x=game.view.x+px;mark.y=game.view.y+py;
          mark.rotation=Math.atan2(y-py,x-px)*180/Math.PI;
          mark.alpha=f.telegraph>0?.67:.94;
        }
      }
      if(!inSight(sea,f.x,f.y,32))continue;
      if(f.telegraph>0){
        const radius=enemyOf(f.kind).radius;
        if(faultBatch)faultBatch.add(f.x,f.y+2,2*radius,8,1,.9);
        else g.moveTo(f.x-radius,f.y+2).lineTo(f.x-3,f.y).lineTo(f.x,f.y+4).lineTo(f.x+radius,f.y+1);
        if(f.formationAt && !origin && f.slotIndex!==undefined) {
          const slot=data.formationSlots[f.slotIndex];origin={x:f.x-slot.x,y:f.y-slot.y};
        }
      }else if(f.action==='windup' && f.targetX!==undefined && f.targetY!==undefined) {
        const spec=enemyOf(f.kind),jelly=spec.behaviorId==='jelly';
        const reach=jelly?spec.shotRange!:spec.dashDuration!*spec.dashSpeed!;
        const tx=f.x+(f.dashX??0)*reach,ty=f.y+(f.dashY??0)*reach;
        g.lineStyle(1.5,jelly?0xf3b0dc:0xffa476,.8).moveTo(f.x,f.y).lineTo(tx,ty).endFill()
          .drawCircle(tx,ty,jelly?5:3).endFill().lineStyle(1.35,0xffbd78,.9);
      }
    }
    g.endFill();
    for(let i=count;i<arrivals.length;i++)arrivals[i].visible=false;
    faultBatch?.finish();
    for(const shot of r.shots) {
      if(!inSight(sea,shot.x,shot.y,20))continue;
      g.lineStyle(2,0xf8abcf,.96).drawCircle(shot.x,shot.y,shot.radius+2).endFill()
        .lineStyle(1,0xffe2cc,.87).moveTo(shot.x,shot.y).lineTo(shot.x-shot.vx*.08,shot.y-shot.vy*.08).endFill();
    }
    const age=r.time-r.lastFormationAt;
    lanes.visible=!!origin && r.lastFormationAt>0 && age>=0 && age<1.65;
    if(lanes.visible && origin){lanes.x=origin.x;lanes.y=origin.y;lanes.alpha=Math.min(1,(1.65-age)*2);}
  }
  return {ready,update,announce,dim(value:number){currentMap.alpha=1-value;badge.visible=badge.visible&&value<.65;}};
}

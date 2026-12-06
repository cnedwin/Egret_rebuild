import type { PlayGame,Sprite } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { data,enemyOf } from '../data.ts';
import type { Point,Run } from '../state.ts';
import { cream,gold,ink,mist,type } from './paper.ts';
import { spriteSheetBatch } from './swarm.ts';
import { effectTexture } from './effectTexture.ts';

export function makeTideSignals(game:PlayGame,wing:WingContext,layer:Sprite) {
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
  const badge=game.sprite(undefined,game.ui);
  badge.x=480;badge.y=83;badge.visible=false;
  const words=type(game,'',0,0,15,cream,true,badge,'center');
  const currentMap=game.sprite(undefined,game.ui);currentMap.x=810;currentMap.y=96;
  const panel=game.sprite(undefined,currentMap),dot=game.sprite(g=>g.beginFill(gold).drawCircle(0,0,2.8).endFill(),currentMap);
  const m=data.map,maxW=m.width+(m.rings-1)*m.expandWidth,maxH=m.height+(m.rings-1)*m.expandHeight;
  const scale=Math.min(140/maxW,52/maxH);
  let oldRing=0,until=0,clock=0;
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
    const glyphs=Array.from(message).reduce((total,char)=>total+(/[\u3400-\u9fff]/.test(char)?16:8),0);
    const half=Math.max(103,Math.min(255,glyphs/2+17));
    badge.graphics.clear().beginFill(ink,.96).lineStyle(1,0xc2985c,.85)
      .moveTo(-half,-14).lineTo(half,-14).lineTo(half-6,14).lineTo(6-half,14).lineTo(-half,-14).endFill();
    words.scaleX=Math.min(1,(half*2-24)/Math.max(1,glyphs));
    words.text=message;badge.visible=true;badge.alpha=1;until=clock+2.2;
    if(at)origin={x:at.x,y:at.y};
  }
  function update(r:Run,dt:number) {
    clock+=dt;
    const whale=r.bossSpawned&&!r.bossDefeated;
    currentMap.y=whale?141:96;badge.y=whale?463:83;
    if(badge.visible){badge.alpha=Math.max(0,Math.min(1,(until-clock)*3));badge.visible=clock<until;}
    if(oldRing!==r.ring) {
      oldRing=r.ring;const g=panel.graphics.clear();
      g.lineStyle(1,0x7a7864,.72).beginFill(ink,.89).drawRoundRect(-48,-30,96,60,4).endFill();
      for(let i=m.rings;i>0;i--){
        const w=(m.width+(i-1)*m.expandWidth)*scale,h=(m.height+(i-1)*m.expandHeight)*scale;
        g.lineStyle(i===r.ring?1.4:.7,i===r.ring?0xb9d9c4:0x526967,.95);
        if(i===r.ring)g.beginFill(0x416159,.49);
        g.drawRect(-w/2,-h/2,w,h).endFill();
      }
      for(const landmark of data.landmarks.filter(l=>l.ring<=r.ring)) {
        g.beginFill(mist).lineStyle().drawRect(landmark.x*scale-1,landmark.y*scale-1,2,2).endFill();
      }
    }
    dot.x=r.x*scale;dot.y=r.y*scale;
    const g=lines.graphics.clear();
    faultBatch?.begin();
    g.lineStyle(1.35,0xffbd78,.9);
    for(const f of r.foes) {
      if(f.rank)continue;
      if(f.x<game.view.x-32 || f.x>game.view.x+992 || f.y<game.view.y-32 || f.y>game.view.y+572)continue;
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
    faultBatch?.finish();
    for(const shot of r.shots) {
      if(shot.x<game.view.x-20 || shot.x>game.view.x+980 || shot.y<game.view.y-20 || shot.y>game.view.y+560)continue;
      g.lineStyle(2,0xf8abcf,.96).drawCircle(shot.x,shot.y,shot.radius+2).endFill()
        .lineStyle(1,0xffe2cc,.87).moveTo(shot.x,shot.y).lineTo(shot.x-shot.vx*.08,shot.y-shot.vy*.08).endFill();
    }
    const age=r.time-r.lastFormationAt;
    lanes.visible=!!origin && r.lastFormationAt>0 && age>=0 && age<1.65;
    if(lanes.visible && origin){lanes.x=origin.x;lanes.y=origin.y;lanes.alpha=Math.min(1,(1.65-age)*2);}
  }
  return {ready,update,announce,dim(value:number){currentMap.alpha=1-value;badge.visible=badge.visible&&value<.65;}};
}

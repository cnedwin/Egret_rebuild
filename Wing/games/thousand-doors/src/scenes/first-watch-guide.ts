import { moment } from '../telemetry.ts';
import type { PlayGame } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { gameRows, content } from '../data.ts';
import { state } from '../state.ts';
import { uiFont } from './street.ts';

interface GuideCopy {
  id:string; regionZh:string; regionEn:string; steerZh:string; steerEn:string;
  advanceZh:string; advanceEn:string; movingZh:string; movingEn:string;
}
export function firstWatchGuide(game:PlayGame,w:WingContext,manual:boolean) {
  const copy=gameRows<GuideCopy>(w,'strings').find(row=>row.id==='hintDrag')!;
  const words=(zh:string,en:string)=>w.language==='en'?en:zh;
  const cueY=570;
  const band=game.sprite(g=>{
    g.lineStyle(1.5,0xf5c56e,.78).beginFill(0x5f553c,.19).drawRoundRect(22,489,406,136,12).endFill();
    for(const side of [-1,1]) {
      const x=225+side*75;
      g.lineStyle(2,0xffde97,.9).moveTo(x-side*18,cueY).lineTo(x,cueY)
        .lineTo(x-side*6,cueY-5).moveTo(x,cueY).lineTo(x-side*6,cueY+5);
    }
  },game.world);
  const tag=game.sprite(g=>g.beginFill(0x172235,.95).drawRoundRect(-54,-13,108,26,5).endFill(),band);
  tag.x=225;tag.y=cueY;
  const caption=game.text(words(copy.regionZh,copy.regionEn),{x:0,y:0,size:18,color:0xffde97,bold:true,
    align:'center',baseline:'middle',layer:tag,fontFamily:uiFont});
  const next=game.sprite(undefined,game.world);
  band.visible=next.visible=false;
  // Earlier saves recorded a launch here, even when the thumb never moved.
  let sawDrag=!manual || w.save.get('steeredWithThumb',false);
  let sawLine=!manual || w.save.get('learnedLastShot',false);
  const steering=()=>!sawDrag && state.ammoSpent>=1 && state.phase==='aim';
  const lastShot=()=>!sawLine && state.ammo===1 && state.phase==='aim' && state.enemies.some(e=>e.hp>0);
  let lastRow='', warnedOnRelease=false;
  function learned(step:string) {
    w.commercial.track('tutorial_step',moment({step}));
    if(sawDrag && sawLine) w.commercial.track('tutorial_complete',moment({step}));
  }
  return {
    message:()=>lastShot()?words(copy.advanceZh,copy.advanceEn):steering()?words(copy.steerZh,copy.steerEn):'',
    moving:()=>words(copy.movingZh,copy.movingEn),
    steered(){
      if(steering()) {sawDrag=true;w.save.set('steeredWithThumb',true);learned('steer');}
    },
    released(){warnedOnRelease=next.visible;},
    advanced(){if(warnedOnRelease && !sawLine) {sawLine=true;w.save.set('learnedLastShot',true);learned('advance');}},
    steering,lastShot,
    draw(ready:boolean){
      band.visible=ready && steering();
      if(band.visible) caption.text=words(copy.regionZh,copy.regionEn);
      next.visible=ready && lastShot();
      if(!next.visible) return;
      const {rowY,rowPitch,columnX,gateRow}=content.rules;
      const lead=Math.max(...state.enemies.filter(e=>e.hp>0).map(e=>e.row));
      const row=Math.min(gateRow,lead+1), y=rowY+rowPitch*row;
      const stamp=row+'/'+state.enemies.length;
      if(stamp===lastRow)return;
      lastRow=stamp;
      const g=next.graphics;g.clear();
      g.lineStyle(1.5,0xffcf7d,.92);
      for(let x=columnX[0]-19;x<columnX[columnX.length-1]+15;x+=15) g.moveTo(x,y+6).lineTo(x+8,y+6);
      for(const enemy of state.enemies.filter(e=>e.row===lead && e.hp>0)){
        const x=columnX[enemy.col];
        g.moveTo(x,y-13).lineTo(x,y).lineTo(x-5,y-5).moveTo(x,y).lineTo(x+5,y-5);
      }
    }
  };
}

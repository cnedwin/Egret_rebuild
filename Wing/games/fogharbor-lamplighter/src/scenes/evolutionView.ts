import { evolutionCamera } from '../evolutions.ts';
import type { PlayGame, Sprite } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { data, maxWeaponLevel } from '../data.ts';
import type { CombatEvent } from '../rules.ts';
import type { Point, Run } from '../state.ts';
import type { GearArt } from './gearArt.ts';
import { art, cream, gold, ink, type } from './paper.ts';
import { dischargeTrace } from './dischargeTrace.ts';
import { effectTexture } from './effectTexture.ts';
import { spriteSheetBatch } from './swarm.ts';
import { backdrop, pictureLayer } from './view.ts';

const jade=0x94f8e1,tau=Math.PI*2;
const clamp=(v:number)=>Math.max(0,Math.min(1,v));

export function makeEvolutionView(game:PlayGame,w:WingContext,assets:GearArt,lens:Sprite,plate:Sprite,light:Sprite){
  const overlay=game.sprite(undefined,game.ui);
  const shade=backdrop(game,w,(g,s)=>g.beginFill(0x07191e,.73).drawRect(s.x,s.y,s.width,s.height).endFill(),plate);
  const paper=art(game,w,'evolve-print',480,270,960,540,pictureLayer(game,w,plate));
  const engraving=game.sprite(undefined,overlay),tools=game.sprite(undefined,overlay);
  // What the two tools become is a light of its own: a warm ring behind it and a glow along its real outline.
  const dawn=game.sprite(g=>g.beginRadialGradientFill(0,0,190,[{offset:0,color:0xffbb52,alpha:.85},
    {offset:.4,color:0xffbb52,alpha:.3},{offset:1,color:0xffbb52,alpha:0}]).drawCircle(0,0,190).endFill(),tools);
  dawn.blendMode='add';
  const first=game.sprite(undefined,tools),second=game.sprite(undefined,tools),seal=game.sprite(undefined,tools);
  seal.renderEffect={glow:{color:0xffd58a,alpha:.95,blur:14,strength:1.7}};
  const banner=game.sprite(g=>{
    for(const side of [-1,1]){
      g.beginLinearGradientFill(0,0,side*330,0,[{offset:0,color:ink,alpha:.97},{offset:.6,color:ink,alpha:.86},
        {offset:1,color:ink,alpha:0}]).drawRect(Math.min(0,side*330),-44,330,88).endFill();
      for(const y of [-44,42.4])g.beginLinearGradientFill(0,0,side*330,0,[{offset:0,color:gold},{offset:1,color:gold,alpha:0}])
        .drawRect(Math.min(0,side*330),y,330,1.6).endFill();
    }
  },overlay);
  banner.x=480;banner.y=414;
  const name=type(game,'',0,-15,44,0xffe6ac,true,banner,'center',5);
  const pair=type(game,'',0,25,19,gold,false,banner,'center',3);
  const spoken=type(game,'',480,348,20,cream,true,overlay,'center',3);
  const halo=game.sprite(undefined,light),network=game.sprite(undefined,light);
  const trace=dischargeTrace(game,network,5*(data.rules.foeCap+data.encounters.length));
  const marksLayer=game.sprite(undefined,light),scope=game.scope;
  let targetMarks:ReturnType<typeof spriteSheetBatch>|undefined;
  const marksReady=effectTexture(game,16,12,brush=>{
    brush.strokeStyle='#ecc982';brush.lineWidth=2;brush.lineJoin='round';
    brush.beginPath();brush.moveTo(2,10);brush.lineTo(8,2);brush.lineTo(14,10);brush.stroke();
  }).then(lease=>{
    if(!lease)return;
    if(scope.state!=='open'){lease.release();return;}
    targetMarks=spriteSheetBatch(game,marksLayer,scope.use(lease),32);
  });
  const loaded=Promise.all([paper,trace.ready,marksReady]);
  let gearReady=false;
  void assets.ready.then(()=>{gearReady=true;});
  let inkKey='',drawn=0,serial=-1,lastHit=-5,now=0,lastPulseMode:'chain'|'wave'='chain';
  let lastCenter:Point={x:0,y:0};
  const printed=new Map<string,{weapon:Sprite;passive:Sprite;seal:Sprite}>();
  overlay.visible=plate.visible=false;
  function clearNetwork(){
    trace.clear();
    drawn=0;
  }
  function record(e:CombatEvent){
    if(game.reducedMotion)return;
    if(e.type==='pulseRelease'){
      clearNetwork();serial=e.castId??-1;
      lastPulseMode=data.weapons.find(row=>row.id===e.weapon)?.kind==='chain'?'chain':'wave';
      lastCenter={x:e.x,y:e.y};lastHit=now;
    }
    if(e.type!=='pulseHit')return;
    if(serial!==e.castId){clearNetwork();serial=e.castId??-1;}
    if(drawn && now>lastHit)trace.fadeOlder(Math.exp(-5*(now-lastHit)));
    lastHit=now;
    if(lastPulseMode==='chain'){
      const ax=e.fromX??lastCenter.x,ay=e.fromY??lastCenter.y-6,bx=e.x,by=e.y-5;
      const dx=bx-ax,dy=by-ay,dist=Math.hypot(dx,dy)||1;
      const bend=Math.sin((e.targetId??0)*1.78)*Math.min(13,dist*.2);
      const mx=ax+dx*.41-dy*bend/dist,my=ay+dy*.41+dx*bend/dist;
      const tx=ax+dx*.66+dy*bend*.34/dist,ty=ay+dy*.66-dx*bend*.34/dist;
      // A bend shorter than one lit stroke adds overlapping triangles at dense targets.
      if(dist<16)trace.line(ax,ay,bx,by,4.8);
      else if(dist<53){trace.line(ax,ay,mx,my,4.8);trace.line(mx,my,bx,by,4.8);}
      else {trace.line(ax,ay,mx,my,4.8);trace.line(mx,my,tx,ty,4.8);trace.line(tx,ty,bx,by,4.8);}
    }
    if(drawn%3===0){
      trace.line(e.x-4,e.y-5,e.x+2,e.y-11,2);trace.line(e.x+3,e.y-5,e.x+7,e.y-8,1.7);
    }
    drawn++;
  }
  function prepare(run:Run) {
    const scene=run.evolutionScene;
    if(!scene || !gearReady)return;
    const row=data.evolutions.find(e=>e.id===scene.evolution);
    if(!row)return;
    if(inkKey===row.id)return;
    inkKey=row.id;
    for(const group of printed.values()){group.weapon.visible=group.passive.visible=group.seal.visible=false;}
    const weapon=data.weapons.find(e=>e.id===row.weapon)!,passive=data.passives.find(e=>e.id===row.passive)!;
    let group=printed.get(row.id);
    if(!group){
      group={weapon:game.sprite(undefined,first),passive:game.sprite(undefined,second),seal:game.sprite(undefined,seal)};
      assets.place(weapon.slot,group.weapon,0,0,93);assets.place(passive.slot,group.passive,0,0,93);
      assets.place(row.slot,group.seal,0,0,150);printed.set(row.id,group);
    }
    group.weapon.visible=group.passive.visible=group.seal.visible=true;
    name.text=row[w.language];pair.text=weapon[w.language]+' '+(maxWeaponLevel(weapon.id)===5?'V':maxWeaponLevel(weapon.id))+'   ×   '+passive[w.language];
    spoken.text=data.voiceLines.find(line=>line.id===run.characterId+'-fuse')?.[w.language]??'';
  }
  function update(run:Run,clock:number){
    now=clock;
    const calm=game.reducedMotion;
    const scene=run.evolutionScene,t=scene?.elapsed??2;
    const {zoom,focus}=evolutionCamera(t,calm || !scene);
    lens.scaleX=lens.scaleY=zoom;
    lens.x=run.x*(1-zoom);
    // Hold the keeper below the seal, above the type, even when a camera boundary is close.
    lens.y=(run.y-14)*(1-zoom)+(calm?0:(285-(run.y-14-game.view.y))*.9*focus);
    const envelope=scene && !calm?clamp(t/.12)*clamp((.83-t)/.15):0;
    overlay.visible=!!scene;plate.visible=envelope>0;
    if(scene){
      prepare(run);
      plate.scaleX=plate.scaleY=1/zoom;
      plate.x=(game.view.x-lens.x)/zoom;plate.y=(game.view.y-lens.y)/zoom;
      plate.alpha=envelope*.94;shade.alpha=.8;
      const p=clamp((t-.04)/.34),merge=p*p*(3-2*p),reveal=clamp((t-.29)/.14);
      const cx=480,cy=172;
      first.x=cx-158*(1-merge);second.x=cx+158*(1-merge);
      first.y=second.y=cy;first.rotation=calm?0:12*(1-merge);second.rotation=-first.rotation;
      first.alpha=second.alpha=(1-reveal)*envelope;
      seal.x=dawn.x=cx;seal.y=dawn.y=cy;seal.scaleX=seal.scaleY=calm?1:.8+.2*reveal;seal.alpha=reveal*envelope;
      dawn.alpha=calm?.5:reveal*envelope;dawn.scaleX=dawn.scaleY=calm?1:.55+.45*reveal;
      if(calm){first.alpha=second.alpha=0;seal.alpha=1;}
      const g=engraving.graphics.clear();
      if(envelope>0){
        for(let i=0;i<24;i++){
          const a=i*tau/24;
          const r=87+(1-merge)*19;
          g.lineStyle(i%3?1:2,i%3?jade:gold,envelope*(i%3?.48:.94))
            .moveTo(cx+r*Math.cos(a),cy+r*Math.sin(a)).lineTo(cx+(r+(i%3?4:9))*Math.cos(a),cy+(r+(i%3?4:9))*Math.sin(a)).endFill();
        }
        for(const dir of [-1,1])g.lineStyle(1.3,jade,envelope*.72)
          .moveTo(cx+dir*91,cy).lineTo(cx+dir*165,cy).lineTo(cx+dir*184,cy-16).lineTo(cx+dir*278,cy-16).endFill();
        g.lineStyle(1.2,gold,.9*envelope).drawCircle(cx,cy,83).endFill();
      }
      banner.alpha=calm?1:clamp((t-.10)/.16)*clamp((data.rules.evolutionEnd-t)/.24);
      spoken.alpha=calm?1:envelope*clamp((t-.26)/.1);
    }
    const g=halo.graphics.clear(),pulse=run.discharge;
    marksLayer.visible=pulse?.stage==='windup';
    if(pulse && (!calm || pulse.stage==='windup')){
      lastPulseMode=pulse.mode;lastCenter={x:pulse.centerX,y:pulse.centerY};
      const wind=pulse.stage==='windup',progress=clamp(pulse.elapsed/(wind?data.rules.chargeWindup:data.rules.chargeSweep));
      if(wind){
        const sign=calm?32:24+66*progress;
        g.lineStyle(2.4,gold,.94).drawCircle(pulse.originX,pulse.originY,sign).endFill()
          .lineStyle(1,jade,.71).drawCircle(pulse.originX,pulse.originY,sign+7).endFill();
        // Charged stars rest on real targets, leaving the formation and its escape lanes visible.
        const marks=run.foes.filter(f=>f.hp>0 && f.telegraph<=0 && Math.abs(f.x-pulse.centerX)<=480 && Math.abs(f.y-pulse.centerY)<=270);
        const stride=Math.max(1,Math.ceil(marks.length/32));
        targetMarks?.begin();
        if(!targetMarks)g.lineStyle(1,gold,.68);
        for(let i=0;i<marks.length;i+=stride){
          const p=marks[i];
          if(targetMarks)targetMarks.add(p.x,p.y-10,8,6,1,.68);
          else g.moveTo(p.x-3,p.y-8).lineTo(p.x,p.y-12).lineTo(p.x+3,p.y-8);
        }
        if(targetMarks)targetMarks.finish();else g.endFill();
      }else{
        const radius=4+596*progress;
        g.lineStyle(pulse.mode==='wave'?7:1.8,pulse.mode==='wave'?gold:jade,.84)
          .drawCircle(pulse.centerX,pulse.centerY,radius).endFill();
        if(pulse.mode==='wave')g.lineStyle(1.6,cream,.92).drawCircle(pulse.centerX,pulse.centerY,Math.max(2,radius-10)).endFill();
      }
    }
    if(calm){network.visible=false;if(serial>=0)clearNetwork();serial=-1;}
    else if(serial>=0){
      trace.flush();
      network.alpha=clamp(1-(now-lastHit)/.20)**1.5;network.visible=network.alpha>0;
    }
    return envelope;
  }
  return {loaded,update,record};
}

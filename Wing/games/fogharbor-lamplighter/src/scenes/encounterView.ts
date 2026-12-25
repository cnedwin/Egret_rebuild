import { actorArt } from '../actorArt.ts';
import { createSharedMaterial2D, type Graphics, type PlayGame, type Sprite } from '@egret/2d';
import type { ShaderFilter2D } from '@egret/engine/shader2d';
import type { WingContext } from '@egret/wing/runtime';
import { data, enemyOf } from '../data.ts';
import type { Hazard, Run } from '../state.ts';
import { cream, gold, ink, mist, type } from './paper.ts';
import type { Readings } from './readings.ts';
import { inSight, sightOf } from './sight.ts';
import { edgeLayer } from './view.ts';
import { lampShaders } from './lampShaders.ts';

const rust=0xf08051, foam=0xa8e9d6, flare=0xffda81;
const light=createSharedMaterial2D({light:[1,.97,.85,1],dark:[.93,.86,.75]});
const tau=Math.PI*2;

function drawHazard(g:Graphics,h:Hazard,enraged:boolean) {
  const active=h.phase==='active', color=active?flare:rust;
  const opacity=active?.92:.66+.28*h.progress;
  const xy=(ahead:number,side:number)=>({x:h.x+h.dx*ahead-h.dy*side,y:h.y+h.dy*ahead+h.dx*side});
  if(h.kind==='claw'){
    const a=Math.atan2(h.dy,h.dx),lo=a-h.angle/2,hi=a+h.angle/2;
    g.lineStyle(2,color,opacity).beginFill(color,active?.34:.19).moveTo(h.x,h.y)
      .lineTo(h.x+h.radius*Math.cos(lo),h.y+h.radius*Math.sin(lo)).drawArc(h.x,h.y,h.radius,lo,hi).lineTo(h.x,h.y).endFill();
    for(const dir of [lo,hi]){
      const d=h.radius*.75;g.lineStyle(3,cream,opacity).moveTo(h.x+d*Math.cos(dir),h.y+d*Math.sin(dir))
        .lineTo(h.x+h.radius*Math.cos(dir),h.y+h.radius*Math.sin(dir)).endFill();
    }
    return;
  }
  if(h.kind==='hollow'||h.kind==='breath'){
    const r=h.radius,inner=Math.max(1,r-h.band/2),outer=r+h.band/2;
    g.lineStyle(h.band,color,active?.43:.24).drawCircle(h.x,h.y,r).endFill()
      .lineStyle(1.8,color,opacity).drawCircle(h.x,h.y,inner).drawCircle(h.x,h.y,outer).endFill();
    if(h.kind==='breath'&&!active)g.lineStyle(1,foam,.52).drawCircle(h.x,h.y,h.endRadius+h.band/2).endFill();
    for(let i=0;i<12;i++){
      const a=i*tau/12;
      g.lineStyle(enraged?3:1.5,cream,.86).moveTo(h.x+outer*Math.cos(a),h.y+outer*Math.sin(a))
        .lineTo(h.x+(outer+5)*Math.cos(a),h.y+(outer+5)*Math.sin(a)).endFill();
      if(enraged)g.moveTo(h.x+outer*Math.cos(a+.045),h.y+outer*Math.sin(a+.045))
        .lineTo(h.x+(outer+5)*Math.cos(a+.045),h.y+(outer+5)*Math.sin(a+.045)).endFill();
    }
    return;
  }
  const offsets=h.kind==='lanes'?[-(h.gap+h.width)/2,(h.gap+h.width)/2]:[0];
  for(const offset of offsets){
    const half=h.width/2;
    const a=xy(0,offset-half),b=xy(h.length,offset-half),c=xy(h.length,offset+half),d=xy(0,offset+half);
    g.lineStyle(1.8,color,opacity).beginFill(color,active&&h.kind!=='sweep'?.09:active?.37:.19).moveTo(a.x,a.y).lineTo(b.x,b.y).lineTo(c.x,c.y).lineTo(d.x,d.y).lineTo(a.x,a.y).endFill();
    if(active&&h.kind!=='sweep'){
      const front=h.progress*h.length,p=xy(front,offset-half),q=xy(front,offset+half);
      g.lineStyle(4,cream,.98).moveTo(p.x,p.y).lineTo(q.x,q.y).endFill();
    }
    for(let k=20;k<h.length-6;k+=36){
      const p=xy(k,offset-half),q=xy(k+6,offset-half+6),u=xy(k,offset+half),v=xy(k+6,offset+half-6);
      g.lineStyle(2,color,opacity).moveTo(p.x,p.y).lineTo(q.x,q.y).moveTo(u.x,u.y).lineTo(v.x,v.y).endFill();
      if(enraged){const t=xy(k+6,offset-half),s=xy(k+12,offset-half+6);g.moveTo(t.x,t.y).lineTo(s.x,s.y).endFill();}
    }
  }
  if(h.kind==='lanes'){
    for(let k=12;k<h.length;k+=32){const p=xy(k-4,-3),q=xy(k,0),s=xy(k-4,3);
      g.lineStyle(1.5,foam,.9).moveTo(p.x,p.y).lineTo(q.x,q.y).lineTo(s.x,s.y).endFill();}
  }
}

function emblem(g:Graphics,id:string){
  g.beginFill(ink,.96).lineStyle(1,gold).moveTo(0,-8).lineTo(8,0).lineTo(0,8).lineTo(-8,0).lineTo(0,-8).endFill();
  g.lineStyle(1.5,cream);
  if(id==='barge')g.moveTo(-4,-3).lineTo(-2,2).lineTo(1,3).lineTo(4,-3);
  else if(id==='prow')g.moveTo(-4,3).lineTo(0,-4).lineTo(4,3);
  else if(id==='helm')g.drawCircle(0,0,3);
  else g.moveTo(-4,1).lineTo(1,-3).moveTo(-1,3).lineTo(4,-1);
  g.endFill();
}

export function makeEncounterView(game:PlayGame,wing:WingContext,floor:Sprite,bodies:Sprite,chrome:Sprite,readings:Readings) {
  const charts=game.sprite(undefined,floor);
  const actors=new Map<string,Sprite>(), plates=new Map<string,Sprite>();
  const slotsById=new Map<number,Sprite>(), pouchSprites=new Map<number,Sprite>();
  for(const e of data.encounters){
    const width=enemyOf(e.enemy).artWidth??80;
    const actor=actorArt(wing,enemyOf(e.enemy).slot,{layer:bodies,width,height:width*(e.rank==='boss'?160/256:128/144),label:e[wing.language],role:'enemy',fallbackDraw:()=>{}});
    actor.visible=false;actors.set(e.id,actor);
    if(e.rank==='elite'){
      const plate=game.sprite(undefined,bodies);plate.visible=false;
      const seal=game.sprite(g=>emblem(g,e.id),plate);seal.x=-26;seal.y=1;
      type(game,e[wing.language],4,-10,17,cream,true,plate,'center',3);
      plates.set(e.id,plate);
    }
  }
  const belly=wing.slot2d('boss-whale-belly',{layer:bodies,width:180,height:112.5,label:wing.text('whale.exposed'),role:'enemy',fallbackDraw:()=>{}});
  belly.visible=false;
  const head=edgeLayer(game,wing,0,-1,chrome);
  const strip=game.sprite(g=>g.lineStyle(1.2,0xc79c5c,.95).beginLinearGradientFill(0,74,0,108,[
    {offset:0,color:0x2a1d1c,alpha:.95},{offset:1,color:ink,alpha:.95}])
    .moveTo(13,74).lineTo(947,74).lineTo(939,108).lineTo(21,108).lineTo(13,74).endFill(),head);
  const name=type(game,'',30,86,18,cream,true,strip,'left',3);
  const health=game.sprite(undefined,strip);
  const value=readings.add(strip,928,86,18,cream,'right');
  const intent=type(game,'',478,86,18,gold,false,strip,'center',3);
  strip.visible=false;
  const positionMarker=game.sprite(undefined,chrome);
  const clockMarks=game.sprite(undefined,head);
  let lastClock='',lastHp=-1;
  // A strong enemy that was beaten stays for a second while the mist takes it.
  const falling=new Map<Sprite,number>();
  const rims=new Map<Sprite,ShaderFilter2D>();
  /** A rim that grows with the wind-up says how close the strike is, without hiding the figure or the mark on the sea. */
  function warn(actor:Sprite,hazard:Hazard|undefined) {
    const shaders=lampShaders(game);
    if(!hazard || !shaders){if(actor.filters)actor.filters=null;return;}
    let rim=rims.get(actor);
    if(!rim)rims.set(actor,rim=shaders.rim(rust));
    rim.uniforms.strength=hazard.phase==='active'?1:.2+.8*Math.min(1,hazard.elapsed/Math.max(.01,hazard.windupDuration));
    if(!actor.filters)actor.filters=[rim];
  }
  function paint(r:Run,dt=0) {
    const g=charts.graphics.clear(),sea=sightOf(game),{safe}=game;positionMarker.graphics.clear();
    for(const a of actors.values()) a.visible=false;
    for(const p of plates.values())p.visible=false;
    for(const p of pouchSprites.values())p.visible=false;
    belly.visible=false;strip.visible=false;slotsById.clear();
    const clockKey=r.eliteKills+'/'+!!r.bossSpawned+'/'+!!r.bossDefeated+'/'+r.wave;
    if(clockKey!==lastClock){
      lastClock=clockKey;const ticks=clockMarks.graphics.clear();
      data.encounters.forEach((e,i)=>{
        const x=456+i*12,c=r.time+.00001>=e.at?gold:0x738982;
        ticks.lineStyle(1,c,1).beginFill(ink,.94);
        if(e.rank==='elite')ticks.moveTo(x,64).lineTo(x+3,67).lineTo(x,70).lineTo(x-3,67).lineTo(x,64);
        else ticks.moveTo(x-5,65).lineTo(x,68).lineTo(x+5,65).lineTo(x,71).lineTo(x-5,65);
        ticks.endFill();
      });
    }
    for(const bag of r.bags){
      if(bag.kind==='coin' || !inSight(sea,bag.x,bag.y,30))continue;
      let p=pouchSprites.get(bag.id);
      if(!p){
        const row=data.pickups.find(row=>row.id===bag.pickup);
        if(!row)continue;
        const size=row.size;
        p=actorArt(wing,row.slot,{label:row[wing.language],layer:bodies,width:size,height:size,role:'pickup',fallbackDraw:()=>{}});
        pouchSprites.set(bag.id,p);
      }
      p.visible=true;p.x=bag.x;p.y=bag.y-5;
      g.lineStyle(1.3,gold,.78).drawEllipse(bag.x-12,bag.y-3,24,7).endFill();
    }
    for(const f of r.foes){
      if(!f.rank || !f.encounterId)continue;
      const e=data.encounters.find(row=>row.id===f.encounterId);
      if(!e)continue;
      const boss=e.rank==='boss',exposed=f.action==='exposed',width=enemyOf(e.enemy).artWidth??80;
      const actor=exposed&&boss?belly:actors.get(e.id)!;
      const x=f.x-game.view.x,y=f.y-game.view.y;
      actor.visible=inSight(sea,f.x,f.y,100);actor.x=f.x;actor.y=f.y-(boss?17:10);
      actor.scaleX=f.facing*(1+Math.sin(r.time*2.8)*.012);actor.scaleY=1+Math.cos(r.time*3.3)*.024;
      actor.alpha=f.telegraph>0?.6:1;
      const struck=f.flash>0,flash=struck?lampShaders(game)?.flash??null:null;
      actor.sharedMaterial=struck&&!flash?light:null;actor.material=flash;
      if(flash)actor.setShaderParameter('amount',.3+.4*Math.min(1,f.flash/data.rules.hitFlash));
      warn(actor,f.hazard);
      slotsById.set(f.id,actor);
      if(f.hazard)drawHazard(g,f.hazard,boss&&f.hp<(f.maxHp??2400)/2);
      g.lineStyle(1,boss?gold:mist,.55).drawEllipse(f.x-width*.29,f.y-3,width*.58,9).endFill();
      if(exposed)g.lineStyle(2,flare,.9).drawEllipse(f.x-45,f.y-10,90,22).endFill();
      if(!boss){
        const p=plates.get(e.id)!;p.visible=actor.visible;p.x=f.x;p.y=f.y-width*.48-11;
        p.graphics.clear().beginFill(ink,.94).drawRect(-18,0,48,4).endFill()
          .beginFill(gold).drawRect(-17,1,46*f.hp/(f.maxHp??1),2).endFill();
        continue;
      }
      strip.visible=true;name.text=e[wing.language];
      if(lastHp!==f.hp){
        lastHp=f.hp;value.text=f.hp+' / '+f.maxHp;
        const share=f.hp/(f.maxHp??2400),furious=share<.5;
        health.graphics.clear().beginFill(0x231c1b).drawRoundRect(31,97,896,7,6).endFill();
        if(share>.004)health.graphics.beginLinearGradientFill(31,0,927,0,furious
          ? [{offset:0,color:0xb5301f},{offset:1,color:0xff9a62}]
          : [{offset:0,color:0xc4731f},{offset:1,color:0xffe09a}]).drawRoundRect(31,97,896*share,7,6).endFill();
        for(let i=1;i<8;i++)health.graphics.beginFill(ink,.75).drawRect(31+112*i,97,1.2,7).endFill();
      }
      const move=e.moves.find(m=>m.kind===f.hazard?.kind);
      const cue=exposed?wing.text('whale.exposed'):move?move[wing.language]+' · '+(wing.language==='zh'?move.hintZh:move.hintEn):'';
      if(intent.text!==cue)intent.text=cue;
      const edgeX=safe.x+safe.width-24,edgeY=safe.y+safe.height-30;
      if(x<safe.x+20||x>edgeX+4||y<safe.y+35||y>edgeY+6){
        const px=Math.max(safe.x+24,Math.min(edgeX,x)),py=Math.max(safe.y+124,Math.min(edgeY,y));
        const a=Math.atan2(y-py,x-px),dx=Math.cos(a),dy=Math.sin(a);
        positionMarker.graphics.lineStyle(2,cream).beginFill(gold,.94).moveTo(px+8*dx,py+8*dy)
          .lineTo(px-6*dx-5*dy,py-6*dy+5*dx).lineTo(px-6*dx+5*dy,py-6*dy-5*dx).lineTo(px+8*dx,py+8*dy).endFill();
      }
    }
    sink(dt);
  }
  function sink(dt:number) {
    for(const [actor,age] of falling) {
      const next=age+dt/1.1;
      actor.visible=next<1;
      if(next<1){falling.set(actor,next);actor.setShaderParameter('progress',next);actor.y-=dt*9;continue;}
      falling.delete(actor);actor.material=null;
      for(const name of ['grain','progress'])actor.setShaderParameter(name,undefined);
    }
  }
  function act(id:number|undefined,move:'attack'|'hit'|'die'){
    const actor=id===undefined?undefined:slotsById.get(id);if(actor?.visible)wing.act(actor,move);
  }
  /** Leaves the figure of a beaten enemy where it stood. */
  function fall(id:number|undefined) {
    const actor=id===undefined?undefined:slotsById.get(id),mist=lampShaders(game)?.mist;
    if(!actor?.visible || !mist || game.reducedMotion)return;
    actor.filters=null;actor.sharedMaterial=null;actor.material=null;actor.alpha=1;
    actor.setShaderParameter('amount',undefined);
    actor.material=mist;
    actor.setShaderParameter('grain',24);
    actor.setShaderParameter('progress',0);
    falling.set(actor,0);
  }
  return {paint,act,fall,dim(value:number){strip.alpha=positionMarker.alpha=clockMarks.alpha=1-value;}};
}

import type { PlayGame } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { runStats } from '../stats.ts';
import type { GearArt } from './gearArt.ts';
import {  data, maxWeaponLevel, pairedItem, supplyDescription, weaponLevel } from '../data.ts';
import { state } from '../state.ts';
import { chooseAutoplayCard } from '../autoplay.ts';
import { pendingDraftSave, retryDraftSave, takeDraftCard } from '../session.ts';
import { draftBatchSize } from '../drafting.ts';
import { sfx } from '../audio.ts';
import { button, cream, gold, mist, night, rule, type } from './paper.ts';

export function openDraft(game:PlayGame, w:WingContext, onPicked:()=>void, assets:GearArt) {
  const run=state.run!;
  const root=game.sprite(g=>g.beginFill(night,0.86).drawRect(0,0,960,540).endFill(),game.ui);
  const ids=run.cards.slice();
  const count=draftBatchSize(run);
  const choices=game.sprite(undefined,root);
  let selected=0, elapsed=0, used=false, disposed=false;
  type(game,w.text('draftTitle'),480,48,32,cream,true,root,'center');
  type(game,count>1?w.text('supply')+' × '+count:w.text('draftCaption',{n:run.level}),480,85,20,mist,false,choices,'center');
  function finish(){
    used=true;sfx(game,'card');onPicked();
  }
  function retry(){
    if(used || disposed || w.pause.paused || !pendingDraftSave(run))return;
    if(retryDraftSave(w))finish();else sfx(game,'deny');
  }
  const warning=game.sprite(undefined,root);
  type(game,w.text('camp.draftUnsaved'),480,229,23,cream,true,warning,'center');
  button(game,w,w.text('camp.retrySave'),775,475,270,retry,true,warning);
  function showRetry(){
    choices.visible=false;warning.visible=true;
  }
  warning.visible=false;
  if(pendingDraftSave(run))showRetry();
  function take(index:number) {
    if(used || disposed || w.pause.paused || pendingDraftSave(run))return;
    if(takeDraftCard(w,index))finish();
    else if(pendingDraftSave(run)){showRetry();sfx(game,'deny');}
  }
  const highlights=ids.map((id,i)=>{
    const entry=data.upgrades.find(row=>row.id===id)!;
    const weapon=data.weapons.find(row=>row.id===id);
    const passive=data.passives.find(row=>row.id===id);
    const old=(passive?run.passives[id]:run.owned[id])??0;
    const next=weaponLevel(id,old+1), previous=weaponLevel(id,old);
    const name=entry[w.language];
    const card=game.sprite(g=>g.beginFill(0x0c2938,0.99).lineStyle(1,0x69a79f)
      .drawRoundRect(-134,-154,268,308,6).endFill(),choices);
    card.x=193+287*i;card.y=266;
    const frame=game.sprite(g=>g.lineStyle(3,gold).drawRoundRect(-134,-154,268,308,6)
      .endFill().beginFill(gold).drawRect(-23,-156,46,4).endFill(),card);
    frame.visible=i===0;
    game.sprite(g=>{
      g.lineStyle(1,0xd4ab6f,.45).drawRoundRect(-127,-147,254,294,5).endFill()
        .beginFill(0x071c25).lineStyle(1,0xeeb659,.58).drawCircle(-77,-88,31).endFill()
        .lineStyle().beginFill(0xf4b253,.1).drawRect(-126,108,252,35).endFill();
      for(const x of [-120,120])for(const y of [-140,140])
        g.beginFill(gold,.75).drawCircle(x,y,1.8).endFill();
    },card);
    const category=weapon?(old?'enhance':'newWeapon'):passive?'passive':'supply';
    type(game,String(i+1)+'  ·  '+w.text(category),-113,-132,17,gold,false,card);
    type(game,weapon || passive?w.text('rankChange',{a:old,b:old+1}):String(i+1),
      112,-98,17,mist,false,card,'right');
    assets.place(entry.slot,card,-77,-88,52);
    type(game,name,0,-42,w.language==='en'?22:25,cream,true,card,'center');
    rule(game,-111,-23,222,card);
    if(weapon) {
      const description=w.language==='zh'?weapon.behaviorZh:weapon.behaviorEn;
      const lines:string[]=[''];
      for(const word of w.language==='zh'?[...description]:description.split(' ')) {
        const last=lines.length-1;
        const sep=w.language==='en' && lines[last]?' ':'';
        if(lines[last].length+sep.length+word.length>(w.language==='zh'?12:24)) lines.push(word);
        else lines[last]+=sep+word;
      }
      lines.forEach((line,n)=>type(game,line,0,-8+n*21,17,mist,false,card,'center'));
    }
    const stat=runStats(run);
    let details:string[]=[];
    let recipe=w.text('thisVoyage');
    if(weapon && next) {
      const damage=(n:number)=>n?Math.max(1,Math.floor(n*stat.damage)):0;
      details.push(w.text('damageChange',{a:damage(previous?.damage??0),b:damage(next.damage)}));
      const measure=(lv:typeof next)=>weapon.kind==='mark'?lv.extraRadius*stat.area
        :weapon.kind==='ring'?(weapon.range+lv.extraRadius)*stat.area:lv.targets;
      const count=w.language==='zh'?weapon.countZh:weapon.countEn;
      details.push(w.text('statChange',{stat:count,a:previous?+measure(previous).toFixed(1):0,b:+measure(next).toFixed(1)}));
      const secs=(n:number)=>+ (n*stat.cooldown).toFixed(2);
      details.push(w.text('cardTempo',{a:previous?secs(previous.cooldown):'—',b:secs(next.cooldown)}));
      const part=data.passives.find(p=>p.id===pairedItem(weapon.id));
      if(part)recipe=w.text('pair',{item:part[w.language]});
    } else if(passive) {
      const value=(rank:number)=>{
        const v=+(rank*passive.amount*(passive.unit==='percent'?100:1)).toFixed(2);
        return String(v)+(passive.unit==='percent'?'%':'');
      };
      const attr=w.language==='zh'?passive.attributeZh:passive.attributeEn;
      details=[attr,value(old)+' → '+value(old+1),w.text('partCap',{n:passive.maxRank})];
      const mate=data.weapons.find(w=>pairedItem(w.id)===id);
      if(mate)recipe=w.text('pair',{item:mate[w.language]});
    } else {
      details=[supplyDescription(entry,w.language,count)];
    }
    details.forEach((line,j)=>type(game,line,0,(weapon?59:31)+j*23,17,j===0?cream:mist,false,card,'center'));
    const evolution=data.evolutions.find(e=>e.weapon===id || e.passive===id);
    if(evolution){
      const enoughWeapon=(run.owned[evolution.weapon]??0)+(id===evolution.weapon?1:0)>=maxWeaponLevel(evolution.weapon);
      const enoughPart=(run.passives[evolution.passive]??0)+(id===evolution.passive?1:0)>0;
      if(!run.evolved[evolution.weapon] && enoughWeapon && enoughPart){
        assets.place(evolution.slot,card,84,-68,28);
        recipe='◆ '+evolution[w.language];
      }else{
        const part=weapon?data.passives.find(p=>p.id===evolution.passive):data.weapons.find(p=>p.id===evolution.weapon);
        if(part)assets.place(part.slot,card,84,-68,19);
      }
    }
    type(game,recipe,0,131,17,gold,false,card,'center');
    game.onTap(card,()=>select(i),{name:[name,...details,recipe].join(' · ')});
    return frame;
  });
  function select(i:number){
    if(used || disposed || w.pause.paused || pendingDraftSave(run))return;
    selected=i;
    highlights.forEach((frame,index)=>{frame.visible=index===i;});
    sfx(game,'focus');
  }
  type(game,w.text('draftInput'),59,478,20,mist,false,choices);
  button(game,w,w.text('takeBlueprint'),775,475,270,()=>take(selected),true,choices);
  if(!game.reducedMotion){
    root.alpha=0;
    game.tween(root).to({alpha:1},0.14,'quadOut');
  }
  return {
    update(dt:number) {
      elapsed+=dt;
      if(pendingDraftSave(run)){
        if(game.keys.pressed('enter','space','pad:a'))retry();
        return;
      }
      if(w.autoplay) {
        if(elapsed>=(run.level<=3?0.46:0.24))
          take(chooseAutoplayCard(run));
        return;
      }
      for(let i=0;i<ids.length;i++) if(game.keys.pressed(String(i+1))) {take(i);return;}
      const left=game.keys.pressed('left','a','pad:left'),right=game.keys.pressed('right','d','pad:right');
      if(left || right) {
        select((selected+(right?1:-1)+ids.length)%ids.length);
      }
      if(game.keys.pressed('enter','space','pad:a')) take(selected);
    },
    close(){
      if(disposed) return;
      disposed=true;
      game.remove(root);
    }
  };
}

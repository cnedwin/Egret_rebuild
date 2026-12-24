import type { PlayGame, Sprite, TextRun } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { runStats } from '../stats.ts';
import type { GearArt } from './gearArt.ts';
import {  data, maxWeaponLevel, pairedItem, supplyDescription, weaponLevel } from '../data.ts';
import { state } from '../state.ts';
import { chooseAutoplayCard } from '../autoplay.ts';
import { pendingDraftSave, retryDraftSave, takeDraftCard } from '../session.ts';
import { draftBatchSize } from '../drafting.ts';
import { sfx } from '../audio.ts';
import { figures, marked } from './harborUi.ts';
import { button, cream, gold, mist, night, type } from './paper.ts';
import { lamplight, softSpot } from './softLight.ts';
import { backdrop } from './view.ts';

const wide=276, high=326;
/** The plate of a card: a weapon has a warm rim, a fitting a sea-green one. */
const plate=(rim:number)=>(card:Sprite)=>card.graphics
  .beginLinearGradientFill(0,-high/2,0,high/2,[{offset:0,color:0x174353},{offset:.42,color:0x0c2938},{offset:1,color:0x071c28}])
  .lineStyle(1.6,rim,.8).drawRoundRect(-wide/2,-high/2,wide,high,26).endFill();

export function openDraft(game:PlayGame, w:WingContext, onPicked:()=>void, assets:GearArt) {
  const run=state.run!;
  // The sea stands frosted behind this sheet. It is dark enough to read on where a host leaves the frost out.
  const root=backdrop(game,w,(g,s)=>g.beginFill(night,.62).drawRect(s.x,s.y,s.width,s.height).endFill());
  const ids=run.cards.slice();
  const count=draftBatchSize(run);
  const choices=game.sprite(undefined,root);
  let selected=0, elapsed=0, used=false, disposed=false;
  type(game,w.text('draftTitle'),480,40,32,cream,true,root,'center',4);
  marked(game,w,choices,count>1?w.text('supply')+' × '+count:w.text('draftCaption',{n:run.level}),480,76,700,{size:20,color:mist,figure:25});
  function finish(){
    used=true;sfx(game,'card');onPicked();
  }
  function retry(){
    if(used || disposed || w.pause.paused || !pendingDraftSave(run))return;
    if(retryDraftSave(w))finish();else sfx(game,'deny');
  }
  const warning=game.sprite(undefined,root);
  type(game,w.text('camp.draftUnsaved'),480,229,23,cream,true,warning,'center',4);
  button(game,w,w.text('camp.retrySave'),775,481,270,retry,true,warning);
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
  const cards=ids.map((id,i)=>{
    const entry=data.upgrades.find(row=>row.id===id)!;
    const weapon=data.weapons.find(row=>row.id===id);
    const passive=data.passives.find(row=>row.id===id);
    const old=(passive?run.passives[id]:run.owned[id])??0;
    const next=weaponLevel(id,old+1), previous=weaponLevel(id,old);
    const name=entry[w.language];
    const card=game.sprite(undefined,choices);
    card.x=480+294*(i-(ids.length-1)/2);card.y=265;
    // Light falls from the chosen card, and its brass frame glows. Without filters the frame and the light remain.
    const light=softSpot(game,card,lamplight,290,322);
    plate(weapon?0xd2a464:passive?0x74c4b6:0x8fa39a)(game.sprite(undefined,card));
    const frame=game.sprite(g=>g.lineStyle(3,0xffd27a).drawRoundRect(-wide/2,-high/2,wide,high,26).endFill(),card);
    game.sprite(g=>{
      // A lamp hangs over the tool, and its light ends inside the ring.
      g.beginRadialGradientFill(0,-84,52,[{offset:0,color:0x2f6d74},{offset:1,color:0x061a24}])
        .lineStyle(1.8,gold,.85).drawCircle(0,-84,43).endFill().lineStyle()
        .beginLinearGradientFill(-126,0,126,0,[{offset:0,color:gold,alpha:0},{offset:.5,color:gold,alpha:.7},{offset:1,color:gold,alpha:0}])
        .drawRect(-126,-6,252,1.4).endFill()
        .beginLinearGradientFill(0,114,0,high/2-5,[{offset:0,color:0xf4b253,alpha:.05},{offset:1,color:0xf4b253,alpha:.2}])
        .drawRoundRect(5-wide/2,114,wide-10,high/2-119,20).endFill();
    },card);
    const category=weapon?(old?'enhance':'newWeapon'):passive?'passive':'supply';
    type(game,String(i+1)+'  '+w.text(category),-122,-141,17,old||!weapon?gold:0xffe6ac,false,card,'left',3);
    if(weapon || passive)marked(game,w,card,w.text('rankChange',{a:old,b:old+1}),122,-141,150,{align:'right',size:17,figure:21});
    assets.place(entry.slot,card,0,-84,66);
    type(game,name,0,-23,25,cream,true,card,'center',3);
    const stat=runStats(run);
    let details:string[]=[], about='';
    let recipe=w.text('thisVoyage');
    if(weapon && next) {
      about=w.language==='zh'?weapon.behaviorZh:weapon.behaviorEn;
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
    if(about)marked(game,w,card,[{text:about}],0,20,244,{height:44,size:w.language==='zh'?17:16});
    // What the card changes, line by line. The new figure is what the eye should find first.
    const lines:[string|TextRun[],number,number][]=weapon?details.map((line,j)=>[figures(line,24),58+j*24,18])
      :passive?[[details[0],22,19],[figures(details[1],38),58,24],[details[2],94,17]]:[[figures(details[0],30),52,20]];
    for(const [line,y,size] of lines)marked(game,w,card,typeof line==='string'?[{text:line}]:line,0,y,248,{size,color:cream,height:size*2.2});
    const evolution=data.evolutions.find(e=>e.weapon===id || e.passive===id);
    let ready=false;
    if(evolution){
      const enoughWeapon=(run.owned[evolution.weapon]??0)+(id===evolution.weapon?1:0)>=maxWeaponLevel(evolution.weapon);
      const enoughPart=(run.passives[evolution.passive]??0)+(id===evolution.passive?1:0)>0;
      ready=!run.evolved[evolution.weapon] && enoughWeapon && enoughPart;
      if(ready)recipe='◆ '+evolution[w.language];
      const mate=weapon?data.passives.find(p=>p.id===evolution.passive):data.weapons.find(p=>p.id===evolution.weapon);
      const slot=ready?evolution.slot:mate?.slot;
      if(slot){
        game.sprite(g=>g.beginFill(0x071c25).lineStyle(1.2,ready?0xffd27a:0x74c4b6,.8).drawCircle(82,-62,19).endFill(),card);
        assets.place(slot,card,82,-62,ready?32:26);
      }
    }
    type(game,recipe,0,137,18,ready?0xffe09a:gold,false,card,'center',3);
    game.onTap(card,()=>select(i),{name:[name,about,...details,recipe].filter(Boolean).join(' · ')});
    return {card,frame,light};
  });
  /** The chosen card comes forward and its light goes on. */
  function show(moved:boolean){
    cards.forEach(({card,frame,light},i)=>{
      const on=i===selected;
      frame.visible=light.visible=on;
      frame.renderEffect=on?{glow:{color:0xffbe5e,alpha:.8,blur:10,strength:1.4}}:undefined;
      if(moved)game.tween(card).to({scaleX:on?1.035:1,scaleY:on?1.035:1},game.reducedMotion?0:.12,'quadOut');
      else card.scaleX=card.scaleY=on?1.035:1;
    });
  }
  show(false);
  function select(i:number){
    if(used || disposed || w.pause.paused || pendingDraftSave(run))return;
    selected=i;
    show(true);
    sfx(game,'focus');
  }
  type(game,w.text('draftInput'),59,481,20,mist,false,choices,'left',3);
  button(game,w,w.text('takeBlueprint'),775,481,270,()=>take(selected),true,choices);
  if(!game.reducedMotion){
    root.alpha=0;
    game.tween(root).to({alpha:1},0.14,'quadOut');
    // The drawings are laid on the bench one after another.
    cards.forEach(({card},i)=>{
      card.y=265+46;card.alpha=0;
      game.tween(card).wait(i*.05).to({y:265,alpha:1},.2,'backOut');
    });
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

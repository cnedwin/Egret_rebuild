import { afterReward,moment } from '../telemetry.ts';
import { mountPrint } from './prints.ts';
import { hangPicture } from './still-prints.ts';
import type { PlayGame, Sprite } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { state } from '../state.ts';
import { claimUpgrade, chooseFusion, eligibleRecipes, newRun, selectTube } from '../rules.ts';
import { gameRows, content, countText } from '../data.ts';
import { save } from '../persistence.ts';
import { speakKeeper, music, sound } from '../audio.ts';
import { page } from './screen-fit.ts';
import { figures, mainButton, notice, passage } from './paper-ui.ts';
import { cartouche, cream, glowing, gold, hangBackdrop, label, lampLight, theme } from './street.ts';
import { mountPauseSeal } from './shell.ts';
import { dawnGate } from './dawn.ts';
import { drawFlower } from './fight-effects.ts';
import { mountSlips } from './draft.ts';
import { mountRecipeBook, mountWeave, paperY } from './fusion.ts';
import {mountWorkshop, updateWorkshop} from './workshop.ts';
import { readerHasFocus, readScene } from './reading.ts';

let confirmAction:(()=>void)|undefined;
let secondaryAction:(()=>void)|undefined;
let exitAction:(()=>void)|undefined;
let changing=false;
let ledgerWeather:((dt:number)=>void)|undefined;
let focus:'primary'|'secondary'|'exit'='primary';
let focusRing:Sprite|undefined;
let previewSeal:Sprite|undefined;
let browseRecipe:((step:number)=>void)|undefined;
let draftSelector:((index:number)=>boolean)|undefined;
let currentSlip:(()=>number)|undefined;
const buttonY={primary:0,secondary:0};

/** A finger, direction key or autoplay only unfolds a slip. Claim is a separate action. */
export function selectDraftCard(index:number):boolean {
  return !changing && !!draftSelector?.(index);
}

/** Both input devices and the demo use the same currently displayed buttons. */
export function activateBooth(role:'primary'|'secondary') {
  if(!changing) (role==='primary'?confirmAction:secondaryAction)?.();
}

function go(w:WingContext,id:string,checkpoint=true) {
  if(changing) return;
  changing=true;
  if(checkpoint && id!=='title') save(w,id);
  void w.scenes.goto(id).finally(()=>{changing=false;});
}
function afterClaim() {
  return state.phase==='fusion'?'fusion':state.outcome==='won'?'win':'level';
}
function button(g:PlayGame,w:WingContext,id:string,y:number,role:'primary'|'secondary',tap:()=>void) {
  const act=()=>{if(!changing){sound(g,'click');tap();}};
  buttonY[role]=y;
  if(role==='primary') {
    confirmAction=act;
    return mainButton(g,w,w.text(id),{x:225,y,width:324,height:theme.height.primary,size:theme.font.title-3,layer:page(g)},act);
  }
  secondaryAction=act;
  return w.ui.button(w.text(id),{x:225,y,role:'text',width:270,layer:page(g)},act);
}
function base(g:PlayGame,w:WingContext,title:string,shop=false,heading=w.text(title)) {
  readScene(w);
  if(w.scenes.current!=='win' && w.scenes.current!=='loss') mountPauseSeal(g,w);
  ledgerWeather=undefined;
  confirmAction=undefined;secondaryAction=undefined;exitAction=undefined;changing=false;
  focus='primary';focusRing=undefined;previewSeal=undefined;
  draftSelector=undefined;currentSlip=undefined;
  browseRecipe=undefined;
  g.timeScale=1;
  hangBackdrop(g,w,shop?'bg-workshop':content.arena.slot,shop);
  if(shop) return;
  // The die-cut border belongs to the UI; every figure and location is a replaceable print.
  const slips=title==='draftTitle';
  const nightEnd=title==='win' || title==='loss';
  cartouche(g,225,slips?351:nightEnd?350:364,slips?420:390,slips?548:nightEnd?560:524);
  label(g,heading,225,slips||nightEnd?116:149,w.language==='zh'?34:26,gold,true);
  w.pause.items([{text:w.text('leaveSaved'),leave:true,tap:()=>{save(w);w.pause.close();void w.scenes.goto('title');}},
    {text:w.text('workshop'),tap:()=>{w.pause.close();go(w,'workshop');}}]);
}
function ledger(g:PlayGame,w:WingContext,won:boolean) {
  // A studio scene visit can open an example ledger while the street is
  // still active. Show the live tally without announcing or saving a result.
  if(state.outcome!==(won?'won':'lost') || (won && state.phase!=='cleared')) {
    const key=won?'win':'loss';
    const row=gameRows<{id:string;previewZh?:string;previewEn?:string}>(w,'strings').find(r=>r.id===key);
    base(g,w,key,false,(w.language==='en'?row?.previewEn:row?.previewZh)??w.text('wallet'));
    mountPrint(g,w,won?'dawn-gates':'torn-gates',{x:225,y:291,width:won?210:285,height:204,layer:page(g)});
    label(g,w.text('wave',{n:state.wave})+'  ·  '+w.text('gateHp',{n:state.hp}),225,433,22,gold,true);
    label(g,countText(w,'watchCleared',{n:state.wavesCleared}),225,475,19,cream);
    label(g,w.text('wallet')+'  '+countText(w,'money',{n:state.wallet}),225,535,22,gold);
    readScene(w,()=>[w.text('wave',{n:state.wave}),w.text('gateHp',{n:state.hp}),
      countText(w,'watchCleared',{n:state.wavesCleared}),countText(w,'money',{n:state.wallet})].join(' · '));
    button(g,w,'back',674,'primary',()=>{
      const here=state.phase==='front'?'title':state.outcome==='lost'?'loss':state.phase==='encore'?'level':
        state.outcome==='won'?'win':state.phase==='draft'?'draft':state.phase==='fusion'?'fusion':'level';
      go(w,here,false);
    });
    return;
  }
  const fullNight=won && state.wavesCleared===content.rules.fullNight;
  base(g,w,won?(fullNight?'win':'watchWon'):'loss');
  if(w.autoplay) g.timeScale=2.5;
  music(g,won?'dawn':'mist');
  sound(g,won?'win':'lose');
  if(!w.autoplay && !g.reducedMotion) g.flash(won?0xffde83:0x792f41,0.12);
  const art={x:225,y:304,width:won?213:294,height:won?213:196};
  // Behind the gates the day breaks: a lamp's light and slow rays, both added to the board. A broken gate has only the
  // last red of its fire.
  const light=lampLight(g,page(g),225,won?296:318,won?196:168,won?172:104,won?.95:.5,won?0xffb14a:0xd8412c);
  // Long and short rays are two fills, for each of them has to fade out exactly where it ends.
  const rays=won?g.sprite(p=>{
    for(const [first,far,wide] of [[0,204,.15],[1,174,.1]]) {
      p.beginRadialGradientFill(0,0,far,[{offset:0,color:0xffc873,alpha:.8},{offset:.6,color:0xffc873,alpha:.34},{offset:1,color:0xffc873,alpha:0}]);
      for(let i=first;i<16;i+=2) {
        const a=i*Math.PI/8,b=a+wide;
        p.moveTo(0,0).lineTo(Math.cos(a)*far,Math.sin(a)*far).lineTo(Math.cos(b)*far,Math.sin(b)*far).lineTo(0,0);
      }
      p.endFill();
    }
  },page(g)):undefined;
  if(rays) {rays.x=225;rays.y=296;rays.blendMode='add';}
  const openGate=fullNight?dawnGate(g,w):undefined;
  if(!openGate) {
    const gates=hangPicture(g,w,won?'dawn-gates':'torn-gates',page(g),art.width,art.height);
    gates.x=art.x;gates.y=art.y;
  }
  const attacker=!won && content.enemies[state.lastBreachKind];
  if(attacker) {
    // The breach record keeps the culprit even after the rank leaves the board.
    // Show its actual woodcut stepping through the hole in the gate.
    const beast=mountPrint(g,w,attacker.slot,{x:225,y:314,width:63,height:66,layer:page(g),role:'breaching-puppet'});
    if(!g.reducedMotion) g.tween(beast).to({y:326,rotation:4},.33,'quadOut');
  }
  // The last embers rise through the illustration at dawn. At a broken gate,
  // loose scraps of door paper drift back down. Keep all motion inside the print.
  const flecks=Array.from({length:won?11:7},(_,i)=>{
    if(!won) return mountPrint(g,w,'fx-confetti',{x:126+i*30,y:300,width:8,height:10,layer:page(g),role:'scenery'});
    const reach=i%3?9:13;
    const ember=g.sprite(p=>glowing(p,0xffa844,.85,reach).beginFill(0xfff0c8).drawCircle(0,0,reach*.17).endFill(),page(g));
    ember.blendMode='add';
    return ember;
  });
  let elapsed=0;
  ledgerWeather=dt=>{
    elapsed+=dt;
    // The light grows as the leaves of the gate swing open.
    const open=openGate?.(elapsed)??1,dawn=g.reducedMotion?1:.15+.85*open;
    light.alpha=dawn;
    if(rays) {
      rays.alpha=dawn;
      if(!g.reducedMotion) rays.rotation=elapsed*5;
    }
    flecks.forEach((f,i)=>{
      f.visible=!g.reducedMotion;
      if(!f.visible) return;
      const t=(elapsed*(won?.29:.22)+i*.37)%1;
      f.x=won?84+i*28+Math.sin(t*5+i)*14:132+i*30+Math.sin(t*5+i)*8;
      f.y=won?410-t*230:237+t*142;
      f.rotation=Math.sin(t*7+i)*37;
      f.alpha=Math.sin(t*Math.PI)*.84;
    });
  };
  ledgerWeather(0);
  passage(g,w,figures(countText(w,won?'watchCleared':'waveReached',{n:won?state.wavesCleared:state.wave}),0xfff0b8),
    225,fullNight?458:423,380,34,25,gold,{bold:true});
  const resultLine=won?w.text('settled'):w.text('watchBreach');
  label(g,resultLine,225,fullNight?489:456,18,cream);
  mountPrint(g,w,'ui-coin',{x:w.language==='en'?137:165,y:fullNight?529:497,width:34,height:34,layer:page(g)});
  const amount=label(g,countText(w,'money',{n:0}),244,fullNight?528:496,34,gold,true,page(g),true);
  // Coins are already posted by the rules. The count-up only changes this label.
  const ticks=Math.min(9,state.earnings);
  for(let i=1;i<=ticks;i++) g.after(i*.065,()=>{
    amount.text=countText(w,'money',{n:Math.round(state.earnings*i/ticks)});
    if(i===1||i===ticks) sound(g,'coin');
    if(i===ticks && !g.reducedMotion) g.tween(amount).to({scaleX:1.22,scaleY:1.22},.09,'quadOut').to({scaleX:1,scaleY:1},.22,'backOut');
  });
  passage(g,w,figures(w.text('kills')+'  '+state.kills+'     '+w.text('shotsFired')+'  '+state.ammoSpent,0xffd36e),
    225,fullNight?571:554,380,28,18);
  const finalSlip=content.upgrades[state.lastClaim];
  if(won && finalSlip) {
    const item=finalSlip.kind==='passive'?content.passives[finalSlip.target]:content.tubes[finalSlip.target];
    label(g,w.text('saluteSlip',{name:w.language==='en'?item.en:item.zh}),225,fullNight?604:593,18,cream);
  }
  if(attacker) {
    label(g,attacker[w.language==='en'?'en':'zh'],225,589,20,gold,true);
  }
  readScene(w,()=>[w.text(won?'win':'loss'),countText(w,won?'watchCleared':'waveReached',{n:won?state.wavesCleared:state.wave}),
    attacker?attacker[w.language==='en'?'en':'zh']:'',resultLine,countText(w,'money',{n:state.earnings}),
    w.text('kills')+' '+state.kills,w.text('shotsFired')+' '+state.ammoSpent].filter(Boolean).join(' · '));
  let saluting=false;
  const forward=button(g,w,won?'salute':'retry',674,'primary',()=>{
    if(saluting) return;
    if(!won) { newRun();go(w,'level');return; }
    saluting=true;forward.disable(w.text('saluting'));
    const waiting=state.pendingIgnitionIds[0];
    if(waiting && selectTube(waiting)) {go(w,'level');return;}
    const color=finalSlip?.kind==='level'?0xffd781:finalSlip?.kind==='passive'?0xffa29b:0xf4d9a0;
    const item=finalSlip && (finalSlip.kind==='passive'?content.passives[finalSlip.target]:content.tubes[finalSlip.target]);
    if(item) {
      const print=mountPrint(g,w,item.slot,{x:225,y:296,width:74,height:74,layer:page(g),role:'reward'});
      if(!g.reducedMotion) g.tween(print).to({y:238,rotation:10},.36,'quadOut');
    }
    // Three flowers of the colour of the closing slip open over the gates, one after another. The picture is bright, so
    // they are painted on it: added to it, their colours would wash out to white.
    if(!g.reducedMotion) for(const [i,[x,y,size]] of [[116,262,.8],[225,240,1],[334,284,.86]].entries()) g.after(i*.13,()=>{
      const flower=g.sprite(p=>drawFlower(p,color,36,92),page(g));
      flower.x=x;flower.y=y;flower.scaleX=flower.scaleY=.2;
      g.burst(x,y,{color,count:18,speed:135,size:3,life:.7,gravity:100});
      g.tween(flower).to({scaleX:size,scaleY:size},.34,'quadOut').to({alpha:0,y:y+10},.42,'quadIn').call(()=>g.remove(flower));
    });
    sound(g,'reward',1.25);
    g.after(w.autoplay?.45:.85,()=>go(w,'workshop'));
  });
  if(won) button(g,w,'returnFront',761,'secondary',()=>go(w,'title'));
  else {
    secondaryAction=()=>{sound(g,'click');go(w,'workshop');};
    exitAction=()=>{sound(g,'click');go(w,'title',false);};
    buttonY.secondary=761;
    w.ui.button(w.text('returnWorkshop'),{x:132,y:761,width:168,height:64,role:'text',size:19,layer:page(g)},secondaryAction);
    w.ui.button(w.text('returnFront'),{x:318,y:761,width:168,height:64,role:'text',size:19,layer:page(g)},exitAction);
  }
  if(state.outcome===(won?'won':'lost')) save(w,won?'win':'loss');
}
function draft(g:PlayGame,w:WingContext) {
  base(g,w,'draftTitle');music(g,'stall');sound(g,'reward');
  if(state.phase!=='draft') { go(w,state.outcome==='won'?'win':state.outcome==='lost'?'loss':'level');return; }
  const slips=mountSlips(g,w);
  const take=button(g,w,state.wave===state.runLength?'draftLastTake':'draftTake',673,'primary',()=>{
    const id=slips.id();
    if(!id) { notice(g,w,w.text('draftPick'),612);return; }
    const wave=state.wave;
    if(!claimUpgrade(id)) return;
    const card=content.upgrades[id];
    const ranks=card.kind==='passive'?state.passives:state.inventory;
    w.commercial.track('upgrade',moment({level:wave,item:card.target,kind:card.kind,rank:ranks[card.target]}));
    afterReward(w,wave);
    sound(g,'reward');
    const destination=afterClaim();
    changing=true;
    save(w,destination);
    take.text=w.text('draftKept');
    // During the stamp, another release belongs to this same ticket. It must
    // never fall through onto the next scene's firing pad at the same position.
    g.after(w.autoplay?.015:.34,()=>{
      if(w.scenes.current!=='draft') return;
      void w.scenes.goto(destination).finally(()=>{changing=false;});
    });
  });
  if(!slips.id()) take.disable(w.text('draftPick'));
  currentSlip=slips.index;
  draftSelector=i=>{
    if(!slips.select(i)) return false;
    take.enable();focus='primary';
    if(focusRing) focusRing.visible=false;
    return true;
  };
  slips.bind(selectDraftCard);
  button(g,w,'fusionPreview',761,'secondary',()=>go(w,'fusion'));
  save(w,'draft');
}
function fusion(g:PlayGame,w:WingContext) {
  base(g,w,'fusionTitle');music(g,'stall');
  const ready=state.phase==='fusion';
  const fromDraft=state.phase==='draft';
  const target=content.upgrades[state.selectedOffer]?.target??state.selectedTube;
  const recipes=ready?eligibleRecipes():content.recipes;
  const start=Math.max(0,recipes.findIndex(r=>ready?r.id===state.selectedRecipe:r.a===target||r.b===target));
  const book=mountRecipeBook(g,w,recipes,start,ready);
  previewSeal=book.seal;
  const move=(step:number)=>{
    book.move(step);
    if(ready) {state.selectedRecipe=book.current().id;save(w,'fusion');}
  };
  browseRecipe=recipes.length>1?move:undefined;
  const pagers=ready&&recipes.length>1?[-1,1].map((step,i)=>w.ui.button(w.text(i?'next':'previousPair'),{
    x:i?355:95,y:598,width:98,height:64,role:'secondary',size:19,layer:page(g)
  },()=>move(step))):[];
  if(!ready) {
    const back=fromDraft?'draft':state.phase==='front'?'title':
      state.outcome==='lost'?'loss':state.outcome==='won'&&!state.pendingIgnitionIds.includes(state.selectedTube)?'win':'level';
    const backLabel=fromDraft?'fusionBack':back==='title'?'returnFront':back==='level'?'fusionLaneBack':'fusionLedgerBack';
    button(g,w,backLabel,674,'primary',()=>go(w,back,fromDraft));
    button(g,w,'recipeNext',761,'secondary',()=>move(1));
    // An editor may open any registered scene directly. A casual visit to
    // the book must not replace a saved fight or introduce a draft receipt.
    if(fromDraft) save(w,'fusion');
    else w.pause.items([{text:w.text('returnFront'),leave:true,tap:()=>{w.pause.close();go(w,'title',false);}}]);
    return;
  }
  const fuse=button(g,w,'fusePair',674,'primary',()=>{
    const recipe=book.current();
    const wave=state.wave;
    if(!chooseFusion(recipe.id)) return;
    w.commercial.track('upgrade',moment({level:wave,kind:'fusion',item:recipe.result,rank:state.inventory[recipe.result]}));
    afterReward(w,wave);
    // The inventory transaction and first-shot marker are durable before any
    // frame of the ceremony. Continue takes the keeper straight to the lane.
    save(w,'level');
    w.pause.items([{text:w.text('leaveSaved'),leave:true,tap:()=>{save(w,'level');w.pause.close();void w.scenes.goto('title');}}]);
    fuse.remove();keep.remove();pagers.forEach(p=>p.remove());
    previewSeal=undefined;browseRecipe=undefined;secondaryAction=undefined;
    if(focusRing) focusRing.visible=false;
    focus='primary';
    w.emitEvent('milestone',recipe[w.language==='en'?'en':'zh']);
    sound(g,'weave');
    speakKeeper(w,'fuse');
    const weave=mountWeave(g,w,recipe,()=>{ledgerWeather=undefined;go(w,'level');});
    mainButton(g,w,w.text('skipWeave'),{x:225,y:726,width:288,height:theme.height.primary,size:theme.font.title-3,layer:page(g)},weave.finish);
    confirmAction=()=>{weave.finish();};
    ledgerWeather=weave.draw;
    // The fuse and the finished silhouette each get their own unaccelerated beat.
    g.timeScale=1;
  });
  const keep=button(g,w,'keepPair',761,'secondary',()=>{
    const wave=state.wave;
    if(!chooseFusion(null)) return;
    afterReward(w,wave);
    go(w,state.outcome==='won'?'win':'level');
  });
  save(w,'fusion');
}
function workshop(g:PlayGame,w:WingContext) {
  base(g,w,'workshop',true);music(g,'stall');
  mountWorkshop(g,w,scene=>go(w,scene));
  save(w,'workshop');
}
export function registerScreens(w:WingContext) {
  for(const [id,word,build] of [
    ['draft','draftTitle',draft],['fusion','fusionTitle',fusion],['workshop','workshop',workshop],
    ['win','watchWon',(g:PlayGame,w:WingContext)=>ledger(g,w,true)],
    ['loss','loss',(g:PlayGame,w:WingContext)=>ledger(g,w,false)]
  ] as const) {
    w.scenes.register(id,{label:w.text(word),pause:id!=='win'&&id!=='loss',setup:build,
      update(dt,g,w){
        if(changing||w.pause.paused) return;
        if(id==='workshop') {if(!readerHasFocus()) updateWorkshop();return;}
        ledgerWeather?.(dt);
        if(previewSeal) {
          const breath=g.reducedMotion?0:Math.sin(g.time*1.8);
          previewSeal.y=paperY+2.7*breath;
          previewSeal.rotation=1.45*breath;
        }
        if(readerHasFocus()) return;
        if(browseRecipe) {
          const prev=g.keys.pressed('left','pad:left'),next=g.keys.pressed('right','pad:right');
          if(prev||next) {browseRecipe(prev?-1:1);return;}
        }
        if(currentSlip) {
          for(let i=0;i<3;i++) if(g.keys.pressed(String(i+1))) { selectDraftCard(i);return; }
          const left=g.keys.pressed('left','pad:left'),right=g.keys.pressed('right','pad:right');
          if(left||right) {
            const i=currentSlip();
            selectDraftCard(i<0?(left?2:0):(i+(left?2:1))%3);
            return;
          }
        }
        const nav=currentSlip||browseRecipe?['up','down','tab','pad:up','pad:down']:['up','down','left','right','tab','pad:up','pad:down','pad:left','pad:right'];
        if(secondaryAction && g.keys.pressed(...nav)) {
          focus=focus==='primary'?'secondary':focus==='secondary'&&exitAction?'exit':'primary';
          if(!focusRing) focusRing=g.sprite(undefined,page(g));
          focusRing.visible=true;
          const width=focus==='primary'?330:exitAction?171:276,height=focus==='primary'?80:68;
          focusRing.graphics.clear().lineStyle(2,gold).drawRoundRect(-width/2,-height/2,width,height,10);
          focusRing.x=focus==='primary'||!exitAction?225:focus==='secondary'?132:318;
          focusRing.y=buttonY[focus==='primary'?'primary':'secondary'];
          sound(g,'switch');
        }
        if(g.keys.pressed('enter','space','pad:a')) {
          if(focus==='primary' && currentSlip && currentSlip()<0) selectDraftCard(0);
          else if(focus==='exit') exitAction?.();
          else activateBooth(focus);
        }
      }});
  }
}

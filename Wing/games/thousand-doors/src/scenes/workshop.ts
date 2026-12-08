import { moment } from '../telemetry.ts';
import { mountCounterPrint } from './prints.ts';
import type {PlayGame} from '@egret/2d';
import type {WingContext} from '@egret/wing/runtime';
import {sound} from '../audio.ts';
import { gameRows,content,countText} from '../data.ts';
import {save} from '../persistence.ts';
import {newRun} from '../rules.ts';
import {state} from '../state.ts';
import {craftBonus,equip,nextPrice,purchase,rankOf,reserveFor,shortfall} from '../workshop.ts';
import {printedLines} from './draft.ts';
import {cartouche,cream,gold,label} from './street.ts';
import {readScene} from './reading.ts';

type Cabinet='hero'|'arena'|'craft';
const cabinets:Cabinet[]=['hero','arena','craft'];
const captions={hero:'shopKeeper',arena:'shopArena',craft:'shopCraft'};
interface Counter {
  browse(cabinet:Cabinet,id:string):boolean;
  confirm():boolean;
  depart():boolean;
  update():void;
}
let openCounter:Counter|undefined;
export const shopBrowse=(cabinet:Cabinet,id:string)=>openCounter?.browse(cabinet,id)??false;
export const shopConfirm=()=>openCounter?.confirm()??false;
export const shopDepart=()=>openCounter?.depart()??false;
export const updateWorkshop=()=>openCounter?.update();

function activeWatch() {
  return state.phase!=='front' && (state.outcome==='playing'||state.phase==='encore');
}

/** A shop visit never changes the in-progress equipment, draft, shot, or turn.
 * Transactions use the displayed price tier. Purchases commit before feedback. */
export function mountWorkshop(g:PlayGame,w:WingContext,go:(scene:string)=>void) {
  const language=w.language;
  const sheets={hero:content.heroes,arena:content.arenas,craft:content.permanentUpgrades};
  const ids=(kind:Cabinet)=>Object.keys(sheets[kind]);
  let cabinet:Cabinet='hero';
  const choices={hero:state.selectedHero||ids('hero')[0],arena:state.selectedArena||ids('arena')[0],craft:ids('craft')[0]};
  let id=choices.hero;
  let displayedRank=0,focus=2,showFocus=false,leaving=false;
  let lastAction=Number.NEGATIVE_INFINITY;
  const staffed=()=>!leaving&&w.scenes.current==='workshop'&&!w.pause.paused;
  const money=(n:number)=>countText(w,'money',{n});
  const strings=gameRows<{id:string;zhMaster?:string;enMaster?:string;zhPaid?:string;enPaid?:string}>(w,'strings');
  const stamp=strings.find(row=>row.id==='shopEquipped');
  const header=label(g,w.text('workshop'),225,74,language==='zh'?36:28,gold,true);
  w.tag(header,{id:'workshop-title',role:'heading'});
  cartouche(g,225,119,232,37);
  w.slot2d('ui-coin',{x:139,y:119,width:24,height:24,layer:g.ui,fallbackDraw(p){p.beginFill(gold).drawCircle(0,0,11).endFill()
    .beginFill(0x292431).drawRect(-3,-3,6,6).endFill();}});
  const funds=label(g,'',239,119,19,cream,true);
  cartouche(g,225,354,390,308,0x242b38);
  const glint=g.sprite(p=>{
    p.lineStyle(1,0xc2834f,.5).drawCircle(0,0,77);
    p.lineStyle(1,0xc2834f,.23).drawCircle(0,0,85);
  },g.ui);
  glint.x=225;glint.y=319;
  const plates=new Map<string,ReturnType<WingContext['slot2d']>>();
  for(const kind of cabinets) for(const row of Object.values(sheets[kind])) {
    const arena=kind==='arena',keeper=kind==='hero';
    const plate=mountCounterPrint(g,w,row.slot,{x:225,y:321,width:arena?112:keeper?120:137,
      height:arena?178:keeper?169:137,layer:g.ui,role:arena?'scenery':'reward',
      fallbackDraw(p){
        // A tiled arch frames the venue until its street print is ready.
        p.lineStyle(3,gold).beginFill(0x78352a).moveTo(-45,-20).lineTo(0,-49)
          .lineTo(45,-20).lineTo(35,-15).lineTo(-35,-15).lineTo(-45,-20).endFill();
        p.beginFill(0x78352a).drawRect(-32,-14,8,56).drawRect(24,-14,8,56).endFill();
        p.lineStyle(2,cream).moveTo(-20,42).lineTo(20,42);
      }});
    plate.visible=false;
    plates.set(kind+'/'+row.id,plate);
  }
  const name=label(g,'',225,425,25,gold,true);
  const details=[0,1].map((_,i)=>label(g,'',225,459+22*i,18,cream));
  const page=label(g,'',225,541,18,cream);
  cartouche(g,225,590,304,35);
  const priceTag=label(g,'',225,590,18,gold,true);
  const tabs=cabinets.map((kind,i)=>w.ui.button(w.text(captions[kind]),{
    x:96+129*i,y:167,width:120,height:64,size:19,role:'secondary'
  },()=>browse(kind,choices[kind])));
  const underline=g.sprite(p=>p.beginFill(gold).drawRoundRect(-34,0,68,3,2).endFill(),g.ui);
  underline.y=191;
  const pagers=[-1,1].map((step,i)=>w.ui.button(w.text(i?'next':'previousPair'),{
    x:i?347:103,y:541,width:100,height:64,size:18,role:'secondary'
  },()=>moveItem(step)));
  const buy=w.ui.button('',{x:225,y:650,width:332,height:76,size:24,role:'primary'},()=>confirm());
  const enter=w.ui.button(w.text(activeWatch()?'continue':'goStreet'),{
    x:151,y:735,width:205,height:64,size:18,role:'secondary'
  },()=>depart());
  const exit=w.ui.button(w.text('returnFront'),{x:335,y:735,width:132,height:64,size:18,role:'text'},()=>leave('title'));
  const ring=g.sprite(undefined,g.ui);
  function drawFocus() {
    const control=focus===0?tabs[cabinets.indexOf(cabinet)]:focus===1?pagers[1]:focus===2?buy:focus===3?enter:exit;
    const widths=[124,104,338,211,138],heights=[68,68,80,68,68];
    const width=widths[focus],height=heights[focus];
    ring.graphics.clear().lineStyle(2,gold).drawRoundRect(-width/2,-height/2,width,height,9);
    ring.x=control.sprite.x;ring.y=control.sprite.y;ring.visible=showFocus;
  }
  function refresh() {
    const row=sheets[cabinet][id];
    const rank=displayedRank=rankOf(cabinet,id);
    const cost=nextPrice(cabinet,id);
    const chosen=cabinet==='hero'?state.selectedHero===id:cabinet==='arena'&&state.selectedArena===id;
    const equipped=cabinet!=='craft'&&rank>0&&chosen;
    const mastered=cabinet==='craft'&&cost===null;
    for(const [key,plate] of plates) plate.visible=key===cabinet+'/'+id;
    glint.visible=cabinet!=='arena';
    name.text=row[language];
    funds.text=w.text('wallet')+'   '+money(state.wallet);
    underline.x=tabs[cabinets.indexOf(cabinet)].sprite.x;
    const items=ids(cabinet);
    page.text=(items.indexOf(id)+1)+'   /   '+items.length;
    let lines:string[];
    if(cabinet==='hero') {
      const tube=content.baseTubes[content.heroes[id].tube];
      const damage=tube.damage+craftBonus('damage',state.craftRanks);
      lines=[w.text('keeperTube',{name:tube[language]}),w.text('keeperBaseDamage')+'  '+damage];
    } else if(cabinet==='arena') {
      const arena=content.arenas[id];
      lines=printedLines(language==='zh'?arena.descriptionZh:arena.descriptionEn,language==='en',18,352);
    } else {
      const craft=content.permanentUpgrades[id];
      const next=Math.min(rank+1,craft.values.length);
      const defaultHero=content.heroes[state.selectedHero]??content.hero;
      const base=craft.effect==='damage'?content.baseTubes[defaultHero.tube].damage:content.rules[craft.effect];
      const value=(n:number)=>base+craftBonus(craft.effect,{...state.craftRanks,[id]:n});
      const effect=language==='zh'?craft.descriptionZh:craft.descriptionEn;
      lines=[effect+'   '+value(rank)+(mastered?'':'  →  '+value(next)),
        (mastered?'✓  ':'')+rank+' / '+craft.values.length];
    }
    details.forEach((field,i)=>{field.text=lines[i]??'';});
    // Until the first watch opens, every other purchase leaves its opening permits in the purse.
    const missing=shortfall(cabinet,id)??0;
    const short=missing?countText(w,'shopShort',{n:missing}):'';
    const reserve=cost!==null?reserveFor(cabinet,id):0;
    const why=missing&&reserve&&cost!==null&&cost<=state.wallet?countText(w,'shopReserve',{n:reserve}):short;
    const ready='✓  '+((mastered?stamp?.[language==='zh'?'zhMaster':'enMaster']:'')||w.text('shopEquipped'));
    if(cost!==null) priceTag.text=money(cost)+(short?'   ·   '+short:'');
    else {
      const paid=cabinet==='craft'?content.permanentUpgrades[id].prices.slice(0,rank).reduce((a,b)=>a+b,0):
        cabinet==='hero'?content.heroes[id].price:content.arenas[id].price;
      priceTag.text=(stamp?.[language==='zh'?'zhPaid':'enPaid']??'✓')+'   '+money(paid);
    }
    buy.text=cost!==null?w.text('shopBuy',{price:money(cost)}):equipped||mastered?ready:w.text('shopEquip');
    if(short||equipped||mastered) buy.disable(why||ready);
    else buy.enable();
    drawFocus();
  }
  function browse(kind:Cabinet,next:string) {
    if(!staffed()||!sheets[kind]||!Object.hasOwn(sheets[kind],next)) return false;
    if(cabinet===kind && next===id) return true;
    sound(g,'switch');
    cabinet=kind;id=choices[kind]=next;refresh();
    return true;
  }
  function moveItem(step:number) {
    const items=ids(cabinet),index=items.indexOf(id);
    return browse(cabinet,items[(index+step+items.length)%items.length]);
  }
  function confirm() {
    if(!staffed()) return false;
    if(buy.disabled) {w.ui.toast(buy.why);return false;}
    if(performance.now()-lastAction<260) return false;
    const cost=nextPrice(cabinet,id);
    const ledger={wallet:state.wallet,profileOpened:state.profileOpened,ownedPermitCount:state.ownedPermitCount,
      selectedArena:state.selectedArena,selectedHero:state.selectedHero,ownedHeroes:[...state.ownedHeroes],
      ownedArenas:[...state.ownedArenas],craftRanks:{...state.craftRanks}};
    const changed=cost!==null?purchase(cabinet,id,displayedRank):cabinet!=='craft'&&equip(cabinet,id);
    // A refused transaction says why, as the disabled button does.
    if(!changed) {refresh();if(buy.disabled && buy.why) w.ui.toast(buy.why);return false;}
    lastAction=performance.now();
    if(!save(w,'workshop')) {Object.assign(state,ledger);refresh();return false;}
    sound(g,cost===null?'switch':'buy');
    if(cost!==null) {
      w.commercial.track('purchase',moment({kind:cabinet,item:id,rank:rankOf(cabinet,id),price:cost}));
      if(!g.reducedMotion) {
        g.burst(225,398,{color:gold,count:13,speed:76,size:3,life:.36,gravity:62});
        w.juice.popup(347,369,'−'+money(cost),{color:gold,rise:22});
      }
    }
    refresh();return true;
  }
  function leave(scene:string) {
    if(!staffed()) return false;
    leaving=true;openCounter=undefined;sound(g,'click');go(scene);return true;
  }
  function depart() {
    if(!staffed()) return false;
    if(!activeWatch()) newRun();
    return leave(state.phase==='draft'?'draft':state.phase==='fusion'?'fusion':'level');
  }
  function update() {
    if(!staffed()) return;
    for(const [i,kind] of cabinets.entries()) if(g.keys.pressed(String(i+1))) {
      focus=0;showFocus=true;browse(kind,choices[kind]);return;
    }
    const prev=g.keys.pressed('up','pad:up'),next=g.keys.pressed('down','tab','pad:down');
    if(prev||next) {
      focus=(focus+(prev?4:1))%5;showFocus=true;drawFocus();sound(g,'switch');return;
    }
    const left=g.keys.pressed('left','pad:left'),right=g.keys.pressed('right','pad:right');
    if(left||right) {
      const step=left?-1:1;
      if(focus===0) {
        const kind=cabinets[(cabinets.indexOf(cabinet)+step+3)%3];browse(kind,choices[kind]);
      } else moveItem(step);
      return;
    }
    if(g.keys.pressed('enter','space','pad:a')) {
      if(focus===0) { const kind=cabinets[(cabinets.indexOf(cabinet)+1)%3];browse(kind,choices[kind]); }
      else if(focus===1) moveItem(1);
      else if(focus===2) confirm();
      else if(focus===3) depart();
      else leave('title');
    }
  }
  openCounter={browse,confirm,depart,update};refresh();
  readScene(w,()=>[funds.text,w.text(captions[cabinet]),name.text,...details.map(line=>line.text),priceTag.text].filter(Boolean).join(' · '));
  w.pause.items([{text:w.text('leaveSaved'),leave:true,tap:()=>{save(w,'workshop');w.pause.close();leave('title');}}]);
}

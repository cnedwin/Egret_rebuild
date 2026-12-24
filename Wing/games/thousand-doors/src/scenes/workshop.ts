import { moment } from '../telemetry.ts';
import type {PlayGame} from '@egret/2d';
import type {WingContext} from '@egret/wing/runtime';
import {sound} from '../audio.ts';
import { gameRows,content,countText} from '../data.ts';
import {save} from '../persistence.ts';
import {newRun} from '../rules.ts';
import {state} from '../state.ts';
import {craftBonus,equip,nextPrice,purchase,rankOf,reserveFor,shortfall} from '../workshop.ts';
import {mainButton,notice} from './paper-ui.ts';
import {readScene} from './reading.ts';
import {foot,head,onScreen,page,shifts} from './screen-fit.ts';
import {counterList,counterWindows,gain,type Ware} from './shop-counter.ts';
import {board,cream,gold,label,plate} from './street.ts';

type Cabinet='hero'|'arena'|'craft';
const cabinets:Cabinet[]=['hero','arena','craft'];
const captions={hero:'shopKeeper',arena:'shopArena',craft:'shopCraft'};
/** Between the tabs and the buttons, on the 450 by 800 stage. A longer screen gives the counter all it has more. */
const counterTop=184,counterFoot=602;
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
  // The keyboard and the pad start on the shelves: 0 is the tabs, 1 the shelves, then the three buttons.
  let displayedRank=0,focus=1,showFocus=false,leaving=false;
  let lastAction=Number.NEGATIVE_INFINITY;
  const staffed=()=>!leaving&&w.scenes.current==='workshop'&&!w.pause.paused;
  const money=(n:number)=>countText(w,'money',{n});
  const strings=gameRows<{id:string;zhMaster?:string;enMaster?:string;zhPaid?:string;enPaid?:string}>(w,'strings');
  const stamp=strings.find(row=>row.id==='shopEquipped');
  const mastery=(language==='zh'?stamp?.zhMaster:stamp?.enMaster)??w.text('shopEquipped');

  const header=label(g,w.text('workshop'),225,49,language==='zh'?37:28,gold,true,head(g));
  w.tag(header,{id:'workshop-title',role:'heading'});
  const purse=g.sprite(p=>board(p,-126,-20,252,40,18),head(g));
  purse.x=225;purse.y=99;
  w.slot2d('ui-coin',{x:-100,y:0,width:26,height:26,layer:purse,fallbackDraw(p){p.beginFill(gold).drawCircle(0,0,11).endFill()
    .beginFill(0x292431).drawRect(-3,-3,6,6).endFill();}});
  const funds=label(g,'',12,0,20,cream,true,purse,true);

  const tabs=cabinets.map((kind,i)=>{
    const tab=g.sprite(undefined,head(g));
    tab.x=93+132*i;tab.y=150;
    label(g,w.text(captions[kind]),0,0,20,cream,true,tab);
    g.onTap(tab,()=>{
      if(!g.reducedMotion) w.juice.squash(tab,.94,.92,.12);
      focus=0;browse(kind,choices[kind]);
    },{name:w.text(captions[kind])});
    return tab;
  });
  function drawTabs() {
    for(const [i,tab] of tabs.entries()) {
      plate(tab.graphics.clear(),cabinets[i]===cabinet?'chosen':'lacquer',-62,-26,124,52,18);
    }
  }

  const counter=counterList(g,w,counterTop,counterFoot,index=>{
    focus=1;
    browse(cabinet,ids(cabinet)[index]);
  });
  const windows=counterWindows(g,w);
  const buy=mainButton(g,w,'',{x:225,y:652,width:338,height:76,size:w.language==='en'?21:24,layer:foot(g)},()=>confirm());
  const enter=w.ui.button(w.text(activeWatch()?'continue':'goStreet'),{
    x:151,y:738,width:205,height:64,size:19,role:'secondary',layer:foot(g)
  },()=>depart());
  const exit=w.ui.button(w.text('returnFront'),{x:335,y:738,width:140,height:64,size:19,role:'text',layer:foot(g)},()=>leave('title'));
  const ring=g.sprite(undefined,page(g));
  function drawFocus() {
    const up=shifts().head,down=shifts().foot;
    const at:readonly (readonly [number,number,number,number])[]=[
      [tabs[cabinets.indexOf(cabinet)].x,150+up,132,60],
      [225,(counterTop+up+counterFoot+down)/2,416,counterFoot+down-counterTop-up+6],
      [buy.sprite.x,buy.sprite.y+down,344,82],[enter.sprite.x,enter.sprite.y+down,213,72],[exit.sprite.x,exit.sprite.y+down,148,72]
    ];
    const [x,y,width,height]=at[focus];
    ring.graphics.clear().lineStyle(2.4,gold).drawRoundRect(-width/2,-height/2,width,height,22);
    ring.x=x;ring.y=y;ring.visible=showFocus;
  }

  /** What the row of one thing says. In a comparison the value that a purchase leads to is green and larger. */
  function wareOf(kind:Cabinet,key:string):Ware {
    const row=sheets[kind][key];
    const rank=rankOf(kind,key),cost=nextPrice(kind,key),missing=shortfall(kind,key)??0;
    const chosen=kind==='hero'?state.selectedHero===key:kind==='arena'&&state.selectedArena===key;
    const mastered=kind==='craft'&&cost===null;
    const next=(value:string)=>({text:value,color:gain,bold:true,size:23});
    let text:Ware['text'],plain:string,ranks=0;
    if(kind==='hero') {
      const tube=content.baseTubes[content.heroes[key].tube];
      const damage=tube.damage+craftBonus('damage',state.craftRanks);
      const holds=w.text('keeperTube',{name:tube[language]}),base=w.text('keeperBaseDamage');
      text=[holds+'\n'+base+'  ',{text:String(damage),color:gold,bold:true,size:21}];
      plain=holds+' · '+base+' '+damage;
    } else if(kind==='arena') {
      const arena=content.arenas[key];
      text=plain=language==='zh'?arena.descriptionZh:arena.descriptionEn;
    } else {
      const craft=content.permanentUpgrades[key];
      ranks=craft.values.length;
      const defaultHero=content.heroes[state.selectedHero]??content.hero;
      const base=craft.effect==='damage'?content.baseTubes[defaultHero.tube].damage:content.rules[craft.effect];
      const value=(n:number)=>String(base+craftBonus(craft.effect,{...state.craftRanks,[key]:n}));
      const effect=language==='zh'?craft.descriptionZh:craft.descriptionEn;
      text=mastered?[effect+'   ',next(value(rank))]:[effect+'   '+value(rank)+'  →  ',next(value(rank+1))];
      plain=effect+' '+value(rank)+(mastered?'':' → '+value(rank+1))+' · '+rank+' / '+ranks;
    }
    const tag=cost!==null?money(cost)+(missing?'  ·  '+countText(w,'shopShort',{n:missing}):'')
      :mastered?'✓  '+mastery:chosen?'✓  '+w.text('shopEquipped'):paid(kind,key);
    return {id:key,name:row[language],print:row.slot,shape:kind==='hero'?'keeper':kind==='arena'?'street':'tool',text,rank,ranks,tag,
      tone:cost!==null?missing?'short':'price':mastered||chosen?'worn':'owned',spoken:[row[language],plain,tag].join(' · ')};
  }
  function paid(kind:Cabinet,key:string) {
    const spent=kind==='craft'?content.permanentUpgrades[key].prices.slice(0,rankOf(kind,key)).reduce((a,b)=>a+b,0):
      kind==='hero'?content.heroes[key].price:content.arenas[key].price;
    return (stamp?.[language==='zh'?'zhPaid':'enPaid']??'✓')+'  '+money(spent);
  }
  let wares:Ware[]=[];
  const shown=()=>wares[ids(cabinet).indexOf(id)];
  function refresh(seconds=0) {
    const rank=displayedRank=rankOf(cabinet,id);
    const cost=nextPrice(cabinet,id);
    const chosen=cabinet==='hero'?state.selectedHero===id:cabinet==='arena'&&state.selectedArena===id;
    const equipped=cabinet!=='craft'&&rank>0&&chosen;
    const mastered=cabinet==='craft'&&cost===null;
    funds.text=w.text('wallet')+'   '+money(state.wallet);
    wares=ids(cabinet).map(key=>wareOf(cabinet,key));
    counter.fill(wares,ids(cabinet).indexOf(id),seconds);
    drawTabs();
    // Until the first watch opens, every other purchase leaves its opening permits in the purse.
    const missing=shortfall(cabinet,id)??0;
    const short=missing?countText(w,'shopShort',{n:missing}):'';
    const reserve=cost!==null?reserveFor(cabinet,id):0;
    const why=missing&&reserve&&cost!==null&&cost<=state.wallet?countText(w,'shopReserve',{n:reserve}):short;
    const ready='✓  '+(mastered?mastery:w.text('shopEquipped'));
    buy.text=cost!==null?w.text('shopBuy',{price:money(cost)}):equipped||mastered?ready:w.text('shopEquip');
    if(short||equipped||mastered) buy.disable(why||ready);
    else buy.enable();
    drawFocus();
  }
  function browse(kind:Cabinet,next:string) {
    if(!staffed()||!sheets[kind]||!Object.hasOwn(sheets[kind],next)) return false;
    windows.close();
    if(cabinet===kind && next===id) {drawFocus();return true;}
    sound(g,'switch');
    const turned=cabinet!==kind;
    cabinet=kind;id=choices[kind]=next;refresh(turned||g.reducedMotion?0:.22);
    return true;
  }
  function moveItem(step:number) {
    const items=ids(cabinet),index=items.indexOf(id);
    return browse(cabinet,items[(index+step+items.length)%items.length]);
  }
  function confirm() {
    if(!staffed()) return false;
    windows.close();
    if(buy.disabled) {notice(g,w,buy.why,counterFoot+shifts().foot-34);return false;}
    if(performance.now()-lastAction<260) return false;
    const cost=nextPrice(cabinet,id);
    const ledger={wallet:state.wallet,profileOpened:state.profileOpened,ownedPermitCount:state.ownedPermitCount,
      selectedArena:state.selectedArena,selectedHero:state.selectedHero,ownedHeroes:[...state.ownedHeroes],
      ownedArenas:[...state.ownedArenas],craftRanks:{...state.craftRanks}};
    // The window shows the change that was paid for, so it is worded before the ranks move on.
    const bought=shown();
    const changed=cost!==null?purchase(cabinet,id,displayedRank):cabinet!=='craft'&&equip(cabinet,id);
    // A refused transaction says why, as the disabled button does.
    if(!changed) {refresh();if(buy.disabled && buy.why) notice(g,w,buy.why,counterFoot+shifts().foot-34);return false;}
    lastAction=performance.now();
    if(!save(w,'workshop')) {Object.assign(state,ledger);refresh();return false;}
    sound(g,cost===null?'switch':'buy');
    refresh();
    if(cost!==null) {
      w.commercial.track('purchase',moment({kind:cabinet,item:id,rank:rankOf(cabinet,id),price:cost}));
      if(!w.autoplay) windows.celebrate({...bought,tag:shown().tone==='worn'?shown().tag:paid(cabinet,id),tone:'worn'});
    }
    return true;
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
    const prev=g.keys.pressed('up','pad:up'),down=g.keys.pressed('down','pad:down'),next=g.keys.pressed('tab');
    if(prev||down||next) {
      windows.close();showFocus=true;
      // On the counter up and down go from row to row, and leave it past its first and its last one.
      const items=ids(cabinet),to=items.indexOf(id)+(prev?-1:1);
      if(focus===1 && !next && items[to]) {browse(cabinet,items[to]);return;}
      focus=(focus+(prev?4:1))%5;drawFocus();sound(g,'switch');return;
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
      if(windows.open) windows.close();
      else if(focus===0) { const kind=cabinets[(cabinets.indexOf(cabinet)+1)%3];browse(kind,choices[kind]); }
      else if(focus===1 || focus===2) confirm();
      else if(focus===3) depart();
      else leave('title');
    }
  }
  openCounter={browse,confirm,depart,update};refresh();
  // The frame of the keyboard goes with the shelves and the buttons when the screen changes its shape.
  onScreen(drawFocus);
  // Escape puts away the card of a purchase before it opens the pause.
  w.pause.back(()=>{const held=windows.open;windows.close();return held;});
  readScene(w,()=>[funds.text,w.text(captions[cabinet]),shown().spoken].filter(Boolean).join(' · '));
  w.pause.items([{text:w.text('leaveSaved'),leave:true,tap:()=>{save(w,'workshop');w.pause.close();leave('title');}}]);
}

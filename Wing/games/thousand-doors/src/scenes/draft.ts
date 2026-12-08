import { mountCounterPrint, mountPrint } from './prints.ts';
import type { PlayGame } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { sound } from '../audio.ts';
import { gameRows, content } from '../data.ts';
import { save } from '../persistence.ts';
import { partnersOf, passiveValue, previewUpgrade, slipDetails, turnCapacity } from '../rewards.ts';
import { state } from '../state.ts';
import { baseDamageBonus } from '../workshop.ts';
import { cream, gold, label } from './street.ts';

const centers=[92,225,358];
const ruby=0x802e21, ink=0x35291d;

function effectComparison(id:string,w:WingContext,brief=false):string {
  const compare=(key:string,a:number,b:number)=>{
    if(!brief) return w.text(key,{a,b});
    const row=gameRows<{id:string;zhShort?:string;enShort?:string}>(w,'strings').find(r=>r.id===key);
    const template=w.language==='en'?row?.enShort:row?.zhShort;
    return template?template.replace('{a}',String(a)).replace('{b}',String(b)):w.text(key,{a,b});
  };
  const card=content.upgrades[id];
  const delta=previewUpgrade(id);
  if(card.kind!=='passive') {
    const tube=content.tubes[card.target];
    const direct=(n:number)=>n?tube.damage+baseDamageBonus()+(n-1)*content.rules.levelDamage+passiveValue('turnDamage'):0;
    return compare('draftDirect',direct(delta.before),direct(delta.after));
  }
  const item=content.passives[card.target];
  const kinds={capacity:'draftCapacity',turnAmmo:'draftCapacity',turnDamage:'draftImpactBonus',
    firstHit:'draftFirstBonus',radius:'draftRadius',shield:'draftShield'};
  const before=item.effect==='capacity'||item.effect==='turnAmmo'?turnCapacity():passiveValue(item.effect);
  return compare(kinds[item.effect],before,before+item.value);
}

/** The width of a label's words in its own face, estimated where no canvas can measure them. */
let pen:CanvasRenderingContext2D|null|undefined;
export function textWidth(text:string,size:number,bold=false):number {
  pen??=typeof document!=='undefined'?document.createElement('canvas').getContext('2d'):null;
  if(!pen) return Array.from(text).reduce((sum,c)=>sum+size*(c.charCodeAt(0)<0x2e80?.54:1),0);
  pen.font=(bold?'bold ':'')+size+'px Microsoft YaHei, sans-serif';
  return pen.measureText(text).width;
}

/** Wrap the localized text against the same font width as the printed label. */
export function printedLines(text:string,en:boolean,size:number,width:number,bold=false):string[] {
  const measure=(s:string)=>textWidth(s,size,bold);
  // Keep numerical comparisons ("0 → 3"), Latin words and Chinese sentence endings whole.
  const words=en?text.split(/(?<!→)\s+(?!→)/):text.match(/[A-Za-z][\w'’.-]*|\d+(?:\.\d+)?(?:\s*→\s*\d+(?:\.\d+)?)?[。文度]?|[^\d][，。；、！？]?/gu)??[];
  const lines:string[]=[];
  let line='';
  for(const word of words) {
    const next=line+(line&&en?' ':'')+word;
    if(line && measure(next)>width) { lines.push(line);line=word; }
    else line=next;
  }
  if(line) lines.push(line);
  // A break at a space leaves it at neither end of a centred line.
  return lines.map(row=>row.trim()).filter(Boolean);
}

export function mountSlips(g:PlayGame,w:WingContext) {
  const en=w.language==='en';
  const wave=state.wave, run=state.runId;
  const offers=state.draftOffers.slice();
  const cards=offers.map(id=>{
    const row=content.upgrades[id];
    const item=row.kind==='passive'?content.passives[row.target]:content.tubes[row.target];
    const delta=previewUpgrade(id);
    const metric=row.kind!=='passive'?'draftLevel':'draftHeld';
    const tube=row.kind==='passive'?null:content.tubes[row.target];
    const partners=tube?partnersOf(tube.id).map(key=>content.tubes[key]):[];
    return {id,caption:row[w.language],name:en?item.en:item.zh,slot:item.slot,partners,comparison:effectComparison(id,w),summary:effectComparison(id,w,true),
      kind:w.text(row.kind==='new'?'draftNew':row.kind==='level'?'draftPolish':'draftCharm'),
      description:slipDetails(id,en?'en':'zh'),
      change:w.text(metric,{a:delta.before,b:delta.after})};
  });
  let selected=offers.indexOf(state.selectedOffer);
  const status=w.text('draftStatus',{wave,used:Object.keys(state.inventory).length,limit:content.rules.limitTubes});
  label(g,status,225,154,17,cream);
  const ring=g.sprite(undefined,g.ui);
  for(const [i,card] of cards.entries()) {
    const x=centers[i];
    w.slot2d('ui-slip',{x,y:300,width:123,height:245,layer:g.ui,role:'scenery',
      fallbackDraw(p){
        p.lineStyle(3,0xa5472f).beginFill(0xffe5ad).drawRoundRect(-60,-122,120,244,12).endFill();
        p.lineStyle(1,0xbc753e).drawRoundRect(-56,-117,112,234,9);
      }});
    label(g,card.kind,x,221,16,ruby,true);
    mountCounterPrint(g,w,card.slot,{x,y:270,width:68,height:68,layer:g.ui,role:'reward',
      fallbackDraw(p){
        if(card.slot==='tube-bead') {
          p.lineStyle(2,gold).moveTo(-23,15).lineTo(22,-15);
          for(let i=-2;i<=2;i++) p.beginFill(ruby).drawCircle(i*9,-i*6,6).endFill();
          return;
        }
        if(card.slot==='charm-rule') {
          p.lineStyle(2,ruby).beginFill(gold).drawRoundRect(-28,-7,56,14,3).endFill();
          for(let x=-20;x<=20;x+=8) p.moveTo(x,-6).lineTo(x,0);
          return;
        }
        p.lineStyle(2,ruby).beginFill(0xb73527).drawRoundRect(-13,-19,26,38,5).endFill();
        p.beginFill(gold).drawRect(-12,-13,24,4).drawRect(-12,10,24,4).endFill();
        p.lineStyle(2,ink).moveTo(0,-19).lineTo(4,-25).lineTo(9,-26);
      }});
    const names=printedLines(card.name,en,18,96,true);
    // The words stay on the paper, above the printed band at the foot of the slip.
    names.forEach((name,line)=>label(g,name,x,324+(line-(names.length-1)/2)*20,en?18:20,ink,true));
    label(g,card.summary,x,356,18,ruby,true);
    label(g,card.change,x,378,18,ink);
  }
  // Mark selection with both a bright outline and a check in the margin.
  const tick=g.sprite(v=>{
    v.beginFill(ruby).lineStyle(2,gold).drawCircle(0,0,12).endFill();
    v.lineStyle(3,cream).moveTo(-6,0).lineTo(-1,5).lineTo(7,-5);
  },g.ui);
  tick.y=191;
  const heading=label(g,'',225,449,22,gold,true);
  const body=Array.from({length:4},(_,i)=>label(g,'',225,480+i*22,18,cream));
  const partnerText=label(g,'',225,596,16,cream);
  const seals=cards.map(card=>card.partners.map((partner,i)=>{
    const x=card.partners.length===1?225:i===0?139:311;
    // The partner's picture and name are centred together, the picture just before the name.
    const words=en?partner.en:partner.zh,left=x-(31+textWidth(words,18))/2;
    const icon=mountPrint(g,w,partner.slot,{x:left+11.5,y:595,width:23,height:23,layer:g.ui,
      fallbackDraw(p){p.beginFill(gold).drawCircle(0,0,2).endFill();}});
    const text=label(g,words,left+31+textWidth(words,18)/2,595,18,cream);
    return {icon,text};
  }));
  const partnerCaption=label(g,w.text('draftMateCaption'),225,570,18,gold);
  const redraw=()=>{
    ring.graphics.clear();tick.visible=selected>=0;
    if(selected>=0) {
      const x=centers[selected];
      ring.graphics.lineStyle(3,gold).drawRoundRect(x-64,175,128,251,10);
      tick.x=x+47;
    }
    const card=cards[selected];
    heading.text=card?card.comparison:w.text('draftPick');
    const description=card?card.description:w.text(wave===state.runLength?'draftLastHint':'draftPickHint');
    const lines=printedLines(description,en,18,390);
    body.forEach((field,i)=>{field.text=lines[i]??'';});
    partnerText.text=card&&!card.partners.length?card.change:'';
    partnerCaption.visible=!!card?.partners.length;
    seals.forEach((group,i)=>group.forEach(({icon,text})=>{icon.visible=text.visible=i===selected;}));
  };
  const select=(index:number)=>{
    if(state.phase!=='draft'||state.wave!==wave||state.runId!==run||!cards[index]) return false;
    selected=index;state.selectedOffer=cards[index].id;
    redraw();sound(g,'switch');
    if(!g.reducedMotion) {
      tick.scaleX=tick.scaleY=.78;
      g.tween(tick).to({scaleX:1,scaleY:1},.13,'quadOut');
    }
    save(w,'draft');
    return true;
  };
  redraw();
  return {select,index:()=>selected,id:()=>cards[selected]?.id,
    bind(onSelect:(index:number)=>void) {
      for(const [i,card] of cards.entries()) {
        const hit=g.sprite(v=>v.beginFill(0xffffff,.001).drawRect(-62,-123,124,246).endFill(),g.ui);
        hit.x=centers[i];hit.y=300;
        g.onTap(hit,()=>onSelect(i),{name:[card.caption,card.change,card.comparison,card.description,
          ...card.partners.map(p=>en?p.en:p.zh)].join(' · ')});
      }
    }
  };
}

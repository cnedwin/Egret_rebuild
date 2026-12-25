import { pairLabel, prediction, selection } from './slip-ink.ts';
import { slipPairings } from '../slip-pairings.ts';
import { mountCounterPrint } from './prints.ts';
import { hangPicture } from './still-prints.ts';
import type { PlayGame } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { sound } from '../audio.ts';
import { gameRows, content } from '../data.ts';
import { save } from '../persistence.ts';
import { passiveValue, previewUpgrade, slipDetails, turnCapacity } from '../rewards.ts';
import { state } from '../state.ts';
import { baseDamageBonus } from '../workshop.ts';
import { figures, paperUi, passage } from './paper-ui.ts';
import { page } from './screen-fit.ts';
import { gain } from './shop-counter.ts';
import { cream, edgeOf, gold, label, uiFont } from './street.ts';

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

export function mountSlips(g:PlayGame,w:WingContext) {
  const en=w.language==='en';
  const wave=state.wave, run=state.runId;
  const offers=state.draftOffers.slice();
  const cards=offers.map(id=>{
    const row=content.upgrades[id];
    const item=row.kind==='passive'?content.passives[row.target]:content.tubes[row.target];
    const delta=previewUpgrade(id);
    const metric=row.kind!=='passive'?'draftLevel':'draftHeld';
    const partners=slipPairings(id);
    return {id,caption:row[w.language],name:en?item.en:item.zh,slot:item.slot,partners,comparison:effectComparison(id,w),summary:effectComparison(id,w,true),
      kind:w.text(row.kind==='new'?'draftNew':row.kind==='level'?'draftPolish':'draftCharm'),
      description:slipDetails(id,en?'en':'zh'),
      change:w.text(metric,{a:delta.before,b:delta.after})};
  });
  let selected=offers.indexOf(state.selectedOffer);
  const status=w.text('draftStatus',{wave,used:Object.keys(state.inventory).length,limit:content.rules.limitTubes});
  label(g,status,225,154,18,cream);
  // Each slip is one sheet: its print and its words lie on it and come forward with it.
  const leaves=cards.map((card,i)=>{
    const leaf=g.sprite(p=>p.lineStyle(2,0xa5472f).beginLinearGradientFill(0,-120,0,120,[{offset:0,color:0xfff0cb},{offset:1,color:0xf2cd8e}])
      .drawRoundRect(-58,-120,116,240,18).endFill(),page(g));
    leaf.x=centers[i];leaf.y=300;
    hangPicture(g,w,'ui-slip',leaf,123,245);
    label(g,card.kind,0,-79,18,ruby,true,leaf);
    mountCounterPrint(g,w,card.slot,{x:0,y:-29,width:70,height:70,layer:leaf,role:'reward',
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
    // The words stay on the paper, above the printed band at the foot of the slip.
    // A long English name breaks at its space, which would otherwise count when its first line is centred.
    const name=en&&card.name.length>9?card.name.replace(' ','\n'):card.name;
    passage(g,w,name,0,25,en?94:104,44,en?18:21,ink,{layer:leaf,bold:true,lineSpacing:1});
    const summary=label(g,card.summary,0,57,19,ruby,true,leaf);
    summary.scaleX=Math.min(1,90/summary.width);
    label(g,card.change,0,79,18,ink,false,leaf);
    if(!g.reducedMotion) {
      // The slips are dealt one after another.
      leaf.y=360;leaf.alpha=0;leaf.rotation=(i-1)*9;
      g.tween(leaf).wait(i*.06).to({y:300,alpha:1,rotation:0},.26,'backOut');
    }
    return leaf;
  });
  const accent=selection(g,leaves);
  const heading=passage(g,w,'',225,449,390,30,23,gold,{bold:true});
  const body=passage(g,w,'',225,512,388,88,19,cream);
  const partnerText=passage(g,w,'',225,592,390,26,18,cream);
  const seals=cards.map(card=>card.partners.map((entry,i)=>{
    const partner=entry.pair;
    const x=card.partners.length===1?225:i===0?139:311;
    // The partner's picture and name stand in a row, and the row stands in the middle of its place.
    const ui=paperUi(g,w),place=ui.box({in:page(g),x:x-86,y:572,width:172,height:26,layout:'row',align:'center',justify:'center',gap:6});
    ui.picture({in:place,picture:partner.slot,width:23,height:23});
    ui.label({in:place,text:en?partner.en:partner.zh,size:18,color:cream,fontFamily:uiFont,...edgeOf(cream,18)});
    const note=pairLabel(g,w,entry,x,card.partners.length===1?342:164);
    return {place,note};
  }));
  const partnerCaption=label(g,w.text('draftMateCaption'),225,561,18,gold);
  const redraw=()=>{
    accent(selected);
    const card=cards[selected];
    // The figures that a slip is about stand out: what a comparison comes to in green, the others in gold.
    heading.set({text:card?figures(card.comparison,gain):w.text('draftPick')});
    // The second half of a Chinese sentence starts a line, so that no line is left with a single figure.
    body.set({text:figures(card?card.description.replace('；','；\n'):w.text(wave===state.runLength?'draftLastHint':'draftPickHint'),0xffd36e)});
    partnerText.set({text:card&&!card.partners.length?figures(card.change,gain):''});
    partnerCaption.visible=!!card?.partners.length;
    seals.forEach((group,i)=>group.forEach(({place,note})=>{place.visible=note.visible=i===selected;}));
  };
  const select=(index:number)=>{
    if(state.phase!=='draft'||state.wave!==wave||state.runId!==run||!cards[index]) return false;
    selected=index;state.selectedOffer=cards[index].id;
    redraw();sound(g,'switch');

    save(w,'draft');
    return true;
  };
  redraw();
  return {select,index:()=>selected,id:()=>cards[selected]?.id,
    bind(onSelect:(index:number)=>void) {
      for(const [i,card] of cards.entries()) {
        const hit=g.sprite(v=>v.beginFill(0xffffff,.001).drawRect(-62,-123,124,246).endFill(),page(g));
        hit.x=centers[i];hit.y=300;
        g.onTap(hit,()=>onSelect(i),{name:[card.caption,card.change,card.comparison,card.description,
          ...card.partners.map(p=>p.pair[w.language]+' '+prediction(w,p))].join(' · ')});
      }
    }
  };
}

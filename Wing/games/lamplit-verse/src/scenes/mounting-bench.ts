import { editArt } from './art-slots.ts';
import type { PlayGame, Sprite } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { data } from '../data.ts';
import { quoteMaterial } from '../market.ts';
import { prospectiveScore } from '../rules.ts';
import { state } from '../state.ts';
import { text } from '../words.ts';
import { cardName, gold, ink, localized, pale, paragraph, plate, slip, words } from './desk-art.ts';

const pine=0x1d302b, brass=0xbc9b66, rust=0x883f31;
interface BenchControls {
  select:(id:string)=>void;
  button:(x:number,y:number,w:number,h:number,label:string,role:'primary'|'secondary',tap:()=>void,why?:string)=>void;
  apply:()=>void;
  cancel:()=>void;
  reason:(reason:string,price:number)=>string;
}

export function drawBench(game:PlayGame,wing:WingContext,layer:Sprite,cardId:string,controls:BenchControls) {
  const card=data.cards.find(row=>row.id===cardId)!;
  const offer=state.shopOffers.find(row=>row.slot==='material')!;
  const edit=data.edits.find(row=>row.id===offer.itemId)!;
  const quote=quoteMaterial(cardId);
  const old=data.edits.find(row=>row.id===quote.previousEditId);
  const t=(id:string,v?:Record<string,string|number>)=>text(wing,id,v);
  const label=(id:string)=>localized(data.seasons.find(row=>row.id===id)!,wing);
  plate(game,layer,225,385,428,650,pine,.96,brass,4);
  words(game,layer,t('shop_bench'),30,92,wing.language==='zh'?39:32,pale,'left',true);
  words(game,layer,t('shop_price_balance',{b:state.feeBalance,n:offer.price}),419,121,16,gold,'right');
  const sample=plate(game,layer,225,172,396,78,0xe2d2b0,1,brass,3);
  editArt(wing, edit.slot, {x:-158,y:0,width:63,height:63,layer:sample,role:'material',fallbackDraw:()=>{}});
  words(game,sample,localized(edit,wing),-114,-18,22,ink,'left',true);
  paragraph(game,sample,wing.language==='zh'?edit.descriptionZh:edit.descriptionEn,-114,7,295,15,ink,wing.language,16);
  data.seasons.forEach((season,i)=>{
    const selected=season.id===card.season;
    const tab=plate(game,layer,72+i*102,246,95,56,selected?0xe5cea0:0x32443b,1,selected?gold:brass,3);
    tab.hitArea={x:-48,y:-28,width:96,height:56};
    tab.touchChildren=false;
    words(game,tab,label(season.id),0,0,18,selected?ink:pale,'center',selected);
    game.onTap(tab,()=>{
      const target=data.cards.find(item=>item.season===season.id&&item.rank===card.rank);
      if(target)controls.select(target.id);
    },{name:label(season.id)});
  });
  const cards=data.cards.filter(item=>item.season===card.season).sort((a,b)=>a.rank-b.rank);
  cards.forEach((item,i)=>{
    const x=70+i%4*103, y=313+Math.floor(i/4)*75, selected=item.id===cardId;
    if(selected)plate(game,layer,x,y,86,72,0xc37c38,1,gold,4);
    const paper=slip(game,wing,layer,item.id,true,state.cardEdits[item.id]);
    paper.x=x;paper.y=y;
    game.onTap(paper,()=>controls.select(item.id),{name:cardName(wing,item.id)});
  });
  const edited={...state.cardEdits,[cardId]:edit.id};
  const before=old?localized(old,wing):t('shop_untreated');
  const after=localized(edit,wing);
  const preview=(x:number,heading:string,finish:string,score:{points:number;multiplier:number},isNew:boolean)=>{
    const side=plate(game,layer,x,577,194,126,isNew?0xefe0ba:0xd8cbaa,1,brass,3);
    words(game,side,heading,-82,-44,15,isNew?rust:ink);
    const text=words(game,side,finish,-82,-16,22,ink,'left',true);
    text.scaleX=Math.min(1,168/Math.max(text.width,1));
    words(game,side,t('shop_glyph_value',{n:score.points}),-82,14,17,ink);
    words(game,side,t('shop_glyph_multiplier',{n:score.multiplier}),-82,39,16,ink);
  };
  preview(121,t('shop_before')+' · '+localized(card,wing),before,quote.before,false);
  preview(329,t('shop_after')+' · '+localized(card,wing),after,quote.after,true);
  if(state.lastBill) {
    const a=prospectiveScore(state.lastBill.cardIds)?.total??0;
    const b=prospectiveScore(state.lastBill.cardIds,state.sealOrder,edited)?.total??a;
    words(game,layer,t('shop_glyph_context',{a,b}),225,669,20,gold,'center',true);
  }
  controls.button(92,744,149,51,t('shop_cancel'),'secondary',controls.cancel);
  const why=quote.ok?'':controls.reason(quote.reason,quote.price);
  controls.button(304,744,242,63,why||t(old?'shop_replace_edit':'shop_apply',{n:quote.price}),
    'primary',controls.apply,why);
}

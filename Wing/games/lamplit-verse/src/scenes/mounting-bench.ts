import type { Sprite, TextRun } from '@egret/2d';
import { data } from '../data.ts';
import { quoteMaterial } from '../market.ts';
import { prospectiveScore } from '../rules.ts';
import { state } from '../state.ts';
import { text } from '../words.ts';
import { cardName, gold, hair, ink, localized, pale, plate, slip, squeeze, teal, words } from './desk-art.ts';
import { fitLine } from './chapter-paper.ts';
import { inkNumbers, lamplit, onPaper, tint, type Inks } from './ink-words.ts';
import { inkedLine } from './paper-ui.ts';
import type { Windows } from './windows.ts';

const rust=0x883f31, olive=0x6f573a, width=430, height=752;
export interface BenchControls {
  select(id:string):void;
  apply():void;
  reason(reason:string, price:number):string;
}

/** The mounting bench: a craft, the slip that is to wear it, and what the slip is worth before and after. */
export function openBench(windows:Windows, controls:BenchControls, gone:()=>void) {
  windows.show(width,height,gone);
  return (cardId:string)=>drawBench(windows,cardId,controls);
}

function drawBench(windows:Windows, cardId:string, controls:BenchControls) {
  const {game,wing,ui}=windows, page=windows.page();
  const card=data.cards.find(row=>row.id===cardId)!;
  const offer=state.shopOffers.find(row=>row.slot==='material')!;
  const edit=data.edits.find(row=>row.id===offer.itemId)!;
  const quote=quoteMaterial(cardId);
  const old=data.edits.find(row=>row.id===quote.previousEditId);
  const t=(id:string, vars?:Record<string,string|number>)=>text(wing,id,vars);
  fitLine(game,page,t('shop_bench'),24,40,196,wing.language==='zh' ? 34 : 28,ink,'left',true);
  const coin=(value:number):TextRun=>({text:String(value),color:onPaper.points,bold:true,size:21});
  inkedLine(ui,page,inkNumbers(values=>t('shop_price_balance',values),{b:coin(state.feeBalance),n:coin(offer.price)}),width-214,42,
    {size:16,width:190,align:'right',color:olive});
  // The craft that is on the bench today.
  const sample=plate(game,page,width/2,106,width-36,76,teal,1,hair,6);
  ui.picture({in:sample,x:-186,y:-33,width:66,height:66,picture:edit.slot});
  fitLine(game,sample,localized(edit,wing),-108,-21,290,23,gold,'left',true);
  ui.label({in:sample,x:-108,y:-3,width:290,size:16,color:pale,lineSpacing:2,wordWrap:true,maxLines:2,
    text:tint(wing.language==='zh' ? edit.descriptionZh : edit.descriptionEn,lamplit)});
  data.seasons.forEach((season,i)=>{
    const chosen=season.id===card.season;
    ui.button({in:page,x:18+i*100,y:152,width:94,height:48,text:localized(season,wing),
      onTap:()=>{
        const target=data.cards.find(item=>item.season===season.id && item.rank===card.rank);
        if(target && !chosen) controls.select(target.id);
      },
      skin:(skin,root)=>{
        const face=skin.shape({in:root,width:'100%',height:'100%',radius:7});
        const label=skin.label({in:root,centerX:0,centerY:0,size:19,bold:chosen,color:chosen ? 0xfff1cf : season.color,maxLines:1});
        return {label,show:press=>face.set({color:chosen ? 0x9c3a22 : press==='down' ? 0xd9c394 : 0xf1e2bf,stroke:1,strokeColor:hair,strokeAlpha:.7})};
      }});
  });
  data.cards.filter(item=>item.season===card.season).sort((a,b)=>a.rank-b.rank).forEach((item,i)=>{
    const x=68+i%4*98, y=242+Math.floor(i/4)*77, selected=item.id===cardId;
    if(selected) plate(game,page,x,y+1,84,76,rust,1,gold,8);
    const paper=slip(game,wing,page,item.id,true,state.cardEdits[item.id]);
    paper.x=x; paper.y=y;
    game.onTap(paper,()=>controls.select(item.id),{name:cardName(wing,item.id)});
  });
  const side=(x:number, own:boolean, heading:string, finish:string, score:{points:number; multiplier:number})=>{
    const panel=plate(game,page,x,500,190,120,own ? teal : 0xe3d4b0,1,hair,6), inks:Inks=own ? lamplit : onPaper, said=own ? pale : ink;
    // The words of the second sheet begin clear of the arrow between the two.
    const left=own ? -74 : -82, room=own ? 158 : 160;
    fitLine(game,panel,heading,left,-44,room,15,own ? gold : olive);
    squeeze(words(game,panel,finish,left,-18,23,said,'left',true),finish,room,23,true);
    const value=(at:number, id:string, n:number, color:number)=>inkedLine(ui,panel,
      inkNumbers(values=>t(id,values),{n:{text:String(n),color,bold:true,size:23}}),left,at,{size:16,width:room,color:said});
    value(12,'shop_glyph_value',score.points,inks.base);
    value(41,'shop_glyph_multiplier',score.multiplier,inks.multiplier);
  };
  side(width/2-98,false,t('shop_before')+' · '+localized(card,wing),old ? localized(old,wing) : t('shop_untreated'),quote.before);
  side(width/2+98,true,t('shop_after')+' · '+localized(card,wing),localized(edit,wing),quote.after);
  arrow(windows,page);
  if(state.lastBill) {
    const a=prospectiveScore(state.lastBill.cardIds)?.total ?? 0;
    const b=prospectiveScore(state.lastBill.cardIds,state.sealOrder,{...state.cardEdits,[cardId]:edit.id})?.total ?? a;
    const runs=inkNumbers(values=>t('shop_glyph_context',values),{a:{text:String(a),color:onPaper.sign,bold:true,size:21},
      b:{text:String(b),color:onPaper.points,bold:true,size:26}});
    if(b!==a) runs.push({text:'   '+(b>a ? '+' : '−')+Math.abs(b-a),color:b>a ? onPaper.base : rust,bold:true,size:21});
    inkedLine(ui,page,runs,20,585,{size:18,width:width-40,align:'center',color:ink});
  }
  const why=quote.ok ? '' : controls.reason(quote.reason,quote.price);
  windows.button(page,why || t(old ? 'shop_replace_edit' : 'shop_apply',{n:quote.price}),width/2,636,width-60,()=>controls.apply(),{main:true,enabled:!why});
  windows.button(page,t('shop_cancel'),width/2,703,220,()=>windows.close());
}

/** From the slip as it is to the slip as it would be. */
function arrow({game}:Windows, page:Sprite) {
  const node=game.sprite(g=>g.beginFill(rust).drawCircle(0,0,16).endFill().lineStyle(1.5,gold).drawCircle(0,0,16)
    .lineStyle(3,0xfff1cf).moveTo(-7,0).lineTo(7,0).moveTo(1,-6).lineTo(7,0).lineTo(1,6),page);
  node.x=width/2; node.y=500;
}

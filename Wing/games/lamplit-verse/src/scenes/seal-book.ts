import { sealArt } from './art-slots.ts';
import type { PlayGame, Sprite } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { data } from '../data.ts';
import { evaluateVerse } from '../verse.ts';
import { sfx } from '../sound.ts';
import { cardOf, hair, ink, localized, paragraph, plate, words } from './desk-art.ts';

/** A leaf in the existing desk folio. Trial impressions never enter the run ledger. */
interface Folio {
  game: PlayGame;
  wing: WingContext;
  pagePane(height:number):Sprite;
  pageButton(layer:Sprite,label:string,x:number,y:number,width:number,tap:()=>void,primary?:boolean):void;
  exampleRack(pane:Sprite,ids:string[],y:number):void;
  indexPage():void;
  closePopup():void;
  folioTurn?: (direction:number)=>void;
}
const perLeaf=10;
export function showSealIndex(book:Folio, page=0):void {
  const {game,wing}=book;
  const pages=Math.ceil(data.seals.length/perLeaf);
  const at=(page+pages)%pages;
  const pane=book.pagePane(694);
  words(game,pane,wing.text('seal_index',{n:data.seals.length}),-179,-301,30,ink,'left',true);
  words(game,pane,(at+1)+' / '+pages,179,-296,18,0x755638,'right');
  data.seals.slice(at*perLeaf,(at+1)*perLeaf).forEach((seal,i)=>{
    const x=i%2?97:-97, y=-221+Math.floor(i/2)*89;
    const tag=plate(game,pane,x,y,184,75,0xf1e2bb,1,hair);
    tag.touchChildren=false;
    sealArt(wing, seal.slot, {x:-56,y:0,width:55,height:58,layer:tag,label:localized(seal,wing),fallbackDraw:()=>{}});
    const price=data.prices.find(row=>row.id===seal.priceId)!;
    const label=words(game,tag,localized(seal,wing),-19,-11,wing.language==='zh'?21:15,ink,'left',true);
    label.scaleX=Math.min(1,105/Math.max(1,label.width));
    words(game,tag,wing.text('mkt_cost',{n:price.amount}),-19,16,15,0x805735);
    game.onTap(tag,()=>{sfx(game,'read');showSealTrial(book,at*perLeaf+i);},{name:localized(seal,wing)});
  });
  book.folioTurn=d=>showSealIndex(book,at+d);
  book.pageButton(pane,wing.text('desk_prev'),-127,220,107,()=>showSealIndex(book,at-1));
  book.pageButton(pane,wing.text('desk_contents'),0,220,107,()=>book.indexPage());
  book.pageButton(pane,wing.text('desk_next'),127,220,107,()=>showSealIndex(book,at+1));
  book.pageButton(pane,wing.text('desk_close'),0,290,236,()=>book.closePopup(),true);
}

function showSealTrial(book:Folio,index:number,reverse=false):void {
  const {game,wing}=book, seal=data.seals[index], sample=seal.sample;
  const pane=book.pagePane(716);
  const ids=reverse?[...sample.sealIds].reverse():sample.sealIds;
  const bill=evaluateVerse(sample.cardIds,ids,sample)!;
  const heading=words(game,pane,localized(seal,wing),-180,-282,33,ink,'left',true);
  heading.scaleX=Math.min(1,256/Math.max(1,heading.width));
  words(game,pane,wing.text('seal_index',{n:data.seals.length})+'  ·  '+(index+1)+' / '+data.seals.length,-178,-321,15,0x78543b);
  sealArt(wing, seal.slot, {x:135,y:-277,width:87,height:88,layer:pane,label:localized(seal,wing),fallbackDraw:()=>{}});
  paragraph(game,pane,wing.language==='zh'?seal.descriptionZh:seal.descriptionEn,-177,-211,354,18,ink,wing.language);
  book.exampleRack(pane,sample.cardIds,-111);
  const editedWord = sample.cardIds.find(id => sample.cardEdits?.[id]);
  if(editedWord)words(game,pane,wing.text('seal_edited',{word:localized(cardOf(editedWord),wing)}),-176,-44,14,0x866239);
  const steps=bill.steps.filter(step=>step.kind==='seal');
  steps.forEach((step,i)=>{
    const row=data.seals.find(s=>s.id===step.sealId)!;
    const y=-10+i*48;
    sealArt(wing, row.slot, {x:-158,y,width:35,height:36,layer:pane,label:localized(row,wing),fallbackDraw:()=>{}});
    const label=words(game,pane,localized(row,wing),-130,y,wing.language==='zh'?18:15,ink,'left',true);
    label.scaleX=Math.min(1,112/Math.max(1,label.width));
    const expr=step.triggered===false?wing.text('mkt_trial_skip'):step.base+' × '+step.multiplier+' = '+step.subtotal;
    words(game,pane,expr,178,y,18,step.triggered===false?0x746d5d:0x7d362a,'right');
  });
  words(game,pane,wing.text('desk_form_product',{b:bill.base,m:bill.multiplier,n:bill.total}),0,155,28,ink,'center',true);
  book.folioTurn=d=>showSealTrial(book,(index+d+data.seals.length)%data.seals.length);
  book.pageButton(pane,wing.text('seal_reverse'),0,219,240,()=>{sfx(game,'seal');showSealTrial(book,index,!reverse);},true);
  book.pageButton(pane,wing.text('desk_prev'),-127,294,107,()=>book.folioTurn?.(-1));
  book.pageButton(pane,wing.text('desk_contents'),0,294,107,()=>showSealIndex(book,Math.floor(index/perLeaf)));
  book.pageButton(pane,wing.text('desk_next'),127,294,107,()=>book.folioTurn?.(1));
}

import type { SkinBox, TextRun } from '@egret/2d';
import { data } from '../data.ts';
import { state, type Bill, type Receipt } from '../state.ts';
import { text } from '../words.ts';
import { cardName, hair, ink, localized, paragraph, plate, words } from './desk-art.ts';
import { fitLine } from './chapter-paper.ts';
import { inkNumbers, onPaper, sumInks } from './ink-words.ts';
import { inkedLine, sealRow } from './paper-ui.ts';
import type { Windows } from './windows.ts';

const rust=0x873c30, olive=0x6f573a, width=424;
const sealOf=(id:string)=>data.seals.find(seal=>seal.id===id)!;
const factors=(base:number, multiplier:number, size?:number):TextRun[]=>[{text:String(base),color:onPaper.base,bold:true,size},
  {text:' × ',color:onPaper.sign,size},{text:String(multiplier),color:onPaper.multiplier,bold:true,size}];

/** The last hand counted again, seal by seal: with the case as it is, or as it would be with the seal on the shelf. */
export function trialSheet(windows:Windows, {bill,note,offered,turn}:{bill:Bill; note?:string; offered:boolean; turn?:()=>void}) {
  const {game,wing,ui}=windows, page=windows.page(), t=(id:string)=>text(wing,id);
  words(game,page,t('mkt_trial'),26,44,32,ink,'left',true);
  words(game,page,t(offered ? 'mkt_trial_offer' : 'mkt_case'),width-26,48,17,rust,'right');
  words(game,page,t('mkt_trial_head'),27,86,18,olive);
  if(note) fitLine(game,page,note,27,112,width-54,17,rust);
  const steps=bill.steps.filter(step=>step.kind==='seal'), top=note ? 134 : 112;
  steps.forEach((step,i)=>{
    const item=sealOf(step.sealId!), fired=step.triggered!==false, y=top+i*82;
    const row=ui.box({in:page,x:18,y,width:width-36,height:74});
    ui.shape({in:row,width:'100%',height:'100%',radius:7,color:fired ? 0xf6e9c8 : 0xdfd2b1,stroke:1,strokeColor:hair,strokeAlpha:.6});
    ui.picture({in:row,left:9,centerY:0,width:56,height:56,picture:item.slot}).alpha=fired ? 1 : .55;
    fitLine(game,row,(i+1)+' · '+localized(item,wing),78,22,214,20,ink,'left',true);
    words(game,row,t(step.frozen ? 'desk_frozen' : fired ? 'mkt_trial_hit' : 'mkt_trial_skip'),width-50,22,16,fired || step.frozen ? rust : olive,'right');
    inkedLine(ui,row,fired ? [...factors(step.beforeBase,step.beforeMultiplier),{text:'   →   ',color:olive},...factors(step.base,step.multiplier,24)]
      : factors(step.beforeBase,step.beforeMultiplier),78,52,{size:20,width:width-128,color:ink,brush:true});
  });
  const sum=top+steps.length*82+40;
  inkedLine(ui,page,sumInks(text(wing,'desk_form_product',{b:bill.base,m:bill.multiplier,n:bill.total}),onPaper,36),20,sum,
    {size:20,width:width-40,align:'center',color:olive,brush:true});
  const foot=trialHeight(steps.length,!!note)-46;
  if(turn) windows.button(page,t(offered ? 'mkt_case' : 'mkt_trial_offer'),104,foot,164,turn);
  windows.button(page,t('desk_close'),turn ? 306 : width/2,foot,turn ? 204 : 280,()=>windows.close(),{main:true});
}
export const trialHeight=(seals:number, note:boolean)=>(note ? 134 : 112)+seals*82+176;

/** What this seat has earned, and every purchase since. */
export function ledgerSheet(windows:Windows, record:Receipt | undefined, named:(purchase:typeof state.purchases[number])=>string) {
  const {game,wing,ui}=windows, purchases=state.purchases.filter(entry=>entry.encounterIndex===state.encounterIndex);
  const height=314+Math.max(1,purchases.length)*56;
  windows.show(width,height);
  const page=windows.page(), t=(id:string, vars?:Record<string,string|number>)=>text(wing,id,vars);
  const money=(value:string|number, color:number, size=26):TextRun=>({text:String(value),color,size,bold:true});
  words(game,page,t('mkt_account'),28,48,35,ink,'left',true);
  inkedLine(ui,page,inkNumbers(values=>t('mkt_earned',values),{n:money(record?.reward ?? 0,onPaper.base,28)}),28,104,{size:20,width:width-56,color:0x425d42});
  if(!purchases.length) words(game,page,t('shop_empty'),28,162,19,olive);
  purchases.forEach((entry,i)=>{
    const y=162+i*56;
    game.rect(width/2,y-28,width-52,1,hair,page).alpha=.5;
    paragraph(game,page,named(entry),28,y-2,256,18,ink,wing.language,18);
    inkedLine(ui,page,['−',...inkNumbers(values=>t('mkt_cost',values),{n:money(entry.price,rust,24)})],width-148,y,{size:18,width:120,align:'right',color:rust});
  });
  game.rect(width/2,height-140,width-52,1.5,hair,page);
  inkedLine(ui,page,[t('desk_purse')+'   ',money(state.feeBalance,onPaper.points,30)],28,height-108,{size:22,width:width-56,color:ink});
  windows.button(page,t('desk_close'),width/2,height-46,280,()=>windows.close(),{main:true});
}

/** The case is full: which of its seals makes room for the one on the shelf. */
export function choiceSheet(windows:Windows, incoming:string, price:number, choose:(index:number)=>void) {
  const {game,wing,ui}=windows, held=state.sealOrder.map(sealOf), item=sealOf(incoming);
  const height=246+held.length*86;
  windows.show(width,height);
  const page:SkinBox=windows.page(), t=(id:string, vars?:Record<string,string|number>)=>text(wing,id,vars);
  fitLine(game,page,t('mkt_pick_old'),26,42,width-52,30,ink,'left',true);
  plate(game,page,width/2,96,width-36,58,0x1d302b,1,hair,6);
  ui.picture({in:page,x:28,y:72,width:48,height:48,picture:item.slot});
  fitLine(game,page,localized(item,wing),88,96,190,22,0xf5ebd7,'left',true);
  words(game,page,t('mkt_cost',{n:price}),width-34,96,20,0xf7c879,'right',true);
  words(game,page,t('mkt_case'),28,146,16,olive);
  const list=ui.list({in:ui.box({in:page,left:18,right:18,top:162}),width:'100%',items:held,gap:8,selected:0,item:sealRow(game,wing),
    onTap:(_seal,index)=>{list.selected=index; use.text=t('mkt_use_slot',{n:index+1});}});
  const use=windows.button(page,t('mkt_use_slot',{n:1}),296,height-46,226,()=>choose(list.selected),{main:true});
  windows.button(page,t('cancel'),100,height-46,150,()=>windows.close());
  return {move(step:number) {this.pick((list.selected+step+held.length)%held.length);},
    pick(index:number) {if(held[index]) {list.selected=index; use.text=t('mkt_use_slot',{n:index+1});}},
    use:()=>choose(list.selected)};
}

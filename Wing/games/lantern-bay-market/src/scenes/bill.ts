import type { PlayGame, Sprite } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import type { MarketData } from '../data.ts';
import type { GameState } from '../state.ts';
import type { LedgerActions } from './ledger.ts';
import { buildStreet } from './street.ts';
import { art, box, label } from './widgets.ts';

export type AdState = 'ready'|'watching'|'unavailable'|'unsupported';

function duration(ms:number):string {
  const seconds=Math.floor(Math.max(0,ms)/1000);
  return [Math.floor(seconds/3600),Math.floor(seconds/60)%60,seconds%60]
    .map(n=>String(n).padStart(2,'0')).join(':');
}

export function buildBill(game:PlayGame,wing:WingContext,state:GameState,data:MarketData,api:LedgerActions) {
  const bill=state.pendingBills[0];
  if(!bill)return Object.assign((_direction:number)=>{},{update:(_dt?:number)=>api.back()});
  const t=(id:string,vars?:Record<string,string|number>)=>wing.text(id,vars);
  const name=(row:{zh:string,en:string})=>row[wing.language];
  const paper=0xf3e4c4,ink=0x382822,walnut=0x72543f,vermilion=0x964731,jade=0x345748;
  const wording=(layer:Sprite,value:string,x:number,y:number,size:number,color=ink,
    align:'left'|'center'|'right'='left',bold=false)=>
    label(game,layer,value,x,y,size,color,{align,bold,fontFamily:'Microsoft YaHei'});
  const framing=game.ui;
  game.rect(225,400,450,800,0x263733);
  const street=buildStreet(game,wing,framing,state,data,(_id,index)=>api.open('stalls',index));
  street(0);
  box(game,framing,225,24,454,50,1,0x293a36);
  art(wing,framing,'ui-orders',30,24,26,28);
  wording(framing,t('openStalls'),50,24,17,0xffe5b4,'left',true);
  art(wing,framing,'ui-coin',244,24,23,23);
  const purse=wording(framing,String(state.gold),263,24,19,0xffe5aa,'left',true);
  game.rect(225,170,450,3,0xc88a56,framing);

  const sheet=game.sprite(undefined,framing);
  box(game,sheet,229,462,371,575,13,0x1c2b28);
  box(game,sheet,225,455,371,577,13,paper);
  art(wing,sheet,'receipt-paper',225,455,371,577).alpha=.5;
  game.rect(225,171,363,6,vermilion,sheet);
  for(let x=53;x<403;x+=13)game.circle(x,743,2.4,0x263733,sheet);
  const left=62,right=388;
  const rule=(y:number)=>game.rect(225,y,right-left,1,0xbca27c,sheet);
  const serial=t('openSerial',{n:String(bill.id).padStart(4,'0')});
  wording(sheet,serial,225,196,13,walnut,'center',true);
  wording(sheet,t('billTitle'),225,230,31,ink,'center',true);
  box(game,sheet,225,291,326,65,7,0xe8d5af,0xcab18f);
  game.rect(225,291,1,39,0xc4a886,sheet);
  for(const [center,heading,ms] of [[144,'billAway',bill.elapsedMs],[306,'billCredited',bill.creditedMs]] as const){
    wording(sheet,t(heading),center,277,13,walnut,'center',true);
    const timer=wording(sheet,duration(ms),center,303,19,jade,'center',true);
    timer.scaleX=Math.min(1,144/Math.max(1,timer.width));
  }
  wording(sheet,t('billTariffs'),left,348,15,walnut,'left',true);
  const combined=bill.rows.reduce((sum,row)=>sum+row.rate,0);
  wording(sheet,t('counter.rate',{n:combined}),right,348,15,jade,'right',true);
  rule(364);
  for(const [index,position] of data.street.stalls.entries()){
    const row=bill.rows.find(r=>r.stall===position.id);
    const stall=data.stalls[position.id],dish=row?.item?data.items[row.item]:undefined;
    const y=390+index*49;
    box(game,sheet,83,y,40,39,7,dish?0xe6ca9b:0xe7d9bf);
    const drawing=art(wing,sheet,dish?.slot??stall.facades[0],83,y,35,33);
    if(!dish)drawing.alpha=.64;
    wording(sheet,name(stall),111,y-10,wing.language==='zh'?17:15,ink,'left',true);
    wording(sheet,dish?name(dish):row?.grade?t('displayEmpty'):t('opensAt',{n:stall.minLevel}),111,y+11,13,walnut);
    wording(sheet,t('counter.rate',{n:row?.rate??0}),right,y,14,row?.rate?jade:walnut,'right',!!row?.rate);
    if(index<data.street.stalls.length-1)rule(y+24);
  }
  for(let x=60;x<390;x+=11)game.rect(x,524,6,1,0xad9069,sheet);
  game.circle(41,524,6,0x263733,sheet);
  game.circle(409,524,6,0x263733,sheet);
  wording(sheet,t('billTotal'),left,555,18,ink,'left',true);
  art(wing,sheet,'ui-coin',right-100,559,25,25);
  const total=wording(sheet,String(bill.amount),right,558,30,vermilion,'right',true);
  total.scaleX=Math.min(1,82/Math.max(1,total.width));
  const status=wording(sheet,'',225,603,14,walnut,'center',true);
  const adIcon=art(wing,sheet,'ui-ad',75,603,23,20);
  const adState=()=>api.getAdState?.()??'ready';
  const watching=()=>adState()==='watching';
  const claim=(multiplier:1|2)=>{
    if(state.pendingBills[0]?.id===bill.id&&(multiplier===1||!watching()))api.claimOffline?.(bill.id,multiplier);
  };
  const fold=()=>api.open('stalls');
  wing.ui.button(t('billCash',{n:bill.amount}),{x:225,y:756,width:360,role:'primary'},()=>claim(1));
  const video=wing.ui.button(t('billDouble',{n:bill.amount*2}),{x:132,y:674,width:206,role:'secondary',size:16},()=>claim(2));
  wing.ui.button(t('billFold'),{x:332,y:674,width:177,role:'secondary',size:16},fold);
  if(!game.reducedMotion){
    sheet.y=12;
    game.tween(sheet).to({y:0},.24,'quadOut');
  }
  const update=(dt=0)=>{
    if(sheet.isDisposed||game.scope.signal.aborted)return;
    if(state.pendingBills[0]?.id!==bill.id){
      if(state.pendingBills.length)api.open('offline');
      else api.back();
      return;
    }
    street(dt);
    if(purse.text!==String(state.gold))purse.text=String(state.gold);
    const current=adState();
    const message=current==='watching'?t('billVideoWait'):(current==='unavailable'||current==='unsupported')?t('billVideoFailed'):'';
    adIcon.visible=!!message;
    if(status.text!==message)status.text=message;
    const blocked=current==='watching'||current==='unsupported';
    if(blocked && (!video.disabled||video.why!==message))video.disable(message);
    else if(!blocked && video.disabled)video.enable();
  };
  update();
  return Object.assign((_direction:number)=>{},{update});
}

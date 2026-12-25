import type { PlayGame, Sprite } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import type { MarketData } from '../data.ts';
import type { GameState } from '../state.ts';
import type { LedgerActions } from './ledger.ts';
import { buildStreet } from './street.ts';
import { pageButton, paperSheet } from './page.ts';
import { above, below, fit, pageLayer, shores, skyBar } from './room.ts';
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
  const ink=0x382822,walnut=0x72543f,vermilion=0x964731,jade=0x345748;
  const wording=(layer:Sprite,value:string,x:number,y:number,size:number,color=ink,
    align:'left'|'center'|'right'='left',bold=false)=>
    label(game,layer,value,x,y,size,color,{align,bold,fontFamily:'Microsoft YaHei'});
  // The street goes on behind the bill, up to the top of the window.
  const framing=pageLayer(game);
  shores(game,wing,framing);
  const night=game.sprite(undefined,framing);
  fit(game,night,()=>{night.graphics.clear().beginFill(0x06262d).drawRect(0,above(),450,below()-above()).endFill();});
  const street=buildStreet(game,wing,framing,state,data,(_id,index)=>api.open('stalls',index));
  street(0);
  const bar=game.sprite(undefined,framing);
  skyBar(game,bar);
  const inked={bold:true,stroke:2.5,strokeColor:0x05161b};
  art(wing,bar,'ui-orders',30,24,28,30);
  label(game,bar,t('openStalls'),52,24,18,0xffe9ba,inked);
  art(wing,bar,'ui-coin',244,24,25,25);
  const purse=label(game,bar,String(state.gold),263,24,19,0xffe5aa,{...inked,retainLastText:true});
  const sheet=game.sprite(undefined,framing);
  paperSheet(game,wing,sheet,225,441,368,562);
  const left=62,right=388;
  const rule=(y:number)=>game.rect(225,y,right-left,1,0xbca27c,sheet);
  const serial=t('openSerial',{n:String(bill.id).padStart(4,'0')});
  wording(sheet,serial,225,194,13,walnut,'center',true);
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
  pageButton(wing,t('billCash',{n:bill.amount}),{layer:framing,x:225,y:762,width:372,height:60,role:'primary',size:21},()=>claim(1));
  const video=pageButton(wing,t('billDouble',{n:bill.amount*2}),{layer:framing,x:141,y:674,width:182,role:'secondary',size:16},()=>claim(2));
  pageButton(wing,t('billFold'),{layer:framing,x:321,y:674,width:162,role:'secondary',size:16},fold);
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

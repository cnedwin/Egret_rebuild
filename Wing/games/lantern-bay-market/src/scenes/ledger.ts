import type { PlayGame, Sprite } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { marketTheme } from './theme.ts';
import { displayDish } from './display-dish.ts';
import type { MarketData } from '../data.ts';
import type { GameState } from '../state.ts';
import { canDeliver, countItem, focusedTicket, renovationOffer, stallFacade, stallRate, type Action } from '../rules.ts';
import { openPage, pageButton } from './page.ts';
import { shaders } from './shader-shelf.ts';
import { art, box, broad, buttonArea, fitPicture, label, plate, star } from './widgets.ts';
import { buildBill, type AdState } from './bill.ts';
import { buildCalendar } from './calendar.ts';
import { buildFeast, drawFeastRequirements } from './feast.ts';

/** What a page answers to: the keys left and right, each frame, and the back key where the page closes by itself. */
export type PageControl=((direction:number)=>void)&{update?:(dt?:number)=>void;close?:()=>void};
export type Page = 'orders'|'stalls'|'calendar'|'receipt'|'goal'|'food'|'chains'|'decor'|'offline'|'feast';
const headings = {orders:'openOrders',stalls:'openStalls',food:'openFood',chains:'counter.chain',decor:'decorPage'};
const ink=0x382211, sepia=0x69442b, red=0xa5331b, moss=0x105453;
type Command = {text:string, run:()=>void, role?:'secondary'|'danger', why?:()=>string};
export interface LedgerActions {
  locate(item:string):void;
  open(page:Page,cell?:number):void;
  back():void;
  act(action:Action):void;
  claimOffline?(id:number,multiplier:1|2):void;
  getAdState?():AdState;
}

export function buildLedger(game:PlayGame,wing:WingContext,state:GameState,data:MarketData,page:Page,cell:number,api:LedgerActions):PageControl {
  if(page==='feast') {
    if(state.feast)return buildFeast(game,wing,data,state.feast,api);
    page='goal';
  }
  if(page==='offline')return buildBill(game,wing,state,data,api);
  if(page==='calendar')return buildCalendar(game,wing,state,data,cell,api);
  const t=(id:string,vars?:Record<string,string|number>)=>wing.text(id,vars);
  const name=(row:{zh:string,en:string})=>row[wing.language];
  // The page moves down with the counter on a long phone. The bay above it fills what is left of the window.
  const ui=openPage(game,wing,{shore:176,paper:{x:225,y:438,width:382,height:556}});
  const text=(words:string,x:number,y:number,size=18,color=ink,align:'left'|'center'|'right'='left',bold=false)=>{
    return game.text(words,{layer:ui,x,y,size:Math.max(marketTheme.font.caption,size),color,align,bold,fontFamily:'Microsoft YaHei',baseline:'middle'});
  };
  const picture=(id:string,x:number,y:number,width:number,height=width)=>{
    art(wing,ui,id,x,y,width,height);
  };
  const rule=(y:number)=>game.sprite(g=>broad(g).beginLinearGradientFill(63,0,387,0,[
    {offset:0,color:0xa9875a,alpha:0},{offset:.16,color:0xa9875a},{offset:.84,color:0xa9875a},{offset:1,color:0xa9875a,alpha:0}
  ]).drawRect(63,y-.6,324,1.2).endFill(),ui);
  game.sprite(g=>{
    g.beginLinearGradientFill(0,98,0,140,[{offset:0,color:0x1a5a57},{offset:1,color:0x08282f}])
      .drawRect(0,98,450,42).endFill();
    for(const y of [98,139.5])g.lineStyle(1.2,0xdeb16b).moveTo(0,y).lineTo(450,y);
    star(g,225,119,5,8,0xffd28a);
  },ui);
  const night={bold:true,stroke:2.5,strokeColor:0x05202a};
  label(game,ui,t('counter.title'),32,119,20,0xffe9ba,night);
  const purse=label(game,ui,t('countGold',{n:state.gold}),418,119,18,0xffdf94,{...night,align:'right',retainLastText:true});
  const fitPurse=()=>{purse.scaleX=Math.min(1,173/Math.max(1,purse.width));};
  fitPurse();
  // The sheet hangs from two brass pins under the shop sign.
  game.sprite(g=>{
    g.beginLinearGradientFill(0,157,0,167,[{offset:0,color:0xdb5a33},{offset:1,color:0x9c2c12}]).drawRoundRect(29,157,392,9,4).endFill();
    for(const x of [55,395]){
      g.lineStyle(2.4,0x9a3d1e).moveTo(x,140).lineTo(x,162).lineStyle();
      g.beginFill(0xffd98c).drawCircle(x,162,7).endFill().beginFill(0x145c59).drawCircle(x,162,5).endFill();
    }
    g.lineStyle(1,0xa57032,.6).drawRoundRect(44,174,362,532,14);
  },ui);
  const title=page==='receipt'?name(data.goals.opening):page==='goal'?name(data.goals.feast):t(headings[page]);
  const isStall=page==='stalls';
  const billsAtOpen=state.pendingBills.length;
  const openStalls=data.street.stalls.filter(s=>state.stalls[s.id]);
  const focused=focusedTicket(state);
  const requested=data.street.stalls[cell];
  const chosenPos=requested&&state.stalls[requested.id]?requested:
    openStalls.find(pos=>focused&&state.ordersByStall[pos.id]?.ticket===focused.ticket)??openStalls[0];
  const serial=page==='receipt'?state.receipt?.ticket:page==='orders'?state.ordersByStall[chosenPos.id]?.ticket:undefined;
  text(serial?t('openSerial',{n:serial}):name(data.street),225,isStall?178:193,13,sepia,'center');
  text(title,225,isStall?204:238,isStall?27:34,ink,'center',true);
  rule(isStall?235:272);
  const note=(id:string,y:number)=>{
    const words=t(id);
    if(wing.language==='zh' || words.length<=39) {text(words,225,y,wing.language==='zh'?16:15,sepia,'center');return;}
    const parts=words.split(' '), lines:string[]=[];
    let line='';
    for(const word of parts) {
      if(line && (line+' '+word).length>35) {lines.push(line);line=word;}
      else line=line ? line+' '+word : word;
    }
    if(line) lines.push(line);
    lines.forEach((part,i)=>text(part,225,y+i*21,15,sepia,'center'));
  };
  const commands:Command[]=[];
  const button=(id:string,run:()=>void,role?:Command['role'])=>commands.push({text:t(id),run,role});
  let turnTab:((direction:number)=>void)|undefined;
  let updateStall:(()=>void)|undefined;
  let updateOrder:(()=>void)|undefined;
  function tabs(rows:{label:string,choose:()=>void}[],active:number) {
    const step=330/rows.length,y=isStall?263:302,height=isStall?44:48;
    if(rows.length===1){
      text(rows[0].label,225,y,18,moss,'center',true);
      return;
    }
    rows.forEach(({label,choose},i)=>{
      const x=60+(i+.5)*step;
      game.sprite(g=>i===active?plate(g,x,y,step-6,height,14,0x23706a,0x0c3b3f,0xd9a75c)
        :plate(g,x,y,step-6,height,14,0xf3e2c2,0xdcc39a,0xb9966a),ui);
      const words=text(label,x,y,wing.language==='zh'?18:16,i===active?0xffeec6:ink,'center',true);
      words.scaleX=Math.min(1,(step-16)/Math.max(1,words.width));
      buttonArea(game,ui,x,y,step-5,52,label,choose);
    });
    turnTab=dir=>rows[(active+dir+rows.length)%rows.length].choose();
  }
  const itemRow=(item:string,qty:number,y:number,owned:boolean)=>{
    const dish=data.items[item];
    picture(dish.slot,83,y,39);
    text(name(dish),111,y,wing.language==='zh'?19:14,ink,'left',true);
    const have=countItem(state,item),enough=!owned||have>=qty;
    // What is still short stands out in red, what is ready carries a tick.
    const tally=text(owned?t('ownedNeed',{n:have,qty}):'×'+qty,owned?360:383,y,17,enough?moss:red,'right',true);
    tally.scaleX=Math.min(1,130/Math.max(1,tally.width));
    if(owned)game.sprite(g=>{
      g.beginFill(enough?0x147a58:0xb53b1d).drawCircle(376,y,9).endFill();
      g.lineStyle(2.2,0xffffff,1,{caps:'round',joints:'round'});
      if(enough)g.moveTo(372,y+.3).lineTo(375,y+3.2).lineTo(380.4,y-3);
      else g.moveTo(376,y-4.4).lineTo(376,y+1).moveTo(376,y+4.6).lineTo(376,y+4.7);
    },ui);
  };

  if(page==='orders') {
    const place=chosenPos,index=data.street.stalls.indexOf(place),head=state.ordersByStall[place.id];
    tabs(openStalls.map(({id})=>({label:name(data.stalls[id]),choose:()=>{
      const next=state.ordersByStall[id];
      if(next&&focusedTicket(state)?.ticket!==next.ticket)api.act({type:'selectOrder',stall:id});
      else api.open('orders',data.street.stalls.findIndex(p=>p.id===id));
    }})),openStalls.indexOf(place));
    const queue=text('',head?383:225,head?353:550,13,sepia,head?'right':'center');
    let refresh=false;
    updateOrder=()=>{
      const now=state.ordersByStall[place.id];
      if((now?.ticket!==head?.ticket||openStalls.length!==Object.keys(state.stalls).length)&&!refresh){
        refresh=true;api.open('orders',index);return;
      }
      const next=t('queueWaiting',{n:state.guests.filter(g=>g.stall===place.id&&g.phase==='waiting').length});
      if(queue.text!==next)queue.text=next;
    };
    updateOrder();
    if(!head) {
      picture(stallFacade(data,place.id,state.stalls[place.id].grade),225,426,109,113);
      text(t('counter.emptyTicket'),225,514,20,ink,'center',true);
    } else {
      const order=data.orders[head.id],resident=data.residents[head.customer];
      picture(resident.slot,90,372,54,75);
      text(name(resident),129,353,15,sepia);
      text(name(order),129,388,wing.language==='zh'?25:17,ink,'left',true);
      order.needs.forEach((need,i)=>{
        const y=454+i*52;
        itemRow(need.item,need.qty,y,true);
        if(countItem(state,need.item)<need.qty)
          buttonArea(game,ui,225,y,326,47,t('counter.prepItem',{item:name(data.items[need.item])}),()=>api.locate(need.item));
      });
      rule(596);
      text(t('countGold',{n:'+'+order.gold})+' · '+t('counter.experience',{n:'+'+order.xp}),225,631,18,red,'center',true);
      const ticket=head.ticket;
      if(canDeliver(state,data,ticket)) button('counter.serve',()=>api.act({type:'deliver',ticket}));
      else {
        const missing=order.needs.find(need=>countItem(state,need.item)<need.qty);
        if(missing) commands.push({text:t('counter.prepItem',{item:name(data.items[missing.item])}),run:()=>api.locate(missing.item)});
      }
    }
  } else if(page==='receipt' && state.receipt) {
    const receipt=state.receipt;
    const customer=data.residents[receipt.customer], cn=wing.language==='zh';
    const calm=game.reducedMotion||wing.settings.values.calm;
    // A portrait set into a brass ferry token above the actual items paid for.
    game.sprite(g=>{
      g.lineStyle(1.5,0xa6602b).beginFill(0xffdc90).drawCircle(101,326,42).endFill();
      g.lineStyle(1,0xfaedb9).beginFill(0x14504c).drawCircle(101,326,38).endFill();
      for(const x of [62,140])star(g,x,326,4,6,0xffefb9);
      for(const x of [67,383])star(g,x,238,5,9,0xb76a2d);
      for(let x=64;x<385;x+=9)g.lineStyle(1,0xab7446,.65).moveTo(x,376).lineTo(x+5,376);
    },ui);
    picture(customer.slot,101,325,57,78);
    const fit=(node:ReturnType<typeof text>,max:number)=>{node.scaleX=Math.min(1,max/Math.max(1,node.width));};
    fit(text(name(customer)+' · '+name(data.street),155,309,16,sepia),228);
    fit(text(name(data.orders[receipt.orderId]),155,342,cn?27:22,ink,'left',true),228);
    const spacing=104/Math.max(2,receipt.needs.length);
    receipt.needs.forEach((need,i)=>{
      const y=378+(i+.5)*spacing;
      picture(data.items[need.item].slot,85,y,Math.min(43,spacing-1));
      fit(text(name(data.items[need.item]),114,y,cn?19:17,ink,'left',true),210);
      text('×'+need.qty,379,y,18,moss,'right',true);
    });
    box(game,ui,225,515,332,56,13,0x104745,0xbd7739);
    box(game,ui,225,515,324,48,10,0x103f40,0xd4af66);
    picture('ui-coin',87,515,28);
    picture('ui-xp',265,515,26,31);
    fit(text(t('countGold',{n:'+'+receipt.gold}),109,515,23,0xffdc81,'left',true),130);
    fit(text(t('counter.experience',{n:'+'+receipt.xp}),284,515,18,0xffedc4,'left',true),94);
    const stamp=game.sprite(undefined,ui);
    stamp.x=225;stamp.y=581;stamp.rotation=-4;stamp.touchEnabled=false;
    game.sprite(g=>{
      g.lineStyle(2.5,red,.87).drawRoundRect(-92,-21,184,42,8);
      g.lineStyle(1,red,.76).drawRoundRect(-88,-17,176,34,6);
      for(const x of [-76,76])star(g,x,0,4,7,red);
    },stamp);
    label(game,stamp,t('err_offline_bill'),0,0,cn?22:19,red,{align:'center',bold:true});
    art(wing,stamp,'ui-seal',114,-4,43,45);
    fit(text('“'+customer.voice[wing.language]+'”',225,630,17,sepia,'center'),320);
    if(!calm){
      stamp.alpha=0;stamp.scaleX=stamp.scaleY=1.38;
      game.tween(stamp).wait(.12).to({alpha:1,scaleX:.96,scaleY:.96},.16,'quadIn')
        .call(()=>{
          if(stamp.isDisposed||!stamp.parent||wing.scenes.current!=='receipt')return;
          game.sfx.play('stamp',{volume:.66});
          game.burst(327,570,{count:9,color:0xe8a142,speed:62,life:.32,size:2});
        }).to({scaleX:1,scaleY:1},.1,'quadOut');
    }
    const first=renovationOffer(state,data,data.keeper.preferredStall);
    if(first.fromGrade===1&&first.eligible)
      commands.push({text:t('renBuild',{n:first.price}),run:()=>api.open('stalls',0)});
  } else if(page==='receipt') note('askReceipt',379);
  else if(page==='stalls') {
    const slots=data.street.stalls, index=slots[cell]?cell:0;
    const stall=data.stalls[slots[index].id], owned=state.stalls[stall.id];
    if(billsAtOpen) {
      const label=t('billEntry',{n:billsAtOpen});
      box(game,ui,94,204,99,33,9,red,0xb8774f);
      text(label,94,204,wing.language==='zh'?13:12,0xffead1,'center',true);
      buttonArea(game,ui,94,204,102,44,label,()=>api.open('offline'));
    }
    box(game,ui,355,204,97,33,9,moss,0x718970);
    const words=text(t('decorPage'),355,204,wing.language==='zh'?13:11,0xffe7b9,'center',true);
    words.scaleX=Math.min(1,84/Math.max(1,words.width));
    buttonArea(game,ui,355,204,99,40,t('decorPage'),()=>api.open('decor'));
    tabs(slots.map(({id},i)=>({label:name(data.stalls[id]),choose:()=>api.open('stalls',i)})),index);
    if(!owned) {
      // Not open yet: the stall is still a drawing in the blue of the board.
      const sketch=game.sprite(undefined,ui),glaze=shaders()?.closed;
      if(glaze)game.sprite(g=>g.beginFill(0x3d2a1c,.5).drawEllipse(151,470,148,22).endFill(),sketch);
      art(wing,sketch,stallFacade(data,stall.id,1),225,399,155,175);
      if(glaze)sketch.filters=[glaze];
      text(name(stall),225,514,25,ink,'center',true);
      text(t('opensAt',{n:stall.minLevel}),225,556,18,sepia,'center');
    } else {
      const offer=renovationOffer(state,data,stall.id);
      const frontCard=(x:number,grade:number,slot:string,perMinute:number,next:boolean)=>{
        const w=offer.toGrade===null?238:151;
        game.sprite(g=>next?plate(g,x,371,w,154,16,0x2a655f,0x103a3b,0xe0b469):plate(g,x,371,w,154,16,0xf6e7ca,0xe0c89d,0xbda17a),ui);
        text(t(next?'renNext':'renCurrent'),x,309,12,next?0xffe0a6:sepia,'center',true);
        picture(slot,x,357,88,81);
        const gradeName=name(data.grades.find(g=>g.grade===grade)!);
        const badge=gradeName;
        text(badge,x,410,wing.language==='zh'?15:12,next?0xffedc6:ink,'center',true);
        text(t('counter.rate',{n:perMinute}),x,433,15,next?0xfada8f:moss,'center',true);
      };
      if(offer.toGrade!==null) {
        frontCard(140,offer.fromGrade,offer.currentSlot,offer.currentRate,false);
        frontCard(310,offer.toGrade,offer.nextSlot!,offer.nextRate,true);
        game.sprite(g=>g.lineStyle(2.6,0xb5481f,1,{caps:'round',joints:'round'}).moveTo(219.5,371).lineTo(230,371).moveTo(225.5,366).lineTo(230.5,371).lineTo(225.5,376),ui);
        commands.push({text:t('renBuild',{n:offer.price}),why:()=>{
          const current=renovationOffer(state,data,stall.id);
          if(current.reason==='err_level')return t('opensAt',{n:current.requiredLevel});
          if(current.reason==='err_gold')return t('renFunds',{n:current.price-state.gold});
          return current.reason?t(current.reason):'';
        },
          run:()=>api.act({type:'renovate',stall:stall.id,fromGrade:offer.fromGrade,toGrade:offer.toGrade!})});
      } else frontCard(225,offer.fromGrade,offer.currentSlot,offer.currentRate,false);
      const quote=text('',225,465,16,ink,'center',true);
      const condition=text('',225,488,13,red,'center');
      let lastGold=-1;
      const syncQuote=()=>{
        if(lastGold===state.gold)return;
        lastGold=state.gold;
        const now=renovationOffer(state,data,stall.id);
        quote.text=now.toGrade===null?t('err_max_grade'):t('renQuote',{wallet:state.gold,price:now.price});
        condition.text=now.toGrade===null?'':state.marketLevel<now.requiredLevel?t('opensAt',{n:now.requiredLevel})
          :state.gold<now.price?t('renFunds',{n:now.price-state.gold}):'';
      };
      syncQuote();
      rule(506);
      const previous=owned.item;
      const sample=previous?data.items[previous]:null;
      if(sample)picture(sample.slot,91,532,42,40);
      text(t('renSignature'),sample?121:69,522,12,sepia,'left',true);
      text(sample?name(sample):t('displayEmpty'),sample?121:69,542,16,ink,'left',true);
      if(sample) {
        const full=!state.board.includes(null);
        pageButton(wing,t('takeDish'),{layer:ui,x:334,y:533,width:112,height:48,role:'secondary',
          disabled:full,why:full?t('err_full'):undefined},()=>api.act({type:'unstock',stall:stall.id,expectedSample:previous}));
      }
      const eligible=state.board.flatMap((id,from)=>{
        const dish=data.items[id??''];
        return dish&&dish.chain===stall.chain&&data.tiers.find(row=>row.tier===dish.tier)?.displayable?[{from,dish}]:[];
      });
      if(eligible.length) {
        let cursor=0,picture:Sprite|undefined;
        box(game,ui,225,596,327,63,9,0xe7d5b3,0xc2a47a);
        const tally=text('',225,577,12,sepia,'center',true);
        const choice=text('',228,604,15,ink,'center',true);
        const renderChoice=()=>{
          const {dish}=eligible[cursor];
          if(picture&&!picture.isDisposed)game.remove(picture);
          picture=art(wing,ui,dish.slot,127,601,38,36);
          tally.text=t('renInventory',{n:cursor+1,total:eligible.length})+' · '+
            t('counter.rate',{n:stallRate(state,data,stall.id,owned.grade,dish.id)});
          choice.text=name(dish);
        };
        const cycle=(dir:number)=>{cursor=(cursor+dir+eligible.length)%eligible.length;renderChoice();game.sfx.play('tap');};
        const shortcuts:{key:ReturnType<typeof text>;dir:number}[]=[];
        for(const dir of [-1,1]) {
          if(eligible.length===1)break;
          const x=dir<0?82:367;
          game.sprite(g=>g.lineStyle(2,0x745c42).moveTo(x-dir*4,590).lineTo(x+dir*3,597).lineTo(x-dir*4,604),ui);
          const key=text(dir<0?'Q':'E',x,615,10,sepia,'center');
          key.visible=game.device==='keyboard'||game.device==='gamepad';
          shortcuts.push({key,dir});
          buttonArea(game,ui,x,596,43,55,(dir<0?'← ':'→ ')+t('renSignature'),()=>cycle(dir));
        }
        renderChoice();
        commands.push({text:t('counter.stock'),run:()=>{
          const {from,dish}=eligible[cursor];
          displayDish(game,wing,state,data,from,dish.id,stall.id,api.act);
        }});
        updateStall=()=>{
          syncQuote();
          if(eligible.length>1) {
            for(const {key,dir} of shortcuts) {
              const words=game.device==='gamepad'?(dir<0?'L1':'R1'):(dir<0?'Q':'E');
              key.visible=game.device==='keyboard'||game.device==='gamepad';
              if(key.text!==words)key.text=words;
            }
            if(game.keys.pressed('q','pad:l1'))cycle(-1);
            else if(game.keys.pressed('e','pad:r1'))cycle(1);
          }
        };
      } else {
        text(t('renNoDish'),225,591,14,sepia,'center');
        updateStall=syncQuote;
      }
    }
    commands.push({text:name(data.goals.feast),role:'secondary',run:()=>api.open('goal')});
    pageButton(wing,t(state.tutorialHidden?'showGuide':'hideGuide'),{layer:ui,x:107,y:63,width:161,role:'secondary',size:16},
      ()=>api.act({type:'guide',hidden:!state.tutorialHidden}));
  } else if(page==='decor') {
    const entries=Object.values(data.decorations).sort((a,b)=>a.minLevel-b.minLevel);
    let index=cell>=0&&cell<entries.length?cell:Math.max(0,entries.findIndex(row=>
      !state.installedDecorIds.includes(row.id)&&state.marketLevel>=row.minLevel));
    const start=Math.floor(index/3)*3;
    const rings:Sprite[]=[];
    const choose=(n:number)=>{
      if(n<start || n>=start+3){api.open('decor',n);return;}
      index=n;rings.forEach((ring,i)=>ring.visible=start+i===index);
    };
    entries.slice(start,start+3).forEach((row,i)=>{
      const y=343+115*i,added=state.installedDecorIds.includes(row.id);
      const available=!added&&state.marketLevel>=row.minLevel;
      box(game,ui,225,y,332,99,11,available?0xe8d5b1:0xe4d9c2,0xbba37c);
      const ring=game.sprite(g=>g.lineStyle(2,moss).drawRoundRect(60,y-49,330,98,11),ui);
      rings.push(ring);
      const size=fitPicture(row,68,67);
      picture(row.slot,104,y,size.width,size.height);
      text(name(row),154,y-17,wing.language==='zh'?21:16,ink,'left',true);
      const status=t(added?'err_installed':available?'decorInstall':'opensAt',{n:row.minLevel});
      text(status,154,y+16,14,available?moss:sepia);
      buttonArea(game,ui,184,y,244,99,name(row),()=>{choose(start+i);game.sfx.play('tap');});
      if(available) {
        box(game,ui,349,y,60,40,10,moss,0x869774);
        game.sprite(g=>g.lineStyle(2.6,0xffdfac).moveTo(342,y).lineTo(356,y).moveTo(349,y-7).lineTo(349,y+7),ui);
        buttonArea(game,ui,349,y,71,50,status+' · '+name(row),()=>api.act({type:'installDecor',id:row.id}));
      }
    });
    choose(index);
    if(entries.length>3)commands.push({role:'secondary',text:t('calendarTurn',{page:1+start/3,total:Math.ceil(entries.length/3)}),
      run:()=>api.open('decor',start+3>=entries.length?0:start+3)});
    turnTab=direction=>{choose((index+direction+entries.length)%entries.length);game.sfx.play('tap');};
    commands.push({text:t('decorInstall'),run:()=>api.act({type:'installDecor',id:entries[index].id}),
      why:()=>state.installedDecorIds.includes(entries[index].id)?t('err_installed'):
        state.marketLevel<entries[index].minLevel?t('opensAt',{n:entries[index].minLevel}):''});
    button('openStalls',()=>api.open('stalls'),'secondary');
  } else if(page==='chains') {
    const chains=Object.values(data.chains).sort((a,b)=>a.minLevel-b.minLevel);
    const index=cell>=0?cell%chains.length:Math.max(0,chains.findIndex(c=>c.id===state.activeChain));
    const chain=chains[index], generator=data.generators[chain.generator];
    tabs(chains.map((c,i)=>({label:name(c),choose:()=>api.open('chains',i)})),index);
    picture(generator.slot,91,365,61,53);
    text(name(generator),138,349,21,ink,'left',true);
    text(state.marketLevel>=chain.minLevel?t('calEnergy',{n:'−'+generator.cost}):t('opensAt',{n:chain.minLevel}),138,379,15,sepia);
    rule(404);
    const dishes=Object.values(data.items).filter(it=>it.chain===chain.id).sort((a,b)=>a.tier-b.tier);
    const pages=Math.ceil(dishes.length/10), leaf=Math.max(0,Math.floor(cell/chains.length))%pages;
    if(pages>1)commands.push({role:'secondary',text:t('calendarTurn',{page:leaf+1,total:pages}),
      run:()=>api.open('chains',index+((leaf+1)%pages)*chains.length)});
    dishes.slice(leaf*10,leaf*10+10).forEach((dish,i)=>{
      const x=i<5?62:230,y=430+(i%5)*47;
      picture(dish.slot,x+19,y,39,39);
      const dishLabel=text(name(dish),x+43,y-4,wing.language==='zh'?15:12,ink,'left',true);
      const fit=Math.min(1,120/Math.max(1,dishLabel.width));dishLabel.scaleX=fit;
      text(t('dishTier',{n:dish.tier}),x+43,y+14,12,sepia);
    });
    commands.push({text:name(generator),why:()=>state.marketLevel<chain.minLevel?t('opensAt',{n:chain.minLevel}):'',
      run:()=>api.act({type:'selectChain',chain:chain.id})});
  } else if(page==='goal') {
    drawFeastRequirements(game,wing,data,state,ui);
    if(state.feast)commands.push({text:data.goals.feast.copy.revisit[wing.language],run:()=>api.open('feast')});
    commands.push({text:name(data.goals.opening),role:'secondary',run:()=>api.open('receipt')});
  } else if(page==='food') {
    const id=state.board[cell], dish=data.items[id ?? ''];
    if(dish){
      picture(dish.slot,225,355,116);
      text(name(dish),225,446,25,ink,'center',true);
      text(t('dishTier',{n:dish.tier}),225,489,18,moss,'center');
      const next=data.items[dish.next ?? ''];
      text(next?t('dishNext',{dish:name(next)}):t('err_max'),225,538,16,sepia,'center');
      const target=data.chains[dish.chain].stall;
      const quote=stallRate(state,data,target,state.stalls[target]?.grade,dish.id);
      if(quote) text(t('counter.rate',{n:quote}),225,581,17,moss,'center');
      if(data.tiers.find(t=>t.tier===dish.tier)?.displayable)
        button('counter.stock',()=>displayDish(game,wing,state,data,cell,id!,target,api.act));
      button('discardAction',()=>{
        void game.confirm(t('clearQuestion',{dish:name(dish)}),{yes:t('discardAction'),no:t('cancelAction')}).then(ok=>{
          if(ok && wing.scenes.current==='food') api.act({type:'discard',from:cell,expected:id!});
        });
      },'danger');
    }
  }
  button('backMarket',()=>api.back());
  const back=commands[commands.length-1];
  // Keep the page's main action in place even while it is waiting for supplies.
  const stock=commands.find(cmd=>cmd.text===t('counter.stock'));
  const primary=isStall && stock && !state.stalls[data.street.stalls[cell]?.id??chosenPos.id]?.item
    ?stock:commands.find(cmd=>!cmd.role)??back;
  const others=commands.filter(cmd=>cmd!==primary);
  const syncButtons:(()=>void)[]=[];
  function place(cmd:Command,x:number,y:number,width:number,main=false) {
    const role=main?'primary':cmd.role==='danger'?'danger':'secondary';
    const size=page==='receipt'?{height:main?marketTheme.height.primary:marketTheme.height.secondary}:{};
    const face=pageButton(wing,cmd.text,{layer:ui,x,y,width,...size,role,size:main?21:17},cmd.run);
    if(cmd.why)syncButtons.push(()=>{
      const reason=cmd.why!();
      if(reason && (!face.disabled||face.why!==reason))face.disable(reason);
      if(!reason && face.disabled)face.enable();
    });
  }
  // Stalls can have four auxiliary actions. Keep the longer labels in two columns.
  const columns=others.length>3?2:others.length;
  const rowCount=columns?Math.ceil(others.length/columns):0;
  others.forEach((cmd,i)=>{
    const row=Math.floor(i/columns),count=Math.min(columns,others.length-row*columns);
    const width=count===1?248:(348-(count-1)*8)/count;
    const x=225+(i%columns-(count-1)/2)*(width+8);
    place(cmd,x,675-(rowCount-1-row)*56,width);
  });
  place(primary,225,760,382,true);
  syncButtons.forEach(sync=>sync());
  return Object.assign((direction:number)=>turnTab?.(direction),{update:()=>{
    if(purse.isDisposed||game.scope.signal.aborted||wing.scenes.current!==page)return;
    if(isStall&&state.pendingBills.length!==billsAtOpen){api.open('stalls',cell);return;}
    const value=t('countGold',{n:state.gold});
    if(purse.text!==value){purse.text=value;fitPurse();}
    if(isStall&&game.keys.pressed('d','pad:y')){api.open('decor');return;}
    syncButtons.forEach(sync=>sync());
    updateStall?.();
    updateOrder?.();
  }});
}

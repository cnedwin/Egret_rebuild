import type { PlayGame, Sprite } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { marketTheme } from './theme.ts';
import { displayDish } from './display-dish.ts';
import type { MarketData } from '../data.ts';
import type { GameState } from '../state.ts';
import { canDeliver, countItem, focusedTicket, renovationOffer, stallFacade, stallRate, type Action } from '../rules.ts';
import { art, box, buttonArea, fitPicture, label, star } from './widgets.ts';
import { buildBill, type AdState } from './bill.ts';
import { buildCalendar } from './calendar.ts';
import { buildFeast, drawFeastRequirements } from './feast.ts';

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

export function buildLedger(game:PlayGame,wing:WingContext,state:GameState,data:MarketData,page:Page,cell:number,api:LedgerActions) {
  if(page==='feast') {
    if(state.feast)return buildFeast(game,wing,data,state.feast,api);
    page='goal';
  }
  if(page==='offline')return buildBill(game,wing,state,data,api);
  if(page==='calendar')return buildCalendar(game,wing,state,data,cell,api);
  const t=(id:string,vars?:Record<string,string|number>)=>wing.text(id,vars);
  const name=(row:{zh:string,en:string})=>row[wing.language];
  const text=(words:string,x:number,y:number,size=18,color=ink,align:'left'|'center'|'right'='left',bold=false)=>{
    return game.text(words,{x,y,size:Math.max(marketTheme.font.caption,size),color,align,bold,fontFamily:'Microsoft YaHei',baseline:'middle'});
  };
  const plate=(id:string,x:number,y:number,width:number,height=width)=>{
    art(wing,game.ui,id,x,y,width,height);
  };
  const rule=(y:number)=>game.rect(225,y,324,1,0xbca882,game.ui);
  game.rect(225,400,450,800,0x062c31);
  plate('bay-skyline',225,87,556,175);
  // The torn paper edge extends above the sheet. Keep the balance above both cords.
  game.sprite(g=>{
    g.beginLinearGradientFill(0,98,450,140,[{offset:0,color:0x134a49},{offset:1,color:0x092831}])
      .drawRect(0,98,450,42).endFill();
    for(const y of [98,139])g.lineStyle(1,0xdeb16b).moveTo(0,y).lineTo(450,y);
    star(g,225,119,4,7,0xf2c378);
  },game.ui);
  text(t('counter.title'),32,119,19,0xffe5ac,'left',true);
  const purse=text(t('countGold',{n:state.gold}),418,119,17,0xffdf94,'right',true);
  const fitPurse=()=>{purse.scaleX=Math.min(1,173/Math.max(1,purse.width));};
  fitPurse();
  // The receipt is one continuous sheet. Long translated lines wrap only at word boundaries.
  game.rect(230,448,390,569,0x162527,game.ui);
  game.rect(225,442,390,569,0xf3e8cf,game.ui);
  const sheet=wing.slot2d('receipt-paper',{x:225,y:442,width:390,height:569,layer:game.ui,fallbackDraw:()=>{}});
  sheet.alpha=.87;
  game.rect(225,164,390,8,0xb64423,game.ui);
  game.sprite(g=>{
    for(const x of [55,395]){
      g.lineStyle(1.7,0xf7ca76).beginFill(0x125150).drawCircle(x,164,8).endFill();
      g.lineStyle(2.1,0x7e3019).moveTo(x,140).lineTo(x,164).endFill();
    }
    g.lineStyle(1,0xa57032,.66).drawRoundRect(43,173,364,540,10).endFill();
  },game.ui);
  for(let x=48;x<413;x+=18) game.circle(x,724,3,0x283433,game.ui);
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
    const step=330/rows.length,y=isStall?266:302;
    if(rows.length===1){
      text(rows[0].label,225,y,18,moss,'center',true);
      return;
    }
    rows.forEach(({label,choose},i)=>{
      const x=60+(i+.5)*step;
      box(game,game.ui,x,y,step-5,52,6,i===active?moss:0xe2cca7);
      text(label,x,y,wing.language==='zh'?16:12,i===active?0xffe9b9:ink,'center',true);
      buttonArea(game,game.ui,x,y,step-5,52,label,choose);
    });
    turnTab=dir=>rows[(active+dir+rows.length)%rows.length].choose();
  }
  const itemRow=(item:string,qty:number,y:number,owned:boolean)=>{
    const dish=data.items[item];
    plate(dish.slot,83,y,39);
    text(name(dish),111,y,wing.language==='zh'?19:14,ink,'left',true);
    text(owned?t('ownedNeed',{n:countItem(state,item),qty}):'×'+qty,383,y,15,moss,'right');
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
      plate(stallFacade(data,place.id,state.stalls[place.id].grade),225,426,109,113);
      text(t('counter.emptyTicket'),225,514,20,ink,'center',true);
    } else {
      const order=data.orders[head.id],resident=data.residents[head.customer];
      plate(resident.slot,90,372,54,75);
      text(name(resident),129,353,15,sepia);
      text(name(order),129,388,wing.language==='zh'?25:17,ink,'left',true);
      order.needs.forEach((need,i)=>{
        const y=454+i*52;
        itemRow(need.item,need.qty,y,true);
        if(countItem(state,need.item)<need.qty)
          buttonArea(game,game.ui,225,y,326,47,t('counter.prepItem',{item:name(data.items[need.item])}),()=>api.locate(need.item));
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
    },game.ui);
    plate(customer.slot,101,325,57,78);
    const fit=(node:ReturnType<typeof text>,max:number)=>{node.scaleX=Math.min(1,max/Math.max(1,node.width));};
    fit(text(name(customer)+' · '+name(data.street),155,309,16,sepia),228);
    fit(text(name(data.orders[receipt.orderId]),155,342,cn?27:22,ink,'left',true),228);
    const spacing=104/Math.max(2,receipt.needs.length);
    receipt.needs.forEach((need,i)=>{
      const y=378+(i+.5)*spacing;
      plate(data.items[need.item].slot,85,y,Math.min(43,spacing-1));
      fit(text(name(data.items[need.item]),114,y,cn?19:17,ink,'left',true),210);
      text('×'+need.qty,379,y,18,moss,'right',true);
    });
    box(game,game.ui,225,515,332,56,13,0x104745,0xbd7739);
    box(game,game.ui,225,515,324,48,10,0x103f40,0xd4af66);
    plate('ui-coin',87,515,28);
    plate('ui-xp',265,515,26,31);
    fit(text(t('countGold',{n:'+'+receipt.gold}),109,515,23,0xffdc81,'left',true),130);
    fit(text(t('counter.experience',{n:'+'+receipt.xp}),284,515,18,0xffedc4,'left',true),94);
    const stamp=game.sprite(undefined,game.ui);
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
      box(game,game.ui,94,204,99,33,9,red,0xb8774f);
      text(label,94,204,wing.language==='zh'?13:12,0xffead1,'center',true);
      buttonArea(game,game.ui,94,204,102,44,label,()=>api.open('offline'));
    }
    box(game,game.ui,355,204,97,33,9,moss,0x718970);
    text(t('decorPage'),355,204,wing.language==='zh'?13:11,0xffe7b9,'center',true);
    buttonArea(game,game.ui,355,204,99,40,t('decorPage'),()=>api.open('decor'));
    tabs(slots.map(({id},i)=>({label:name(data.stalls[id]),choose:()=>api.open('stalls',i)})),index);
    if(!owned) {
      plate(stallFacade(data,stall.id,1),225,399,155,175);
      text(name(stall),225,514,25,ink,'center',true);
      text(t('opensAt',{n:stall.minLevel}),225,556,18,sepia,'center');
    } else {
      const offer=renovationOffer(state,data,stall.id);
      const frontCard=(x:number,grade:number,slot:string,perMinute:number,next:boolean)=>{
        const w=offer.toGrade===null?238:151;
        box(game,game.ui,x,366,w,156,9,next?0x3d5049:0xe6d2ad,next?0x819378:0xbda17a);
        text(t(next?'renNext':'renCurrent'),x,303,12,next?0xf3d59f:sepia,'center',true);
        plate(slot,x,354,90,83);
        const gradeName=name(data.grades.find(g=>g.grade===grade)!);
        const badge=gradeName;
        text(badge,x,405,wing.language==='zh'?15:12,next?0xffedc6:ink,'center',true);
        text(t('counter.rate',{n:perMinute}),x,428,15,next?0xfada8f:moss,'center',true);
      };
      if(offer.toGrade!==null) {
        frontCard(140,offer.fromGrade,offer.currentSlot,offer.currentRate,false);
        frontCard(310,offer.toGrade,offer.nextSlot!,offer.nextRate,true);
        game.sprite(g=>g.lineStyle(2,0x9e714d).moveTo(220,365).lineTo(229,365).lineTo(225,361)
          .moveTo(229,365).lineTo(225,369),game.ui);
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
      if(sample)plate(sample.slot,91,532,42,40);
      text(t('renSignature'),sample?121:69,522,12,sepia,'left',true);
      text(sample?name(sample):t('displayEmpty'),sample?121:69,542,16,ink,'left',true);
      if(sample) {
        const full=!state.board.includes(null);
        wing.ui.button(t('takeDish'),{x:342,y:533,width:112,height:52,role:'secondary',
          disabled:full,why:full?t('err_full'):undefined},()=>api.act({type:'unstock',stall:stall.id,expectedSample:previous}));
      }
      const eligible=state.board.flatMap((id,from)=>{
        const dish=data.items[id??''];
        return dish&&dish.chain===stall.chain&&data.tiers.find(row=>row.tier===dish.tier)?.displayable?[{from,dish}]:[];
      });
      if(eligible.length) {
        let cursor=0,picture:Sprite|undefined;
        box(game,game.ui,225,596,327,63,9,0xe7d5b3,0xc2a47a);
        const tally=text('',225,577,12,sepia,'center',true);
        const choice=text('',228,604,15,ink,'center',true);
        const renderChoice=()=>{
          const {dish}=eligible[cursor];
          if(picture&&!picture.isDisposed)game.remove(picture);
          picture=art(wing,game.ui,dish.slot,127,601,38,36);
          tally.text=t('renInventory',{n:cursor+1,total:eligible.length})+' · '+
            t('counter.rate',{n:stallRate(state,data,stall.id,owned.grade,dish.id)});
          choice.text=name(dish);
        };
        const cycle=(dir:number)=>{cursor=(cursor+dir+eligible.length)%eligible.length;renderChoice();game.sfx.play('tap');};
        const shortcuts:{key:ReturnType<typeof text>;dir:number}[]=[];
        for(const dir of [-1,1]) {
          if(eligible.length===1)break;
          const x=dir<0?82:367;
          game.sprite(g=>g.lineStyle(2,0x745c42).moveTo(x-dir*4,590).lineTo(x+dir*3,597).lineTo(x-dir*4,604),game.ui);
          const key=text(dir<0?'Q':'E',x,615,10,sepia,'center');
          key.visible=game.device==='keyboard'||game.device==='gamepad';
          shortcuts.push({key,dir});
          buttonArea(game,game.ui,x,596,43,55,(dir<0?'← ':'→ ')+t('renSignature'),()=>cycle(dir));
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
    wing.ui.button(t(state.tutorialHidden?'showGuide':'hideGuide'),{x:107,y:63,width:161,role:'secondary',size:16},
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
      box(game,game.ui,225,y,332,99,11,available?0xe8d5b1:0xe4d9c2,0xbba37c);
      const ring=game.sprite(g=>g.lineStyle(2,moss).drawRoundRect(60,y-49,330,98,11),game.ui);
      rings.push(ring);
      const size=fitPicture(row,68,67);
      plate(row.slot,104,y,size.width,size.height);
      text(name(row),154,y-17,wing.language==='zh'?21:16,ink,'left',true);
      const status=t(added?'err_installed':available?'decorInstall':'opensAt',{n:row.minLevel});
      text(status,154,y+16,14,available?moss:sepia);
      buttonArea(game,game.ui,184,y,244,99,name(row),()=>{choose(start+i);game.sfx.play('tap');});
      if(available) {
        box(game,game.ui,349,y,60,40,10,moss,0x869774);
        game.sprite(g=>g.lineStyle(2.6,0xffdfac).moveTo(342,y).lineTo(356,y).moveTo(349,y-7).lineTo(349,y+7),game.ui);
        buttonArea(game,game.ui,349,y,71,50,status+' · '+name(row),()=>api.act({type:'installDecor',id:row.id}));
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
    plate(generator.slot,91,365,61,53);
    text(name(generator),138,349,21,ink,'left',true);
    text(state.marketLevel>=chain.minLevel?t('calEnergy',{n:'−'+generator.cost}):t('opensAt',{n:chain.minLevel}),138,379,15,sepia);
    rule(404);
    const dishes=Object.values(data.items).filter(it=>it.chain===chain.id).sort((a,b)=>a.tier-b.tier);
    const pages=Math.ceil(dishes.length/10), leaf=Math.max(0,Math.floor(cell/chains.length))%pages;
    if(pages>1)commands.push({role:'secondary',text:t('calendarTurn',{page:leaf+1,total:pages}),
      run:()=>api.open('chains',index+((leaf+1)%pages)*chains.length)});
    dishes.slice(leaf*10,leaf*10+10).forEach((dish,i)=>{
      const x=i<5?62:230,y=433+(i%5)*49;
      plate(dish.slot,x+19,y,39,39);
      const dishLabel=text(name(dish),x+43,y-4,wing.language==='zh'?15:12,ink,'left',true);
      const fit=Math.min(1,120/Math.max(1,dishLabel.width));dishLabel.scaleX=fit;
      text(t('dishTier',{n:dish.tier}),x+43,y+14,12,sepia);
    });
    commands.push({text:name(generator),why:()=>state.marketLevel<chain.minLevel?t('opensAt',{n:chain.minLevel}):'',
      run:()=>api.act({type:'selectChain',chain:chain.id})});
  } else if(page==='goal') {
    drawFeastRequirements(game,wing,data,state);
    if(state.feast)commands.push({text:data.goals.feast.copy.revisit[wing.language],run:()=>api.open('feast')});
    commands.push({text:name(data.goals.opening),role:'secondary',run:()=>api.open('receipt')});
  } else if(page==='food') {
    const id=state.board[cell], dish=data.items[id ?? ''];
    if(dish){
      plate(dish.slot,225,355,116);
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
    const face=wing.ui.button(cmd.text,{x,y,width,...size,role,size:main?18:16},cmd.run);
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
    const width=count===1?248:(390-(count-1)*6)/count;
    const x=225+(i%columns-(count-1)/2)*(width+6);
    place(cmd,x,(page==='receipt'?677:681)-(rowCount-1-row)*59,width);
  });
  place(primary,225,page==='receipt'?757:755,390,true);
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

import { openBasket } from './welcome.ts';
import { marketTheme } from './theme.ts';
import type { PlayButton, PlayGame, Sprite } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import type { GameState, Guest, Ticket } from '../state.ts';
import type { MarketData } from '../data.ts';
import { canDeliver, countItem, focusedTicket, nextOpeningAction, rate, type Action } from '../rules.ts';
import { planPrep, type PrepPlan } from '../rules/prep.ts';
import { prepLine } from './prep-note.ts';
import { buildBoard } from './board.ts';
import { buildStreet } from './street.ts';
import { fireworksPlaying } from './fireworks.ts';
import { art, box, buttonArea, namedButtonArea, label, plate, GOLD_POINT } from './widgets.ts';
import { displayDish } from './display-dish.ts';
import { above, below, fit, room, shores, skyBar } from './room.ts';
import { stamp } from './stamps.ts';
import { shine } from './shader-shelf.ts';
import { nextEnergySeconds } from '../rules/clock.ts';
export { cellCenter } from './board.ts';
export { GOLD_POINT, STALL_POINT } from './widgets.ts';

export interface CounterActions {
  act(action:Action,quiet?:boolean):void;
  open(page:'orders'|'stalls'|'calendar'|'receipt'|'goal'|'food'|'chains'|'decor'|'offline'|'feast',cell?:number):void;
  start():void;
}

function resourceBar(game:PlayGame,wing:WingContext,root:Sprite,state:GameState,data:MarketData) {
  skyBar(game,root);
  art(wing,root,'ui-xp',24,24,32,35);
  const inked={bold:true,retainLastText:true,stroke:2.5,strokeColor:0x05161b};
  const level=label(game,root,'',45,15,15,0xffe2ab,inked);
  const xp=label(game,root,'',45,32,12,0xe8d5b9,inked);
  const gauge=game.sprite(undefined,root);
  for(const [x,w] of [[241,128],[352,84]])game.sprite(g=>{
    g.beginFill(0xc79a5b).drawRoundRect(x-w/2,8.5,w,31,31).endFill();
    g.beginLinearGradientFill(0,10,0,38,[{offset:0,color:0x03151a},{offset:1,color:0x0c343a}])
      .drawRoundRect(x-w/2+1.2,9.7,w-2.4,28.6,28.6).endFill();
  },root);
  art(wing,root,'ui-coin',GOLD_POINT.x,GOLD_POINT.y-1,26,27);
  art(wing,root,'ui-energy',326,23,23,25);
  const coins=label(game,root,state.gold,295,24,16,0xffdf94,{bold:true,align:'right',retainLastText:true});
  const energy=label(game,root,'',384,24,14,0xf1e0b6,{bold:true,align:'right',retainLastText:true});
  let last='',gold=state.gold;
  return (dt:number)=>{
    const key=[state.marketLevel,state.xp,state.energy].join('/');
    if(key!==last) {
      level.text=wing.text('counter.marketLevel',{n:state.marketLevel});
      xp.text=wing.text('counter.experience',{n:state.xp});
      energy.text=state.energy+'/'+data.economy.energyCap;
      const now=data.levels.find(l=>l.level===state.marketLevel),next=data.levels.find(l=>l.level>state.marketLevel);
      const fraction=next ? Math.min(1,(state.xp-now.xp)/Math.max(1,next.xp-now.xp)) : (state.xp>0?1:0);
      const g=gauge.graphics.clear();
      g.beginFill(0x05161b,.8).drawRoundRect(111,28,53,8,8).endFill();
      if(fraction>0)g.beginLinearGradientFill(0,29,0,35,[{offset:0,color:0xffe29a},{offset:1,color:0xe29a3a}])
        .drawRoundRect(112,29,Math.max(6,51*fraction),6,6).endFill();
      last=key;
    }
    if(gold!==state.gold) {
      gold+=Math.sign(state.gold-gold)*Math.min(Math.abs(state.gold-gold),Math.max(1,Math.ceil(Math.abs(state.gold-gold)*dt*14)));
      coins.text=String(gold);
      coins.scaleX=Math.min(1,86/Math.max(1,coins.width));
    }
  };
}

function orderStrip(game:PlayGame,wing:WingContext,root:Sprite,state:GameState,data:MarketData,
  api:CounterActions,deliver:(ticket:number)=>void) {
  box(game,root,225,199,442,49,10,0xffe6b0,0xb9814f);
  game.sprite(g=>{
    g.beginLinearGradientFill(0,176,0,222,[
      {offset:0,color:0xf6e6c8,alpha:.86},{offset:.52,color:0xf3e0bf,alpha:.64},{offset:1,color:0xcbab81,alpha:.45}
    ]).drawRoundRect(5,175.5,440,47,9).endFill();
    g.beginFill(0xbb411e).drawRoundRect(10,180,3,38,3).endFill();
    g.lineStyle(.8,0x9c7753,.8);
    for(let y=179;y<222;y+=6)g.moveTo(344,y).lineTo(344,y+3);
  },root);
  const title=label(game,root,'',58,189,16,0x4d302b,{bold:true,fontFamily:wing.language==='zh'?'SimSun':'Georgia'});
  const tip=label(game,root,'',58,211,13,0x654737);
  const hold=game.sprite(undefined,root);
  interface Dish {icon:Sprite;tick:ReturnType<typeof stamp>;count:ReturnType<typeof label>}
  let needs: ({id:string;qty:number} & Dish)[]=[];
  const people = new Map<string,Sprite>();
  const dishes=new Map<string,Dish>();
  const serve=box(game,root,393,199,78,33,10,0x80513f,0xc28b5b);
  const serveLabel=label(game,root,wing.text('counter.serve'),393,199,16,0xffedc8,{bold:true,align:'center',stroke:2,strokeColor:0x7c1c08});
  const guideMark=game.sprite(g=>g.lineStyle(2,0xf9e18d).drawRoundRect(352,181,82,36,9),root);
  const ordersHit=namedButtonArea(game,root,176,199,328,51,wing.text('counter.orders'),()=>api.open('orders'));
  let shownTicket=-1, switchTo='';
  function activate() {
    const head=focusedTicket(state);
    if(!head || head.ticket!==shownTicket)return;
    if(switchTo) {
      const step=planPrep(state,data)?.step;
      if(step?.type==='selectChain' && step.chain===switchTo)api.act(step);
    } else deliver(shownTicket);
  }
  const serveHit=namedButtonArea(game,root,393,199,90,51,wing.text('counter.serve'),activate);
  let ticketKey='',guidance='',buttonStyle='',lastStatus='';
  const update=(head:Ticket|null,inventory:string,instruction:string,serveNext:boolean,plan:PrepPlan|null)=>{
    const order=head?data.orders[head.id]:undefined;
    const arriving=head?undefined:state.guests.reduce<Guest|undefined>((first,g)=>
      g.phase==='approaching' && g.queueIndex===0 && (!first||g.endsAt<first.endsAt)?g:first,undefined);
    // Lantern light runs over the button while the dishes for the ticket are ready.
    shine(serve,buttonStyle==='serve'&&!game.reducedMotion&&!wing.settings.values.calm,[-40,-18,80,36],{width:10});
    const seconds=arriving?Math.max(1,Math.ceil((arriving.endsAt-state.streetMs)/1000)):0;
    const queued=state.guests.filter(g=>g.phase==='waiting'&&(!order||g.stall===order.stall)).length;
    const status=[inventory,arriving?.visit,seconds,queued,instruction,serveNext,head?0:rate(state,data)].join('|');
    if(lastStatus===status)return;
    lastStatus=status;
    const customer=head?.customer??arriving?.id;
    const key=head?String(head.ticket):'empty-'+(customer??'');
    shownTicket=head?.ticket??-1;
    switchTo=plan?.step?.type==='selectChain'?plan.step.chain:'';
    serve.visible=serveLabel.visible=serveHit.visible=!!head;
    if(key!==ticketKey) {
      guidance='';
      for(const face of dishes.values())face.icon.visible=face.count.visible=face.tick.visible=false;
      needs=[];
      for(const face of people.values()) face.visible=false;
      if(customer){
        const resident=data.residents[customer];
        if(!people.has(resident.id))people.set(resident.id,art(wing,hold,resident.slot,34,198,37,46));
        people.get(resident.id)!.visible=true;
      }
      title.text=order?.[wing.language]??wing.text('counter.emptyTicket');
      title.size=16;
      title.scaleX=Math.min(1,(order?274-order.needs.length*45:277)/Math.max(1,title.width));
      for(const [i,need] of (order?.needs??[]).entries()) {
        const p=338-((order.needs.length-i)*45)+19;
        let face=dishes.get(need.item);
        if(!face) {
          face={icon:art(wing,hold,data.items[need.item].slot,p,189,30,27),
            tick:stamp(game,hold,'tick'),
            count:label(game,hold,'',p,211,16,0x67452f,{align:'center',bold:true,retainLastText:true,
              stroke:2.5,strokeColor:0xfff3da})};
          face.tick.y=182;
          dishes.set(need.item,face);
        }
        const {icon,count,tick}=face;
        icon.visible=count.visible=true;icon.x=count.x=p;tick.x=p+13;
        needs.push({id:need.item,qty:need.qty,...face});
      }
      ticketKey=key;
    }
    for(const n of needs) {
      const amount=countItem(state,n.id),words=Math.min(amount,n.qty)+'/'+n.qty;
      if(n.count.text!==words) n.count.text=words;
      // Enough reads at a glance: a jade number and a tick, or a red number under a pale dish.
      const enough=amount>=n.qty;
      n.count.color=enough?0x0f6a4c:0xc62f14;
      n.icon.alpha=enough?1:.62;
      n.tick.visible=enough;
    }
    if(arriving){
      const arrival=wing.text('counter.arriving',{name:data.residents[arriving.id][wing.language],n:seconds});
      if(title.text!==arrival){
        title.text=arrival;title.scaleX=Math.min(1,277/Math.max(1,title.width));
      }
    }
    const next=instruction||(head?data.residents[head.customer][wing.language]+(queued>1?' · '+wing.text('queueWaiting',{n:queued}):'')
      :wing.text('counter.rate',{n:rate(state,data)}));
    const spoken=[wing.text('counter.orders'),title.text,head?data.residents[head.customer][wing.language]:'',next]
      .filter((v,i,all)=>v&&all.indexOf(v)===i).join(' · ');
    if(ordersHit.label.text!==spoken)ordersHit.label.text=spoken;
    guideMark.visible=!!head && serveNext;
    if(next!==guidance) {
      tip.size=16;
      tip.text=next;
      tip.scaleX=Math.min(1,(order?274-order.needs.length*45:277)/Math.max(1,tip.width));
      guidance=next;
    }
    const ready=!!head&&canDeliver(state,data,head.ticket);
    const style=ready?'serve':switchTo?'switch':'pending';
    if(style!==buttonStyle) {
      plate(serve.graphics.clear(),0,0,80,35,14,ready?0xe0602c:switchTo?0x1d6a66:0x8b7160,
        ready?0xb02d10:switchTo?0x0b3f40:0x644b3c,ready?0xffdda0:0xa67e65);
      serveLabel.color=ready?0xfff3c6:0xfff9e3;serve.alpha=ready||switchTo?1:.82;
      serveLabel.strokeColor=ready?0x7c1c08:switchTo?0x07302f:0x4d382c;
      serveLabel.text=wing.text(switchTo?'counter.switch':'counter.serve');
      buttonStyle=style;
    }
    const actionName=switchTo?serveLabel.text+' · '+instruction:serveLabel.text;
    if(serveHit.label.text!==actionName)serveHit.label.text=actionName;
  };
  return {update,activate};
}

function navButton(game:PlayGame,wing:WingContext,root:Sprite,x:number,y:number,key:string,slot:string,action:()=>void) {
  game.sprite(g=>plate(g,x,y,66,52,16,0x1d625c,0x0b3337,0xc49a59),root);
  art(wing,root,slot,x,y-9,32,30);
  label(game,root,wing.text(key),x,y+14.5,14,0xffecc8,{bold:true,align:'center',stroke:2,strokeColor:0x072a2d});
  buttonArea(game,root,x,y,66,51,wing.text(key),action);
}

export interface BoardFocus {selected:number;focusCell:number;usingKeys:boolean}
export function buildCounter(game:PlayGame,wing:WingContext,state:GameState,data:MarketData,api:CounterActions,front:boolean,locateCell?:number,previous?:BoardFocus) {
  if (front && wing.asset('lantern-welcome')) return openBasket(game,wing,state,data,api);
  const layer=game.sprite(undefined,game.world);
  shores(game,wing,layer);
  const night=game.sprite(undefined,layer);
  fit(game,layer,()=>{night.graphics.clear().beginFill(0x052126).drawRect(0,above(),450,below()-above()).endFill();});
  let selected=locateCell??previous?.selected??-1;
  let focusCell=locateCell===undefined && previous?previous.focusCell:selected>=0?selected:Math.max(0,state.board.findIndex(Boolean));
  let zone=locateCell===-1?2:0, usingKeys=locateCell!==undefined || !!previous?.usingKeys;
  const chosen=()=>selected>=0?data.items[state.board[selected]]:undefined;
  function stock(i:number,expected?:string,stall?:string) {
    const id=expected??state.board[i], chain=data.items[id]?.chain;
    if(id)displayDish(game,wing,state,data,i,id,stall??data.chains[chain]?.stall,api.act);
    if(!state.board[i])selected=-1;
  }
  function generate() {
    const before=state.prepEnergySpent, prior=chosen();
    api.act({type:'generate',at:selected>=0?selected:undefined,chain:state.activeChain});
    // A successful new batch releases the previous serving so the next tap
    // can pick up a fresh pair instead of trying to drop the old dish on it.
    if(prior && state.prepEnergySpent>before && state.tutorialStep>=data.tutorial.length)selected=-1;
  }
  function touchCell(i:number) {
    focusCell=i; zone=0;
    if(selected>=0&&selected!==i&&state.board[selected]) {
      move(selected,i,state.board[selected]!);
    } else {
      selected=selected===i?-1:i;
      game.sfx.play(selected>=0&&state.board[i]?'lift':'tap');
    }
  }
  function move(i:number,to:number,expected:string) {
    api.act({type:'drop',from:i,to,expected});
    selected=to>=0&&!state.board[i]?to:i;
  }
  function goStall(_stall?:string,index?:number) {
    api.open('stalls',index??data.street.stalls.findIndex(s=>s.id===data.chains[state.activeChain].stall));
  }
  const updateStreet=buildStreet(game,wing,layer,state,data,goStall,()=>fireworksPlaying(game));
  const updateResources=resourceBar(game,wing,game.sprite(undefined,layer),state,data);
  const strip=orderStrip(game,wing,layer,state,data,api,ticket=>{
    // Only a dish taken by this sale loses selection. Keep a deliberate empty landing.
    const held=chosen();
    api.act({type:'deliver',ticket});
    if(held && !state.board[selected])selected=-1;
    if(!focusedTicket(state))releaseServeFocus();
  });
  const updateBoard=buildBoard(game,wing,layer,state,data,{
    tap:i=>{usingKeys=false;touchCell(i);},drag:move,stock,info:i=>api.open('food',i),
  });
  const dock=game.sprite(undefined,layer);
  const lacquer=game.sprite(undefined,dock);
  fit(game,dock,()=>{
    // It goes on under a phone's home bar.
    const g=lacquer.graphics.clear();
    g.beginLinearGradientFill(0,692,0,800,[{offset:0,color:0x144643},{offset:.38,color:0x0c3436},{offset:1,color:0x061d27}])
      .drawRect(0,693,450,Math.max(107,below()-693)).endFill();
    g.lineStyle(1,0xd09859).moveTo(12,695).lineTo(438,695);
  });
  const ledge=game.sprite(g=>{
    g.lineStyle(1,0x9b7943,.88).moveTo(101,715).lineTo(174,715)
      .moveTo(352,715).lineTo(422,715).lineStyle();
    for(const x of [174,352])g.beginFill(0x9b7943).drawCircle(x,715,2.5).endFill().beginFill(0xffcc70).drawCircle(x,715,1.6).endFill();
  },dock);
  const availability=label(game,dock,'',264,716,13,0xffdf9d,{align:'center',bold:true});
  const ribbon=game.sprite(undefined,dock);
  box(game,ribbon,280,715,214,51,11,0x135652,0xefbc67);
  const ribbonGlow=game.sprite(g=>g.lineStyle(2,0xffe69f).drawRoundRect(173,689.5,214,51,11),ribbon);
  const itemName=label(game,ribbon,'',280,705,16,0xf9e8c0,{align:'center'});
  const itemAction=label(game,ribbon,'',280,727,17,0xffe8cb,{align:'center',bold:true});
  const ribbonAction=()=>{
    const item=chosen();if(!item)return;
    if(data.tiers.find(t=>t.tier===item.tier)?.displayable)stock(selected);
    else api.open('food',selected);
  };
  const ribbonHit=namedButtonArea(game,ribbon,280,715,214,51,wing.text('openFood'),ribbonAction);
  let generatorHighlight:Sprite|undefined, prepFace:Sprite|undefined, updateGenerator=()=>{};
  if(front) {
    const words=wing.text(!wing.autoplay && wing.progress.has('auto')?'counter.resume':'counter.open');
    box(game,dock,225,718,392,56,11,marketTheme.palette.primary);
    label(game,dock,words,225,718,22,marketTheme.palette.onPrimary,{align:'center',bold:true});
    buttonArea(game,dock,225,718,392,56,words,api.start);
  } else {
    const nav=game.sprite(undefined,dock);
    nav.y=16;
    navButton(game,wing,nav,53,699,'counter.orders','ui-orders',()=>api.open('orders'));
    navButton(game,wing,nav,326,752,'counter.stalls','ui-stalls',goStall);
    navButton(game,wing,nav,409,752,'counter.calendar','ui-calendar',()=>api.open('calendar'));
    const currentGenerator=()=>data.generators[data.chains[state.activeChain].generator];
    let gen=currentGenerator();
    const prepName=()=>wing.text('counter.prepItem',{item:data.items[gen.item][wing.language]});
    let name=prepName();
    const {palette}=marketTheme;
    const prep=box(game,nav,121,752,218,54,11,palette.primary);
    prepFace=prep;
    let icon=art(wing,nav,gen.slot,43,752,48,46);
    const caption=label(game,nav,name,143,741,18,palette.onPrimary,{bold:true,align:'center'});
    caption.scaleX=Math.min(1,155/Math.max(1,caption.width));
    const fee=label(game,nav,'',143,764,16,palette.onPrimary,{align:'center'});
    const hit=namedButtonArea(game,nav,121,752,218,54,name,generate);
    generatorHighlight=game.sprite(g=>g.lineStyle(2,0xffdda0).drawRoundRect(12,725,218,54,11),nav);
    game.sprite(g=>{
      plate(g,262,752,52,52,16,0x1d625c,0x0b3337,0xc49a59);
      g.lineStyle(3,palette.onSecondary,1,{caps:'round',joints:'round'}).moveTo(255,749).lineTo(262,756).lineTo(269,749);
    },nav);
    buttonArea(game,nav,262,752,52,52,wing.text('counter.chain'),()=>api.open('chains'));
    let previous='';
    updateGenerator=()=>{
      const next=currentGenerator();
      if(next.id!==gen.id){
        gen=next;name=prepName();caption.text=name;
        caption.scaleX=Math.min(1,155/Math.max(1,caption.width));
        game.remove(icon);icon=art(wing,nav,gen.slot,43,752,48,46);
      }
      const waiting=state.energy<gen.cost;
      const seconds=waiting?nextEnergySeconds(state,data):0;
      const full=!state.board.includes(null);
      const key=[gen.id,seconds,full,waiting].join('/');
      if(previous===key)return;
      previous=key;
      const time=Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0');
      const cost=waiting?wing.text('energyNext',{time}):wing.text('calEnergy',{n:'−'+gen.cost});
      const blocked=waiting||full;
      fee.text=full?wing.text('err_full'):cost;
      fee.scaleX=Math.min(1,156/Math.max(1,fee.width));
      hit.label.text=blocked?name+' · '+fee.text:name;
      const g=prep.graphics.clear();
      plate(g,0,0,218,53,18,blocked?0x4e4849:0xa34414,blocked?0x4e4849:0x8d3410,blocked?0x879090:0xffe9a5);
      g.beginLinearGradientFill(0,-25,0,22,blocked?[{offset:0,color:0x625b5c},{offset:1,color:0x474142}]
        :[{offset:0,color:0xffe08a},{offset:.5,color:palette.primary},{offset:1,color:0xf79a34}])
        .drawRoundRect(-107,-24.6,214,46.4,16).endFill();
      caption.color=fee.color=blocked?0xf1deca:palette.onPrimary;
      icon.alpha=blocked?.52:1;
    };
  }
  const keyMark=game.sprite(g=>g.lineStyle(2.4,0xffdea3).drawRoundRect(-33,-25,66,50,10),dock);
  let keyHintUntil=0, keyHintText="";
  function releaseServeFocus() {
    if(front || zone!==1)return;
    // A second confirm must first restore board focus, never activate a different control.
    zone=-1;usingKeys=false;keyMark.visible=false;
  }
  function keyboard(hasOrder:boolean) {
    const k=game.keys,pressed=(...keys:string[])=>k.pressed(...keys);
    const tab=pressed('tab','pad:r1','pad:l1');
    if(tab) {
      usingKeys=true;
      const step=pressed('pad:l1')||k.down('shift')?6:1;
      zone=(Math.max(0,zone)+step)%7;
      if(!front && !hasOrder && zone===1)zone=(zone+step)%7;
    }
    if(!front&&pressed('g','pad:y')){api.open('chains');return true;}
    if(pressed('space')){usingKeys=true;if(front)api.start();else generate();return true;}
    const dx=Number(pressed('right','d','pad:right'))-Number(pressed('left','a','pad:left'));
    const dy=Number(pressed('down','s','pad:down'))-Number(pressed('up','w','pad:up'));
    if(dx||dy) {
      usingKeys=true;zone=0;
      if(!keyHintUntil && guideAction?.type==='drop' && instruction){
        const hints=game.hints([{action:instruction,key:'enter',pad:'a'}]);
        keyHintText=hints.shown[0]??instruction;
        hints.dispose();
        keyHintUntil=game.time+2.4;
      }
      const b=data.board,c=Math.max(0,Math.min(b.columns-1,focusCell%b.columns+dx));
      const r=Math.max(0,Math.min(b.rows-1,Math.floor(focusCell/b.columns)+dy));
      focusCell=r*b.columns+c;
    }
    if(pressed('enter','pad:a')) {
      usingKeys=true;
      if(zone<0){zone=0;return false;}
      if(zone===0)touchCell(focusCell);
      else if(front)api.start();
      else if(zone===1)strip.activate();
      else if(zone===2)generate();
      else if(zone===3)goStall();
      else if(zone===4)api.open('calendar');
      else if(zone===6)api.open('chains');
      else if(selected>=0&&chosen())ribbonAction();
      else api.open('orders');
      return true;
    }
    return false;
  }
  // Wing mounts the front strip after scene setup. Reuse its translated labels
  // with the same settings and credits screens on the larger phone targets.
  let footerReady=false;
  function layoutFrontFooter() {
    if(footerReady)return;
    const buttons:PlayButton[]=[];
    for(let i=0;i<game.ui.numChildren;i++){
      const face=game.ui.getChildAt(i) as PlayButton;
      if(face.y===774 && face.label)buttons.push(face);
    }
    if(buttons.length!==2 && buttons.length!==3)return;
    footerReady=true;
    buttons.sort((a,b)=>a.x-b.x);
    // The wide entry above already resumes the same saved market.
    if(buttons.length===3)game.remove(buttons.shift()!);
    buttons.forEach((face,i)=>{
      const words=face.label.text;
      game.remove(face);
      const x=139+i*172;
      box(game,dock,x,773,160,52,11,marketTheme.palette.secondary);
      label(game,dock,words,x,773,18,marketTheme.palette.onSecondary,{align:'center'});
      buttonArea(game,dock,x,773,160,52,words,()=>{
        game.sfx.play('tap');
        if(i===0)wing.settings.open();else wing.credits();
      });
    });
  }
  const scene=front?'title':'market';
  const releaseTab=game.keys.claim('Tab',()=>wing.scenes.current===scene&&!wing.pause.paused&&!layer.isDisposed);
  wing.scenes.scope.use({dispose:releaseTab});
  let guideState='', guideAction:Action|null=null, instruction='', plan:PrepPlan|null=null;
  const update=(dt:number)=>{
    if(layer.isDisposed||!layer.parent||game.scope.signal.aborted)return;
    const head=focusedTicket(state);
    if(!head)releaseServeFocus();
    // A keyboard activation can synchronously tear down this scene and its render tree.
    if(dt>0&&(wing.scenes.current!==scene||(!game.asking&&keyboard(!!head))))return;
    if(front && dt>0)layoutFrontFooter();
    const inventory=[state.tutorialStep,state.tutorialHidden,state.energy,state.marketLevel,state.activeChain,
      head?.ticket,selected,state.board.join('.')].join('|');
    if(inventory!==guideState){
      plan=front?null:planPrep(state,data,selected);
      guideAction=state.tutorialHidden?null:nextOpeningAction(state,data,state.clockMs,selected);
      instruction='';
      if(plan){
        guideAction=plan.step;
        instruction=prepLine(wing,state,data,plan);
        if(guideAction?.type==='drop' && selected>=0 && state.board[selected] && selected!==guideAction.from){
          guideAction=null;instruction='';
        }
      } else if(guideAction?.type==='drop') {
        const dish=data.items[state.board[guideAction.from]!];
        instruction=wing.text('counter.guidePair',{dish:dish[wing.language]});
      } else if(guideAction?.type==='stock') {
        const dish=data.items[state.board[guideAction.from]!];
        instruction=selected===guideAction.from?wing.text('counter.guideDisplay'):wing.text('counter.guidePick',{dish:dish[wing.language]});
      } else if(guideAction) instruction=data.tutorial.find(row=>row.action===guideAction?.type)?.[wing.language]??'';
      guideState=inventory;
    }
    const needsPrep=guideAction?.type==='generate';
    if(generatorHighlight){
      generatorHighlight.visible=needsPrep;
      shine(prepFace!,needsPrep&&!game.reducedMotion&&!wing.settings.values.calm,[-109,-27,218,54]);
      if(needsPrep)generatorHighlight.alpha=game.reducedMotion || wing.settings.values.calm ? .86 : .72+Math.sin(game.time*4.8)*.24;
    }
    updateResources(dt);updateStreet(dt);updateGenerator();
    const boardHint=game.time<keyHintUntil && guideAction?.type==='drop'?keyHintText:instruction;
    const shownOnBoard=updateBoard.update(dt,selected,usingKeys&&zone===0?focusCell:-1,guideAction,boardHint,plan);
    strip.update(head,inventory,shownOnBoard?'':boardHint,guideAction?.type==='deliver',plan);
    keyMark.visible=usingKeys&&zone>0;
    if(keyMark.visible) {
      if(front){keyMark.x=225;keyMark.y=718;keyMark.scaleX=5.9;keyMark.scaleY=1.1;}
      else {
        const ribbonFocus=zone===5&&!!chosen();
        keyMark.x=ribbonFocus?280:[0,393,121,326,409,53,262][zone];keyMark.y=ribbonFocus?718:zone===1?199:zone===5?715:768;
        keyMark.scaleX=ribbonFocus?3.2:zone===2?1.8:zone===6?.62:zone===1?1.2:1;keyMark.scaleY=zone===1?.68:1;
      }
    }
    const item=chosen();
    ribbon.visible=!front&&!!item;
    if(ribbon.visible) {
      if(itemName.text!==item[wing.language]){
        itemName.text=item[wing.language];itemName.scaleX=Math.min(1,199/Math.max(1,itemName.width));
      }
      const key=data.tiers.find(t=>t.tier===item.tier)?.displayable?'counter.stock':'openFood';
      const s=wing.text(key);if(itemAction.text!==s)itemAction.text=s;
      const actionName=s+' · '+item[wing.language];
      if(ribbonHit.label.text!==actionName)ribbonHit.label.text=actionName;
      ribbonGlow.visible=guideAction?.type==='stock'&&guideAction.from===selected;
    }
    availability.visible=!front&&!item;
    ledge.visible=availability.visible;
    if(availability.visible) {
      const s=wing.text('counter.rate',{n:rate(state,data)});
      if(availability.text!==s){availability.text=s;availability.scaleX=Math.min(1,158/Math.max(1,availability.width));}
    }
  };
  update(0);
  return {update,pulseCell:updateBoard.pulseCell,previewDrop:updateBoard.previewDrop,
    boardFocus:():BoardFocus=>({selected,focusCell,usingKeys})};
}

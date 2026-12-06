import type { MarketData, Need, Order } from './data.ts';
import type { GameState } from './state.ts';
import { nextOpeningAction, renovationOffer, type Action } from './rules.ts';
import { localDay,tasksForDay, taskClaimable, signable } from './rules/calendar.ts';

type TourPage='orders'|'stalls'|'calendar'|'food'|'chains'|'goal'|'decor';
interface DemoInput {
  act(action:Action,quiet?:boolean):void;
  open(page:TourPage,cell?:number):void;
  start():void;
  back():void;
  away?(elapsedMs:number):void;
  pace?(scale:number):void;
  previewDrop?(from:number,to:number):void;
  fireworksPlaying?():boolean;
}

function inventory(s:GameState):Map<string,number> {
  const quantities=new Map<string,number>();
  for(const id of s.board)if(id)quantities.set(id,(quantities.get(id)??0)+1);
  return quantities;
}

/** Craft one requested unit without consuming lower-tier portions reserved for this same ticket. */
function prepare(s:GameState,data:MarketData,target:string,needs:Need[]=[]):Action|null {
  const item=data.items[target],chain=item.chain;
  if(s.activeChain!==chain)return {type:'selectChain',chain};
  const previous=Object.values(data.items).find(it=>it.next===target);
  if(previous) {
    const reserved=needs.filter(n=>n.item===previous.id).reduce((sum,n)=>sum+n.qty,0);
    const cells=s.board.flatMap((id,index)=>id===previous.id?[index]:[]).slice(reserved);
    if(cells.length>=2){
      const [first,second]=cells;
      const reverse=(s.seed+s.deliveredOrders)%2===0;
      return {type:'drop',from:reverse?second:first,to:reverse?first:second,expected:previous.id};
    }
    return prepare(s,data,previous.id,needs);
  }
  return s.energy>=data.generators[data.chains[chain].generator].cost&&s.board.includes(null)
    ? {type:'generate',chain} : null;
}

function missingUnits(order:Order,quantities:Map<string,number>,data:MarketData):number {
  return order.needs.reduce((total,n)=>total+
    Math.max(0,n.qty-(quantities.get(n.item)??0))*2**(data.items[n.item].tier-1),0);
}

function displayGoal(s:GameState,data:MarketData) {
  for(const pos of data.street.stalls) {
    const stock=s.stalls[pos.id];
    if(!stock)continue;
    const chain=data.stalls[pos.id].chain;
    const tier=chain!==data.economy.chain?data.displayTier:
      !s.feast&&s.marketLevel>=data.goals.feast.goalLevel?data.goals.feast.signatureTier:data.fireworkTier;
    if((data.items[stock.item]?.tier??0)>=tier)continue;
    const dish=Object.values(data.items).find(i=>i.chain===chain&&i.tier===tier);
    if(dish)return {stall:pos.id,dish};
  }
  return null;
}

export function marketDecision(s:GameState,data:MarketData):Action|null {
  if(!s.receipt){
    const action=nextOpeningAction(s,data);
    if(action?.type==='deliver'&&!s.onlineSalesGold)return null;
    if(action?.type!=='generate')return action;
    const chain=action.chain??data.economy.chain;
    if(s.activeChain!==chain)return {type:'selectChain',chain};
    return s.energy>=data.generators[data.chains[chain].generator].cost?{...action,chain}:null;
  }
  const showcase=displayGoal(s,data);
  if(showcase) {
    const from=s.board.indexOf(showcase.dish.id);
    return from<0?prepare(s,data,showcase.dish.id)
      : {type:'stock',from,expected:showcase.dish.id,stall:showcase.stall};
  }
  // Compare the real tickets at open counters. A completed packing list takes priority.
  const quantities=inventory(s);
  const choices=Object.entries(s.ordersByStall).map(([stall,ticket])=>{
    const order=data.orders[ticket.id], cost=missingUnits(order,quantities,data);
    return {stall,ticket,order,score:cost?order.xp/cost:Infinity};
  });
  choices.sort((a,b)=>b.score-a.score||a.ticket.ticket-b.ticket.ticket);
  const choice=choices[0];
  if(!choice)return null;
  if(s.order.ticket!==choice.ticket.ticket)return {type:'selectOrder',stall:choice.stall};
  const missing=choice.order.needs.filter(n=>(quantities.get(n.item)??0)<n.qty)
    .sort((a,b)=>data.items[b.item].tier-data.items[a.item].tier);
  return missing.length?prepare(s,data,missing[0].item,choice.order.needs)
    : {type:'deliver',ticket:choice.ticket.ticket};
}

/** Choose pages at the events that give each one something to show. */
function visit(s:GameState,data:MarketData,seen:Set<TourPage>):{page:TourPage;cell?:number}|null {
  if(!s.receipt)return null;
  if(s.renovationGoldSpent>0&&!seen.has('goal'))return {page:'goal'};
  const food=s.board.findIndex(id=>data.items[id]?.tier>=data.fireworkTier);
  if(!seen.has('food')&&food>=0)return {page:'food',cell:food};
  if(!s.installedDecorIds.length)return null;
  if(!seen.has('orders')&&Object.keys(s.ordersByStall).length)return {page:'orders'};
  const displays=Object.values(s.stalls).map(stall=>data.items[stall.item]);
  if(!seen.has('stalls')&&displays.some(it=>it?.tier>=data.fireworkTier))return {page:'stalls',cell:0};
  if(!seen.has('chains')&&Object.values(data.chains).filter(c=>c.minLevel<=s.marketLevel).length>=2)
    return {page:'chains'};
  return null;
}

function openingMorning(groupCount:number){
  const date=new Date();
  date.setHours(7,0,0,0);
  date.setDate(date.getDate()-((localDay(date.getTime())%groupCount+groupCount)%groupCount));
  return date.getTime();
}

/** Begin the demonstration at the most recent A-group morning. */
export function createAutoplay(content:MarketData,startMs=openingMorning(content.taskGroups.length)) {
  let sceneSeen:string|null=null, wait=0, clock=startMs, shownTier=0, shownLevel=0;
  let project:Extract<Action,{type:'renovate'}>|null=null, shownComplete=false, shownSpend=0;
  let hanging:string|null=null, shownDecor=0, watchedQueue=false, watchedHandoff=false;
  let misplacedPortion=false;
  let stagedPair:Extract<Action,{type:'drop'}>|null=null, sliding=false, watchingLanterns=false;
  const exhibited=new Set<string>();
  let shownEncore=false;
  let visitedOvernight=false;
  let postFeastOrders:number|null=null;
  let calendarTab:0|1=0;
  const seen=new Set<TourPage>();
  function openCalendar(input:DemoInput,tab:0|1):void {
    calendarTab=tab;
    seen.add('calendar');
    input.open('calendar',tab);
  }
  return {
    advance(seconds:number):void {clock+=Math.max(0,seconds)*1000;},
    elapseAway(elapsedMs:number):void {if(Number.isFinite(elapsedMs)&&elapsedMs>0)clock+=Math.floor(elapsedMs);},
    now():number {return Math.floor(clock);},
    resumeFrom(clockMs:number):void {if(Number.isFinite(clockMs))clock=Math.max(clock,clockMs);},
    step(seconds:number,scene:string|null,s:GameState,data:MarketData,pendingReceipt:boolean,input:DemoInput):void {
      if(scene!==sceneSeen){
        sceneSeen=scene;
        if(scene==='feast'){input.pace?.(3);wait=5.1;}
        else if(scene==='receipt')wait=1.5;
        else if(scene==='offline')wait=s.offlineGoldClaimed ? .12 : 6.35;
        else if(scene==='calendar')wait=s.signedDays ? .1 : .4;
        else if(scene==='title'){input.pace?.(6);wait=.6;}
        else if(scene==='stalls'&&!s.renovationGoldSpent)wait=.75;
        else wait=scene==='market' ? .06 : .22;
      }
      if(scene==='market'&&s.highestMergedTier>=data.fireworkTier&&s.highestMergedTier>shownTier){
        shownTier=s.highestMergedTier;wait=shownTier===data.fireworkTier?2.5:shownTier>=data.goals.feast.signatureTier?2.1:.45;
      }
      if(scene==='market'&&s.renovationGoldSpent>shownSpend){
        const firstUpgrade=shownSpend===0;
        shownSpend=s.renovationGoldSpent;
        wait=Math.max(wait,firstUpgrade?.75:.15);
      }
      if(s.marketLevel>shownLevel) {
        if(scene==='market'&&shownLevel>0&&s.marketLevel>2)wait=Math.max(wait,.2);
        shownLevel=s.marketLevel;
      }
      if(scene==='market'&&!watchedQueue&&s.guests.some(g=>g.phase==='waiting'&&g.queueIndex>0)){
        watchedQueue=true;wait=Math.max(wait,.65);
      }
      if(scene==='market'&&s.installedDecorIds.length>shownDecor){
        shownDecor=s.installedDecorIds.length;wait=Math.max(wait,.45);
      }
      wait-=seconds;
      if(wait>0||pendingReceipt)return;
      const missedMorning=s.signedDays===2&&s.lastSignedDay!==null&&s.day===s.lastSignedDay+1;
      if(stagedPair && scene==='market'){
        if(!sliding){
          input.previewDrop?.(stagedPair.from,stagedPair.to);
          sliding=true;wait=.48;return;
        }
        const drop=stagedPair;stagedPair=null;
        if(s.board[drop.from]===drop.expected&&s.board[drop.to]===drop.expected){
          input.act(drop);
          watchingLanterns=true;return;
        }
        input.pace?.(3);
      }
      if(watchingLanterns){
        if(input.fireworksPlaying?.())return;
        watchingLanterns=false;input.pace?.(shownEncore?18:6);
      }
      if(scene==='offline') {
        const bill=s.pendingBills[0];
        if(bill)input.act({type:'claimOffline',billId:bill.id,multiplier:1});
        else input.back();
        return;
      }
      if(scene==='calendar') {
        if(calendarTab===0) {
          const ready=tasksForDay(data,s.day).find(task=>taskClaimable(s,task));
          if(ready){input.act({type:'claimTask',id:ready.id,day:s.day});wait=.18;return;}
          if(!missedMorning&&signable(s,data)){openCalendar(input,1);wait=.24;return;}
        } else if(!missedMorning&&signable(s,data)) {
          input.act({type:'signDay',day:s.day,page:s.signedDays+1});
          wait=s.signedDays===data.checkInRewards.length?1.2:.22;
          return;
        }
        input.back();return;
      }
      if((scene==='receipt'||scene==='market')&&s.receipt) {
        // Buy a real quote from the selected shop. Each shop keeps the dish that pays its new rate.
        for(const [i,pos] of data.street.stalls.entries()) {
          if(!s.stalls[pos.id]?.item)continue;
          const quote=renovationOffer(s,data,pos.id);
          if(!quote.eligible||quote.toGrade===null)continue;
          project={type:'renovate',stall:pos.id,fromGrade:quote.fromGrade,toGrade:quote.toGrade};
          seen.add('stalls');input.open('stalls',i);return;
        }
      }
      if(scene!=='title'&&scene!=='market') {
        if(scene==='stalls'&&project){
          const work=project;project=null;input.act(work);return;
        }
        if(scene==='stalls'&&hanging){
          seen.add('decor');input.open('decor',Object.keys(data.decorations).indexOf(hanging));return;
        }
        if(scene==='decor'&&hanging){
          const id=hanging;hanging=null;input.act({type:'installDecor',id});return;
        }
        if(scene==='chains') {
          const fresh=Object.values(data.chains).filter(c=>c.minLevel<=s.marketLevel).at(-1);
          if(fresh&&s.activeChain!==fresh.id){input.act({type:'selectChain',chain:fresh.id});return;}
        }
        input.back();return;
      }
      if(scene==='market') {
        // Read the new awning's quote, look in the calendar, then return from a nine-hour night.
        if(!visitedOvernight&&input.away&&seen.has('calendar')&&s.renovationGoldSpent>0) {
          visitedOvernight=true;
          input.away(9*60*60*1000);
          return;
        }
        if(s.renovationGoldSpent>0&&!seen.has('calendar')){
          openCalendar(input,0);return;
        }
        const decoration=Object.values(data.decorations).find(d=>s.marketLevel>=d.minLevel&&!s.installedDecorIds.includes(d.id));
        if(decoration && (watchedQueue||s.marketLevel>=3)){
          hanging=decoration.id;seen.add('stalls');input.open('stalls',0);return;
        }
        if(!shownComplete&&s.marketLevel===data.levels.at(-1)!.level&&
          Object.values(s.stalls).every(stall=>stall.grade===data.grades.at(-1)!.grade)){
          shownComplete=true;input.open('goal');return;
        }
        const next=visit(s,data,seen);
        if(next){seen.add(next.page);input.open(next.page,next.cell);return;}
        if(visitedOvernight&&seen.has('chains')){
          const tasks=tasksForDay(data,s.day);
          const finished=tasks.every(t=>s.claimedTasks.includes(t.id)||taskClaimable(s,t));
          if(finished&&tasks.some(t=>taskClaimable(s,t))){openCalendar(input,0);return;}
          if(!missedMorning&&signable(s,data)){openCalendar(input,1);return;}
          if(input.away&&s.signedDays<data.checkInRewards.length&&(!!s.feast || (!s.energy && s.marketLevel<data.goals.feast.goalLevel))){
            // The third morning is missed. Return at seven on the following visit.
            const morning=new Date(s.clockMs);
            morning.setDate(morning.getDate()+(s.signedDays===2&&!missedMorning?2:1));
            morning.setHours(7,0,0,0);
            input.away(morning.getTime()-s.clockMs);
            return;
          }
        }
      }
      // Once the photo is taken, return to the same counters and serve one more real guest.
      if(s.feast && postFeastOrders===null)postFeastOrders=s.deliveredOrders;
      if(postFeastOrders!==null && s.deliveredOrders>postFeastOrders && s.signedDays===data.checkInRewards.length)return;
      wait=!s.receipt ? .55 : s.highestMergedTier<data.fireworkTier ? .22 : .04;
      // Small production pulses keep the board moving between showcase dishes.
      const batch=!s.receipt?1:s.highestMergedTier<data.fireworkTier?4:shownEncore?96:16;
      for(let i=0;i<batch;i++) {
        let action=marketDecision(s,data);
        if(!action){
          if(scene==='title')input.start();
          else if(!s.receipt && !s.onlineSalesGold && Object.values(s.stalls).some(stall=>stall.item)){
            // The counter needs a few more real trading seconds to earn its first sales coin.
            clock+=3000;
          } else if(!s.energy){
            // For long production runs fast-forward to a refilled meter; tick grants each point.
            clock=Math.max(clock,s.clockMs)+Math.max(1,data.economy.recoveryMs*data.economy.energyCap-s.energyRemainderMs);
          } else if(s.receipt&&!Object.keys(s.ordersByStall).length){
            clock=Math.max(clock,s.clockMs)+data.economy.guestIntervalMs;
          }
          break;
        }
        // Occasionally set a portion down beside its partner; the next drag can still pair them.
        if(!misplacedPortion&&s.receipt&&action.type==='drop'&&s.prepEnergySpent>=5+s.seed%7) {
          const spare=s.board.indexOf(null,Math.max(0,action.to-1));
          if(spare>=0){misplacedPortion=true;action={...action,to:spare};}
        }
        const before=s.highestMergedTier;
        const handoff=action.type==='deliver'&&!watchedHandoff&&s.guests.some(g=>
          g.phase==='waiting'&&g.queueIndex===1&&s.ordersByStall[g.stall]?.ticket===action.ticket);
        const matching=action.type==='drop'&&!!action.expected&&s.board[action.from]===action.expected&&s.board[action.to]===action.expected;
        const dish=matching&&action.type==='drop'?data.items[action.expected!].next:null;
        if(scene==='market'&&dish&&(!shownEncore||data.items[dish].tier>s.highestMergedTier)&&data.tiers.some(t=>t.tier===data.items[dish].tier && t.fireworks>0)&&action.type==='drop'){
          // Frame each new tier and the first encore; batch familiar portions between displays.
          const first=exhibited.size===0;
          const firstRepeat=!shownEncore&&exhibited.has(dish);
          if(firstRepeat)shownEncore=true;
          exhibited.add(dish);
          stagedPair=action;sliding=false;
          input.pace?.(first?1:firstRepeat?2:18);
          wait=first?.7:.18;return;
        }
        const quiet=before>=data.fireworkTier && (action.type==='generate'||!!dish);
        // Condense repetitive hand movements in the tour; keep their normal elapsed trading time.
        if(quiet)clock+=1200;
        input.act(action,quiet);
        if(handoff){watchedHandoff=true;wait=Math.max(wait,1);break;}
        if(scene==='title'||action.type==='deliver'||action.type==='stock'||action.type==='selectChain'||
          s.highestMergedTier>before||visit(s,data,seen))break;
      }
    }
  };
}

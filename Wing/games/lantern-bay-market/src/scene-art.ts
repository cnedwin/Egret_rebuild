import type { PlayGame } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import type { MarketData } from './data.ts';
import type { GameState } from './state.ts';
import { focusedTicket, stallFacade, nextOpeningAction } from './rules.ts';

/** On the illustrated front the only interactive stock is the opening pair.
 * Keep the full counter on its own existing loading budget. */
export function welcomeArt(s:GameState, data:MarketData, saved:boolean) {
  const pair = saved || s.tutorialHidden ? null : nextOpeningAction(s,data);
  const dish = pair?.type==='drop' && data.items[s.board[pair.from]??''];
  return dish ? ['lantern-welcome', dish.slot] : ['lantern-welcome'];
}

/** Only the painted play surface, visible stock and street silhouette block input. */
export function openingArt(s:GameState,data:MarketData):string[] {
  const ids=new Set(['prep-board','bay-skyline','bay-quay','pier-lamp-lit','ui-hint-hand']);
  for(const id of s.board)if(id)ids.add(data.items[id].slot);
  for(const [id,owned] of Object.entries(s.stalls))ids.add(stallFacade(data,id,owned.grade));
  return [...ids];
}

/** Discover pictures from this save, so a new counter never pays for another player's shops. */
export function sceneArt(page:string, s:GameState, data:MarketData, cell=-1):string[] {
  const ids = new Set<string>();
  const put = (...names:(string|null|undefined)[]) => { for(const id of names) if(id) ids.add(id); };
  const dish = (id:string|null|undefined) => put(data.items[id??'']?.slot);
  const choices = Object.values(data.chains).sort((a,b)=>a.minLevel-b.minLevel);
  const active = data.chains[s.activeChain];
  const ticket = focusedTicket(s);
  const shop = data.street.stalls[cell]?.id;
  if(page==='title') put('lantern-welcome');
  // The calendar opens over the counter, which stays in sight behind it.
  if(page==='title' || page==='market' || page==='calendar') {
    put('bay-skyline','bay-quay','prep-board','pier-lamp-lit','ui-xp','ui-coin','ui-energy','ui-hint-hand',data.keeper.slot);
    s.board.forEach(dish);
    for(const [id,owned] of Object.entries(s.stalls)) {put(stallFacade(data,id,owned.grade));dish(owned.item);}
    for(const id of s.installedDecorIds) put(data.decorations[id]?.slot);
    for(const g of s.guests) put(data.residents[g.id].slot,'ui-parcel');
    if(ticket) data.orders[ticket.id].needs.forEach(n=>dish(n.item));
    if(page==='market') put('ui-orders','ui-calendar','ui-stalls',data.generators[active.generator].slot);
    if(page==='calendar') put('calendar-paper','ui-calendar','ui-energy','ui-coin','ui-seal','ui-gift',...data.dailyTasks.map(row=>row.slot));
  } else if(page==='offline') {
    put('receipt-paper','ui-orders','ui-coin','ui-ad');
    for(const r of s.pendingBills[0]?.rows??[]) put(data.items[r.item??'']?.slot??data.stalls[r.stall]?.facades[0]);
  } else {
    put('receipt-paper','bay-skyline');
    if(page==='stalls') {
      const id=shop??data.street.stalls[0].id, grade=s.stalls[id]?.grade;
      put(stallFacade(data,id,grade??1));
      if(grade) put(stallFacade(data,id,grade+1));
      dish(s.stalls[id]?.item);
      s.board.filter(key=>key && data.items[key].chain===data.stalls[id].chain).forEach(dish);
    } else if(page==='orders') {
      const id=shop && s.stalls[shop]?shop:ticket?data.orders[ticket.id].stall:Object.keys(s.stalls)[0];
      const order=s.ordersByStall[id];
      if(order) {
        put(data.residents[order.customer].slot);
        data.orders[order.id].needs.forEach(n=>dish(n.item));
      } else put(stallFacade(data,id,s.stalls[id].grade));
    } else if(page==='chains') {
      const chain=choices[cell%choices.length]??active;
      put(data.generators[chain.generator].slot);
      Object.values(data.items).filter(row=>row.chain===chain.id).forEach(row=>put(row.slot));
    } else if(page==='decor') Object.values(data.decorations).forEach(row=>put(row.slot));
    else if(page==='food') dish(s.board[cell]);
    else if(page==='receipt' && s.receipt) {
      put('ui-seal','ui-xp',data.residents[s.receipt.customer].slot);
      s.receipt.needs.forEach(n=>dish(n.item));
    } else if(page==='feast' && s.feast) {
      put('finale-frame','pier-lamp-lit');
      dish(s.feast.signature);
      Object.values(data.residents).forEach(r=>put(r.slot));
      s.feast.decorations.forEach(id=>put(data.decorations[id]?.slot));
      for(const r of s.feast.stalls){put(stallFacade(data,r.stall,r.grade));dish(r.item);}
    }
  }
  return [...ids];
}

/** The browser texture cache belongs to this engine, independently of the current scene. */
export function sceneTextures(game:PlayGame, wing:WingContext) {
  const loads = new Map<string,Promise<void>>();
  return async (slots:Iterable<string>) => {
    await Promise.all(Array.from(slots, slot=>{
      const url=wing.asset(slot);
      if(!url || !/\.(?:png|jpe?g|webp|gif|avif)(?:[?#]|$)/i.test(url)) return;
      let load=loads.get(url);
      if(!load) {
        load=game.browser.loadTexture(url).then(()=>{},()=>{loads.delete(url);});
        loads.set(url,load);
      }
      return load;
    }));
  };
}

import type { MarketData } from '../data.ts'
import type { GameState, Ticket } from '../state.ts'

/** Inspect all possible menus without rolling, reserving a ticket or choosing a guest. */
export function ticketPool(s:GameState,data:MarketData,stall:string) {
  const level=data.levels.find(row=>row.level===s.marketLevel)!
  const candidates=Object.values(data.orders).filter(o=>o.stall===stall && o.id!==data.economy.firstOrder &&
    o.minLevel<=level.level && o.needs.every(n=>level.chains.includes(data.items[n.item].chain)))
  return candidates.length>1?candidates.filter(o=>o.id!==s.lastOrderByStall[stall]):candidates
}

/** The ticket stream is independent of which resident enters next and of how often the frame is drawn. */
export function issueTicket(s:GameState,data:MarketData,stall:string,customer:string):Ticket {
  const pool=ticketPool(s,data,stall)
  let index=0
  if(pool.length>1) {
    s.orderRng=(Math.imul(s.orderRng,1664525)+1013904223)>>>0
    index=Math.floor(s.orderRng/4294967296*pool.length)
  }
  const head={id:pool[index].id,ticket:s.nextTicket++,customer}
  s.ordersByStall[stall]=head
  if(!Object.values(s.ordersByStall).some(h=>h.ticket===s.order.ticket)) s.order=head
  return head
}

/** Opening a counter makes it a possible destination. Only arrival at the first chair issues a ticket. */
export function reconcileStreet(s:GameState,data:MarketData) {
  const previous=data.levels.find(row=>row.level===s.marketLevel)??data.levels[0]
  const level=[...data.levels].reverse().find(row=>s.xp>=row.xp)??data.levels[0]
  s.marketLevel=level.level
  if(!level.chains.includes(s.activeChain)) s.activeChain=level.chains[0]
  for(const stall of level.stalls)
    if(!s.stalls[stall]) s.stalls[stall]={item:null,grade:data.grades[0].grade}
  return {
    levelsGained:data.levels.filter(row=>row.level>previous.level && row.level<=level.level).map(row=>row.level),
    unlockedChains:level.chains.filter(id=>!previous.chains.includes(id)),
    unlockedStalls:level.stalls.filter(id=>!previous.stalls.includes(id)),
    unlockedDecorations:level.decorations.filter(id=>!previous.decorations.includes(id)),
  }
}

export function selectChain(s:GameState,data:MarketData,chain:string):boolean {
  const level=data.levels.find(row=>row.level===s.marketLevel)
  if(!level?.chains.includes(chain)) return false
  s.activeChain=chain
  return true
}

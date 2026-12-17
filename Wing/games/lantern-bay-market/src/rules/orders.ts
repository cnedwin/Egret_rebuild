import type { GameState, Ticket } from '../state.ts'
import type { MarketData } from '../data.ts'
import { reject, type Result } from './actions.ts'
import { reconcileStreet } from './progression.ts'
import { depart } from './guests.ts'

/** Reserve exact squares locally. Even repeated identical need rows cannot spend a dish twice. */
function reserved(s:GameState,data:MarketData,head:Ticket):number[]|null {
  const picked:number[]=[]
  for(const {item,qty} of data.orders[head.id].needs) {
    for(let i=0;i<qty;i++) {
      const at=s.board.findIndex((id,index)=>id===item && !picked.includes(index))
      if(at<0) return null
      picked.push(at)
    }
  }
  return picked
}
function liveTicket(s:GameState,serial:number) {
  return Object.entries(s.ordersByStall).find(([stall,head])=>head.ticket===serial &&
    s.guests.some(g=>g.id===head.customer && g.stall===stall && g.phase==='waiting' && g.queueIndex===0))?.[1]
}
export function focusedTicket(s:GameState):Ticket|null {
  return liveTicket(s,s.order.ticket)??Object.values(s.ordersByStall)[0]??null
}
/** Preview the same exact dishes consumed on confirmation. Never reserve stock across user actions. */
export function deliveryCells(s:GameState,data:MarketData,ticket:number):number[]|null {
  const head=liveTicket(s,ticket)
  return head ? reserved(s,data,head) : null
}
export function canDeliver(s:GameState,data:MarketData,ticket=s.order.ticket):boolean {
  return deliveryCells(s,data,ticket)!==null
}
export function deliver(s:GameState,data:MarketData,ticket:number):Result {
  const current=liveTicket(s,ticket)
  if(!current) return reject('err_ticket')
  const picked=reserved(s,data,current)
  if(!picked) return reject('err_missing')
  const order=data.orders[current.id]
  const served=picked.map(cell=>({cell,item:s.board[cell]!}))
  for(const index of picked) s.board[index]=null
  s.gold+=order.gold
  s.xp+=order.xp
  s.deliveredOrders++
  if(!s.receipt && current.id===data.economy.firstOrder) {
    s.receipt={orderId:order.id,ticket,customer:current.customer,gold:order.gold,xp:order.xp,needs:order.needs.map(n=>({...n}))}
    s.openingReceiptValue=order.gold
  }
  delete s.ordersByStall[order.stall]
  s.lastOrderByStall[order.stall]=order.id
  depart(s,data,order.stall,current.customer)
  s.order=focusedTicket(s)??current
  const growth=reconcileStreet(s,data)
  return {ok:true,kind:'deliver',served,gold:order.gold,xp:order.xp,stall:order.stall,...growth}
}

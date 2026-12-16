import type { MarketData, Need } from '../data.ts'
import type { GameState } from '../state.ts'
import type { Action } from './actions.ts'
import { focusedTicket } from './orders.ts'
import { ticketPool } from './progression.ts'

export interface PrepPlan {
  waiting:boolean
  target:string
  remaining:number
  step:Extract<Action,{type:'generate'|'drop'|'selectChain'}>|null
}

// Before a customer orders, only suggest one two-ingredient dish guaranteed
// across the entire pool. Never guess which counter a new guest will choose.
function commonDish(s:GameState,data:MarketData):Need[] {
  const stalls=Object.keys(s.stalls)
  if(stalls.length!==1)return []
  const pool=ticketPool(s,data,stalls[0])
  const base=data.generators[data.chains[s.activeChain].generator].item
  const item=data.items[base].next
  return item && pool.length && pool.every(order=>order.needs.some(n=>n.item===item))
    ? [{item,qty:1}] : []
}

/** Read-only hint. Only the existing player controls may perform a transaction. */
export function planPrep(s:GameState,data:MarketData,selected=-1):PrepPlan|null {
  if(s.tutorialHidden || s.tutorialStep<data.tutorial.length)return null
  const head=focusedTicket(s)
  const needs=head?data.orders[head.id].needs:commonDish(s,data)
  if(!needs.length)return null
  const waiting=!head
  const reserved=new Map<string,number>()
  for(const n of needs)reserved.set(n.item,(reserved.get(n.item)??0)+n.qty)
  const spots=new Map<string,number[]>()
  s.board.forEach((id,i)=>{
    if(!id)return
    if(!spots.has(id))spots.set(id,[])
    spots.get(id)!.push(i)
  })
  const missing=[...reserved.keys()].filter(id=>(spots.get(id)?.length??0)<reserved.get(id)!)
  if(!missing.length)return waiting?{waiting,target:needs[0].item,remaining:0,step:null}:null
  const chains=new Set(missing.map(id=>data.items[id].chain))
  const ordered=[...chains].sort((a,b)=>Number(b===s.activeChain)-Number(a===s.activeChain))
  let prep:PrepPlan|null=null
  for(const chain of ordered) {
    const target=missing.find(id=>data.items[id].chain===chain)!
    const generator=data.generators[data.chains[chain].generator]
    const path:string[]=[]
    for(let id:string|null=generator.item;id;id=data.items[id].next) {
      if(path.includes(id))return null
      path.push(id)
    }
    if(!path.includes(target))continue
    // Work backwards. An exact serving stays on the board. Only a surplus
    // pair can be folded into the next tier, even for duplicate need rows.
    let deficit=0
    for(const id of path.reverse()) {
      const exact=reserved.get(id)??0, cells=spots.get(id)??[]
      if(deficit>0 && cells.length>=exact+2) {
        const from=cells.includes(selected)?selected:cells[exact]
        const to=cells[exact]===from?cells[exact+1]:cells[exact]
        return {waiting,target:data.items[id].next!,remaining:0,step:{type:'drop',from,to,expected:id}}
      }
      deficit=Math.max(0,deficit*2+exact-cells.length)
    }
    if(!deficit || prep)continue
    const room=s.board.filter(id=>!id).length
    if(waiting && (room<deficit || s.energy<generator.cost*deficit))continue
    const step:PrepPlan['step']=chain!==s.activeChain?{type:'selectChain',chain}
      :!room || s.energy<generator.cost?null:{type:'generate',chain}
    prep={waiting,target,remaining:deficit,step}
  }
  return prep
}

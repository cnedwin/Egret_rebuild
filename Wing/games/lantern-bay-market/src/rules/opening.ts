import type { MarketData } from '../data.ts'
import type { GameState } from '../state.ts'
import type { Action, Result } from './actions.ts'

export function recordOpeningAction(s:GameState,data:MarketData,result:Result):void {
  for(const row of data.tutorial) {
    if(s.tutorialDone.includes(row.id) || row.action!==result.kind) continue
    const matched=row.action==='deliver' ? s.receipt?.orderId===row.item : result.item===row.item
    if(matched) s.tutorialDone.push(row.id)
  }
  const firstPending=data.tutorial.findIndex(row=>!s.tutorialDone.includes(row.id))
  s.tutorialStep=firstPending<0?data.tutorial.length:firstPending
}

/** Used by both the opening hints and the demo; always derive the next transaction from live inventory. */
export function nextOpeningAction(s:GameState,data:MarketData,_now=s.clockMs,selected=-1):Action|null {
  const step=data.tutorial[s.tutorialStep]
  if(!step) return null
  if(step.action==='stock') {
    const from=s.board.indexOf(step.item)
    if(from>=0) return {type:'stock',from,expected:step.item}
  }
  if(step.action==='generate') return prepare(s,data,step.item)
  if(step.action==='deliver') {
    const order=data.orders[s.order.id]
    const missing=order.needs.find(need=>s.board.filter(it=>it===need.item).length<need.qty)
    if(!missing) return {type:'deliver',ticket:s.order.ticket}
    return makeDish(s,data,missing.item,selected)
  }
  return makeDish(s,data,step.item,selected)
}

function prepare(s:GameState,data:MarketData,target:string):Action|null {
  const chain=data.items[target].chain
  return s.energy>=data.generators[data.chains[chain].generator].cost && s.board.includes(null)
    ? {type:'generate',chain} : null
}

function makeDish(s:GameState,data:MarketData,target:string,selected:number):Action|null {
  const previous=Object.values(data.items).find(it=>it.next===target)
  if(!previous) return prepare(s,data,target)
  const spots=s.board.flatMap((id,i)=>id===previous.id?[i]:[])
  if(spots.length<2) return makeDish(s,data,previous.id,selected)
  const first=spots.includes(selected)?selected:spots[0]
  const second=spots.find(i=>i!==first)!
  return {type:'drop',from:first,to:second,expected:previous.id}
}

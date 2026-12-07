import type { GameState } from '../state.ts'
import type { MarketData } from '../data.ts'
import { reject, type Action, type Result } from './actions.ts'
import { checkSource } from './board.ts'

export function stock(s:GameState,data:MarketData,a:Extract<Action,{type:'stock'}>):Result {
  const error=checkSource(s,a.from,a.expected)
  if(error) return error
  const item=data.items[s.board[a.from]!]
  const stallId=a.stall??data.chains[item.chain].stall
  const counter=s.stalls[stallId]
  if(!counter || data.stalls[stallId]?.chain!==item.chain) return reject('err_stall')
  if(a.expectedSample!==undefined && a.expectedSample!==counter.item) return reject('err_stale')
  if(!data.tiers.find(t=>t.tier===item.tier)?.displayable) return reject('err_grade')
  s.board[a.from]=counter.item
  counter.item=item.id
  return {ok:true,kind:'stock',from:a.from,item:item.id,stall:stallId}
}

export function unstock(s:GameState,data:MarketData,a:Extract<Action,{type:'unstock'}>):Result {
  const stallId=a.stall??data.chains[data.economy.chain].stall
  const counter=s.stalls[stallId]
  if(!counter) return reject('err_stall')
  if(a.expectedSample!==undefined && a.expectedSample!==counter.item) return reject('err_stale')
  if(!counter.item) return reject('err_empty')
  const to=s.board.indexOf(null)
  if(to<0) return reject('err_full')
  const item=counter.item
  counter.item=null
  s.board[to]=item
  return {ok:true,kind:'unstock',to,item,stall:stallId}
}

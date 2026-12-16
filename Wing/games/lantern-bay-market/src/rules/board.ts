import type { GameState } from '../state.ts'
import type { MarketData } from '../data.ts'
import { reject, type Action, type Result } from './actions.ts'

export function inBoard(s:GameState,index:number):boolean {
  return Number.isInteger(index) && index>=0 && index<s.board.length
}

export function checkSource(s:GameState,index:number,expected?:string):Result|null {
  if(!inBoard(s,index)) return reject('err_bounds')
  if(expected && expected!==s.board[index]) return reject('err_stale')
  if(!s.board[index]) return reject('err_empty')
  return null
}

/** Match the preview and the transaction even when the selection has become occupied. */
export function prepLanding(s:GameState,selected=-1) {
  return inBoard(s,selected) && s.board[selected]===null ? selected : s.board.indexOf(null)
}

export function generate(s:GameState,data:MarketData,a:Extract<Action,{type:'generate'}>):Result {
  const chain=data.chains[a.chain??s.activeChain]
  const gen=chain && data.generators[chain.generator]
  if(!gen || chain.minLevel>s.marketLevel) return reject('err_locked')
  const to=prepLanding(s,a.at)
  if(to<0) return reject('err_full')
  if(s.energy<gen.cost) return reject('err_energy')
  s.energy-=gen.cost
  s.prepEnergySpent+=gen.cost
  s.board[to]=gen.item
  return {ok:true,kind:'generate',item:gen.item,to}
}

/** Only identical dishes below the final tier are valid merge targets. */
export function canMergeAt(s:GameState,data:MarketData,from:number,to:number):boolean {
  if(from===to || !inBoard(s,from) || !inBoard(s,to)) return false
  const item=s.board[from]
  return !!item && s.board[to]===item && !!data.items[item].next
}

export function drop(s:GameState,data:MarketData,a:Extract<Action,{type:'drop'}>):Result {
  const fromError=checkSource(s,a.from,a.expected)
  if(fromError) return fromError
  if(!inBoard(s,a.to)) return reject('err_bounds')
  if(a.from===a.to) return reject('err_same')
  const item=s.board[a.from]!
  const target=s.board[a.to]
  if(target && target!==item) return reject('err_mismatch')
  const result=target ? data.items[item].next : item
  if(!result) return reject('err_max')
  s.board[a.from]=null
  s.board[a.to]=result
  if(target) s.highestMergedTier=Math.max(s.highestMergedTier,data.items[result].tier)
  return {ok:true,kind:target?'merge':'move',from:a.from,to:a.to,item:result}
}

export function discard(s:GameState,a:Extract<Action,{type:'discard'}>):Result {
  const error=checkSource(s,a.from,a.expected)
  if(error) return error
  const item=s.board[a.from]!
  s.board[a.from]=null
  return {ok:true,kind:'discard',from:a.from,item}
}

export function countItem(s:GameState,item:string):number {
  return s.board.reduce((sum,id)=>sum+Number(id===item),0)
}

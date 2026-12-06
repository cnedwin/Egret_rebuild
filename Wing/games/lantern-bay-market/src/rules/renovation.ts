import type { MarketData } from '../data.ts'
import type { GameState } from '../state.ts'
import { reject, type Action, type Result } from './actions.ts'
import { stallRate } from './clock.ts'

export function stallFacade(data:MarketData,stall:string,grade:number):string {
  return data.stalls[stall]?.facades[grade-1]??''
}

export interface RenovationOffer {
  stall:string
  fromGrade:number
  toGrade:number|null
  price:number
  requiredLevel:number
  eligible:boolean
  reason:string|null
  currentSlot:string
  nextSlot:string|null
  currentRate:number
  nextRate:number
}

export function renovationOffer(s:GameState,data:MarketData,stall:string):RenovationOffer {
  const definition=data.stalls[stall]
  const counter=s.stalls[stall]
  const fromGrade=counter?.grade??0
  const currentSlot=stallFacade(data,stall,fromGrade)
  const currentRate=stallRate(s,data,stall)
  const next=counter && definition ? data.grades.find(row=>row.grade===fromGrade+1) : undefined
  const price=next ? definition.renovationPrices[fromGrade-1] : 0
  const requiredLevel=next?.minLevel??definition?.minLevel??0
  let reason:string|null=null
  if(!counter || !definition) reason='err_locked'
  else if(!next) reason='err_max_grade'
  else if(s.marketLevel<requiredLevel) reason='err_level'
  else if(s.gold<price) reason='err_gold'
  return {
    stall,fromGrade,toGrade:next?.grade??null,price,requiredLevel,eligible:reason===null,reason,currentSlot,currentRate,
    nextSlot:next ? stallFacade(data,stall,next.grade) : null,
    nextRate:next ? stallRate(s,data,stall,next.grade) : currentRate,
  }
}

/** act() has booked the old sales price up to the instant on the quote. */
export function renovate(s:GameState,data:MarketData,a:Extract<Action,{type:'renovate'}>):Result {
  const offer=renovationOffer(s,data,a.stall)
  if(offer.reason==='err_locked') return reject(offer.reason)
  if(a.fromGrade!==offer.fromGrade || (offer.toGrade!==null && a.toGrade!==offer.toGrade)) return reject('err_stale')
  if(offer.reason) return reject(offer.reason)
  s.stalls[a.stall].grade=a.toGrade
  s.gold-=offer.price
  s.renovationGoldSpent+=offer.price
  return {ok:true,kind:'renovate',stall:a.stall,fromGrade:a.fromGrade,toGrade:a.toGrade,price:offer.price}
}

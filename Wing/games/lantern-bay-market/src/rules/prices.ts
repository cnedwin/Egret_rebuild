import type { MarketData } from '../data.ts'
import type { GameState } from '../state.ts'

/** Preview, foreground sales and the departure snapshot use the same prices. */
export function stallRate(s:GameState,data:MarketData,stall:string,grade=s.stalls[stall]?.grade,item=s.stalls[stall]?.item):number {
  const dish=data.items[item??'']
  if(!dish || dish.chain!==data.stalls[stall]?.chain) return 0
  const base=data.rates.find(row=>row.tier===dish.tier)
  const gradeRow=data.grades.find(row=>row.grade===grade)
  return (base?.perMinute??0)*(gradeRow?.multiplier??0)
}

export function rate(s:GameState,data:MarketData):number {
  return Object.keys(s.stalls).reduce((sum,stall)=>sum+stallRate(s,data,stall),0)
}

/** Fractional coins carry across both foreground and closed periods. */
export function accrueSales(s:GameState,data:MarketData,perMinute:number,milliseconds:number):number {
  const total=s.salesRemainder+perMinute*milliseconds
  s.salesRemainder=total%data.economy.salesDenominator
  return Math.floor(total/data.economy.salesDenominator)
}

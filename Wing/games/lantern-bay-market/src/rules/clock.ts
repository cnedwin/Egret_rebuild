import { recoverEnergy, type GameState } from '../state.ts'
import type { MarketData } from '../data.ts'
import { advanceGuests as walk } from './guests.ts'
import { accrueSales,rate } from './prices.ts'
import { advanceDay,localDay,recordDailyEvent } from './calendar.ts'
export { rate,stallRate } from './prices.ts'

export function nextEnergySeconds(s:GameState,data:MarketData):number {
  if(s.energy>=data.economy.energyCap)return 0
  return Math.ceil((data.economy.recoveryMs-s.energyRemainderMs)/1000)
}

/** Absolute foreground time in milliseconds. Book the old rate before any inventory transaction. */
export function tick(s:GameState,data:MarketData,now:number,advanceGuests=true):number {
  if(!Number.isFinite(now)) return 0
  const elapsed=Math.floor(now)-s.clockMs
  if(elapsed<=0) return 0
  if(advanceGuests) walk(s,data,elapsed)
  recoverEnergy(s,data,elapsed)
  const day=localDay(now),perMinute=rate(s,data)
  let todayMs=elapsed,olderCoins=0
  if(day>s.day) {
    // The intervening pages have expired. Carry their exact coin fraction into today's opening.
    const midnight=new Date(now)
    midnight.setHours(0,0,0,0)
    todayMs=Math.min(elapsed,Math.floor(now)-midnight.getTime())
    olderCoins=accrueSales(s,data,perMinute,elapsed-todayMs)
    advanceDay(s,data,day)
  }
  const todayCoins=accrueSales(s,data,perMinute,todayMs)
  if(day===s.day) recordDailyEvent(s,data,'sales',todayCoins)
  const coins=olderCoins+todayCoins
  s.clockMs+=elapsed
  s.onlineSalesGold+=coins
  s.gold+=coins
  return coins
}

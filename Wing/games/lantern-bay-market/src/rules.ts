import type { GameState } from './state.ts'
import type { MarketData } from './data.ts'
import { reject, type Action, type Result } from './rules/actions.ts'
import { generate,drop,discard } from './rules/board.ts'
import { stock,unstock } from './rules/stalls.ts'
import { tick } from './rules/clock.ts'
import { deliver } from './rules/orders.ts'
import { recordOpeningAction } from './rules/opening.ts'
import { selectChain } from './rules/progression.ts'
import { renovate } from './rules/renovation.ts'
import { claimOffline } from './rules/offline.ts'
import { claimTask,localDay,recordDailyEvent,signDay } from './rules/calendar.ts'
import { sealFeast } from './rules/feast.ts'

export type { Action, Result } from './rules/actions.ts'
export { rate, stallRate, tick } from './rules/clock.ts'
export { renovationOffer, stallFacade, type RenovationOffer } from './rules/renovation.ts'
export { countItem } from './rules/board.ts'
export { canDeliver,focusedTicket } from './rules/orders.ts'
export { advanceGuests } from './rules/guests.ts'
export { nextOpeningAction } from './rules/opening.ts'
export { localDay,signable,taskClaimable,tasksForDay } from './rules/calendar.ts'

export function act(s:GameState,data:MarketData,action:Action,now=s.clockMs):Result {
  tick(s,data,now)
  const result=applyAction(s,data,action,now)
  if(result.ok && sealFeast(s,data)) result.feastOpened=true
  return result
}

function applyAction(s:GameState,data:MarketData,action:Action,now:number):Result {
  let result:Result
  switch(action.type) {
    case 'drop': result=drop(s,data,action); break
    case 'generate': result=generate(s,data,action); break
    case 'stock': result=stock(s,data,action); break
    case 'unstock': result=unstock(s,data,action); break
    case 'renovate': result=renovate(s,data,action); break
    case 'claimOffline': return claimOffline(s,action.billId,action.multiplier)
    case 'claimTask':
    case 'signDay':
      if(action.day!==s.day || localDay(now)!==s.day) return reject('err_stale')
      return action.type==='claimTask'?claimTask(s,data,action.id):signDay(s,data,action.page)
    case 'installDecor': {
      const deco=data.decorations[action.id]
      if(!deco || !data.levels.find(row=>row.level===s.marketLevel)?.decorations.includes(deco.id)) return reject('err_locked')
      if(s.installedDecorIds.includes(deco.id)) return reject('err_installed')
      s.installedDecorIds.push(deco.id)
      return {ok:true,kind:'installDecor',decorId:deco.id}
    }
    case 'discard': result=discard(s,action); break
    case 'deliver': result=deliver(s,data,action.ticket); break
    case 'selectChain':
      return selectChain(s,data,action.chain) ? {ok:true,kind:'selectChain'} : reject('err_locked')
    case 'selectOrder': {
      const head=s.ordersByStall[action.stall]
      if(!head) return reject('err_locked')
      s.order=head
      return {ok:true,kind:'selectOrder',stall:action.stall}
    }
    case 'guide':
      s.tutorialHidden=action.hidden
      return {ok:true,kind:'guide'}
  }
  if(result.ok) {
    recordOpeningAction(s,data,result)
    if((result.kind==='generate' || result.kind==='merge' || result.kind==='deliver') && localDay(now)===s.day)
      recordDailyEvent(s,data,result.kind)
  }
  return result
}

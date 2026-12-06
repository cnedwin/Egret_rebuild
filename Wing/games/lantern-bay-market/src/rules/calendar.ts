import type { CalendarReward, DailyEvent, DailyTask, MarketData } from '../data.ts'
import type { GameState } from '../state.ts'
import { reject, type Result } from './actions.ts'

const DAY_MS=86400000

/** Civil-day serial. A 23- or 25-hour day still occupies exactly one page. */
export function localDay(timestamp:number):number {
  const date=new Date(timestamp)
  return Math.floor(Date.UTC(date.getFullYear(),date.getMonth(),date.getDate())/DAY_MS)
}

export function tasksForDay(data:MarketData,day:number):DailyTask[] {
  const groups=data.taskGroups
  const group=groups[((day%groups.length)+groups.length)%groups.length]
  return data.dailyTasks.filter(t=>t.group===group)
}

export function emptyProgress(data:MarketData,day:number):Record<string,number> {
  return Object.fromEntries(tasksForDay(data,day).map(t=>[t.id,0]))
}

export function advanceDay(s:GameState,data:MarketData,day:number) {
  if(day<=s.day) return
  s.day=day
  s.taskProgress=emptyProgress(data,day)
  s.claimedTasks=[]
}

export function recordDailyEvent(s:GameState,data:MarketData,event:DailyEvent,amount=1) {
  if(amount<=0) return
  for(const t of tasksForDay(data,s.day)) {
    if(t.event===event) s.taskProgress[t.id]=Math.min(t.target,s.taskProgress[t.id]+amount)
  }
}

export function taskClaimable(s:GameState,t:DailyTask):boolean {
  return s.taskProgress[t.id]>=t.target && !s.claimedTasks.includes(t.id)
}

export function signable(s:GameState,data:MarketData):boolean {
  return s.lastSignedDay!==s.day && s.signedDays<data.checkInRewards.length
}

function pay(s:GameState,data:MarketData,reward:CalendarReward) {
  s.gold+=reward.gold
  s.energy+=reward.energy
  if(s.energy>=data.economy.energyCap) s.energyRemainderMs=0
}

export function claimTask(s:GameState,data:MarketData,id:string):Result {
  const t=tasksForDay(data,s.day).find(row=>row.id===id)
  if(!t || !taskClaimable(s,t)) return reject('err_locked')
  s.claimedTasks.push(t.id)
  s.taskRewardGold+=t.gold
  pay(s,data,t)
  return {ok:true,kind:'claimTask',gold:t.gold,energy:t.energy}
}

export function signDay(s:GameState,data:MarketData,page:number):Result {
  const reward=data.checkInRewards[s.signedDays]
  if(!signable(s,data) || reward?.page!==page) return reject('err_locked')
  s.lastSignedDay=s.day
  s.signedDays=page
  pay(s,data,reward)
  return {ok:true,kind:'signDay',gold:reward.gold,energy:reward.energy}
}

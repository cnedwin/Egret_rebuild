import type { MarketData } from '../data.ts'
import type { GameState } from '../state.ts'
import { stallRate } from './prices.ts'

export interface FeastSnapshot {
  clockMs:number; day:number; marketLevel:number; signature:string; totalRate:number
  stalls:{stall:string;item:string;grade:number;rate:number}[]
  decorations:string[]
}

export function feastProgress(s:GameState,data:MarketData) {
  const goal=data.goals.feast
  let highestTier=0,stockedStalls=0,renovatedStalls=0
  for(const id of goal.stallIds) {
    const counter=s.stalls[id]
    if(!counter) continue
    if(counter.grade>=goal.minGrade) renovatedStalls++
    const item=data.items[counter.item??'']
    if(item && item.chain===data.stalls[id].chain) {
      stockedStalls++
      highestTier=Math.max(highestTier,item.tier)
    }
  }
  const installedDecor=goal.decorIds.filter(id=>s.installedDecorIds.includes(id)).length
  const ready=s.marketLevel>=goal.goalLevel && highestTier>=goal.signatureTier &&
    stockedStalls===goal.stallIds.length && renovatedStalls===goal.stallIds.length && installedDecor===goal.decorIds.length
  return {level:s.marketLevel,highestTier,stockedStalls,renovatedStalls,installedDecor,ready}
}

/** Copy the entries in street order, including their price at the moment of completion. */
export function sealFeast(s:GameState,data:MarketData):boolean {
  if(s.feast || s.marketLevel<data.goals.feast.goalLevel) return false
  const progress=feastProgress(s,data)
  if(!progress.ready) return false
  const stalls=data.goals.feast.stallIds.map(stall=>{
    const {item,grade}=s.stalls[stall]
    return {stall,item:item!,grade,rate:stallRate(s,data,stall)}
  })
  s.feast={clockMs:s.clockMs,day:s.day,marketLevel:s.marketLevel,
    signature:stalls.find(row=>data.items[row.item].tier===progress.highestTier)!.item,
    totalRate:stalls.reduce((sum,row)=>sum+row.rate,0),stalls,decorations:[...s.installedDecorIds]}
  s.outcome='won'
  return true
}

/** Check an archived receipt against its own quoted prices, not today's market prices. */
export function validFeast(page:FeastSnapshot|null|undefined,data:MarketData):boolean {
  const goal=data.goals.feast
  if(!page || !Number.isSafeInteger(page.clockMs) || page.clockMs<0 || !Number.isSafeInteger(page.day) ||
    !Number.isSafeInteger(page.marketLevel) || page.marketLevel<goal.goalLevel || !Array.isArray(page.stalls) ||
    page.stalls.length!==goal.stallIds.length || !Array.isArray(page.decorations) ||
    !goal.decorIds.every(id=>page.decorations.includes(id)) || !page.decorations.every(id=>Object.hasOwn(data.decorations,id)) ||
    new Set(page.decorations).size!==page.decorations.length) return false
  if(!page.stalls.every(row=>row && Object.hasOwn(data.stalls,row.stall) && Object.hasOwn(data.items,row.item) &&
    data.items[row.item].chain===data.stalls[row.stall].chain && Number.isSafeInteger(row.grade) && row.grade>=goal.minGrade &&
    Number.isSafeInteger(row.rate) && row.rate>=0)) return false
  return goal.stallIds.every(id=>page.stalls.some(row=>row.stall===id)) &&
    page.stalls.some(row=>row.item===page.signature && data.items[row.item].tier>=goal.signatureTier) &&
    page.totalRate===page.stalls.reduce((sum,row)=>sum+row.rate,0)
}

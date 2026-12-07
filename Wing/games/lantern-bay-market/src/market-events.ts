import type { GameState } from './state.ts'
import type { Action, Result } from './rules/actions.ts'
import type { MarketData } from './data.ts'

interface Publisher { commercial:{track(name:string,fields:Record<string,string|number>):void} }

function metrics(s:GameState) {
  return {level:s.marketLevel,seconds:Math.max(0,Math.floor((s.streetMs-s.levelStartStreetMs)/1000)),
    score:s.xp,gold:s.gold}
}

export function trackEntry(s:GameState,wing:Publisher) {
  if(s.levelStarted) wing.commercial.track('level_resume',metrics(s))
  else wing.commercial.track('level_start',metrics(s))
  s.levelStarted=true
}

export function beforeAction(s:GameState) {
  return {level:s.marketLevel,step:s.tutorialStep}
}

export function trackAction(s:GameState,data:MarketData,before:ReturnType<typeof beforeAction>,
  action:Action,result:Result,wing:Publisher) {
  const fields=metrics(s)
  if(!result.ok){
    wing.commercial.track('action_failed',{...fields,action:action.type,reason:result.reason??result.kind})
    return
  }
  if(action.type==='renovate') {
    wing.commercial.track('upgrade',{...fields,stall:action.stall,from:action.fromGrade,grade:action.toGrade,price:result.price!})
  }
  for(let i=before.step;i<s.tutorialStep;i++)
    wing.commercial.track('tutorial_step',{...fields,step:i+1,task:data.tutorial[i].id})
  if(before.step<data.tutorial.length && s.tutorialStep===data.tutorial.length)
    wing.commercial.track('tutorial_complete',{...fields,steps:s.tutorialStep})
  let level=before.level
  for(const next of result.levelsGained??[]) {
    wing.commercial.track('level_win',{...metrics(s),level})
    s.levelStartStreetMs=s.streetMs
    wing.commercial.track('level_start',{...metrics(s),level:next})
    level=next
  }
  if(result.feastOpened) wing.commercial.track('level_win',metrics(s))
}

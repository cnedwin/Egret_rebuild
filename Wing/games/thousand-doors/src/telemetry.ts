import type { WingContext } from '@egret/wing/runtime';
import { state } from './state.ts';

export function moment(details:Record<string,unknown>={}) {
  return {run:state.runId,level:state.wave,turn:state.turn,kills:state.kills,
    seconds:Math.round(state.playSeconds),score:state.earnings,shots:state.ammoSpent,...details};
}

/** Claiming or binding may advance the wave or settle the final receipt. */
export function afterReward(wing:WingContext,previousWave:number) {
  if(state.outcome==='won') wing.commercial.track('run_win',moment());
  else if(state.wave!==previousWave) wing.commercial.track('level_start',moment());
}

import type { PlayGame } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import type { MarketData } from '../data.ts';
import type { GameState } from '../state.ts';
import { stallRate, type Action } from '../rules.ts';

/** Keep both ends of the exchange attached to the quote the player accepted. */
export function displayDish(game:PlayGame,wing:WingContext,state:GameState,data:MarketData,
  from:number,expected:string,stall:string,apply:(action:Action)=>void) {
  if(game.asking)return;
  const sample=state.stalls[stall]?.item??null;
  const action:Action={type:'stock',from,expected,stall,expectedSample:sample};
  const dish=data.items[expected],counter=state.stalls[stall];
  if(!sample||!dish||data.stalls[stall]?.chain!==dish.chain||!data.tiers.find(t=>t.tier===dish.tier)?.displayable) {
    apply(action);return;
  }
  const current=wing.text('counter.rate',{n:stallRate(state,data,stall,counter.grade,sample)});
  const proposed=wing.text('counter.rate',{n:stallRate(state,data,stall,counter.grade,expected)});
  const quote=wing.text('counter.swapQuote',{old:data.items[sample][wing.language],current,dish:dish[wing.language],proposed});
  const scene=wing.scenes.current;
  void game.confirm(quote,{yes:wing.text('counter.confirmSwap'),no:wing.text('cancelAction')}).then(ok=>{
    if(ok&&wing.scenes.current===scene&&!game.scope.signal.aborted)apply(action);
  });
}

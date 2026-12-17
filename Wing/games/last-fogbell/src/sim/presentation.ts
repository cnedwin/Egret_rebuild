import {feel} from './catalog.ts';
import type {Crate, GameState, SimEvent, TakeSource} from '../state.ts';

export function landingCue(outcome: 'playing'|'won'|'lost', age: number, reduced: boolean) {
  const won = outcome === 'won';
  const t = Math.max(0, Math.min(1, age / feel('liftSeconds')));
  const animate = won && !reduced;
  return {
    lift: animate ? t*t*(3-2*t) : 0,
    speed: animate ? feel('liftSpeed') : 1,
    finished: outcome !== 'playing' && (won ? reduced || t === 1 : age >= .75)
  };
}

export function cargoCue(index:number, age:number, interval:number, immediate:boolean) {
  if (immediate) return 1;
  return Math.min(1, (age-index*interval)/.22);
}

export interface SalvagePose {
  nearby?: Crate;
  target?: TakeSource;
  search: number;
  stow: number;
}

// The notebook covers the street while the clock keeps running. Coalesce its
// successful transfers into one lift on the first uncovered frame.
export function salvageMotion(){
  const pending=new Set<string>();
  let source:TakeSource|undefined, stow=1;
  function effect(s:GameState,event:SimEvent){
    if(event.type!=='take' || !event.id)return;
    pending.add(event.id);
    source=event.takeSource ?? s.crates.find(c=>c.id===s.nearbyCrateId);
  }
  function update(s:GameState,dt:number,covered:boolean,reduced:boolean):SalvagePose{
    const busy=!s.active || s.stance==='roll' || !!s.cableExitId;
    const nearby=s.nearbyCrateId?s.crates.find(c=>c.id===s.nearbyCrateId && !c.opened):undefined;
    const search=!busy && nearby?.id===s.searchId ? s.searchProgress : 0;
    const ready=!busy && (search>0 || Math.hypot(s.vx,s.vz)<=.03);
    if(busy || reduced || s.searchId || !s.carriedGrams){
      pending.clear();
      stow=1;
    }else if(!covered){
      stow=Math.min(1,stow+dt/.82);
      if(pending.size){
        const retained=s.bag.some(item=>pending.has(item.id)) || (s.insured && pending.has(s.insured.id));
        if(retained)stow=0;
        pending.clear();
      }
    }
    if(stow===1 && !pending.size)source=undefined;
    const target=stow<1 ? source : ready ? nearby : undefined;
    return {nearby,target,search,stow};
  }
  return {effect,update};
}

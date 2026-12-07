import type { Trace } from './rules.ts';

/** A saved winning plate may be inspected, but only a new optical solution starts a return. */
export function startsReturn(before:Trace | null, after:Trace):boolean {
  return !!before && !before.won && after.won && after.winningSegments.length>0;
}

export function returnFront(depth:number, wave:number, reduced:boolean) {
  const progress=wave-depth;
  if(progress<0) return {length:0,crest:false};
  return {length:reduced ? 1 : Math.min(1,progress),crest:!reduced && progress<=1};
}

import { content } from './data.ts';

/** Presentation seconds while the street is visible and unpaused. Physics and
 * rewards commit at contact; these beats only stage the prints and light. */
export const signatureTiming=()=>content.rules.signature;

/** A close hit can retire its shot immediately; the temple still remembers
 * which wick colour was just struck until the full-light beat has elapsed. */
export function wickBeat(current?:string) {
  let id=current;
  let remaining=current?signatureTiming().fullWicks:0;
  return {
    strike(tube:string) {id=tube;remaining=signatureTiming().fullWicks;},
    step(real:number) {remaining=Math.max(0,remaining-real);},
    current(live?:string) {return remaining>0?id:live;},
    remaining:()=>remaining
  };
}

export function salvoPose(age:number,arrival:number,reduced=false) {
  const since=age-arrival;
  if(reduced) {
    const remaining=1-Math.min(1,Math.max(0,(age-signatureTiming().apexUntil)/signatureTiming().fall));
    return {lift:0,turn:0,alpha:remaining,done:remaining===0};
  }
  if(since<=0) return {lift:0,turn:0,alpha:1,done:false};
  if(since<signatureTiming().rise) {
    const t=1-(1-since/signatureTiming().rise)**2;
    return {lift:t,turn:t*.55,alpha:1,done:false};
  }
  const fall=Math.max(0,Math.min(1,(age-signatureTiming().apexUntil)/signatureTiming().fall));
  return {lift:1-fall*fall,turn:.55+.45*fall,alpha:Math.min(1,(1-fall)*2.4),done:fall>=1};
}

export function weaveFrame(elapsed:number,reduced:boolean) {
  const {weave,reveal}=signatureTiming();
  const t=Math.min(1,elapsed/weave);
  return {t,reveal:Math.max(0,Math.min(1,(elapsed-weave)/reveal)),
    moving:t<1 && !reduced,start:reduced?0:Math.max(0,t-.82),end:reduced?1:t};
}

/** All lamp cores change together, including on the first reduced-motion frame. */
export function wickFrame(ignition:boolean,warm:boolean,remaining:number,reduced:boolean) {
  const spread=Math.min(1,Math.max(0,(signatureTiming().fullWicks-remaining)/.42));
  return {scale:ignition && !reduced?.68+.47*spread:1,
    alpha:ignition && !reduced?1:ignition||warm?.82:.3};
}

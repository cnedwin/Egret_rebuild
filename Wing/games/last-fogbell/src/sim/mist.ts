import {feel} from './catalog.ts';
/** A curl stays in the street where the lamp disturbed it. Each bank folds back
 * toward the cleared lane and dissolves into the ambient fog after 0.8 seconds. */
export function mistRefill(){return feel('mistRefill');}
export function localClearance(illuminated:number,previous:number,dt:number){
  return Math.max(illuminated,previous-Math.max(0,dt)/mistRefill());
}
export function mistCurl(age:number, side:number, sweep:number) {
  const t=Math.max(0,Math.min(1,age/mistRefill()));
  const turn=t*Math.PI*1.55;
  const strength=Math.min(1,Math.abs(sweep)/2.8);
  return {
    cross:side*Math.sin(turn)*(.34+.54*strength),
    along:t*(.65+.35*strength),
    rise:(1-Math.cos(turn))*.23,
    tilt:side*turn*.34,
    alpha:Math.sin(Math.PI*t)*(.30+.24*strength)
  };
}

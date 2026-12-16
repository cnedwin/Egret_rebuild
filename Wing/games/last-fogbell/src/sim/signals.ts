import {content} from '../data.ts';
import type {GameState,Guard} from '../state.ts';
import {angleDiff,angleTo,distance,shotRay,visible} from './geometry.ts';

// A direction cue can follow visible eye lights, but only the actual lamp
// identifies a guard. Never turn the player or reveal a patrol through cover.
export function lampThreat(s:GameState,lastAttacker=''){
  let best:Guard|undefined,priority=Infinity;
  for(const guard of s.guards){
    if(guard.hp<=0)continue;
    const attacker=guard.id===lastAttacker;
    if(!attacker && !guard.windup && guard.mode!=='engage' && guard.mode!=='rally')continue;
    const d=distance(s.player,guard);
    const eyes=guard.mode==='rally'?content.streetRules.rallyEyeRange:content.streetRules.eyeRange;
    if(d>eyes || (!guard.windup && !attacker && d>(guard.mode==='rally'?content.streetRules.nearBody:10)))continue;
    // Count down the first incoming swing even if the lamp is on someone else.
    const rank=guard.windup>0?guard.windup:attacker?10:20+d;
    if(rank<priority && visible(s.player,guard)){best=guard;priority=rank;}
  }
  return best;
}

export function lampCentered(s:GameState,guard:Guard){
  if(s.litThreatId!==guard.id ||
    Math.abs(angleDiff(angleTo(s.player,guard),s.player.angle))>content.streetRules.triggerDegrees*Math.PI/180)return false;
  return shotRay(s).victim===guard;
}

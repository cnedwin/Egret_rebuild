import {FIXED_STEP} from './time-step.ts';
import {feel} from './catalog.ts';
import {content} from '../data.ts';
import type {GameState,Item,Spot,Crate} from '../state.ts';
import {angleTo,distance,walkingDistance,wallDistance} from './geometry.ts';
import {weightSource} from './pendulum.ts';

export type Ferry = typeof content.exits[number];
export function timetable(district:string){
  return content.exits.filter(e=>e.district===district).sort((a,b)=>a.start-b.start);
}
export function currentFerry(s:GameState){
  return content.exits.find(e=>e.district===s.currentDistrictId && s.elapsed>=e.start && s.elapsed<e.end);
}
export function atFareDesk(s:GameState,exit:Ferry|undefined){
  return !!exit?.fee && distance(s.player,exit)<=exit.radius+1.2;
}
// The winch can only pull straight. Sweep the player's full width and still
// use the ordinary character motor for every step of the actual crossing.
export function canGrabCable(s:GameState,exit:Ferry){
  const left=exit.end-s.elapsed;
  if(!s.active || s.player.hp<=0 || s.stance==='roll' || exit.district!==s.currentDistrictId ||
    s.elapsed<exit.start || left<=0 || left>Math.min(4,boardSeconds())+.00001)return false;
  const span=distance(s.player,exit),gap=span-exit.radius;
  if(gap<=.00001 || gap>3.00001 || (exit.fee && (s.authorizedExitId!==exit.id || missingFare(s,exit))))return false;
  return wallDistance(s.player,angleTo(s.player,exit),span,content.salvager.radius)>=span-.0001;
}
export function cableSpeed(s:GameState){
  const load=Math.max(0,Math.min(1,s.carriedGrams/Math.max(1,s.fieldGear.capacity)));
  return 8.4-3.8*load;
}
export function boardingCue(s:GameState,live:Ferry|undefined,targetId?:string){
  if(!live || live.id!==s.rallyExitId || live.id!==targetId)return;
  if(live.fee && s.authorizedExitId!==live.id && atFareDesk(s,live))return 'fareAuthorize';
  if(canGrabCable(s,live))return s.cableExitId===live.id?'hauling':'grabCable';
  return distance(live,s.player)<=live.radius?'ringHold':'ringApproach';
}
export function fareItem(s:GameState,exit:Ferry){
  const candidates=s.bag.filter(it=>it.kind===exit.fee);
  return candidates.length>=(exit.quantity??1)?candidates[0]:undefined;
}
export function missingFare(s:GameState,exit:Ferry){
  if(!exit.fee)return 0;
  let missing=exit.quantity??1;
  for(const item of s.bag)if(item.kind===exit.fee && --missing===0)return 0;
  return Math.max(0,missing);
}
export function validateFare(s:GameState){
  if(!s.authorizedExitId)return;
  const exit=currentFerry(s);
  if(!exit || exit.id!==s.authorizedExitId || missingFare(s,exit)){
    s.authorizedExitId='';
    return exit;
  }
}
export function authorize(s:GameState,exit:Ferry){
  if(s.authorizedExitId===exit.id){s.authorizedExitId='';return true;}
  if(!atFareDesk(s,exit)||!fareItem(s,exit))return false;
  s.authorizedExitId=exit.id;
  return true;
}
/** 最后一道校验与实物取件在同一交割调用内完成，保险袋不参与船资。 */
export function payFare(s:GameState,exit:Ferry,paid?:Item[]){
  if(!exit.fee)return true;
  const item=fareItem(s,exit);
  if(s.authorizedExitId!==exit.id || !item)return false;
  const payment=s.bag.filter(it=>it.kind===exit.fee).slice(0,exit.quantity??1);
  paid?.push(...payment.map(it=>({...it})));
  s.bag=s.bag.filter(it=>!payment.includes(it));
  s.carriedGrams-=payment.reduce((total,it)=>total+it.grams,0);
  return true;
}

export function boardSeconds(){return feel('boardSeconds');}
export function bellSeconds(){return feel('bellSeconds');}
export function boardingStart(exit:Ferry){return exit.end-boardSeconds();}
/** 以步行速度沿实际通道到圈边，计入起步和收费口确认的时间。 */
export function reachableFerry(s:GameState,schedule=timetable(s.currentDistrictId)){
  const {walk,accel}=content.salvager;
  return schedule.find(exit=>{
    if(exit.end<=s.elapsed || (exit.fee && !fareItem(s,exit)))return false;
    const gap=distance(s.player,exit)-exit.radius;
    // Don't redirect to the next sailing just as the winch becomes the only way in.
    if(canGrabCable(s,exit)){
      // tick() advances the clock before moving. A tick at closing belongs to the next shift.
      const steps=Math.ceil((exit.end-s.elapsed)/FIXED_STEP-1e-7)-1;
      if(gap<=steps*FIXED_STEP*cableSpeed(s)+1e-8)return true;
    }
    if(gap >= (exit.end-s.elapsed)*walk)return false;
    const meters=Math.max(0,walkingDistance(s.player,exit)-exit.radius);
    const accelerationDistance=walk*walk/(2*accel);
    const travel=meters<=accelerationDistance?Math.sqrt(2*meters/accel):walk/accel+(meters-accelerationDistance)/walk;
    const authorize=exit.fee && s.authorizedExitId!==exit.id;
    const ready=Math.max(s.elapsed+travel,exit.start)+(authorize ? .25 : 0);
    return Math.max(boardingStart(exit),ready)<exit.end;
  });
}
export function northSalvage(s:GameState){
  if(s.currentDistrictId!=='quay'||s.tutorialStep<3||s.installedUpgradeIds.includes('bench1')||s.rallyExitId)return;
  const plan=content.upgrades.find(p=>p.id==='bench1')!;
  const carried=[...s.bag,...(s.insured?[s.insured]:[])];
  const missing=Object.entries(plan.cost).some(([kind,n])=>(s.warehouse[kind]??0)+carried.filter(it=>it.kind===kind).length<n);
  if(missing)return s.crates.find(c=>c.id==='north-drawer'&&(!c.opened||c.items.some(it=>it.kind in plan.cost)));
}
export function guideLocation(player:Spot,target:Spot){
  const dx=target.x-player.x,dz=target.z-player.z;
  const dirs=['north','ne','east','se','south','sw','west','nw'];
  return {dir:dirs[(Math.round(Math.atan2(dx,-dz)/(Math.PI/4))+8)%8],meters:Math.round(Math.hypot(dx,dz))};
}
export function drawerNameKey(id:string,crate?:Pick<Crate,'kind'|'items'>){
  if(crate && (crate.kind==='fallen'||crate.kind==='groundBundle') && !crate.items.some(it=>it.kind==='heart'))
    return crate.kind;
  if(id.startsWith('clasp-'))return 'cradleGoal';
  if(id.startsWith('husk-'))return 'wardenRemains';
  if(id.startsWith('bundle-'))return 'looseWeight';
  return id==='north-drawer'?'northGoal':'drawerObjective';
}
export function introDrawer(s:GameState){
  if(s.currentDistrictId==='foundry' && (!s.guidedExitId || s.trackWeight) && !s.heartInstalled && !s.warehouse.heart && !s.bag.some(it=>it.kind==='heart'))
    return weightSource(s);
  if(s.trackSalvage && !s.rallyExitId)return northSalvage(s);
  if(s.firstPickupComplete || s.tutorialStep>=3 || s.guidedExitId)return;
  return s.crates.find(c=>c.id==='scale-drawer');
}

export function markNorthSalvage(s:GameState){
  if(!northSalvage(s))return false;
  s.trackSalvage=true;
  return true;
}
export function guideTarget(s:GameState){
  const schedule=timetable(s.currentDistrictId);
  const drawer=introDrawer(s);
  const selected=schedule.find(e=>e.id===s.guidedExitId);
  if(drawer && (s.trackWeight || s.trackSalvage))return {drawer,ferry:undefined,expired:selected && s.elapsed>=selected.end?selected:undefined};
  if(selected && s.elapsed<selected.end){
    const unreachable=!reachableFerry(s,[selected]);
    return {drawer:undefined,ferry:selected,expired:undefined,unreachable};
  }
  const recommended=reachableFerry(s,schedule);
  if(drawer && recommended?.id!==s.rallyExitId)return {drawer,ferry:undefined,expired:selected};
  return {drawer:undefined,ferry:recommended,expired:selected};
}

export function packSailing(s:GameState){
  const schedule=timetable(s.currentDistrictId);
  const tracked=schedule.find(e=>e.id===s.guidedExitId && s.elapsed<e.end)??reachableFerry(s,schedule);
  const bell=schedule.find(e=>e.id===s.rallyExitId && e.end>s.elapsed);
  return {tracked,bell};
}

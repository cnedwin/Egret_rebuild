import {newFeatures, type FeatureState} from './course-features.ts';
import {buildCourse, sampleCourse, clamp} from './course.ts';
import type { ItemRaceState } from './items.ts';
import {type RaceData, type Stats, type DifficultyRow, type TrackRow} from './defaults.ts';

export interface Loadout {driverId:string; vehicleId:string; partId:string; difficultyId:string}
function row<T extends {id:string}>(rows:T[], id:string|undefined) {
  return rows.find(r=>r.id===id) ?? rows[0];
}
export function resolveLoadout(data:RaceData, input:Partial<Loadout> = {}):Loadout {
  return {
    driverId:row(data.drivers,input.driverId).id, vehicleId:row(data.vehicles,input.vehicleId).id,
    partId:row(data.parts,input.partId).id, difficultyId:row(data.difficulties,input.difficultyId??data.raceRules[0].defaultDifficulty).id
  };
}
export function getStats(data:RaceData, loadout:Loadout):Stats {
  const d=row(data.drivers,loadout.driverId), v=row(data.vehicles,loadout.vehicleId), p=row(data.parts,loadout.partId);
  return {top:d.top+v.top+p.top,accel:d.accel+v.accel+p.accel,turn:d.turn+v.turn+p.turn,mass:d.mass+v.mass+p.mass};
}

export interface WheelContact { compression: number; grounded: boolean }
/** Wheel and heave integrator history. Present when the four-wheel physics adapter is active. */
export interface SuspensionCheckpoint {
  x:number; y:number; z:number; verticalMps:number; lengths:number[]; spins:number[];
}
export interface CarState {
  feature:FeatureState;
  vehicleId:string; partId:string; driveFactor:number;
  recoveryGate?:number; recoveryAttempts?:number;
  suspension?:SuspensionCheckpoint;
  driverId: string; grid: number; rivalIndex: number; top: number; accel: number; turn: number; mass: number;
  x: number; y: number; z: number; yaw: number; speedMps: number; steer: number;
  stationM: number; offsetM: number; legalDistanceM: number; completedLaps: number; nextGate: number;
  gatesPassed: number; finishMs: number | null; position: number; wheels: WheelContact[];
  offRoadS: number; blockedS: number; protectionS: number; wallSide: number; sideSpeed: number;
  wallHits: number; bodyHits: number; rescues: number; aimStationM: number; pace: number; laneBias: number;
}
export interface RaceState {
  brokenObstacles:string[];
  routeLayout:{gates:number[];branchBarriers:[number,number][]};
  items?:ItemRaceState;
  lakeReachM:number;
  rampRaisedAtS?:number;
  trackId: string; difficultyId: string; difficulty:DifficultyRow; seed: number; randomState: number;
  elapsedS: number; countdownS: number; phase: 'countdown'|'racing'|'finished'; outcome: 'playing'|'won'|'lost';
  cars: CarState[]; pairContacts: string[]; savedRaceDistanceM: number; lapGoal: number; limitS: number;
}
export function randomValue(seed: number) {
  let v=seed|0; v=Math.imul(v^(v>>>16),0x21f0aaad); v=Math.imul(v^(v>>>15),0x735a2d97);
  return ((v^(v>>>15))>>>0)/0x100000000;
}

/** 棚内候场和正式发车用同一张名单，选中的匠人空出的席位由其余七人补齐。 */
export function gridLoadouts(data:RaceData,loadout:Loadout):Loadout[]{
  const player=row(data.drivers,loadout.driverId);
  const ordered=[player,...data.drivers.filter(d=>d.id!==player.id)].slice(0,data.raceRules[0].fieldSize);
  return ordered.map((driver,i)=>i===0?{...loadout}:{...loadout,driverId:driver.id,
    vehicleId:data.vehicles[(i-1)%data.vehicles.length].id,partId:data.parts[(i-1)%data.parts.length].id});
}

export function createRace(data: RaceData,seed=1,selection:Partial<Loadout>|string={},trackId?:string,previousOrder:readonly string[]=[]): RaceState {
  const track=row(data.tracks,trackId), course=buildCourse(track), rules=data.raceRules[0];
  const loadout=resolveLoadout(data,typeof selection==='string'?{driverId:selection}:selection);
  const rotation=Math.floor(randomValue(seed)*rules.fieldSize);
  const cars: CarState[]=gridLoadouts(data,loadout).map((kit,i)=>{
    const last=previousOrder.indexOf(kit.driverId);
    const grid=last>=0 && previousOrder.length===rules.fieldSize?rules.fieldSize-last:(rotation+i)%rules.fieldSize+1, stationM=-1-(Math.floor((grid-1)/2))*rules.gridPitchM;
    const offsetM=(grid%2 ? -1:1)*rules.gridLaneM, p=sampleCourse(course,stationM,offsetM);
    return {feature:newFeatures(),driverId:kit.driverId,vehicleId:kit.vehicleId,partId:kit.partId,driveFactor:1,grid,rivalIndex:i-1,...getStats(data,kit),
      x:p.x,y:p.y,z:p.z,yaw:p.yaw,speedMps:0,steer:0,stationM,offsetM,legalDistanceM:stationM,
      completedLaps:0,nextGate:0,gatesPassed:0,finishMs:null,position:grid,
      wheels:Array.from({length:4},()=>({compression:rules.springTravel/3,grounded:true})),
      offRoadS:0,blockedS:0,protectionS:0,wallSide:0,sideSpeed:0,wallHits:0,bodyHits:0,rescues:0,aimStationM:stationM,
      pace:rules.paceBase+randomValue(seed*541+i*1559+3)*rules.paceRange,laneBias:(randomValue(seed+i*761+20)-0.5)*rules.laneJitterM};
  });
  const routeLayout={gates:[...track.gates],branchBarriers:(track.branchBarriers).map(([s,d]):[number,number]=>[s,d])};
  return {brokenObstacles:[],routeLayout,lakeReachM:track.lakeReachM,seed,randomState:seed>>>0,trackId:track.id,difficultyId:loadout.difficultyId,
    difficulty:{...row(data.difficulties,loadout.difficultyId)},elapsedS:0,countdownS:rules.countdownS,
    phase:'countdown',outcome:'playing',cars,pairContacts:[],savedRaceDistanceM:0,lapGoal:track.laps,limitS:track.timeLimitS};
}

export function serializeRace(race: RaceState): RaceState {
  const copy=JSON.parse(JSON.stringify(race)) as RaceState;
  copy.savedRaceDistanceM=Math.max(0,copy.cars[0].legalDistanceM);
  return copy;
}
/** Keep the gate already credited and the next gate on the same map for every car. */
export function resumeCourse(track:TrackRow,race:RaceState){
  return buildCourse({...track,...race.routeLayout,lakeReachM:race.lakeReachM});
}
export function restoreRace(snapshot: unknown,data:RaceData): RaceState|null {
  if (!snapshot || typeof snapshot!=='object') return null;
  const s=snapshot as RaceState;
  if(!['countdown','racing','finished'].includes(s.phase) || !['playing','won','lost'].includes(s.outcome)
    || !Array.isArray(s.cars) || s.cars.length!==data.raceRules[0].fieldSize || new Set(s.cars.map(c=>c?.driverId)).size!==s.cars.length
    || !Array.isArray(s.pairContacts) || !Number.isFinite(s.elapsedS) || !Number.isFinite(s.countdownS)
    || !s.cars.every(c=>c&&typeof c.driverId==='string'&&Array.isArray(c.wheels)&&c.wheels.length===4
      &&[c.x,c.y,c.z,c.yaw,c.stationM,c.offsetM,c.speedMps,c.gatesPassed,c.nextGate,c.completedLaps,c.mass,c.top,c.pace,c.sideSpeed,c.legalDistanceM].every(Number.isFinite)
      && c.nextGate>=0 && c.nextGate<(s.routeLayout?.gates?.length??0) && c.completedLaps>=0 && c.completedLaps<=s.lapGoal)) return null;
  const restored:RaceState=JSON.parse(JSON.stringify(s));
  if(!data.tracks.some(t=>t.id===restored.trackId) || !restored.routeLayout ||
    !Number.isFinite(restored.lakeReachM) || !Array.isArray(restored.brokenObstacles))return null;
  const {gates,branchBarriers}=restored.routeLayout;
  if(!Array.isArray(gates)||!gates.length||gates.at(-1)!==1||
    !gates.every((v,i)=>Number.isFinite(v)&&v>(gates[i-1]??0))||
    !Array.isArray(branchBarriers)||branchBarriers.length!==2||
    !branchBarriers.every(b=>Array.isArray(b)&&b.length===2&&b.every(Number.isFinite)&&b[0]>0&&b[0]<1))return null;
  if(restored.cars.some(c=>!c.feature || !Number.isFinite(c.feature.wingOpen) ||
    !Number.isFinite(c.feature.chargeS) || (c.finishMs!==null && !(Number.isSafeInteger(c.finishMs)&&c.finishMs>0))))return null;
  if(!restored.difficulty || restored.difficulty.id!==restored.difficultyId
    || ![restored.difficulty.aim,restored.difficulty.cornerPace,restored.difficulty.catchupMax,
         restored.difficulty.itemIntervalS,restored.difficulty.aimErrorM].every(Number.isFinite)
    || restored.cars.some(c=>typeof c.vehicleId!=='string' || typeof c.partId!=='string' || !Number.isFinite(c.driveFactor))) return null;
  return restored;
}
export function lastPlayerGate(race:RaceState){
  const passed=race.cars[0].gatesPassed,gates=race.routeLayout.gates.length;
  return passed>0?{lap:Math.ceil(passed/gates),gate:(passed-1)%gates+1}:null;
}
export function cutoffWarning(race:RaceState,warningS:number){
  const seconds=Math.max(0,Math.ceil(race.limitS-race.elapsedS));
  return race.cars[0].finishMs===null&&race.phase==='racing'&&seconds<=warningS?seconds:null;
}
export function reportRace(race: RaceState): Record<string,unknown> {
  const car=race.cars[0];
  return {lakeGlide:car.feature.gliding&&car.feature.lake,lakeAirS:car.feature.lake?car.feature.airS:0,openKites:race.cars.filter(c=>c.feature.wingOpen>.5).length,heldItemId:race.items?.seats[0]?.heldItemId??'',driftTier:car.feature.driftTier,lastReleasedTier:car.feature.lastTier,glideDistanceM:car.feature.glideDistanceM,gliding:car.feature.gliding,intactObstacles:3-race.brokenObstacles.length,gridMassKg:car.mass,rivalDriveFactor:race.cars[1].driveFactor,
    lakeRampRaised:race.rampRaisedAtS!==undefined,landings:car.feature.landingCount,
    glidePhase:car.feature.gliding?(car.feature.wingOpen<1?'unfolding':'gliding'):car.feature.wingOpen>0?'folding':'grounded',
    driftChargeS:car.feature.chargeS,driftBoostS:car.feature.driftBoostS,stripBoostS:car.feature.stripBoostS,
    onReedRoute:car.feature.branch,lastBranchLap:car.feature.lastBranchLap,
    speedMps:car.speedMps,completedLaps:car.completedLaps,rivalAimStationM:race.cars[1].aimStationM,
    savedRaceDistanceM:race.savedRaceDistanceM,position:car.position,finishMs:car.finishMs,
    lap:clamp(car.completedLaps+1,1,race.lapGoal),nextGate:car.nextGate,trackId:race.trackId,
    distance:car.legalDistanceM,lateralOffsetM:car.offsetM,lastItemUsed:race.items?.seats[0]?.lastUseId??'',time:race.elapsedS,hits:car.wallHits+car.bodyHits,groundedWheels:car.wheels.filter(w=>w.grounded).length,
    outcome:race.outcome};
}

import type { RaceData, CupRow } from './defaults.ts';
import type { RaceState } from './state.ts';

export type EventChoice={mode:'cup'|'single';id:string};
export interface Classification {driverId:string; rank:number; finishMs:number|null; grid:number; points:number}
export interface RoundReceipt {trackId:string; results:Classification[]; penaltyMs:number; key?:string; seed?:number}
export interface CupRun {cupId:string; driverId:string; rounds:RoundReceipt[]; attemptId?:string; receipt?:CupReceipt}
export interface Totals {driverId:string; points:number; wins:number; finishes:number; totalMs:number; lastRank:number; grid:number}
export interface CupReceipt {rank:number; points:number; won:boolean; awards:string[]}
export interface Profile { records:Record<string,number>; ribbons:string[]; equippedRibbon:string; results:Record<string,CupReceipt>; claims?:Record<string,CupReceipt> }
export const emptyProfile=():Profile=>({records:{},ribbons:[],equippedRibbon:'',results:{}});
export const recordKey=(trackId:string,difficultyId:string)=>trackId+'/'+difficultyId;

export function ribbonNeighbour(owned:readonly {column:number;row:number}[],index:number,horizontal:number,vertical:number){
  const current=owned[index];
  if(!current)return index;
  if(horizontal){
    const column=owned.filter(item=>item.column===current.column+horizontal);
    column.sort((a,b)=>Math.abs(a.row-current.row)-Math.abs(b.row-current.row));
    return column.length?owned.indexOf(column[0]):index;
  }
  const column=owned.filter(item=>item.column===current.column);
  return owned.indexOf(column[(column.indexOf(current)+vertical+column.length)%column.length]);
}

export function recordRace(profile:Profile,race:RaceState):number {
  const key=recordKey(race.trackId,race.difficultyId), previous=profile.records[key]??0;
  const car=race.cars[0];
  if(race.phase==='finished' && Number.isSafeInteger(car.finishMs) && car.finishMs>0 &&
    car.completedLaps===race.lapGoal && (!previous || car.finishMs<previous))
    profile.records[key]=car.finishMs;
  return previous;
}
export function settleRound(run:CupRun,cup:CupRow,race:RaceState,data:RaceData) {
  const i=run.rounds.length;
  if(race.phase!=='finished' || cup.tracks[i]!==race.trackId || run.cupId!==cup.id) return false;
  if(run.rounds.some(r=>r.seed===race.seed && r.trackId===race.trackId))return false;
  if(race.cars[0]?.driverId!==run.driverId || race.cars.length!==data.raceRules[0].fieldSize ||
    new Set(race.cars.map(c=>c.driverId)).size!==race.cars.length || new Set(race.cars.map(c=>c.position)).size!==race.cars.length ||
    race.cars.some(c=>!Number.isInteger(c.position)||c.position<1||c.position>race.cars.length))return false;
  const first=run.rounds[0];
  if(first && race.cars.some(c=>!first.results.some(r=>r.driverId===c.driverId)))return false;
  const results=race.cars.map(car=>({
    driverId:car.driverId, rank:car.position, finishMs:car.finishMs, grid:car.grid,
    points:car.finishMs===null?0:(data.placingPoints.find(p=>p.rank===car.position)?.points??0)
  }));
  const key=(run.attemptId??cup.id)+'/'+(i+1);
  run.rounds.push({key,seed:race.seed,trackId:race.trackId,results,penaltyMs:(race.limitS+1)*1000});
  return true;
}
export function standings(run:CupRun):Totals[]{
  const totals=new Map<string,Totals>();
  for(const round of run.rounds){
    for(const row of round.results){
      const s=totals.get(row.driverId)??{driverId:row.driverId,points:0,wins:0,finishes:0,totalMs:0,lastRank:row.rank,grid:row.grid};
      s.points+=row.points;s.wins+=Number(row.rank===1&&row.finishMs!==null);s.finishes+=Number(row.finishMs!==null);
      s.totalMs+=row.finishMs??round.penaltyMs;s.lastRank=row.rank;
      totals.set(row.driverId,s);
    }
  }
  return [...totals.values()].sort((a,b)=>{
    if(a.points!==b.points)return b.points-a.points;
    const tie=compareTie(a,b);
    return tie?(tie.first-tie.second)*tie.direction:0;
  });
}
const tieRules=[
  {field:'wins',label:'cup.tieWins',direction:-1},
  {field:'totalMs',label:'cup.tieTime',direction:1},
  {field:'lastRank',label:'cup.tieLast',direction:1},
  {field:'grid',label:'cup.tieGrid',direction:1}
] as const;

/** The same first differing value orders the ledger and annotates the podium. */
export function compareTie(a:Totals,b:Totals) {
  if(a.points!==b.points)return;
  for(const rule of tieRules){
    if(a[rule.field]!==b[rule.field])
      return {...rule,first:a[rule.field],second:b[rule.field]};
  }
}
export function grantCup(profile:Profile,run:CupRun,data:RaceData):CupReceipt|null {
  const cup=data.cups.find(c=>c.id===run.cupId);
  if(!cup || run.rounds.length!==cup.tracks.length || run.rounds.some((r,i)=>r.trackId!==cup.tracks[i]))return null;
  const claimed=run.attemptId && profile.claims?.[run.attemptId];
  if(claimed){run.receipt=claimed;return claimed;}
  const rows=standings(run), index=rows.findIndex(p=>p.driverId===run.driverId);
  if(index<0)return null;
  const player=rows[index],rank=index+1;
  const awards=data.cupRewards.filter(r=>r.cupId===cup.id && !profile.ribbons.includes(r.id) && rank<=r.maxRank && run.rounds.length>=r.rounds && player.finishes>=r.minFinishes).map(r=>r.id);
  const receipt=run.receipt??{rank,points:player.points,won:rank<=data.raceRules[0].podiumRank&&player.finishes>0,awards};
  profile.ribbons=[...new Set([...profile.ribbons,...receipt.awards])];
  run.receipt=receipt;
  if(run.attemptId)(profile.claims??={})[run.attemptId]=receipt;
  profile.results[cup.id]=receipt;
  return receipt;
}

export function raceClock(ms: number) {
  const t = Math.max(0, Math.floor(ms));
  return Math.floor(t / 60000) + '′' + String(Math.floor(t / 1000) % 60).padStart(2, '0')
    + '″' + String(t % 1000).padStart(3, '0');
}

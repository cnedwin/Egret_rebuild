import {finishedLessons,type DrivingLessons} from './lessons.ts';
import type { Play3DGame } from '@egret/3d';
import type { WingContext } from '@egret/wing/runtime';
import type { RaceData } from './defaults.ts';
import { buildCourse } from './course.ts';
import { createRace, restoreRace, resumeCourse, serializeRace, resolveLoadout, type Loadout, type RaceState } from './state.ts';
import { loadData, type RacePackage } from './data.ts';
import { recordRace, recordKey, emptyProfile, grantCup, settleRound, standings, type EventChoice, type CupRun, type Profile } from './championship.ts';

type Wing = WingContext<Play3DGame>;
type Stage='road'|'end'|'podium';
interface RaceSave {stage:Stage; race:RaceState; run:CupRun|null; choice:EventChoice; previousBestMs:number}
// Detached from the live race and ledger so every retry writes the same eight classifications.
let pendingFinish:RaceSave|null=null;
export let session: {
  loadout:Loadout; data:RaceData; tuning:Record<string,number>; course:ReturnType<typeof buildCourse>;
  race:RaceState; previousBestMs:number; choice:EventChoice; run:CupRun|null; stage:Stage; profile:Profile;
};
export { getStats } from './state.ts';

function raceMetrics(race=session.race){
  const player=race.cars[0];
  return {level:session.data.tracks.findIndex(track=>track.id===race.trackId)+1,
    seconds:player.finishMs===null?race.elapsedS:player.finishMs/1000,position:player.position,
    track:race.trackId,difficulty:race.difficultyId};
}

export function recordLessons(wing:Wing,learned:DrivingLessons){
  if(wing.save.get('tutorial-complete',false))return;
  const done=wing.save.get<Partial<DrivingLessons>>('driving-lessons',{});
  const newlyLearned=Object.keys(learned).filter(key=>learned[key]&&!done[key]);
  if(!newlyLearned.length)return;
  for(const key of newlyLearned)done[key]=true;
  wing.save.set('driving-lessons',done);
  if(finishedLessons(done)){
    wing.save.set('tutorial-complete',true);
    wing.commercial.track('tutorial_complete',{...raceMetrics(),steps:Object.keys(done).length});
  }
}

export function setLoadout(wing:Wing,update:Partial<Loadout>) {
  session.loadout=resolveLoadout(session.data,{...session.loadout,...update});
  wing.save.set('garage-loadout',session.loadout);
}
function validChoice(choice:EventChoice) {
  return choice?.mode==='cup'?session.data.cups.some(c=>c.id===choice.id&&c.tracks.length>0):
    choice?.mode==='single'&&session.data.tracks.some(t=>t.id===choice.id);
}
export function selectedTrack(choice=session.choice){
  const id=choice.mode==='cup'?session.data.cups.find(c=>c.id===choice.id)?.tracks[0]:choice.id;
  return session.data.tracks.find(t=>t.id===id)??session.data.tracks[0];
}
/** A direct visit to the result sheet must respect an already issued cup receipt. */
export function resultDestination():Stage {
  if(session.run?.receipt)return 'podium';
  return session.race.phase==='finished'?'end':'road';
}
function persistProfile(wing:Wing){wing.save.set('ferry-almanac',session.profile);}
export function equipRibbon(wing:Wing,id:string){
  if(id && !session.profile.ribbons.includes(id))return false;
  session.profile.equippedRibbon=id;persistProfile(wing);return true;
}
export function initialize(wing:Wing,pack:RacePackage={}) {
  pendingFinish=null;
  const data=loadData(wing,pack.tables);
  const loadout=resolveLoadout(data,wing.save.get<Partial<Loadout>>('garage-loadout',{}));
  const firstCup=data.cups.find(cup=>cup.tracks.length);
  const defaultChoice:EventChoice=firstCup?{mode:'cup',id:firstCup.id}:{mode:'single',id:data.tracks[0].id};
  const savedChoice=wing.save.get<EventChoice>('event-choice',defaultChoice);
  const choice=(savedChoice?.mode==='cup'?data.cups.some(c=>c.id===savedChoice.id&&c.tracks.length):
    savedChoice?.mode==='single'&&data.tracks.some(t=>t.id===savedChoice.id))?savedChoice:defaultChoice;
  const firstTrack=choice.mode==='cup'?data.cups.find(c=>c.id===choice.id)!.tracks[0]:choice.id;
  const course=buildCourse(data.tracks.find(t=>t.id===firstTrack)!);
  session={data,loadout,tuning:pack.tuning??{},choice,course,race:createRace(data,1,loadout,firstTrack),
    profile:wing.save.get<Profile>('ferry-almanac',emptyProfile()),run:null,stage:'road',previousBestMs:0};
  wing.progress.configure({version:1});
  // The front can describe the exact saved circuit before the player presses Continue.
  resumeSaved(wing);
}
function startRound(wing:Wing,id:string,choice:EventChoice,run:CupRun|null){
  if(pendingFinish)return false;
  const track=session.data.tracks.find(t=>t.id===id)!;
  const seed=wing.save.get<number>('race-attempt',0)+1;
  const ledger=run&&!run.attemptId?{...run,attemptId:run.cupId+'/'+seed}:run;
  const previous=ledger?.rounds.at(-1)?.results;
  const finishOrder=previous?.slice().sort((a,b)=>a.rank-b.rank).map(r=>r.driverId);
  const race=createRace(session.data,seed,session.loadout,id,finishOrder);
  const previousBestMs=session.profile.records[recordKey(id,race.difficultyId)]??0;
  const grid:RaceSave={stage:'road',race:serializeRace(race),
    run:ledger,choice:{...choice},previousBestMs};
  if(!writeRace(wing,grid))return false;
  Object.assign(session,{stage:grid.stage,race:grid.race,course:buildCourse(track),run:ledger,choice:grid.choice,previousBestMs});
  wing.save.set('race-attempt',seed);
  wing.commercial.track('level_start',{...raceMetrics(),score:0});
  return true;
}
export function startNew(wing:Wing,selection?:EventChoice):boolean {
  const choice=selection??session.choice;
  if(!validChoice(choice))return false;
  const run=choice.mode==='cup'?{cupId:choice.id,driverId:session.loadout.driverId,rounds:[]}:null;
  if(!startRound(wing,selectedTrack(choice).id,choice,run))return false;
  if(selection)wing.save.set('event-choice',choice);
  return true;
}
export function resumeSaved(wing:Wing):Stage|false {
  const bundle=wing.progress.load<RaceSave>('auto');
  if(!bundle || !validChoice(bundle.choice) || !['road','end','podium'].includes(bundle.stage))return false;
  const race=restoreRace(bundle.race,session.data);
  if(!race)return false;
  const track=session.data.tracks.find(t=>t.id===race.trackId);
  if(!track || !Number.isSafeInteger(bundle.previousBestMs) || bundle.previousBestMs<0)return false;
  const run=bundle.run;
  if(bundle.choice.mode==='cup' ? run?.cupId!==bundle.choice.id : run!==null || track.id!==bundle.choice.id)return false;
  if(bundle.stage!=='road' && race.phase!=='finished')return false;
  if(bundle.stage==='podium' && !run?.receipt)return false;
  if(run && (!session.data.cups.some(c=>c.id===run.cupId) || !Array.isArray(run.rounds) ||
    run.driverId!==race.cars[0].driverId || run.rounds.some(r=>!Array.isArray(r.results)||r.results.length!==race.cars.length)))return false;
  if(run){
    const cup=session.data.cups.find(c=>c.id===run.cupId)!;
    const activeIndex=bundle.stage==='road'?run.rounds.length:run.rounds.length-1;
    if(cup.tracks[activeIndex]!==race.trackId || run.rounds.some((r,i)=>r.trackId!==cup.tracks[i])
      || (bundle.stage==='podium' && run.rounds.length!==cup.tracks.length))return false;
    if(!run.attemptId || run.rounds.some((r,i)=>r.key!==run.attemptId+'/'+(i+1)))return false;
  }
  session.race=race;session.course=resumeCourse(track,race);session.run=run;
  session.choice=bundle.choice;
  const player=race.cars[0];
  session.loadout=resolveLoadout(session.data,{driverId:player.driverId,vehicleId:player.vehicleId,partId:player.partId,difficultyId:race.difficultyId});
  session.previousBestMs=bundle.previousBestMs;
  session.stage=bundle.stage;
  if(session.stage==='end' || session.stage==='podium'){
    recordRace(session.profile,race);
    if(session.stage==='podium'&&run)grantCup(session.profile,run,session.data);
    persistProfile(wing);
  }
  return session.stage;
}
export function saveRace(wing:Wing) {
  if(pendingFinish)return false;
  const snapshot=serializeRace(session.race);
  const bundle:RaceSave={stage:session.stage,race:snapshot,run:session.run,choice:session.choice,previousBestMs:session.previousBestMs};
  if(!writeRace(wing,bundle))return false;
  session.race.savedRaceDistanceM=snapshot.savedRaceDistanceM;
  return true;
}
function writeRace(wing:Wing,bundle:RaceSave){
  if(wing.progress.save('auto',bundle))return true;
  wing.ui.toast(wing.text('saveFailed'));
  return false;
}
export function settleRace(wing:Wing) {
  if(session.stage!=='road')return session.stage==='end';
  if(!pendingFinish){
    if(session.race.phase!=='finished')return false;
    const race=serializeRace(session.race);
    const run:CupRun|null=session.run?JSON.parse(JSON.stringify(session.run)):null;
    if(run){
      const cup=session.data.cups.find(c=>c.id===run.cupId);
      if(!cup||!settleRound(run,cup,race,session.data))return false;
    }
    pendingFinish={stage:'end',race,run,
      choice:{...session.choice},previousBestMs:session.previousBestMs};
  }
  if(!writeRace(wing,pendingFinish))return false;
  const {race,run}=pendingFinish,player=race.cars[0];
  session.run=run;session.race=race;session.stage='end';pendingFinish=null;
  recordRace(session.profile,race);
  persistProfile(wing);
  const points=run?.rounds.at(-1)?.results.find(r=>r.driverId===player.driverId)?.points??0;
  wing.commercial.track(race.outcome==='won'?'level_win':'level_lose',{
    ...raceMetrics(race),score:points
  });
  wing.emitEvent(run?'milestone':race.outcome==='won'?'win':'fail',race.trackId,{position:player.position});
  return true;
}
export function nextRound(wing:Wing):Stage|'title' {
  const run=session.run;
  if(pendingFinish)return 'end';
  if(session.stage!=='end')return session.stage;
  if(!run){wing.progress.erase('auto');return 'title';}
  const cup=session.data.cups.find(c=>c.id===run.cupId)!;
  const next=cup.tracks[run.rounds.length];
  if(next){
    return startRound(wing,next,session.choice,run)?'road':'end';
  }
  const profile:Profile={...session.profile,results:{...session.profile.results},claims:{...session.profile.claims}};
  const pending={...run};
  const receipt=grantCup(profile,pending,session.data);
  if(!receipt)return 'end';
  session.run=pending;session.stage='podium';
  if(!saveRace(wing)){session.run=run;session.stage='end';return 'end';}
  const firstCup=!session.profile.results[cup.id];
  session.profile=profile;persistProfile(wing);
  for(const ribbon of receipt.awards){
    wing.commercial.track('upgrade',{...raceMetrics(),cup:cup.id,ribbon,score:receipt.points,rounds:run.rounds.length});
  }
  wing.commercial.track('cup_finish',{cup:cup.id,position:receipt.rank,points:receipt.points,first:firstCup});
  wing.emitEvent(receipt.won?'win':'fail',cup.id,{position:receipt.rank,points:receipt.points});
  return 'podium';
}
export function reportChampionship(scene:string) {
  const run=session.run, player=run&&standings(run).find(p=>p.driverId===run.driverId);
  const receipt=run?.receipt;
  return {cupPoints:player?.points??0,ownedRibbonCount:session.profile.ribbons.length,
    bestTrackMs:session.profile.records[recordKey(session.race.trackId,session.race.difficultyId)]??0,
    cupId:run?.cupId??'',roundsSettled:run?.rounds.length??0,
    roundOutcome:session.race.outcome,
    phase:scene==='end'&&session.stage==='road'?'saving':scene==='end'&&run?'standings':scene==='podium'||scene==='end'?'results':scene,
      ...(scene==='podium'&&receipt?{outcome:receipt.won?'won':'lost'}:
        run||pendingFinish?{outcome:'playing'}:scene==='end'?{outcome:session.race.outcome}:{})};
}

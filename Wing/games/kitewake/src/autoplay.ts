import type { Play3DGame } from '@egret/3d';
import type { WingContext } from '@egret/wing/runtime';
import { driveAI } from './ai.ts';
import {featuresFor} from './course-features.ts';
import { session } from './session.ts';
import { continueResult, startFromGrid, openGarage, garageStep, startFromGarage } from './scenes/screens.ts';
import { garageSteer } from './scenes/garage.ts';

export function selfDrive() {
  const car=session.race.cars[0],data=session.data;
  const input=driveAI(session.race,car,session.course,data);
  const seat=session.race.items?.seats[0];
  if(seat?.heldItemId&&!seat.warningId&&seat.pickups===1&&session.race.elapsedS-seat.pickedAtS<.5)input.item=false;
  // Carry the first full charge through the last fraction of the bend using ordinary held input.
  if(showingFirstCharge() && car.feature.driftTier===3 && car.feature.driftGraceS===0 &&
    Math.abs(input.steer)>=data.raceRules[0].driftSteer){
    const top=data.driftTiers.find(t=>t.tier===3);
    if(top && car.feature.chargeS<top.thresholdS+.28)input.drift=true;
  }
  return input;
}

const autoplayFields = ['driverId', 'driverId', 'driverId', 'vehicleId', 'partId', 'difficultyId'];
let lastScene = '', elapsed = 0, garageIndex = 0, toured = false;
let showcaseRelease=0,finishRealS=0,wasLakeAir=false,landedAt=-Infinity;
let showedFork=false,forkUntil=-Infinity;
export function showingWindBox(){
  const race=session.race,seat=race.items?.seats[0];
  if(session.run?.rounds.length || !seat || race.cars[0].finishMs!==null)return false;
  return seat.pickups===1 && (race.elapsedS-seat.pickedAtS<.8 || race.elapsedS-seat.lastUseAtS<.65)
    || !!seat.warningId && seat.warningSerial===1;
}
export function enteringFirstFork(){
  return !showedFork && !session.run?.rounds.length && session.race.cars[0].feature.branch;
}
// Hold normal driving speed across the lap line, including the approach to the next bend.
export function finalLapApproach(){
  const r=session.race,c=r.cars[0],distance=c.stationM-(r.lapGoal-1)*session.course.lengthM;
  return c.finishMs===null && distance>=-14 && distance<=Math.max(40,c.speedMps*1.25);
}
export function approachingLakeLip(){
  const race=session.race,car=race.cars[0];
  const remaining=(race.lapGoal-1)*session.course.lengthM+featuresFor(session.course).ramp-car.stationM;
  return car.completedLaps===race.lapGoal-1&&remaining>=0&&remaining<=5;
}
export function automaticFinishDelay() {
  return session.run?.rounds.length ? .20 : session.data.raceRules[0].finishShotS;
}
export function showingFirstCharge(){
  return !showcaseRelease && !session.run?.rounds.length && session.race.cars[0].feature.driftTier>=2;
}
// 后两站快进的仍是相同的固定物理步；首站滑翔和冲线镜头保留正常展示时间。
export function selfPlayStepTime(dt:number,scale:number){
  if(scale<8)return Math.min(dt,1);
  return Math.min(dt*(session.run?.rounds.length?48:24),session.run?.rounds.length?8:3);
}
export function autoplay(dt:number, game:Play3DGame, wing:WingContext<Play3DGame>) {
  if (!wing.autoplay || wing.pause.paused) return;
  const scene = wing.scenes.current;
  if (scene !== lastScene) { elapsed = 0; lastScene = scene; if(scene==='garage')garageIndex=0; if(scene==='road'){showcaseRelease=0;finishRealS=0;wasLakeAir=false;landedAt=-Infinity;showedFork=false;forkUntil=-Infinity;} }
  if (scene === 'road') {
    if(session.run?.rounds.length){game.timeScale=8;return;}
    const car=session.race.cars[0],f=car.feature;
    if(enteringFirstFork()){showedFork=true;forkUntil=session.race.elapsedS+.65;}
    if (!showcaseRelease && f.lastTier===3 && f.driftBoostS>0) showcaseRelease=f.driftReleased;
    if(car.finishMs!==null) finishRealS+=dt/Math.max(.1,game.timeScale);
    const lakeAir=f.gliding && f.lake;
    const top=session.data.driftTiers.find(t=>t.tier===3);
    const strongExit=f.lastTier===3 && f.driftBoostS>0 && f.driftReleased===showcaseRelease &&
      top && top.durationS-f.driftBoostS<.52;
    const openingRound=!session.run?.rounds.length;
    if(wasLakeAir && !lakeAir)landedAt=session.race.elapsedS;
    wasLakeAir=lakeAir;
    const landing=session.race.elapsedS-landedAt<1.15;
    // Preserve several real frames around the first earned full release, including at a low frame rate.
    if(car.finishMs!==null)game.timeScale=finishRealS<session.data.raceRules[0].finishShotS?.9:8;
    else if(strongExit && openingRound)game.timeScale=.48;
    else if(lakeAir)game.timeScale=.38;
    else if(finalLapApproach() || approachingLakeLip() || landing || showingWindBox())game.timeScale=1;

    else game.timeScale=showingFirstCharge() || session.race.elapsedS<forkUntil?2.8:8;
    return;
  }
  game.timeScale = 1;
  elapsed += dt;
  if (elapsed < (scene==='end'?1.35:scene==='garage'?.13:.18)) return;
  elapsed = 0;
  if (scene === 'end') { continueResult(wing); return; }
  if (scene === 'title') {
    if (wing.progress.has('auto')) { startFromGrid(wing); return; }
    // A returning driver may have last selected a single race. Once that save is
    // finished, show a whole cup without overwriting the driver's manual preference.
    const cup=session.data.cups.find(c=>c.tracks.length);
    if(cup && session.choice.mode==='single')session.choice={mode:'cup',id:cup.id};
    if (toured) openGarage(wing);
    else void wing.scenes.goto('courses');
  } else if (scene === 'courses') void wing.scenes.goto('awards');
  else if (scene === 'awards') { toured = true; openGarage(wing); }
  else if (scene === 'garage') {
    if (garageIndex < autoplayFields.length) {
      if (garageStep(autoplayFields[garageIndex]!, 1)) garageIndex++;
    } else if (garageIndex < autoplayFields.length+2) {
      if (garageSteer(garageIndex===autoplayFields.length?-1:1)) garageIndex++;
    } else startFromGarage();
  }
}

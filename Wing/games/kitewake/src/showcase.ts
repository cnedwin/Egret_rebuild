import type {RaceState} from './state.ts';

/** Presentation follows the same credited lap, boost timer and finish time as scoring. */
export function raceShowcase(race:RaceState,reduced:boolean) {
  const car=race.cars[0],f=car.feature;
  const finished=car.finishMs!==null;
  const surge=!finished && f.lastTier===3 && f.driftBoostS>0;
  const finalLake=!finished && car.completedLaps===race.lapGoal-1 && f.lake;
  return {surge,finalLake,flight:finalLake && f.gliding,festival:finished,
    speedLines:surge && !reduced, lakeCamera:!reduced && !finished && car.completedLaps===race.lapGoal-1,
    movingKites:finished && !reduced};
}

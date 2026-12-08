import test from 'node:test';
import assert from 'node:assert/strict';
import {data} from './content.ts';
import {createRace} from '../src/state.ts';
import {buildCourse} from '../src/course.ts';
import {stepRace} from '../src/rules.ts';
import {driveAI} from '../src/ai.ts';
import {settleRound, grantCup, emptyProfile, type CupRun} from '../src/championship.ts';
import type {CupRow} from '../src/defaults.ts';

const courses = new Map(data.tracks.map(track => [track.id, buildCourse(track)]));
type Policy = 'strong' | 'casual';

function median(values: number[]) {
  const sorted = [...values].sort((a,b) => a-b);
  return (sorted[Math.floor((sorted.length-1)/2)] + sorted[Math.floor(sorted.length/2)]) / 2;
}

function raceCup(cup: CupRow, seed: number, difficultyId: string, policy: Policy) {
  const loadout = {
    driverId: data.drivers[(seed-1) % data.drivers.length].id,
    vehicleId: data.vehicles[(seed-1) % data.vehicles.length].id,
    partId: data.parts[(seed-1) % data.parts.length].id,
    difficultyId
  };
  const run: CupRun = {cupId: cup.id, driverId: loadout.driverId, rounds: []};
  const stageSeconds: number[] = [];
  let previous: string[] = [];
  for (const [i, trackId] of cup.tracks.entries()) {
    const course = courses.get(trackId)!;
    const race = createRace(data, (seed-1)*3+i+1, loadout, trackId, previous);
    if (previous.length) {
      for (const car of race.cars) assert.equal(car.grid, 8-previous.indexOf(car.driverId));
    }
    while (race.phase !== 'finished') {
      const input = driveAI(race, race.cars[0], course, data);
      if (policy === 'casual') {
        input.drift = false;
        if (Math.abs(input.steer) > .55) input.throttle *= .65;
      }
      stepRace(race, course, data, input, data.raceRules[0].fixedStepS);
    }
    const label = [policy, difficultyId, trackId, seed].join('/');
    assert.ok(race.cars.every(c => c.finishMs !== null && c.gatesPassed === course.track.laps*course.track.gates.length), label);
    assert.ok(settleRound(run, cup, race, data), label);
    const rows = run.rounds[i].results;
    previous = [...rows].sort((a,b) => a.rank-b.rank).map(r => r.driverId);
    assert.equal(rows.reduce((sum,r) => sum+r.points, 0), data.placingPoints.reduce((sum,row)=>sum+row.points,0), label);
    assert.ok(rows.every(r => r.points >= 0 && r.points <= Math.max(...data.placingPoints.map(row=>row.points))), label);
    stageSeconds.push(race.cars[0].finishMs! / 1000);
  }
  const profile = emptyProfile();
  const award = grantCup(profile, run, data)!;
  assert.ok(award.points >= 0 && award.points <= cup.tracks.length*Math.max(...data.placingPoints.map(row=>row.points)));
  assert.equal(award.won, award.rank <= 3);
  const colors = award.rank === 1 ? 3 : award.won ? 2 : 1;
  assert.equal(profile.ribbons.length, colors);
  assert.deepEqual(grantCup(profile, run, data), award);
  assert.equal(profile.ribbons.length, colors);
  return {cup: cup.id, seed, rank: award.rank, points: award.points, colors, stageSeconds,
    seconds: stageSeconds.reduce((sum,s) => sum+s, 0)};
}

test('两杯各十二种发车与装配，三档难度下标准和新手策略同场比较，共 432 场三圈分站', t => {
  const standardPodiums: number[] = [];
  for (const difficulty of data.difficulties) {
    const podiums: number[] = [];
    for (const policy of ['strong','casual'] as const) {
      const runs = data.cups.flatMap(cup => Array.from({length:12}, (_,i) => raceCup(cup, i+1, difficulty.id, policy)));
      const podium = runs.filter(r => r.rank <= 3).length;
      const champions = runs.filter(r => r.rank === 1).length;
      const stage = median(runs.flatMap(r => r.stageSeconds));
      const cup = median(runs.map(r => r.seconds));
      const podiumByCup = data.cups.map(c => runs.filter(r => r.cup === c.id && r.rank <= 3).length);
      t.diagnostic('balance ' + JSON.stringify({policy, difficulty: difficulty.id, seeds:'1–12', runs:runs.length,
        wins:podium/runs.length, minutes:cup/60, podiumByCup, champions, computerFirst:runs.length-champions,
        medianStageS:stage, medianCupS:cup, finishersPerStage:8,
        points:runs.map(r => r.points), newRibbons:runs.map(r => r.colors)}));
      assert.ok(stage >= 52 && stage <= 90);
      assert.ok(cup >= 165 && cup <= 255);
      if (policy === 'strong') {
        assert.ok(podiumByCup.every(count => count > 0 && count < 12));
        if (difficulty.id === 'steady') {
          assert.ok(podium >= 8 && podium <= 16);
          assert.ok(champions >= 2 && champions <= 10);
        }
        standardPodiums.push(podium);
      } else if (difficulty.id === 'steady') {
        assert.ok(podium >= 1 && podium <= 6);
      }
      podiums.push(podium);
    }
    assert.ok(podiums[0] > podiums[1], difficulty.id);
  }
  assert.ok(standardPodiums[0] > standardPodiums[1] && standardPodiums[1] > standardPodiums[2]);
});

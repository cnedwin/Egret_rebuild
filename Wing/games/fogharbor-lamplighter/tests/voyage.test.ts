import test from 'node:test';
import assert from 'node:assert/strict';
import { step, chooseCard, declineRescue } from '../src/rules.ts';
import { state, restore, snapshot } from '../src/state.ts';
import { chooseAutoplayCard } from '../src/autoplay.ts';
import { data } from '../src/data.ts';
import { launch, nextVoyage, tick, idle } from './fixtures.ts';

function standWatch(run:ReturnType<typeof launch>, choose:(run:ReturnType<typeof launch>)=>number, mothOnly=false) {
  if (mothOnly) {
    // The first two milestones used only the salt-moth tide, the inner bank and these ten caps.
    const caps=[36,64,96,112,128,144,160,176,192,208];
    data.map.rings=1;
    // These recorded M2 decisions preceded the two harbors' distinct opening gates.
    data.map.leadingSides=[];
    data.encounters=[];
    data.waves=data.waves.map((wave,i)=>({...wave,pattern:['moth'],formationAt:undefined,cap:caps[i]}));
  }
  while (run.phase !== 'end' && run.time < 600) {
    if(run.phase==='rescue'){assert.ok(declineRescue(run.id));continue}
    if (run.phase === 'draft') assert.ok(chooseCard(choose(run)));
    else step(tick,idle);
  }
  return run;
}

test('the pre-boss voyage still supports the archived 600-second victory and the first-milestone loss receipt', () => {
  const r = launch();
  data.encounters=[];
  const previous = state.career.runs;
  r.time = 600 - tick;
  step(tick, idle);
  assert.equal(r.outcome, 'won');
  assert.equal(state.career.runs, previous + 1);
  const saved = snapshot();
  assert.ok(restore(saved));
  step(1, idle);
  assert.equal(state.career.runs, previous + 1);
  // Preserve the original first-milestone route: stay at the lamp and keep reinforcing its shuttle.
  const doomed = standWatch(nextVoyage(1), run => Math.max(0,run.cards.indexOf('wire')),true);
  assert.equal(doomed.outcome, 'lost');
  assert.equal(doomed.hp, 0);
  assert.ok(doomed.time >= 120 && doomed.time < 600);
  assert.equal(state.career.runs, previous + 2);
});

test('the two recorded second-milestone stationary routes retain their early and late losses', t => {
  function recorded(seed:number, picks:string[]) {
    let index=0;
    const run=standWatch(launch(seed),r=>r.cards.indexOf(picks[index++]),true);
    assert.equal(index,picks.length);
    return run;
  }
  const early=recorded(1,['braid','reel']);
  const secondTide=recorded(6,['braid','plumb','wire','braid']);
  for (const r of [early,secondTide]) {
    assert.equal(r.outcome,'lost');
    assert.equal(r.hp,0);
    assert.equal(r.distanceWalked,0);
  }
  assert.ok(early.time>0 && early.time<120);
  assert.ok(secondTide.time>=120 && secondTide.time<600);
  t.diagnostic('idle ' + JSON.stringify({seed1:early.time,seed6:secondTide.time}));
});

test('the mixed third-milestone tide can extinguish a stationary keeper in the first wave', () => {
  const run=standWatch(launch(1),chooseAutoplayCard);
  assert.equal(run.distanceWalked,0);
  assert.equal(run.outcome,'lost');
  assert.equal(run.hp,0);
  assert.ok(run.time>0 && run.time<60);
});

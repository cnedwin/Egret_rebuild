import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from '../src/data.ts';
import { chooseAutoplayCard,steer } from '../src/autoplay.ts';
import { chooseCard,declineRescue,step } from '../src/rules.ts';
import { selectContent,unlockContent } from '../src/roster.ts';
import { snapshot,restore,state,type Run } from '../src/state.ts';
import { launch,nextVoyage,idle,tick } from './fixtures.ts';

function sail(r:Run) {
  let nextRead=0,move=idle;
  for(let i=0;r.phase!=='end' && i<24000;i++){
    if(r.phase==='rescue'){assert.ok(declineRescue(r.id));continue}
    if(r.phase==='draft')assert.ok(chooseCard(chooseAutoplayCard(r)));
    else{
      if(r.time>=nextRead){move=steer(r);nextRead=r.time+.18-1e-9}
      step(tick,move);
    }
  }
  assert.equal(r.phase,'end');
  return {seed:r.seed,keeper:r.characterId,map:r.mapId,result:r.endReason,time:Math.round(r.time),kills:r.kills};
}
test('one bank receipt funds 90 + 160 + 120 licenses and both hired keepers can win or lose on Bell Dock',t=>{
  const home=sail(launch(1));assert.equal(home.result,'berth');
  const funds=state.career.coins,lifetime=state.career.goldBanked;assert.ok(funds>=370);
  assert.ok(unlockContent('character','qi'));assert.ok(unlockContent('character','lu'));assert.ok(unlockContent('map','dock'));
  assert.equal(state.career.coins,funds-370);assert.equal(state.career.goldBanked,lifetime);
  assert.ok(selectContent('character','qi'));assert.ok(selectContent('map','dock'));
  const saved=snapshot();assert.ok(restore(saved));assert.equal(data.map.id,'bank');
  const qiWin=sail(nextVoyage(2)),qiLoss=sail(nextVoyage(6));
  assert.equal(qiWin.result,'berth');assert.equal(qiWin.time,600);assert.equal(qiLoss.result,'lostcourse');
  assert.ok(selectContent('character','lu'));
  const luWin=sail(nextVoyage(89)),luLoss=sail(nextVoyage(15));
  assert.equal(luWin.result,'berth');assert.equal(luWin.time,600);assert.equal(luLoss.result,'extinguished');
  assert.ok(luLoss.time>=120 && luLoss.time<600);
  t.diagnostic('wharf '+JSON.stringify({home,earned:funds,spent:370,qiWin,qiLoss,luWin,luLoss}));
});

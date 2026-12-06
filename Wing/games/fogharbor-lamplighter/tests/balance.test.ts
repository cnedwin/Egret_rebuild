import test from 'node:test';
import assert from 'node:assert/strict';
import { step, chooseCard, declineRescue } from '../src/rules.ts';
import { state, restore, snapshot } from '../src/state.ts';
import { chooseAutoplayCard, steer } from '../src/autoplay.ts';
import { data, maxWeaponLevel } from '../src/data.ts';
import { launch, tick, idle } from './fixtures.ts';

const freshCareer = snapshot();

function median(values:number[]) {
  const sorted = [...values].sort((a,b) => a-b);
  return (sorted[Math.floor((sorted.length-1)/2)] + sorted[Math.floor(sorted.length/2)]) / 2;
}

test('twelve fresh voyages use visible threats, earn every coin and must repel the whale to dock', t => {
  const samples = [];
  const lateIntervals:number[]=[];
  for (let seed = 1; seed <= 12; seed++) {
    restore(freshCareer);
    const r = launch(seed);
    let firstLevel = 0, firstPassive = 0, firstSurge = 0, firstEvolution=0, firstMassClear=0;
    let largestPopulation=0, nextRead = 0, move = idle;
    let groundCoins = 0, cardCoins = 0, largestStrong = 0;
    const lateSupplyTimes:number[]=[];
    let firstSupply=0,totalPanels=0,lastPanelAt=-1,streak=0,longestStreak=0,longestLateStreak=0;
    const before = state.career.coins;
    for (let n = 0; n < 21000 && r.phase !== 'end'; n++) {
      if(r.phase==='rescue'){assert.ok(declineRescue(r.id));continue}
      if (r.phase === 'draft') {
        firstLevel ||= r.time;
        totalPanels++;
        streak=r.time===lastPanelAt?streak+1:1;
        lastPanelAt=r.time;
        longestStreak=Math.max(longestStreak,streak);
        if(r.time>=360)longestLateStreak=Math.max(longestLateStreak,streak);
        if(r.cards.every(id=>data.upgrades.some(c=>c.id===id && c.kind!=='weapon' && c.kind!=='passive'))){
          firstSupply ||= r.time;
          if(r.time>=360)lateSupplyTimes.push(r.time);
        }
        const oldCoins = r.coins;
        assert.ok(chooseCard(chooseAutoplayCard(r)));
        cardCoins += r.coins - oldCoins;
        if (!firstPassive && Object.keys(r.passives).length) firstPassive = r.time;
      } else {
        if (r.time >= nextRead) {
          move = steer(r);
          nextRead = r.time + 0.18 - 1e-9;
        }
        for (const event of step(tick, move)) {
          if (event.type === 'bag') groundCoins += event.value!;
          if (event.type === 'evolutionStart' && !firstEvolution) firstEvolution = r.time;
          if (event.type === 'pulseEnd' && (event.value??0)>=200 && !firstMassClear) firstMassClear = r.time;
        }
        if (r.visibleFoes>=200 && !firstSurge) firstSurge = r.time;
        largestPopulation=Math.max(largestPopulation,r.foes.length-r.strongAlive);
        largestStrong=Math.max(largestStrong,r.strongAlive);
      }
    }
    assert.equal(r.phase, 'end');
    assert.ok(r.kills > 0 && r.level > 1 && r.distanceWalked > 0);
    if (r.outcome === 'won') {
      assert.equal(r.time, data.rules.duration);
      assert.ok(r.hp>0 && r.bossSpawned && r.bossDefeated);
      assert.equal(r.bossHp,0);
      assert.equal(r.endReason,'berth');
    } else {
      assert.ok(r.time>=120);
      assert.ok(r.endReason==='lostcourse' || r.endReason==='extinguished');
    }
    assert.ok(largestPopulation<=data.rules.foeCap);
    assert.ok(largestStrong<=data.rules.strongCap);
    const dropped = data.encounters.filter(e=>r.defeatedEncounters.includes(e.id)).reduce((sum,e)=>sum+data.pickups.find(p=>p.id===e.bagId)!.value,0);
    const remainingCoins = r.bags.filter(b=>b.kind==='coin').reduce((sum,b)=>sum+b.value,0);
    const remainingPurses = r.bags.filter(b=>b.kind!=='coin').reduce((sum,b)=>sum+b.value,0);
    const purseCoins = dropped-remainingPurses;
    assert.equal(r.ordinaryCoinsDropped,r.ordinaryCoinsPicked+remainingCoins);
    assert.equal(groundCoins,r.ordinaryCoinsPicked+purseCoins);
    assert.equal(r.groundCoins,groundCoins);
    assert.equal(r.cardCoins,cardCoins);
    assert.equal(r.coins,groundCoins+cardCoins);
    assert.equal(state.career.lastSettlement!.total,r.coins+r.winBonus);
    assert.ok(r.ring>=2 && r.halfWidth*2===data.map.width+(r.ring-1)*data.map.expandWidth);
    if (r.outcome==='won') assert.equal(r.halfWidth*2,data.map.width+(data.map.rings-1)*data.map.expandWidth);
    assert.equal(state.career.coins - before, r.coins + (r.outcome === 'won' ? data.rules.winBonus : 0));
    const passives=Object.values(r.passives);
    if(r.time===600)for(let i=1;i<lateSupplyTimes.length;i++){
      const gap=lateSupplyTimes[i]-lateSupplyTimes[i-1];
      assert.ok(gap>0,'one capped supply hand must clear the entire current queue');
      lateIntervals.push(gap);
    }
    assert.ok(firstPassive > 0 && passives.length <= data.rules.passiveSlots && Object.entries(r.passives).every(([id,rank]) => rank >= 1 && rank <= data.passives.find(p=>p.id===id)!.maxRank));
    assert.ok(Object.keys(r.owned).length <= data.rules.weaponSlots && Object.entries(r.owned).every(([id,rank]) => rank >= 1 && rank <= maxWeaponLevel(id)));
    samples.push({seed, outcome:r.outcome, time:Math.round(r.time), level:r.level,
      kills:r.kills, first:Math.round(firstLevel), firstPassive:Math.round(firstPassive),
      passiveRanks:passives.reduce((sum,rank)=>sum+rank,0), banked:state.career.coins - before,
      firstSurge, peakVisible:r.peakVisibleFoes, ring:r.ring, largestPopulation, largestStrong,
      eliteKills:r.eliteKills, bossDefeated:r.bossDefeated, reason:r.endReason, dropped, purseCoins, cardCoins,
      ordinaryDropped:r.ordinaryCoinsDropped,ordinaryPicked:r.ordinaryCoinsPicked,groundCoins,bonus:r.winBonus,
      firstSupply,totalPanels,longestStreak,longestLateStreak,lateSupplyPanels:lateSupplyTimes.length,
      firstEvolution,firstMassClear,bestDischargeKills:r.bestDischargeKills});
  }
  const wins = samples.filter(r => r.outcome === 'won').length;
  const medianGold = median(samples.map(r => r.banked));
  const medianTime = median(samples.map(r => r.time));
  const medianLatePanels=median(samples.filter(r=>r.time===600).map(r=>r.lateSupplyPanels));
  const medianLateInterval=median(lateIntervals);
  t.diagnostic('balance ' + JSON.stringify({runs:samples.length, wins, medianTime, medianGold,medianLatePanels,medianLateInterval,samples}));
  assert.ok(samples[0].firstSupply>=405 && samples[0].firstSupply<=480);
  assert.ok(samples[0].totalPanels<=40 && samples[0].longestStreak<=5 && samples[0].longestLateStreak===1);
  assert.ok(median(samples.filter(r=>r.time===600).map(r=>r.firstSupply||600))>=405);
  assert.ok(medianLatePanels<=6 && medianLateInterval>=30);
  assert.ok(wins >= 5 && wins <= 9);
  assert.ok(medianTime>=480 && medianTime<=600);
  assert.ok(medianGold >= 400 && medianGold <= 750);
  assert.ok(samples.filter(r=>r.banked>=24).length>=9);
  assert.ok(samples.filter(r=>r.firstEvolution>0 && r.firstEvolution<=300).length>=8);
  assert.ok(samples[0].bestDischargeKills>=200);
  assert.ok(samples[0].firstMassClear>=199 && samples[0].firstMassClear<=201);
  assert.ok(samples.filter(r => r.first <= 25).length >= 9);
  assert.ok(samples.filter(r => r.firstSurge>=199 && r.firstSurge<=201).length >= 9);
});

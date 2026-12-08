import test from 'node:test';
import assert from 'node:assert/strict';
import {firstStreet,takeFirstSign} from './fixture.ts';
import { state } from '../src/state.ts';
import {readFileSync} from 'node:fs';
import {content} from '../src/data.ts';
import {keeperAngle,keeperSlip,keeperTube,noviceAngle,noviceGuides} from '../src/keeper-policy.ts';
import {aimLength} from '../src/workshop.ts';
import {claimUpgrade,chooseFusion,eligibleRecipes,fireShot,chooseShotAngle,newRun,selectTube,simulateShot,trajectoryInfo} from '../src/rules.ts';

const tuning=JSON.parse(readFileSync(new URL('../tuning.json',import.meta.url),'utf8'));
const duration=(key:string):number=>tuning.parameters.find((p:{key:string})=>p.key===key).value;
const blankProfile=structuredClone(state);
const median=(values:number[])=>{
  const sorted=[...values].sort((a,b)=>a-b);
  const mid=Math.floor(sorted.length/2);
  return sorted.length%2?sorted[mid]:(sorted[mid-1]+sorted[mid])/2;
};

function playNight(seed:number,aim=keeperAngle) {
  newRun(seed);
  assert.equal(state.runLength,content.waves.length);
  const purse=state.wallet,banked=state.earningsBanked;
  const turns=new Set<string>(),waves=new Set<number>();
  const defeatedBosses:string[]=[];
  let kills=0,bounties=0,flight=0,shows=0,slips=0,fusions=0;
  let fiveWavePurse:number|undefined;
  const checkpoints:Record<number,{damage:number;survived:boolean}>={};
  while(state.outcome==='playing'){
    if(state.phase==='draft'){
      assert.equal(state.draftOffers.length,content.rules.draftSize);
      assert.equal(new Set(state.draftOffers).size,content.rules.draftSize);
      if(state.wave===5) fiveWavePurse=state.earnings;
      const card=keeperSlip();
      assert.ok(state.draftOffers.includes(card));
      assert.ok(claimUpgrade(card));
      slips++;
      continue;
    }
    if(state.phase==='fusion'){
      assert.ok(chooseFusion(eligibleRecipes()[0].id));
      fusions++;
      shows+=content.rules.signature.weave+content.rules.signature.reveal;
      continue;
    }
    assert.equal(state.phase,'aim');
    assert.ok(state.ammoSpent<360,'未能结束第 '+state.wave+' 波');
    turns.add(state.wave+'/'+state.turn);waves.add(state.wave);
    assert.ok(selectTube(keeperTube()));
    const angle=aim();
    assert.ok(Math.abs(angle)<=content.rules.maxAngle);
    const enemies=[...state.enemies];
    assert.ok(fireShot(angle));
    const oldDamage=state.breachDamageTaken;
    let salvo=false;
    flight+=simulateShot(hit=>{if(hit.bounce===content.rules.maxBounces) salvo=true;});
    if(state.wave>=10 && state.wave<=12) {
      const wave=checkpoints[state.wave]??={damage:0,survived:false};
      wave.damage+=state.breachDamageTaken-oldDamage;
      wave.survived=state.phase==='draft';
    }
    // References captured at launch retain the final health. Breached paper
    // leaves with positive health; reinforcements appear after all contacts.
    const defeated=enemies.filter(e=>e.hp===0);
    kills+=defeated.length;
    for(const enemy of defeated){
      bounties+=content.enemies[enemy.kind].bounty;
      if(content.bosses[enemy.kind]) defeatedBosses.push(enemy.kind);
    }
    if(state.phase==='draft' || state.outcome==='lost'){
      shows+=salvo?duration('saluteHold'):duration('finishHold');
      if(defeated.length===enemies.length) shows+=duration('slowTime');
    }
  }
  const victory=state.outcome==='won';
  assert.deepEqual([...waves],Array.from({length:state.wave},(_,i)=>i+1));
  assert.equal(kills,state.kills);
  assert.equal(slips,state.wavesCleared);
  const earned=bounties+content.rules.waveReward*slips+(victory?content.rules.victoryReward:0);
  assert.equal(state.earnings,earned);
  assert.equal(state.wallet,purse+earned);
  assert.equal(state.earningsBanked,banked+earned);
  if(fiveWavePurse!==undefined) assert.ok(fiveWavePurse>=Math.min(...Object.values(content.permanentUpgrades).map(c=>c.prices[0])));
  if(victory){
    assert.deepEqual(defeatedBosses,content.waves.filter(w=>w.boss).map(w=>w.boss));
    assert.equal(state.hp>0,true);
    assert.equal(state.claimedThroughWave,content.rules.fullNight);
  } else assert.equal(state.hp,0);
  const minutes=(state.ammoSpent*2.4+flight+slips*3+shows)/60;
  return {seed,outcome:state.outcome,wave:state.wave,turns:turns.size,shots:state.ammoSpent,
    hp:state.hp,coins:earned,minutes:+minutes.toFixed(3),fusions,checkpoints};
}

test('新手只试前三个可见目标与坊口，按手机金线的可见长度选路',()=>{
  Object.assign(state,structuredClone(blankProfile));newRun(1);
  const guides=noviceGuides();
  assert.ok(guides.length>1 && guides.length<=4);
  assert.ok(guides.some(c=>c.guide.entry));
  for(const {guide} of guides) {
    const ink=guide.points.slice(1).reduce((sum,p,i)=>sum+
      Math.hypot(p.x-guide.points[i].x,p.y-guide.points[i].y),0);
    assert.ok(Math.abs(ink-guide.distance)<1e-6 && ink<=aimLength()+1e-6);
  }
  assert.ok(guides.some(c=>c.guide.distance===aimLength() && !c.guide.enemyId));
  // Move the six test puppets to the far rank: the full expert ray can hit
  // one before its second bounce but the normal 360-unit gold line cannot.
  for(const enemy of state.enemies)enemy.row=0;
  const beyond=Array.from({length:69},(_,i)=>-68+i*2).map(angle=>({angle,full:trajectoryInfo(angle)}))
    .find(c=>c.full.enemyId && c.full.distance>aimLength());
  assert.ok(beyond,'远排里至少有一只看得见但不在金线以内的纸兽');
  assert.equal(trajectoryInfo(beyond.angle,content.rules.previewReflections,aimLength()).enemyId,null);
});

test('同一组十二种子分别按新手有限瞄线和熟手扫角，统计十至十二波实际越线与存活',t=>{
  for(const [name,aim] of [['novice',noviceAngle],['expert',keeperAngle]] as const){
    const runs=Array.from({length:12},(_,i)=>{
      Object.assign(state,structuredClone(blankProfile));return playNight(i+1,aim);
    });
    const checkpoints=[10,11,12].map(wave=>{
      const reached=runs.flatMap(r=>r.checkpoints[wave]?[r.checkpoints[wave]]:[]);
      return {wave,reached:reached.length,survived:reached.filter(r=>r.survived).length,
        breachDamage:reached.reduce((sum,r)=>sum+r.damage,0)};
    });
    const won=runs.filter(r=>r.outcome==='won');
    const winMinutes=median(won.map(r=>r.minutes)),coins=median(runs.map(r=>r.coins));
    t.diagnostic('balance '+JSON.stringify({policy:name,runs:12,wins:won.length,
      winMinutes,coins,checkpoints,...(name==='expert'?{results:runs}:{})}));
    if(name==='expert') {
      for(const run of won) assert.ok(run.coins>=135 && run.coins<=240,'全胜赏钱 '+run.coins);
    }
    assert.ok(won.length>=5 && won.length<=9);
    assert.ok(winMinutes>=4 && winMinutes<=8 && coins>=55 && coins<=190);
    assert.ok(checkpoints[0].reached>0);
    for(let i=1;i<checkpoints.length;i++)assert.equal(checkpoints[i].reached,checkpoints[i-1].survived);
  }
});

test('同一花坊连守三夜，逐局入账只付一次开台钱',()=>{
  const opening=content.rules.openingPurse-content.hero.price-content.arena.price;
  let earned=0;
  for(const seed of [1,2,3]){
    earned+=playNight(seed).coins;
    assert.equal(state.wallet,opening+earned);
    assert.equal(state.earningsBanked,earned);
  }
});

test('十二个种子的第一排试玩均在门线前结束，赏钱逐笔守恒', t => {
  const runs=[];
  for(let seed=1;seed<=12;seed++) {
    firstStreet(seed);
    const initial=state.wallet;
    let flightSeconds=0;
    while(state.outcome==='playing' && state.ammoSpent<19) {
      fireShot(chooseShotAngle());
      flightSeconds+=simulateShot();
      takeFirstSign();
    }
    const minutes=(state.ammoSpent*2.4+flightSeconds)/60;
    assert.equal(state.outcome,'won');
    assert.equal(state.wallet-initial, state.kills*content.enemies.J.bounty+content.rules.waveReward*state.wavesCleared);
    assert.ok(minutes>0 && minutes<2);
    runs.push({seed,turn:state.turn,shots:state.ammoSpent,hp:state.hp,coins:state.earnings,minutes:+minutes.toFixed(2)});
  }
  t.diagnostic('first_wave '+JSON.stringify({runs,wins:runs.length,waves:state.runLength}));
});

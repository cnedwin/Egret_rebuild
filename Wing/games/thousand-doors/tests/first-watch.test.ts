import test from 'node:test';
import assert from 'node:assert/strict';
import {openingBalance,miss} from './fixture.ts';
import {content} from '../src/data.ts';
import {state} from '../src/state.ts';
import {advanceEnemies,markIntents} from '../src/enemy-turn.ts';
import {applyUpgrade,dealOffers,legalUpgrade} from '../src/rewards.ts';
import {chooseFusion,claimUpgrade,selectTube,newRun,fireShot,chooseShotAngle,simulateShot,impactEnemy,
  restoreGame,snapshotGame,steerProjectile} from '../src/rules.ts';

test('三签由局种稳定发给；重进保存揭签，选过一签即进第二波，不能重复领',()=>{
  newRun(12);
  fireShot(chooseShotAngle());simulateShot();
  assert.equal(state.phase,'draft');
  const offers=[...state.draftOffers];
  assert.deepEqual(offers.slice(0,2),['new-bloom','level-twin']);
  assert.equal(new Set(offers).size,3);
  assert.deepEqual(offers,dealOffers());
  state.selectedOffer=offers[0];
  const save=snapshotGame();
  newRun(13);
  assert.ok(restoreGame(save));
  assert.deepEqual(state.draftOffers,offers);
  assert.equal(state.selectedOffer,'new-bloom');
  assert.ok(claimUpgrade('new-bloom'));
  assert.equal(state.wave,2);assert.equal(state.claimedThroughWave,1);
  assert.equal(state.phase,'aim');assert.equal(state.wallet,openingBalance());
  assert.equal(claimUpgrade('new-bloom'),false);
  assert.ok(selectTube('bloom'));
  const shot=fireShot(0)!;
  assert.equal(selectTube('twin'),false);
  assert.equal(shot.projectiles[0].tubeId,'bloom');
  const a=state.enemies.find(e=>e.id.endsWith('1-0'))!;
  const result=impactEnemy(shot.projectiles[0].id,a.id)!;
  assert.equal(result.blastRadius,62);
  assert.equal(result.hits.length,2);
  assert.equal(state.secondaryDamageDealt,2);
});

test('寻檐哨初段直飞，弹后追 140 内的最近纸妖，转速上限为每秒 65 度',()=>{
  newRun(2);applyUpgrade(content.upgrades['new-whistle']);
  assert.ok(selectTube('whistle'));
  const p=fireShot(0)!.projectiles[0];
  p.x=105;p.y=354;p.vx=680;p.vy=0;
  assert.equal(steerProjectile(p,0.1),false);
  p.bounces=1;
  assert.ok(steerProjectile(p,0.1));
  assert.ok(Math.abs(Math.atan2(p.vy,p.vx)*180/Math.PI+6.5)<1e-6);
  assert.ok(Math.abs(Math.hypot(p.vx,p.vy)-680)<1e-6);
  p.guided=true;assert.equal(steerProjectile(p,1),false);
  p.guided=false;p.x=430;p.y=690;assert.equal(steerProjectile(p,1),false);
});

test('试玩先沿金线实弹敲满三十二响，换上团锦花后循可见弹线打中第二波邻妖',()=>{
  newRun(9);
  fireShot(chooseShotAngle());simulateShot();
  assert.equal(state.longestRicochet,32);
  claimUpgrade('new-bloom');selectTube('bloom');
  fireShot(chooseShotAngle());simulateShot();
  assert.ok(state.secondaryDamageDealt>0);
  assert.equal(state.corridorReadyTurn,1);
  state.inventory={twin:1,bloom:2,whistle:3};
  const fallback=dealOffers();
  assert.equal(content.upgrades[fallback[1]].kind,'level');
  assert.equal(content.upgrades[fallback[2]].kind,'passive');
  assert.equal(new Set(fallback).size,3);
});

test('带甲大岁移位前能读箭头，移动后下一次直击加二；越线退到第五行并扣三火',()=>{
  newRun();
  const b=state.enemies[0];
  Object.assign(b,{kind:'B5',hp:26,maxHp:26,armor:8,col:5,row:3,direction:1});
  state.enemies=[b];state.turn=2;
  markIntents();assert.deepEqual(b.intent,{kind:'step',col:4});
  assert.equal(b.exposed,undefined);
  advanceEnemies();assert.equal(b.col,4);assert.ok(b.exposed);
  const p=fireShot(0)!.projectiles[0];
  assert.equal(impactEnemy(p.id,b.id)!.damage,5);
  assert.equal(b.armor,3);assert.equal(state.bossArmorStripped,5);assert.equal(b.exposed,undefined);
  b.row=8;delete b.intent;
  advanceEnemies();assert.equal(b.row,5);assert.equal(state.hp,3);assert.equal(state.enemies[0],b);
});

test('折脚横挪只进空位，梆手按已预告的友军编号加一甲且不超过三',()=>{
  newRun();
  const [scout,drummer,friend]=state.enemies;
  Object.assign(scout,{kind:'X',col:0,row:3,direction:1});
  Object.assign(drummer,{kind:'G',col:1,row:3});
  Object.assign(friend,{kind:'S',col:2,row:3,armor:2});
  state.enemies=[drummer,friend,scout];state.turn=2;
  markIntents();assert.equal(drummer.intent?.targetId,friend.id);
  advanceEnemies();assert.equal(friend.armor,3);assert.equal(scout.col,0);
  markIntents();advanceEnemies();assert.equal(friend.armor,3);
});

test('满筒满药仍有三种合法器物；下回合添香装四发，护结消耗后可重领',()=>{
  newRun();state.inventory={twin:3,bloom:3,whistle:3,snap:3};
  state.passives={wide:1,ruler:2,knot:1};
  assert.deepEqual(new Set(dealOffers()),new Set(['charm-incense','charm-mend','charm-powder']));
  delete state.passives.wide;
  state.phase='draft';state.wave=state.wavesCleared=1;state.draftOffers=['charm-incense','charm-mend','charm-powder'];
  assert.ok(claimUpgrade('charm-incense'));assert.ok(chooseFusion(null));assert.equal(state.ammo,4);
  state.enemies[0].row=8;
  for(let i=0;i<4;i++) miss();
  assert.equal(state.hp,6);assert.equal(state.ammo,3);assert.equal(state.passives.incense,undefined);
  assert.equal(state.passives.knot,undefined);assert.ok(legalUpgrade(content.upgrades['charm-knot']));
});

test('旧版已结算街保持结算，旧版飞行档接回双节跳，未付花签无需预支赏钱',()=>{
  newRun();
  const old:any=snapshotGame();old.version=1;
  for(const key of ['inventory','selectedTube','passives','draftOffers','selectedOffer','lastClaim','bossArmorStripped','claimedThroughWave','runLength']) delete old[key];
  assert.ok(restoreGame(old));assert.deepEqual(state.inventory,{twin:1});assert.equal(state.runLength,content.waves.length);
  const oldShot=structuredClone(fireShot(0)!);delete oldShot.projectiles[0].tubeId;
  assert.ok(restoreGame({...old,phase:'flight',shot:oldShot,ammo:2,ammoSpent:1}));
  assert.equal(impactEnemy(oldShot.projectiles[0].id,state.enemies[0].id)!.children.length,2);
  const receipt={...old,phase:'cleared',outcome:'won',enemies:[],wavesCleared:1,lastSettledRun:old.runId,earnings:9,earningsBanked:9,wallet:9};
  assert.ok(restoreGame(receipt));assert.equal(state.wallet,9);assert.equal(state.runLength,1);
  assert.ok(restoreGame(snapshotGame()));assert.equal(state.wallet,9);
});

test('添药两次达到三级；补门笺首击、红药包整回合、镂花尺逐级扩大爆面',()=>{
  newRun();state.hp=4;
  for(const id of ['new-bloom','level-bloom','level-bloom','charm-ruler','charm-ruler','charm-mend','charm-powder']) applyUpgrade(content.upgrades[id]);
  assert.equal(state.hp,5);assert.equal(state.inventory.bloom,3);
  assert.equal(legalUpgrade(content.upgrades['level-bloom']),false);
  selectTube('bloom');
  const p=fireShot(0)!.projectiles[0];
  assert.equal(p.damage,7);
  const [target,other]=state.enemies;
  state.enemies=[target,other];
  target.hp=target.maxHp=other.hp=other.maxHp=12;
  other.col=target.col+1;other.row=target.row+1;
  const hit=impactEnemy(p.id,target.id)!;
  assert.equal(hit.blastRadius,78);
  assert.equal(hit.hits[0].damage,8);assert.equal(hit.hits[1].damage,7);
  assert.equal(state.passives.mend,undefined);
  assert.equal(state.passives.powder,1);
});

test('十二种子以真实几何打完第一更，清波赏逐笔入账一次',t=>{
  const results=[];
  for(let seed=1;seed<=12;seed++){
    newRun(seed);state.runLength=5;const initial=state.wallet;
    let seconds=0;
    while(state.outcome==='playing' && state.ammoSpent<160){
      if(state.phase==='draft'){
        const card=state.draftOffers.find(id=>id==='new-bloom' || id==='level-bloom')??state.draftOffers[1];
        assert.ok(claimUpgrade(card));
        selectTube('bloom');
      } else if(state.phase==='fusion') {
        assert.ok(chooseFusion(null));
      } else {
        assert.ok(fireShot(chooseShotAngle()));
        seconds+=simulateShot();
      }
    }
    assert.notEqual(state.outcome,'playing');
    assert.equal(state.wallet-initial,state.earnings);
    if(state.outcome==='won'){
      assert.equal(state.claimedThroughWave,5);
      assert.ok(state.bossArmorStripped>=8);
      assert.equal(state.earnings,state.kills+7+5*3);
    }
    results.push({seed,outcome:state.outcome,shots:state.ammoSpent,coins:state.earnings,seconds:Math.round(seconds)});
  }
  const wins=results.filter(r=>r.outcome==='won').length;
  assert.ok(wins>=1);
  t.diagnostic('first_five_waves '+JSON.stringify({runs:12,wins,results}));
});

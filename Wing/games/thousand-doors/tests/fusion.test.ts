import test from 'node:test';
import assert from 'node:assert/strict';
import './fixture.ts';
import {content} from '../src/data.ts';
import {report,state,type Enemy} from '../src/state.ts';
import {advanceEnemies,markIntents} from '../src/enemy-turn.ts';
import {keeperAngle,keeperSlip,keeperTube} from '../src/keeper-policy.ts';
import {equip,purchase} from '../src/workshop.ts';
import {claimUpgrade,chooseFusion,chooseShotAngle,eligibleRecipes,fireEncore,fireShot,newRun,
  restoreGame,selectTube,simulateShot,snapshotGame} from '../src/rules.ts';

function fightToDraft() {
  const start=state.ammoSpent;
  while(state.phase==='aim' && state.ammoSpent-start<80) {
    assert.ok(fireShot(chooseShotAngle()));
    simulateShot();
  }
  assert.equal(state.phase,'draft');
}

test('两座庙会各自从金线首发，经五波收签、合芯存续，到第六波一次点亮十二灯',()=>{
  for(const [arena,result] of [['lane','canopy'],['quay','needle']] as const) {
    newRun(arena==='lane'?1:2);
    assert.equal(content.arena.id,arena);
    const first=fireShot(keeperAngle())!;
    const shellId=first.projectiles[0].id;
    const contacts:string[]=[];
    simulateShot(event=>contacts.push(event.shell));
    assert.equal(contacts.length,32);
    assert.deepEqual([...new Set(contacts)],[shellId]);
    assert.equal(state.kills,6);
    while(state.outcome==='playing') {
      if(state.phase==='draft') { assert.ok(claimUpgrade(keeperSlip())); continue; }
      if(state.phase==='fusion') {
        assert.ok(restoreGame(snapshotGame()));
        assert.ok(chooseFusion(eligibleRecipes()[0].id));
        continue;
      }
      assert.equal(state.phase,'aim');assert.ok(state.ammoSpent<250);
      assert.ok(selectTube(keeperTube()));
      const shot=fireShot(keeperAngle())!;
      if(shot.ignitionId) {
        assert.equal(state.wave,6);assert.equal(shot.ignitionId,result);
        assert.equal(content.arena.lights.length,12);assert.ok(state.lanternLit);
        assert.deepEqual(state.pendingIgnitionIds,[]);
        const ammo=state.ammo,spent=state.ammoSpent;
        assert.ok(restoreGame(snapshotGame()));
        assert.equal(state.shot?.ignitionId,result);assert.equal(state.ammo,ammo);
        assert.equal(fireShot(0),null);assert.equal(state.ammoSpent,spent);
        if(arena==='quay') return;
      }
      assert.ok(simulateShot()>0);
    }
    assert.equal(state.lanternLit,true);
    assert.equal(arena,'lane');
    assert.ok(purchase('hero','bang',0));assert.ok(purchase('arena','quay',0));
    assert.ok(equip('hero','bang'));assert.ok(equip('arena','quay'));
  }
});

test('六份配方分别从初始双节跳，经实弹、正常三签、合花和首次实射取得',t=>{
  // Replay the six-wave release, including the last-slip encore in its
  // settled street. A full-night run exercises ordinary mid-run fusion.
  const fullNight=content.waves;
  t.after(()=>{ content.waves=fullNight; });
  content.waves=fullNight.slice(0,6);
  const journeys=[];
  // Return visits may see an additional new tube. Seed chooses one of the
  // legal specials; every subsequent purchase must come from a displayed slip.
  const specials=Object.values(content.upgrades).filter(c=>c.kind==='new'&&!['twin','bloom'].includes(c.target));
  for(const r of content.recipes) {
    const starter=r.a==='twin'?r.b:r.a;
    const seed=r.id==='r1'?1:specials.findIndex(c=>c.target===starter)+specials.length;
    newRun(seed);
    const choices:string[]=[];
    while(state.phase==='aim'){
      fightToDraft();
      const slip=state.draftOffers.find(id=>{
        const card=content.upgrades[id];
        return card.kind==='new' && [r.a,r.b].includes(card.target);
      })??state.draftOffers.find(id=>{
        const card=content.upgrades[id];
        return card.kind==='level' && [r.a,r.b].includes(card.target);
      });
      assert.ok(slip,r.id+' wave '+state.wave+' '+state.draftOffers.join(','));
      choices.push(slip);
      assert.ok(claimUpgrade(slip));
      assert.equal(claimUpgrade(slip),false);
      if(state.phase==='aim') assert.ok(selectTube(r.a==='twin'?r.a:starter));
    }
    assert.equal(state.phase,'fusion',r.id);
    assert.ok(eligibleRecipes().some(row=>row.id===r.id));
    assert.ok(restoreGame(snapshotGame()));
    assert.equal(report().evolvedTubeCount,0);
    const bag=Object.keys(state.inventory).length;
    assert.ok(chooseFusion(r.id));
    assert.equal(chooseFusion(r.id),false);
    assert.equal(Object.keys(state.inventory).length,bag-1);
    assert.equal(state.selectedTube,r.result);
    assert.equal(report().evolvedTubeCount,1);
    assert.deepEqual(state.pendingIgnitionIds,[r.result]);
    const waiting=snapshotGame();newRun();assert.ok(restoreGame(waiting));
    const ledger=state.wallet,encore=state.phase==='cleared';
    const shot=encore?fireEncore(9):fireShot(9);
    assert.ok(shot);
    assert.equal(shot.projectiles[0].tubeId,r.result);
    assert.equal(shot.ignitionId,r.result);
    assert.equal(state.lanternLit,true);
    assert.deepEqual(state.pendingIgnitionIds,[]);
    const launched=snapshotGame();newRun();assert.ok(restoreGame(launched));
    assert.equal(fireEncore(9),null);
    assert.equal(fireShot(9),null);
    assert.ok(simulateShot()>0);
    if(encore){
      assert.equal(state.phase,'cleared');
      assert.equal(state.wave,6);assert.equal(state.wallet,ledger);
      assert.equal(fireEncore(9),null);
    } else if(state.phase==='aim') assert.equal(fireShot(9)!.ignitionId,undefined);
    journeys.push({recipe:r.id,choices,encore});
  }
  assert.ok(journeys.some(journey=>journey.encore));
  t.diagnostic('fusion '+JSON.stringify(journeys));
});

test('不足三级不可合，重叠配方只扣所选一对，选择留用不扣材料也不点灯',()=>{
  newRun();
  state.inventory={twin:3,bloom:2,whistle:3,snap:3};
  assert.deepEqual(eligibleRecipes().map(r=>r.id),['r2','r6']);
  state.inventory.bloom=3;
  state.phase='fusion';state.selectedRecipe='r6';
  state.claimedThroughWave=state.wavesCleared=state.wave;state.ammo=0;state.enemies=[];
  const offer=snapshotGame();
  assert.ok(restoreGame(offer));
  assert.equal(chooseFusion('r3'),false);
  assert.ok(chooseFusion(null));
  assert.deepEqual(state.inventory,offer.inventory);
  assert.deepEqual(state.pendingIgnitionIds,[]);
  assert.ok(restoreGame(offer));assert.ok(chooseFusion('r6'));
  assert.deepEqual(state.inventory,{bloom:3,snap:3,braid:1});
  selectTube('bloom');assert.ok(fireShot(0));
  assert.deepEqual(state.pendingIgnitionIds,['braid']);assert.equal(state.lanternLit,false);
});

test('提线婶只在隔回合为八邻格内缺血最多的一友补一血；落点失效时不改补别妖',()=>{
  newRun();state.turn=2;
  const imp=(id:string,kind:string,row:number,col:number,hp:number):Enemy=>({id,kind,row,col,hp,maxHp:5,armor:2});
  const healer=imp('m','L',3,2,4),first=imp('a','J',4,1,1),other=imp('b','S',3,3,2),far=imp('c','S',3,5,1);
  state.enemies=[healer,first,other,far];
  markIntents();assert.deepEqual(healer.intent,{kind:'heal',col:1,targetId:'a'});
  assert.ok(restoreGame(snapshotGame()));
  advanceEnemies();assert.equal(state.enemies[1].hp,2);assert.equal(state.enemies[1].armor,2);
  markIntents();state.enemies=state.enemies.filter(e=>e.id!=='a');
  advanceEnemies();assert.equal(state.enemies.find(e=>e.id==='b')!.hp,2);
  state.turn=3;markIntents();assert.equal(state.enemies[0].intent,undefined);
});

test('旧五波进行中档继续全部开放阵谱，已结算的旧收据保留原波数和钱包',()=>{
  newRun(1);
  const old:Partial<ReturnType<typeof snapshotGame>>=snapshotGame();
  old.runLength=5;
  delete old.pendingIgnitionIds;delete old.selectedRecipe;delete old.lanternLit;
  assert.ok(restoreGame(old));assert.equal(state.runLength,content.waves.length);
  const receipt={...old,phase:'cleared',outcome:'won',wave:5,wavesCleared:5,claimedThroughWave:5,
    enemies:[],ammo:0,earnings:51,wallet:51,earningsBanked:51,lastSettledRun:old.runId};
  assert.ok(restoreGame(receipt));assert.equal(state.runLength,5);assert.equal(state.wallet,51);
  assert.equal(chooseFusion('r1'),false);assert.equal(fireEncore(0),null);
});

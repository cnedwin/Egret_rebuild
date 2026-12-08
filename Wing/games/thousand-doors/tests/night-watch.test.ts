import test from 'node:test';
import assert from 'node:assert/strict';
import {openingBalance} from './fixture.ts';
import {content} from '../src/data.ts';
import {markIntents,advanceEnemies} from '../src/enemy-turn.ts';
import {state,type Enemy} from '../src/state.ts';
import {claimUpgrade,fireShot,impactEnemy,newRun,restoreGame,retireProjectile,settleShot,snapshotGame} from '../src/rules.ts';

function place(kind:string,col:number,row:number,id=kind):Enemy {
  const sheet=content.enemies[kind];
  return {id,kind,col,row,hp:sheet.hp,maxHp:sheet.hp,armor:sheet.armor};
}
function enterWave(n:number) {
  newRun();state.wave=n;state.claimedThroughWave=state.wavesCleared=n-1;
}
function hit(id:string,power:number) {
  const shot=fireShot()!;
  shot.projectiles[0].damage=power;
  const result=impactEnemy(shot.projectiles[0].id,id)!;
  for(const p of [...shot.projectiles]) retireProjectile(p.id);
  settleShot();
  return result;
}
test('十五张阵谱逐一上街，三更各只有一头岁兽，普通妖继承该波加血',()=>{
  newRun();
  assert.equal(content.waves.length,15);
  assert.deepEqual(content.waves.filter(w=>w.boss).map(w=>[w.number,w.boss]),[[5,'B5'],[10,'B10'],[15,'B15']]);
  for(const wave of content.waves){
    assert.equal(state.wave,wave.number);
    const expected=wave.formation.flatMap((line,depth)=>[...line].flatMap((mark,col)=>mark==='.'?[]:[
      [mark==='B'?wave.boss:mark,col,wave.frontRow-depth,content.enemies[mark==='B'?wave.boss!:mark].hp+(mark==='B'?0:wave.healthBonus)]
    ]));
    assert.deepEqual(state.enemies.map(e=>[e.kind,e.col,e.row,e.hp]),expected);
    assert.equal(state.enemies.filter(e=>content.bosses[e.kind]).length,wave.boss?1:0);
    // Exercise spawning and signing independently of damage and aim.
    state.enemies=[];const shot=fireShot()!;retireProjectile(shot.projectiles[0].id);settleShot();
    assert.equal(state.phase,'draft');
    assert.ok(claimUpgrade(state.draftOffers.find(id=>content.upgrades[id].kind==='passive')!));
  }
  assert.equal(state.outcome,'won');
});
test('拓门童首击折门，第二次直击减二且至少受一，之后门板已裂',()=>{
  enterWave(7);
  const imp=place('T',2,2);state.enemies=[imp];
  assert.equal(hit('T',2).damage,2);assert.equal(imp.shell,'folded');
  const folded=snapshotGame();assert.ok(restoreGame(folded));
  assert.equal(hit('T',2).damage,1);assert.equal(state.enemies[0].shell,'broken');
  assert.equal(hit('T',2).damage,2);assert.equal(state.enemies.length,0);
});
test('百褶岁预告两格，第三回合从顶端召两角签，取当波初始血',()=>{
  enterWave(10);
  const boss=place('B10',2,3);state.enemies=[boss,place('S',2,0)];state.turn=3;
  markIntents();assert.deepEqual(boss.intent?.columns,[1,3]);
  assert.equal(boss.armor,12);
  const warned=snapshotGame();assert.ok(restoreGame(warned));advanceEnemies();
  assert.deepEqual(state.enemies.filter(e=>e.kind==='J').map(e=>[e.row,e.col,e.hp]),[[0,1,7],[0,3,7]]);
  assert.deepEqual(state.enemies[0].lastCast,{kind:'summon',turn:3});
  assert.ok(restoreGame(warned));hit('B10',14);
  assert.equal(state.enemies[0].hp,40);assert.equal(state.bossArmorStripped,12);
  assert.equal(state.enemies[0].intent,undefined);
  assert.ok(restoreGame(snapshotGame()));advanceEnemies();
  assert.equal(state.enemies.filter(e=>e.kind==='J').length,0);
  state.turn=6;markIntents();advanceEnemies();
  assert.equal(state.enemies.filter(e=>e.kind==='J').length,2);
});
test('合门岁守两印各添二甲，自身除外；恰半血照常发令，低于半血只补四甲一次',()=>{
  enterWave(15);
  const boss=place('B15',2,0);state.enemies=[boss,place('J',2,1),place('X',3,1),place('T',0,1)];state.turn=3;
  assert.equal(boss.armor,16);markIntents();
  const columns=boss.intent!.columns!;
  assert.equal(new Set(columns).size,2);
  assert.ok(restoreGame(snapshotGame()));advanceEnemies();
  for(const e of state.enemies) assert.equal(e.armor,e.kind==='B15'?16:columns.includes(e.col)?2:0);
  state.turn=6;state.enemies[0].hp=30;markIntents();assert.equal(state.enemies[0].intent?.kind,'ward');
  hit('B15',17);assert.equal(state.enemies[0].hp,29);assert.equal(state.enemies[0].intent?.kind,'reforge');
  assert.ok(restoreGame(snapshotGame()));advanceEnemies();
  assert.equal(state.enemies[0].armor,4);assert.equal(state.enemies[0].reforged,true);
  state.turn=9;markIntents();assert.equal(state.enemies[0].intent?.kind,'ward');advanceEnemies();
  assert.equal(state.enemies[0].armor,4);
});
test('首领越线扣三退回第五行，门火耗尽先判败，并保留实际撞破门槛的岁兽',()=>{
  for(const kind of ['B5','B10','B15']){
    enterWave(10);state.enemies=[place(kind,2,8)];
    advanceEnemies();assert.equal(state.hp,3);assert.equal(state.enemies[0].row,5);
    state.enemies=[place('J',0,8),place(kind,2,8),place('S',5,8)];state.ammo=1;
    const shot=fireShot()!;retireProjectile(shot.projectiles[0].id);settleShot();
    assert.equal(state.outcome,'lost');assert.equal(state.lastBreachKind,kind);assert.equal(state.breachDamageTaken,6);
    assert.equal(state.wavesCleared,9);assert.equal(state.kills,0);
  }
});
test('十五波终签可续领，击破、清波与十五文封红仅入账一次',()=>{
  enterWave(15);
  const boss=place('B15',2,2);state.enemies=[boss];
  hit('B15',76);
  assert.equal(state.phase,'draft');assert.equal(state.outcome,'playing');assert.equal(state.earnings,11);
  assert.equal(state.bossArmorStripped,16);assert.equal(state.wallet,openingBalance());
  const unsigned=snapshotGame();assert.ok(restoreGame(unsigned));
  assert.ok(claimUpgrade(state.draftOffers[0]));assert.equal(state.outcome,'won');
  assert.equal(state.claimedThroughWave,15);assert.equal(state.wallet,openingBalance()+26);assert.equal(state.earningsBanked,26);
  const receipt=snapshotGame();assert.ok(restoreGame(receipt));settleShot();
  assert.equal(claimUpgrade(state.lastClaim),false);assert.equal(state.wallet,openingBalance()+26);
});
test('六波旧档接续到十五波，已领的旧收据维持原终点与余额',()=>{
  enterWave(6);const prior=snapshotGame();prior.runLength=6;
  assert.ok(restoreGame(prior));assert.equal(state.runLength,15);assert.equal(state.wave,6);
  const receipt={...prior,outcome:'won',phase:'cleared',wavesCleared:6,claimedThroughWave:6,
    hp:2,enemies:[],ammo:0,lastSettledRun:prior.runId,earnings:62,wallet:62,earningsBanked:62};
  assert.ok(restoreGame(receipt));assert.equal(state.runLength,6);assert.equal(state.wallet,62);
  assert.equal(claimUpgrade(''),false);
});

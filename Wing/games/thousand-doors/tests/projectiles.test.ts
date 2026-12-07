import test from 'node:test';
import assert from 'node:assert/strict';
import './fixture.ts';
import {content} from '../src/data.ts';
import {state,type Enemy} from '../src/state.ts';
import {enemyPoint,fireShot,impactEnemy,newRun,noteBounce,resolveEchoes,restoreGame,settleShot,simulateShot,snapshotGame} from '../src/rules.ts';

function target(id:string,col:number,row:number,hp=16,armor=0):Enemy {
  return {id,kind:'J',col,row,hp,maxHp:hp,armor};
}
function launch(tube:string,enemies:Enemy[],rank=1) {
  newRun();
  state.enemies=enemies;
  state.inventory={[tube]:rank};
  state.selectedTube=tube;
  return fireShot(0)!.projectiles[0];
}

test('十筒从一级到三级每次多一点基伤；十种空发都不记次伤',()=>{
  const bases:Record<string,number>={twin:3,whistle:3,bloom:3,snap:3,bead:2,spool:4,rattle:3,seal:3,tassel:4,wick:3};
  assert.deepEqual(new Set(Object.keys(content.baseTubes)),new Set(Object.keys(bases)));
  for(const [id,damage] of Object.entries(bases)) for(let rank=1;rank<=3;rank++){
    const enemy=target('watch',0,0);
    const p=launch(id,[enemy],rank);
    assert.equal(p.damage,damage+rank-1,id);
    Object.assign(p,{x:220,y:content.arena.drain-1,vx:0,vy:680});
    simulateShot();
    assert.equal(enemy.hp,16,id);
    assert.equal(state.secondaryDamageDealt,0,id);
    assert.equal(state.phase,'aim',id);
  }
});

test('双节跳的两瓣偏二十二度，伤害向上取整；子瓣不伤母弹触发者，不再分裂',()=>{
  const a=target('a',0,0),b=target('b',1,0);
  const p=launch('twin',[a,b],3);
  const {children}=impactEnemy(p.id,a.id)!;
  assert.equal(children.length,2);
  for(const child of children) {
    assert.ok(Math.abs(Math.abs(Math.atan2(child.vx,-child.vy)*180/Math.PI)-22)<1e-8);
    assert.equal(impactEnemy(child.id,a.id),null);
    const hit=impactEnemy(child.id,b.id)!;
    assert.equal(hit.damage,3);assert.equal(hit.children.length,0);
  }
  assert.equal(state.secondaryDamageDealt,6);
});

test('石榴摔保存两个已穿目标，重进不重复扣血；最多命中三妖，甲也计入次伤',()=>{
  const a=target('a',0,1),b=target('b',1,1,2,2),c=target('c',2,1),d=target('d',3,1);
  const p=launch('snap',[a,b,c,d]);
  assert.ok(impactEnemy(p.id,a.id)?.survivor);
  assert.ok(impactEnemy(p.id,b.id)?.survivor);
  const saved=snapshotGame();
  assert.ok(restoreGame(saved));
  assert.equal(impactEnemy(p.id,a.id),null);
  assert.equal(impactEnemy(p.id,b.id),null);
  assert.equal(impactEnemy(p.id,c.id)!.survivor,false);
  assert.equal(impactEnemy(p.id,d.id),null);
  assert.equal(state.secondaryDamageDealt,6);
  const broken=structuredClone(saved);
  broken.shot!.projectiles[0].hitEnemyIds=['a','a'];
  assert.equal(restoreGame(broken),false);
});

test('几何轨迹中摔炮向前穿三只，回梭折返沿来路打身后另一只',()=>{
  const row=[0,1,2,3].map((col)=>target('n'+col,col,1));
  let p=launch('snap',row);
  Object.assign(p,{x:76,y:enemyPoint(row[0]).y,vx:680,vy:0});
  simulateShot();
  assert.deepEqual(row.map(e=>e.hp),[13,13,13,16]);
  assert.equal(state.secondaryDamageDealt,6);
  const behind=target('behind',1,1),ahead=target('ahead',3,1),far=target('far',4,1);
  p=launch('spool',[behind,ahead,far]);
  Object.assign(p,{x:190,y:enemyPoint(ahead).y,vx:680,vy:0});
  simulateShot();
  assert.deepEqual([behind.hp,ahead.hp,far.hp],[12,12,16]);
  assert.equal(state.secondaryDamageDealt,4);
});

test('穿身途中在传感器内续玩，以同一几何路径打完剩余目标',()=>{
  const row=[0,1,2,3].map(col=>target('n'+col,col,1));
  const p=launch('snap',row);
  Object.assign(p,{x:enemyPoint(row[0]).x-2,y:enemyPoint(row[0]).y,vx:680,vy:0});
  impactEnemy(p.id,row[0].id);
  const save=snapshotGame();
  simulateShot();
  const expected=snapshotGame();
  assert.ok(restoreGame(save));
  simulateShot();
  assert.deepEqual(snapshotGame(),expected);
  assert.deepEqual(state.enemies.map(e=>e.hp),[13,13,13,16]);
});

test('算珠以每四次实碰蓄一珠，最多四珠，只在首只上额外扣血',()=>{
  for(const [bounces,bonus] of [[3,0],[4,1],[15,3],[16,4],[31,4]]){
    const e=target('e',1,1);
    const p=launch('bead',[e]);
    for(let i=0;i<bounces;i++) noteBounce(p.id);
    assert.equal(impactEnemy(p.id,e.id)!.damage,2+bonus);
    assert.equal(state.secondaryDamageDealt,0);
  }
});

test('空鼓芯末发在 0.22 秒前保持飞行，空中存档恢复后回响只结算一次',()=>{
  const a=target('a',2,2),left=target('l',1,2,16,1),right=target('r',3,2,1);
  const remote=target('far',4,2),below=target('b',2,3);
  const p=launch('rattle',[a,left,right,remote,below]);
  state.ammo=0;
  impactEnemy(p.id,a.id);
  const shot=state.shot!;
  assert.equal(shot.projectiles.length,0);
  shot.age=.219;
  settleShot();assert.equal(state.turn,1);assert.deepEqual(resolveEchoes(),[]);
  const checkpoint=snapshotGame();
  assert.ok(restoreGame(checkpoint));
  state.shot!.age=.22;
  const [echo]=resolveEchoes();
  assert.deepEqual(echo.hits.map(h=>[h.id,h.damage]),[['a',2],['l',2],['r',1]]);
  assert.equal(state.secondaryDamageDealt,5);
  assert.deepEqual(resolveEchoes(),[]);
  settleShot();assert.equal(state.turn,2);
  const altered=structuredClone(checkpoint);
  altered.shot!.echoes![0].col=6;
  assert.equal(restoreGame(altered),false);
});

test('空鼓芯触发在五秒燃尽前，回响仍在五秒后打完',()=>{
  const e=target('echo',0,1);
  const p=launch('rattle',[e]);
  const radius=content.rules.enemyRadius+content.rules.radius;
  Object.assign(p,{x:enemyPoint(e).x-radius-1,y:enemyPoint(e).y,vx:680,vy:0});
  state.shot!.age=4.995;
  const elapsed=simulateShot();
  assert.ok(elapsed>=.22 && elapsed<.24);
  assert.equal(e.hp,11);assert.equal(state.phase,'aim');
});

test('朱砂印只剥现有护甲，薄甲不溢入血；裸身多一点，首领甲值只按实扣',()=>{
  for(const [armor,remain,hp,removed] of [[8,2,16,6],[2,0,13,2],[0,0,12,0]]) {
    const e=target('boss',1,1,16,armor);e.kind='B5';
    const p=launch('seal',[e]);
    impactEnemy(p.id,e.id);
    assert.deepEqual([e.armor,e.hp,state.bossArmorStripped,state.secondaryDamageDealt],[remain,hp,removed,0]);
  }
});

test('垂穗星取正下方最近的两只，同列上方与更远目标不受伤',()=>{
  const enemies=[target('start',2,2),target('far',2,6),target('near',2,3),target('mid',2,5),target('up',2,1),target('adj',1,3)];
  const p=launch('tassel',enemies,2);
  const hit=impactEnemy(p.id,'start')!;
  assert.deepEqual(hit.hits.map(h=>[h.id,h.damage]),[['start',5],['near',3],['mid',3]]);
  assert.equal(state.secondaryDamageDealt,6);
});

test('走马捻的两跳从各自火点找 75 内最近的不同敌，远处或已经燃过的不会重复结算',()=>{
  const enemies=[target('start',0,0),target('next',1,0),target('last',2,0),target('out',5,0)];
  const p=launch('wick',enemies,3);
  const hit=impactEnemy(p.id,'start')!;
  assert.deepEqual(hit.hits.map(h=>[h.id,h.damage]),[['start',5],['next',4],['last',4]]);
  assert.equal(state.secondaryDamageDealt,8);
  const solo=launch('wick',[target('s',0,0),target('f',2,0)]);
  assert.equal(impactEnemy(solo.id,'s')!.hits.length,1);
});

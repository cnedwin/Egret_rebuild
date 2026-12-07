import test from 'node:test';
import assert from 'node:assert/strict';
import './fixture.ts';
import {content} from '../src/data.ts';
import {state,type Enemy} from '../src/state.ts';
import {detonatePetal,enemyPoint,impactEnemy,noteBounce,resolveEchoes,steerProjectile} from '../src/projectiles.ts';
import {fireShot,newRun,restoreGame,snapshotGame} from '../src/rules.ts';

function target(id:string,col:number,row:number,armor=0):Enemy {
  return {id,col,row,kind:'J',armor,hp:40,maxHp:40};
}
function light(tube:string,enemies:Enemy[]) {
  newRun();
  state.inventory={[tube]:1}; state.selectedTube=tube;
  state.pendingIgnitionIds=[tube];state.enemies=enemies;
  return fireShot(0)!.projectiles[0];
}
test('百瓣天棚直击七，四瓣各自炸四，碰壁半径四十五且单瓣不会重爆',()=>{
  const a=target('a',1,2),b=target('b',2,2),c=target('c',5,0);
  const p=light('canopy',[a,b,c]);
  const {children,damage}=impactEnemy(p.id,a.id)!;
  assert.equal(damage,7);assert.equal(children.length,4);
  assert.equal(new Set(children.map(q=>Math.atan2(q.vx,q.vy))).size,4);
  for(const petal of children){
    Object.assign(petal,enemyPoint(b));petal.x+=45;
    const burst=detonatePetal(petal)!;
    assert.equal(burst.radius,45);
    assert.deepEqual(burst.hits.map(h=>[h.id,h.damage]),[['b',4]]);
    assert.equal(detonatePetal(petal),null);
  }
  assert.equal(b.hp,24);
});
test('穿檐金线初飞每秒最多拐一百度，四个目标只各伤六一次',()=>{
  const row=Array.from({length:5},(_,col)=>target('n'+col,col,0));
  const p=light('needle',row);
  Object.assign(p,{x:10,y:enemyPoint(row[0]).y,vx:0,vy:-100});
  assert.ok(steerProjectile(p,.1));
  assert.ok(Math.abs(Math.atan2(p.vx,-p.vy)*180/Math.PI-10)<1e-6);
  for(const e of row.slice(0,4)){
    assert.equal(impactEnemy(p.id,e.id)!.damage,6);
    assert.equal(impactEnemy(p.id,e.id),null);
  }
  assert.equal(impactEnemy(p.id,row[4].id),null);
});
test('满盘响玉每两次反弹加一，封顶六，回程转向并保留已击目标',()=>{
  for(const [bounces,damage] of [[1,6],[2,7],[12,12],[15,12]]){
    const a=target('a',1,0),b=target('b',2,0),p=light('tally',[a,b]);
    const vy=p.vy;
    for(let i=0;i<bounces;i++) noteBounce(p.id);
    assert.equal(impactEnemy(p.id,a.id)!.damage,damage);
    assert.equal(p.vy,-vy);
    assert.ok(restoreGame(snapshotGame()));
    assert.equal(impactEnemy(p.id,a.id),null);
    assert.equal(impactEnemy(p.id,b.id)!.damage,damage);
  }
});
test('开岁铜钟先剥八甲；八十二像素内的上下左右同受七点，零点二二秒再伤三',()=>{
  const a=target('center',2,2,9),b=target('down',2,3),c=target('left',1,2),d=target('out',0,2);
  const p=light('bell',[a,b,c,d]);
  assert.equal(impactEnemy(p.id,a.id)!.blastRadius,82);
  assert.deepEqual([a.armor,a.hp,b.hp,c.hp,d.hp],[0,34,33,33,40]);
  state.shot!.age=.219;assert.equal(resolveEchoes().length,0);
  assert.ok(restoreGame(snapshotGame()));
  state.shot!.age=.22;
  assert.deepEqual(resolveEchoes()[0].hits.map(h=>h.damage),[3,3,3]);
  assert.equal(resolveEchoes().length,0);
});
test('千丝灯瀑每列只取离门最近的两只，触发者在更后排时不受直击',()=>{
  const enemies=[1,2,3,4].flatMap(col=>[1,2,3].map(row=>target(col+'-'+row,col,row)));
  const p=light('curtain',enemies);
  const hit=impactEnemy(p.id,'2-1')!;
  assert.deepEqual(hit.hits.map(h=>[h.id,h.damage]),['1-3','1-2','2-3','2-2','3-3','3-2'].map(id=>[id,6]));
  assert.equal(hit.damage,0);
});
test('并蒂流星两梭分别追不同的一百六十内邻敌，续局保留锁定及各五点伤害',()=>{
  const a=target('a',2,2),b=target('b',1,2),c=target('c',3,2),d=target('d',5,2);
  const p=light('braid',[a,b,c,d]);
  Object.assign(p,enemyPoint(a));
  const hit=impactEnemy(p.id,a.id)!;
  assert.equal(hit.damage,7);
  assert.deepEqual(hit.children.map(q=>q.targetId),['b','c']);
  assert.ok(restoreGame(snapshotGame()));
  for(const q of [...state.shot!.projectiles]){
    assert.ok(steerProjectile(q,content.rules.step));
    assert.equal(impactEnemy(q.id,q.targetId!)!.damage,5);
  }
});

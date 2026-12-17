import test from 'node:test';
import assert from 'node:assert/strict';
import { miss } from './fixture.ts';
import { content } from '../src/data.ts';
import { state } from '../src/state.ts';
import { enemyPoint, fireShot, newRun, simulateShot, trajectoryInfo } from '../src/rules.ts';
import { formationAtRest, paperTarget, sightGuide, thumbBearing } from '../src/formation-sight.ts';

for(const sideStep of [false,true]) {
  test(sideStep?'首领横移和下压都到格后才可追射':'余弹用尽，前排纸兽到格后才可追射',()=>{
    newRun(1);
    const species=sideStep?content.bosses.B5:content.enemies.J;
    const enemy={id:'front-rank',kind:species.id,col:sideStep?1:2,row:6,hp:60,maxHp:60,armor:0,
      ...(sideStep?{intent:{kind:'step' as const,col:2}}:{})};
    state.enemies=[enemy];state.ammo=1;
    let feet=enemyPoint(enemy);
    miss();
    const atRest=()=>formationAtRest(state.enemies,enemyPoint,()=>feet);
    const cell=enemyPoint(enemy);
    assert.equal(enemy.row,7);assert.equal(enemy.col,2);
    const angle=Math.atan2(cell.x-content.rules.originX,content.rules.originY-cell.y)*180/Math.PI;
    const follow=()=>atRest()?fireShot(angle):null;
    assert.equal(follow(),null);
    feet={x:feet.x,y:(feet.y+cell.y)/2};
    assert.equal(follow(),null);assert.equal(state.ammoSpent,1);
    if(sideStep){feet.y=cell.y;assert.equal(follow(),null);}
    feet=cell;
    assert.ok(follow());simulateShot();
    assert.ok(enemy.hp<60);assert.equal(state.ammoSpent,2);
  });
}
test('小幅横拖逐步偏转，拖回起点复原，长拖沿手指方向出射',()=>{
  const start=-59;
  const slight=thumbBearing(start,5,0),more=thumbBearing(start,12,0);
  assert.ok(start<slight && slight<more && more<0);
  assert.ok(Math.abs(thumbBearing(start,0,0)-start)<.001);
  assert.equal(thumbBearing(start,0,-80),0);
  assert.equal(thumbBearing(start,80,-80),45);
});

test('只给可见的确定落点标纸角，短线、风车、响廊或退场不能预告命中',()=>{
  newRun(15);
  const ray=trajectoryInfo(-11,content.rules.previewReflections,360);
  const marked=paperTarget(ray,state.enemies);
  assert.ok(marked && marked.id===ray.enemyId);
  assert.equal(paperTarget(trajectoryInfo(-11,content.rules.previewReflections,320),state.enemies),undefined);
  assert.equal(paperTarget({...ray,dynamic:true},state.enemies),undefined);
  assert.equal(paperTarget({...ray,entry:true},state.enemies),undefined);
  assert.equal(paperTarget(ray,[{...marked,hp:0}]),undefined);
});

test('穿檐金线起手转向，寻檐哨只在首碰后转向',()=>{
  newRun(15);
  const wave=content.waves[10];
  state.enemies=wave.formation.flatMap((line,depth)=>[...line].flatMap((kind,col)=>kind==='.'?[]:[
    {id:kind+depth+col,kind,col,row:wave.frontRow-depth,hp:60,maxHp:60,armor:0}
  ]));
  const direct=trajectoryInfo(-48,content.rules.previewReflections,360);
  assert.equal(direct.enemyId,'X00');
  assert.equal(paperTarget(sightGuide(direct,'needle'),state.enemies),undefined);
  assert.equal(paperTarget(sightGuide(direct,'whistle'),state.enemies)?.id,'X00');
  const bank={...direct,points:[direct.points[0],{x:175,y:620},direct.points[1]]};
  assert.equal(sightGuide(bank,'whistle').dynamicFrom,1);
  assert.equal(paperTarget(sightGuide(bank,'whistle'),state.enemies),undefined);
  assert.equal(direct.dynamicFrom,-1);
});

test('风车扫过的整片范围不标必达，首街左二仍可瞄准并击中',()=>{
  newRun(15);
  state.rotorAngle=78.8;
  const ray=trajectoryInfo(4,content.rules.previewReflections,360);
  assert.ok(ray.enemyId && !ray.dynamic);
  assert.equal(paperTarget(sightGuide(ray,state.selectedTube),state.enemies),undefined);
  const clear=trajectoryInfo(-11,content.rules.previewReflections,360);
  const enemy=paperTarget(sightGuide(clear,state.selectedTube),state.enemies);
  assert.equal(enemy?.col,1);
  const hp=enemy!.hp;
  assert.ok(fireShot(-11));simulateShot();
  assert.ok(enemy!.hp<hp);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { miss } from './fixture.ts';
import { content } from '../src/data.ts';
import { state } from '../src/state.ts';
import { enemyPoint, fireShot, newRun, simulateShot } from '../src/rules.ts';
import { formationAtRest, thumbBearing } from '../src/formation-sight.ts';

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

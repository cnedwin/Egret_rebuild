import test from 'node:test';
import assert from 'node:assert/strict';
import {nextMenuTarget} from '../src/menu-navigation.ts';

test('发车上移选中赛程图，向下回发车；同排左右可到整备或重开',()=>{
  const grid=[{x:842,y:42},{x:399,y:429},{x:591,y:429},{x:824,y:429},{x:480,y:506}];
  assert.equal(nextMenuTarget(grid,3,0,-1),0);
  assert.equal(nextMenuTarget(grid,0,0,1),3);
  assert.equal(nextMenuTarget(grid,3,-1,0),2);
  assert.equal(nextMenuTarget(grid,2,-1,0),1);
  assert.equal(nextMenuTarget(grid,1,0,1),4);
});
test('领奖台三项按画面次序左右选择，两端继续向外时保留焦点',()=>{
  const buttons=[{x:151,y:489},{x:448,y:489},{x:811,y:489}];
  assert.equal(nextMenuTarget(buttons,0,-1,0),0);
  assert.equal(nextMenuTarget(buttons,0,1,0),1);
  assert.equal(nextMenuTarget(buttons,1,1,0),2);
  assert.equal(nextMenuTarget(buttons,2,1,0),2);
  assert.equal(nextMenuTarget(buttons,2,-1,0),1);
});

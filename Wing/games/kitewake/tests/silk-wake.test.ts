import test from 'node:test';
import assert from 'node:assert/strict';
import {createSilkWake} from '../src/silk-wake.ts';

test('弯后的彩尾沿实际行车折线取样，左右两束分居旧车轴两侧',()=>{
  const line=createSilkWake();
  line.record({x:0,y:1,z:0,yaw:0});
  line.record({x:0,y:1,z:3,yaw:0});
  line.record({x:2,y:1,z:3,yaw:Math.PI/2});
  assert.deepEqual(line.point(3,-.8,.3),{x:-.8,y:1.3,z:2});
  assert.deepEqual(line.point(3,.8,.3),{x:.8,y:1.3,z:2});
});

test('首次放火或远距救援后立即从当前后轴出丝，尾迹不连向旧位置',()=>{
  const line=createSilkWake();
  line.record({x:0,y:1,z:0,yaw:0});
  assert.deepEqual(line.point(4,.9,.25),{x:.9,y:1.25,z:-4});
  line.record({x:24,y:2,z:13,yaw:Math.PI/2});
  const tail=line.point(4,.9,.25);
  assert.ok(Math.abs(tail.x-20)<1e-9 && Math.abs(tail.z-12.1)<1e-9);
  assert.equal(tail.y,2.25);
});

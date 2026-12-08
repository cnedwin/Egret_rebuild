import './fixture.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {salvoPose,signatureTiming,wickBeat,weaveFrame,wickFrame} from '../src/signature-timing.ts';

test('满响光沿触点扫过才逐个起跳，最远纸兽也在礼花开放前完整悬停',()=>{
  const arrivals=[0,.06,.12,.18,.24,signatureTiming().sweep];
  assert.equal(salvoPose(.05,arrivals[4]).lift,0);
  assert.ok(salvoPose(.05,arrivals[0]).lift>0);
  for(const arrival of arrivals) {
    const peak=salvoPose(.54,arrival);
    assert.equal(peak.alpha,1);assert.equal(peak.lift,1);
    assert.deepEqual(salvoPose(.81,arrival),peak);
    assert.ok(signatureTiming().firstCrown>.81);
    assert.ok(salvoPose(1.17,arrival).done);
  }
});

test('进化竹近撞收弹后，首发灯色仍亮满1.12秒；停表不耗时，下一枚成品首发重新亮满',()=>{
  const beat=wickBeat();
  beat.strike('canopy');beat.step(.015);
  assert.equal(beat.current(),'canopy');
  beat.step(0);beat.step(1.10);
  assert.equal(beat.current(),'canopy');
  beat.step(.006);assert.equal(beat.current(),undefined);
  assert.equal(beat.remaining(),0);
  beat.strike('needle');beat.step(1.1);
  assert.equal(beat.current(),'needle');
  beat.step(.03);assert.equal(beat.current(),undefined);
});

test('减少动态效果时纸兽不起跳、双芯静止，合花照常显形，首发灯同帧全亮',()=>{
  const {rise,weave,reveal,fullWicks}=signatureTiming();
  assert.ok(salvoPose(rise/2,0).lift>0);
  assert.equal(salvoPose(rise/2,0,true).lift,0);
  const moving=weaveFrame(weave/2,false),calm=weaveFrame(weave/2,true);
  assert.ok(moving.moving && moving.end<1);
  assert.deepEqual([calm.moving,calm.start,calm.end],[false,0,1]);
  assert.equal(calm.reveal,moving.reveal);
  assert.ok(weaveFrame(weave+reveal/2,true).reveal>0);
  const first=wickFrame(true,true,fullWicks,true);
  assert.deepEqual(first,wickFrame(true,true,0,true));
  assert.ok(first.alpha>wickFrame(false,false,0,true).alpha);
  assert.equal(first.scale,1);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import './fixture.ts';
import {content} from '../src/data.ts';
import {firstFlightPace} from '../src/preview-flight.ts';

test('满响、落空及未分弹的末妖命中都保留双节跳的首次分裂演示',()=>{
  const shown=new Set<string>(), pace=firstFlightPace(shown);
  const twin=content.tubes.twin;
  pace.begin(twin,true);
  assert.equal(pace.active(),false);
  for(const event of ['miss','last','split']){
    pace.begin(twin,false);
    assert.equal(pace.active(),true);
    assert.equal(pace.seconds(.3,10),1/30);
    if(event!=='miss')pace.impact('impact',event==='split',false,0,0);
    pace.settled();
    for(let i=0;i<4;i++)pace.frame(.1);
    assert.equal(pace.active(),true);
    pace.frame(.1);
    assert.equal(shown.has('twin'),event==='split');
  }
  pace.begin({...twin,id:'another-twin'},false);
  assert.equal(pace.active(),false);
});

test('追踪要转弯再命中，贯穿要继续飞，空鼓要等到第二响，结尾至少留 0.23 秒',()=>{
  for(const id of ['whistle','snap','rattle']){
    const shown=new Set<string>(),pace=firstFlightPace(shown);
    for(const distinctive of [false,true]){
      pace.begin(content.tubes[id],false);
      if(distinctive && id==='whistle')pace.curved();
      pace.impact('impact',false,distinctive && id==='snap',0,1);
      if(distinctive && id==='rattle')pace.impact('echo',false,false,1,1);
      pace.settled();
      for(let i=0;i<13;i++)pace.frame(1/60);
      assert.equal(pace.active(),true);
      pace.frame(1/60);
      assert.equal(shown.has(id),distinctive);
    }
  }
});

test('实弹分裂后至少展示六帧，余弹加速回收仍等待收弹与结尾停留',()=>{
  const shown=new Set<string>(),pace=firstFlightPace(shown);
  pace.begin(content.tubes.twin,false);
  pace.frame(2);
  assert.ok(pace.slowFlight());
  pace.impact('impact',true,false,0,0);
  for(let i=0;i<5;i++)pace.frame(.1);
  assert.ok(pace.slowFlight());
  pace.frame(.01);
  assert.equal(pace.slowFlight(),false);
  assert.ok(pace.active());
  assert.equal(shown.size,0);
  pace.settled();
  for(let i=0;i<5;i++)pace.frame(.05);
  assert.ok(shown.has('twin'));
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { groundWash, mountainWashes, paperRepeat } from '../src/landPigment.ts';

test('两岛地面留下干纸和湿墨的明暗范围，雪地的平均纸色更亮', () => {
  const shore:number[]=[], snow:number[]=[];
  for(let x=-24;x<=24;x+=2) for(let z=-18;z<=18;z+=2) {
    const lake=groundWash(x,z,false), temple=groundWash(x,z,true);
    assert.ok(lake>.14 && lake<=.52);
    assert.ok(temple>.28 && temple<=.65);
    shore.push(lake); snow.push(temple);
  }
  assert.ok(Math.max(...shore)-Math.min(...shore)>.24);
  assert.ok(Math.max(...snow)-Math.min(...snow)>.20);
  assert.ok(snow.reduce((a,b)=>a+b) > shore.reduce((a,b)=>a+b));
});

test('长卷之前三层山各有纵深，近山墨色深于远山，山脚晕入薄雾', () => {
  assert.equal(mountainWashes.length,3);
  for (const [i,ridge] of mountainWashes.entries()) {
    assert.ok(ridge.grey<ridge.foothill);
    if(i) {
      const previous=mountainWashes[i-1];
      assert.ok(previous.distance-previous.depth>ridge.distance);
      assert.ok(previous.grey-ridge.grey>=25);
    }
  }
});

test('长方形地形上画稿不拉伸，湖岸一幅十八米，雪坡一幅二十一米', () => {
  for (const snow of [false,true]) {
    const [u,v]=paperRepeat(89,73,11,snow);
    assert.ok(Math.abs(89/(u*11)-(snow?21:18))<1e-8);
    assert.ok(Math.abs(73/(v*11)-(snow?21:18))<1e-8);
  }
});

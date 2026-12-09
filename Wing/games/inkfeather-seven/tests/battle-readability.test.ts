import test from 'node:test';
import assert from 'node:assert/strict';
import { damageSize, noticeChannel, numberPosition } from '../src/battleReadability.ts';
import { content } from './fixture.ts';

test('读招、合笔和首领题名共用一个位置，过时读招不会在题名结束后弹出', () => {
  const channel = noticeChannel();
  channel.show('墨犬','lesson',1.8);
  channel.show('双岸开锋','evolution',1.6);
  channel.show('扑线','lesson',1.8);
  assert.equal(channel.current?.words,'双岸开锋');
  channel.show('墨渊','boss',2);
  channel.show('双岸开锋','evolution',1.6);
  channel.advance(1.9);
  assert.equal(channel.current?.words,'墨渊');
  channel.advance(.2);
  assert.equal(channel.current,undefined);
});

test('20 与 50 点伤害升一档字号，高中低画质最多显示 10、7、4 个数字', () => {
  assert.deepEqual([1,19,20,49,50,150].map(n=>damageSize(n,content.impacts)),[20,20,26,26,34,34]);
  assert.deepEqual(content.qualityTiers.map(t=>t.damageLabels),[4,7,10]);
  for (const tier of content.qualityTiers) {
    const boxes: {x:number; y:number; half:number}[] = [];
    for (let i=0;i<100;i++) {
      const spot=numberPosition(80+(i%10)*80,170+Math.floor(i/10)*75,17,
        {x:0,y:0,width:960,height:540}, boxes,tier.damageLabels);
      if (spot) boxes.push(spot);
    }
    assert.equal(boxes.length,tier.damageLabels);
    for (const [i,n] of boxes.entries()) for (const other of boxes.slice(i+1))
      assert.ok(Math.abs(n.x-other.x)>n.half+other.half || Math.abs(n.y-other.y)>62);
  }
});

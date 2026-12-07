import test from 'node:test';
import assert from 'node:assert/strict';
import {paneExposure} from '../src/assembly.ts';

test('画片自左上逐片合拢，末片在章画揭示前落入原位',()=>{
  const first=paneExposure(0,0,.30,false),last=paneExposure(4,2,.30,false);
  assert.ok(first.scale>last.scale && first.seam<last.seam);
  for(let row=0;row<5;row++) for(let col=0;col<3;col++) {
    assert.deepEqual(paneExposure(row,col,1.4,false),{scale:1,opacity:1,seam:0});
  }
});

test('减弱动态保留显影顺序，十五片玻璃从首帧起位置与大小固定',()=>{
  for(let row=0;row<5;row++) for(let col=0;col<3;col++) {
    let opacity=0;
    for(let frame=0;frame<=84;frame++) {
      const pose=paneExposure(row,col,frame/60,true);
      assert.equal(pose.scale,1);
      assert.ok(pose.opacity>=opacity);
      opacity=pose.opacity;
    }
    assert.equal(opacity,1);
  }
});

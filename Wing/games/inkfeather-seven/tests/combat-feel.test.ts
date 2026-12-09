import test from 'node:test';
import assert from 'node:assert/strict';
import { adaptiveTier, battleLayers, impactFor, strikeWindows } from '../src/combatFeel.ts';
import { makeEvent } from '../src/combat.ts';
import { content } from './fixture.ts';

test('100 ms windows preserve each target sum and choose the strongest individual hit for camera impact', () => {
  const windows=strikeWindows(content.rules.hitWindowSeconds), labels:number[][]=[], impacts:number[]=[];
  const drain=(at:number)=>windows.flush(at,e=>labels.push([e.id,e.amount]),n=>impacts.push(n));
  const hit=(at:number,id:number,n:number)=>windows.hit(makeEvent('hit',{x:id,z:0},id,n),at);
  hit(0,1,15); hit(.04,2,12); hit(.06,1,56);
  drain(.099);
  assert.deepEqual([labels,impacts],[[],[]]);
  drain(.101);
  assert.deepEqual(labels,[[1,71]]);
  assert.deepEqual(impacts,[56]);
  hit(.11,1,7); drain(.15);
  assert.deepEqual(labels,[[1,71],[2,12]]);
  drain(.22);
  assert.deepEqual(impacts,[56,7]);
  assert.deepEqual(labels.at(-1),[1,7]);
});

test('all three hit bands respect the reduced-motion ceiling', () => {
  for (const [i,row] of content.impacts.entries()) {
    const damage = content.impacts[i+1]?.damage ?? row.damage + 100;
    for (const n of [row.damage,damage-1]) {
      assert.deepEqual(impactFor(n,false,content),{shake:row.shake,freeze:row.freeze});
      assert.deepEqual(impactFor(n,true,content),{shake:0,freeze:content.rules.calmFreezeSeconds});
    }
  }
});

test('combat music responds independently to local horde and chain, holding the layer for two quiet seconds', () => {
  const {musicNearby, musicHoldSeconds} = content.rules, combo = content.rules.comboThresholds[1];
  const mix=battleLayers(content.rules);
  assert.equal(mix(.01,musicNearby-1,combo-1,combo),false);
  assert.equal(mix(.02,musicNearby,0,combo),true);
  assert.equal(mix(musicHoldSeconds-.01,0,0,combo),true);
  assert.equal(mix(.01,0,combo,combo),true);
  assert.equal(mix(musicHoldSeconds-.01,0,0,combo),true);
  assert.equal(mix(.02,0,0,combo),false);
});

test('continuous frame pressure lowers one quality tier at a time and healthy frames recover more slowly', () => {
  const tiers = content.qualityTiers, rules = content.rules;
  const highest=tiers.length-1, governor=adaptiveTier(highest,rules);
  assert.ok(highest >= 2 && rules.qualityDropMs > rules.qualityRiseMs && rules.qualityRiseSeconds > rules.qualityDropSeconds);
  for (const [i,tier] of tiers.entries()) {
    assert.ok(tier.pixelRatio>0 && tier.reflectionSize>0 && tier.reflectionInterval>0 && tier.particles>0 && tier.damageLabels>0);
    if (!i) continue;
    const prior=tiers[i-1];
    assert.ok(tier.pixelRatio>prior.pixelRatio && tier.reflectionSize>prior.reflectionSize);
    assert.ok(tier.reflectionInterval<prior.reflectionInterval && tier.particles>prior.particles && tier.damageLabels>prior.damageLabels);
  }
  const phone = adaptiveTier(0,rules,0);
  for (let i=0;i<rules.qualityRiseSeconds*100;i++) phone.update(10);
  assert.equal(phone.index,0);
  const slow=rules.qualityDropMs+1, fast=rules.qualityRiseMs-1, neutral=(rules.qualityDropMs+rules.qualityRiseMs)/2;
  const dropFrames=Math.ceil(rules.qualityDropSeconds*1000/slow), riseFrames=Math.ceil(rules.qualityRiseSeconds*1000/fast);
  const feed=(ms:number,count:number)=>{ for(let i=0;i<count;i++) governor.update(ms); };
  feed(slow,dropFrames-1); feed(neutral,1);
  for (let i=highest;i>0;i--) {
    feed(slow,dropFrames-1); assert.equal(governor.index,i);
    feed(slow,1); assert.equal(governor.index,i-1);
  }
  for(let i=0;i<highest;i++) {
    feed(neutral,riseFrames); assert.equal(governor.index,i);
    feed(fast,riseFrames-1); assert.equal(governor.index,i);
    feed(fast,1); assert.equal(governor.index,i+1);
  }
});

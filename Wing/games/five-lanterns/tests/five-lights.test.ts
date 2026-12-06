import './project-data.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { generationCue, glowOpacity, lastGateCue } from '../src/light-cue.ts';
import { castCard, claimReward, startRun } from '../src/rules.ts';
import { state } from '../src/state.ts';
import { cardOf, stageCount, tuning } from '../src/data.ts';
import { winHere } from './journey-fixture.ts';

test('前两关胜利只领奖，末关最后一击才亮渡灯，减少动态时改为柔光',()=>{
  startRun(31);
  for(let i=0;i<stageCount();i++) {
    assert.equal(lastGateCue(state,'foe',state.foe.hp,false),null);
    winHere();
    const final=i===stageCount()-1;
    assert.equal(lastGateCue(state,'foe',state.foe.hp,false),final ? 'ferry-lamps' : null);
    assert.equal(lastGateCue(state,'foe',state.foe.hp,true),final ? 'ferry-glow' : null);
    if(!final) assert.ok(claimReward(state.rewardOptions[0]));
  }
  assert.equal(lastGateCue(state,'foe',1,false),null,'多段伤害的前一击');
  assert.equal(lastGateCue(state,'player',0,false),null);
});

test('末关遭反击而落败时不亮渡灯',()=>{
  startRun(32);
  while(state.stageIndex<stageCount()-1) {
    winHere();
    assert.ok(claimReward(state.rewardOptions[0]));
  }
  state.player.hand=['spark'];
  state.player.energy.fill(tuning.energyCap);
  state.player.hp=1;
  state.foe.block=1;
  state.foe.counter=1;
  state.foe.hp=1;
  assert.ok(castCard(0));
  assert.equal(state.outcome,'lost');
  assert.equal(state.foe.hp,0);
  assert.equal(lastGateCue(state,'foe',state.foe.hp,false),null);
});

function pair(first:string, next:string) {
  startRun(3);
  state.player.hand=[first,next];
  state.player.tempHand=[false,false];
  state.player.energy.fill(tuning.energyCap);
  assert.equal(generationCue(castCard(0)!.generationFrom,false),null);
  return castCard(0)!;
}

test('火生土亮五行环，护盾牌也触发；火接金两种动态设置都不触发',()=>{
  const link=pair('spark','rampart');
  assert.equal(link.preview.generating,false);
  assert.deepEqual(generationCue(link.generationFrom,false),
    {kind:'rings',seconds:1.04,from:cardOf('spark')!.elem});
  const unrelated=pair('spark','shear');
  for(const reduced of [false,true]) assert.equal(generationCue(unrelated.generationFrom,reduced),null);
});

test('减少动态效果时相生只起一次柔光，0.32 秒内由暗至亮再消退',()=>{
  const link=pair('rampart','shear');
  assert.ok(link.preview.generating);
  const cue=generationCue(link.generationFrom,true)!;
  assert.deepEqual(cue,{kind:'glow',seconds:.32});
  const samples=Array.from({length:9},(_,i)=>glowOpacity(cue.seconds*i/8));
  assert.equal(samples[0],0);
  assert.equal(samples[4],.14);
  assert.equal(samples[8],0);
  for(let i=1;i<samples.length;i++)
    assert.ok(i<=4 ? samples[i]>samples[i-1] : samples[i]<samples[i-1]);
  assert.equal(glowOpacity(cue.seconds*2),0);
});

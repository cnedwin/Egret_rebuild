// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const [file,mode]=process.argv.slice(2);
if (!file || (mode!==undefined && mode!=='--pilot') || process.argv.length>4)
  throw Error('Usage: node check-full-playtest.mjs <app-private-receipt.json> [--pilot]');
const pilot=mode==='--pilot';
const data=JSON.parse(readFileSync(file,'utf8'));
assert.equal(data.schemaVersion,pilot?1:2); assert.equal(data.seed,4);
assert.equal(data.status,'passed');
assert.equal(data.inputSource,'Original test player through the production logical touch controls');
assert.equal(data.manualContacts,0,'unattended route must record any external interaction separately');
assert.ok(data.contacts.down>100 && data.contacts.up>100 && data.contacts.move>100);
assert.equal(data.contacts.down,data.contacts.up+data.contacts.cancel,'every logical finger has ended');
assert.ok(data.sceneCaptures>=data.playFrames && data.playFrames>500);
const stages=new Map(data.milestones.map(row=>[row.id,row]));
for (const tier of [1,2]) {
  const get=stage=>stages.get('tier'+tier+'-'+stage);
  assert.equal(get('start').tier,tier);
  assert.equal(get('party2').party,2);
  assert.equal(get('gate').stage,'gate');
  for (const phase of [1,2]) {
    const boss=get('boss'+phase);
    assert.equal(boss.stage,'boss'); assert.equal(boss.bossPhase,phase);
    assert.ok(boss.bossHp>0);
    assert.ok(phase===1 ? boss.bossHp>boss.bossMax/2 : boss.bossHp<=boss.bossMax/2);
  }
  const win=get('clear');
  assert.equal(win.screen,'result'); assert.equal(win.bossHp,0); assert.equal(win.bossState,'dead');
  assert.equal(win.unlocked,tier+1); assert.match(win.mark,/^[甲乙丙丁]$/);
}
if (!pilot) {
  const rematch=stages.get('rematch-start');
  assert.ok(rematch,'An actual post-clear temple rematch must start');
  assert.deepEqual(rematch.loadout,stages.get('tier2-boss1').loadout,'the original doorway loadout survived both tiers');
  assert.equal(rematch.tier,2);
  assert.equal(rematch.stage,'gate');
  const first=stages.get('rematch-boss1'),second=stages.get('rematch-boss2'),won=stages.get('rematch-clear');
  assert.ok(first.bossPhase===1 && first.bossHp>first.bossMax/2);
  assert.ok(second.bossPhase===2 && second.bossHp>0 && second.bossHp<=second.bossMax/2);
  assert.ok(won.screen==='result' && won.bossHp===0 && won.bossState==='dead');
  assert.ok(!won.climbAvailable);
  assert.deepEqual(data.rematchProgressAfter,data.rematchProgressBefore);
  assert.equal(data.rematchProgressAfter.open,3);
}
assert.equal(stages.get('yard-start').tier,1);
for (let wave=1;wave<=8;wave++) assert.equal(stages.get('yard-wave'+wave).wave,wave);
const over=stages.get('yard-over');
assert.equal(over.screen,'result');assert.ok(over.over && over.heroHp===0 && over.wave>=8);
assert.equal(over.bestWave,over.wave);
assert.equal(data.savedProgress.open,3); assert.equal(data.savedProgress.wave,over.wave);
assert.deepEqual(data.savedProgress.marks,{'1':stages.get('tier1-clear').mark,'2':stages.get('tier2-clear').mark});
for(let i=1;i<data.milestones.length;i++) {
  assert.ok(data.milestones[i].frame>=data.milestones[i-1].frame);
}
console.log(pilot?'Historical pilot: two campaign clears and survival wave '+over.wave:
  'Two campaign clears, a separately completed ungraded temple rematch and survival wave '+over.wave+'.');

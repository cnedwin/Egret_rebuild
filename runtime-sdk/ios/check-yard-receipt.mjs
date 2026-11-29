// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {parseArgs} from 'node:util';

const {positionals:[file],values:{screen}}=parseArgs({allowPositionals:true,options:{screen:{type:'string'}}});
const receipt=JSON.parse(await readFile(file,'utf8'));
const firstSlots=[1,200,201,202,208,209,210,216,217,218];
const shieldSlots=[224,225,226];
const empty={pages:0,color:0,linear:0,meshes:0};

function checkResources(counts,pages,color,linear) {
  assert.deepEqual([counts.pages,counts.color,counts.linear],[pages,color,linear]);
  assert.ok(counts.meshes>0 && counts.meshes<=64,'live Metal meshes');
}

if (screen) {
  const {PNG}=await import('pngjs');
  const png=PNG.sync.read(await readFile(screen));
  const {viewport:[left,top,width,height],patch:{x,y,rgb,control,pixels}}=receipt;
  assert.ok(width>0 && height>0 && pixels>=20);
  const sum=[0,0,0];
  for (let dy=-2;dy<=2;dy++) for (let dx=-2;dx<=2;dx++) {
    const sx=Math.floor(png.width*(left+width*(x+dx+0.5)/768));
    const sy=Math.floor(png.height*(top+height*(y+dy+0.5)/432));
    assert.ok(sx>=0 && sy>=0 && sx<png.width && sy<png.height);
    const addr=(sy*png.width+sx)*4;
    for (let c=0;c<3;c++) sum[c]+=png.data[addr+c];
  }
  const actual=sum.map(n=>n/25);
  const matches=color=>color.every((v,i)=>Math.abs(v-rgb[i])<=18);
  assert.ok(!matches(control),'Negative control must distinguish the recolored shield');
  assert.ok(matches(actual),'Composited shield differs at '+x+','+y+'; actual '+actual+', expected '+rgb);
} else {
  assert.equal(receipt.status,'passed',JSON.stringify(receipt));
  assert.equal(receipt.profile,'yard-chain');
  assert.ok(receipt.metalDevice && receipt.drawableSubmitted);
  const {yard,encounterReceipt:game,nativeAssetReads,duelNativeClose}=receipt;
  checkResources(yard.initial,10,3,6);
  checkResources(yard.partyTwo,13,4,8);
  checkResources(yard.restored,13,4,8);
  checkResources(yard.restart,10,3,6);
  assert.deepEqual(yard.retiredGeneration,empty);
  assert.equal(yard.lifecycle.enteredBackground,true);
  assert.equal(yard.lifecycle.becameActive,true);
  assert.equal(yard.lifecycle.gpuWorkScheduled,true,
    'The last committed Metal command must be scheduled before suspending the renderer');
  assert.ok(yard.lifecycle.pid>0);
  assert.deepEqual(yard.lifecycle.released,empty);
  assert.deepEqual(duelNativeClose,{before:yard.restart,after:empty});
  assert.deepEqual(yard.secondPages,[...firstSlots,...shieldSlots]);
  assert.deepEqual(yard.restartPages,firstSlots);
  assert.match(yard.pixels,/^[a-f0-9]{64}$/);
  assert.ok(yard.shieldPatch.pixels>=20 && yard.shieldIds.length>0);
  assert.ok(yard.stableFrames>1000 && yard.largestBatch>1024*1024 && yard.largestBatch<=2*1024*1024);
  for (const id of yard.shieldIds) {
    assert.ok(yard.changes.some(s=>s.tick>=1124 && s.round===1 && s.added.includes(id)),'New shield definition must cross the bridge');
    assert.ok(!yard.changes.at(-1).resident.includes(id),'Retired shield no longer resides in Metal');
  }
  assert.deepEqual([yard.changes.at(-1).flags,yard.changes.at(-1).round],[0,2]);
  assert.deepEqual([yard.choice.tick,yard.choice.phase,yard.choice.heroHp],[1060,'choice',104]);
  assert.deepEqual([yard.secondState.tick,yard.secondState.party,yard.secondState.heroHp],[1272,1,92]);
  assert.deepEqual([yard.restartState.tick,yard.restartState.round,yard.restartState.heroHp],[0,2,120]);
  assert.deepEqual(game.ownership.activeRoles,['hero','blade','bow']);
  assert.deepEqual([receipt.releasedAtlases,game.released,game.pages,game.shieldReleases,game.retiredEquipment],[1,true,10,1,3]);
  assert.deepEqual([nativeAssetReads.liveRequests,nativeAssetReads.workerOperations],[0,0]);
  const {lastRound:{encounter,hero,tick}}=game;
  assert.deepEqual([tick,hero.hp,encounter.party],[1272,92,1]);
  assert.deepEqual(encounter.boons,['parryBreath']);
  const [arrival]=encounter.arrivals;
  assert.equal(arrival.tick,1124);
  for (const key of ['hero','stage','checkpoint','boons','bag','bars','pages','coins','drops'])
    assert.deepEqual(arrival.before[key],arrival.after[key],key);
  assert.deepEqual(arrival.after.roster.filter(f=>f.party===1).map(f=>[f.kind,f.x,f.z]),
    [['shield',-1.5,-3.5],['blade',2.4,-4.2],['bow',-6.8,1.2],['bow',7,2.6]]);
  assert.deepEqual(encounter.damage.filter(hit=>hit.party===1).map(hit=>[hit.tick,hit.target,hit.before,hit.after]),
    [[1132,19,58,45],[1272,'lin',104,92]]);
}
console.log('iOS yard: '+(screen?'composited shield verified':'two parties, resource ownership, recovery, restart and close verified'));

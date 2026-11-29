// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {parseArgs} from 'node:util';
import {PNG} from 'pngjs';

const {positionals:[file,restart],values} = parseArgs({allowPositionals:true,options:{screen:{type:'string'}}});
const read = async file => JSON.parse(await readFile(file,'utf8'));
const times = [101,128,162,197,224,258];
const hp = [84,71,56,30,17,2,0];

function check(receipt) {
  const {streamDuel:run,duelReceipt:game,nativeAssetReads:reads} = receipt;
  assert.equal(receipt.status,'passed',JSON.stringify(receipt));
  assert.equal(receipt.profile,'stream-duel');
  assert.ok(receipt.metalDevice);
  assert.equal(receipt.drawableSubmitted,true);
  assert.equal(receipt.releasedAtlases,1);
  assert.deepEqual([game.tick,game.phase,game.heroHp,game.bladeHp,game.heroJoints,game.bladeJoints,game.pages,game.released],
    [303,'victory',120,0,47,19,7,true]);
  assert.deepEqual(game.events,times.map((tick,i)=>({
    tick,type:'hit',attacker:'lin',target:'blade',amount:hp[i]-hp[i+1],before:hp[i],after:hp[i+1]
  })));
  assert.ok(reads.deliveredBytes >= 3793552 + 2173584,'Both compiled models must reach the JS host');
  assert.equal(reads.liveRequests,0);
  assert.equal(reads.workerOperations,0);
  assert.equal(run.steadyFrames,303);
  assert.ok(run.largestBatch > 1024*1024 && run.largestBatch <= 2*1024*1024);
  assert.deepEqual(run.frames.map(row=>row.tick),[0,101,258,303,304,305]);
  for (const row of run.frames) {
    assert.match(row.pixels,/^[a-f0-9]{64}$/);
    assert.match(row.actorRegion,/^[a-f0-9]{64}$/);
    assert.ok(row.drawBytes > 176 && row.drawBytes < 2*1024*1024);
    const fresh = row.tick === 0 || row.tick >= 304;
    if (fresh) {
      assert.ok(row.batches >= 2 && row.batchBytes > 2*1024*1024);
      assert.ok(row.gpuUploadBytes > 2*1024*1024 && row.definitionBytes > row.gpuUploadBytes);
    } else {
      assert.deepEqual([row.batches,row.batchBytes,row.definitionBytes,row.gpuUploadBytes],[0,0,0,0]);
    }
    assert.ok(row.meshes >= new Set(row.material.drawOrder).size && row.meshes <= 64);
    assert.ok(row.material.normal >= 2 && row.material.metalRough >= 2 && row.material.skinned >= 2);
  }
  for (const key of ['baseColor','metalRough','normal','vertexTint','emissive'])
    assert.ok(run.channelPixelDifferences[key] > 0,'No fragment changed when disabling ' + key);
  assert.notEqual(run.frames[0].actorRegion,run.frames[1].actorRegion);
  assert.notEqual(run.frames[1].actorRegion,run.frames[2].actorRegion);
  for (const row of run.frames.slice(-2))
    assert.deepEqual([row.pixels,row.material.drawOrder],[run.frames[3].pixels,run.frames[3].material.drawOrder]);
  for (const c of run.screenColors.slice(1))
    assert.ok(c[3]===255 && [34,51,66].every((value,i)=>Math.abs(c[i]-value)<=2),'Expected solid game HUD: '+c);
}
const first = await read(file);
check(first);
if (restart) {
  const second = await read(restart);
  check(second);
  assert.deepEqual(second.duelReceipt,first.duelReceipt);
  assert.deepEqual(second.streamDuel,first.streamDuel);
}
if (values.screen) {
  const screen = PNG.sync.read(await readFile(values.screen));
  const [left,top,width,height] = first.screenViewport;
  for (const [i,[x,y]] of [[16,72],[145,411],[525,411]].entries()) {
    const sx=Math.floor(screen.width*(left+width*(x+0.5)/768));
    const sy=Math.floor(screen.height*(top+height*(y+0.5)/432));
    const at=4*(sy*screen.width+sx);
    const expected=first.streamDuel.screenColors[i];
    assert.ok(expected.every((v,j)=>Math.abs(screen.data[at+j]-v)<=5),'Unexpected composed pixel at '+x+','+y);
  }
}
console.log('iOS Metal streamed duel, five material channels, six hits, residency, recovery and close verified.');

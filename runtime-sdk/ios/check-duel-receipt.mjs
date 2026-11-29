// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {parseArgs} from 'node:util';

const {positionals:[file,restart],values} = parseArgs({allowPositionals:true,options:{screen:{type:'string'}}});
const read = async file => JSON.parse(await readFile(file,'utf8'));
const times = [101,128,162,197,224,258];
const hp = [84,71,56,30,17,2,0];
// The last 26-point thrust lands at 2 HP; health is clamped at zero by the original game.
const damage = [13,15,26,13,15,26];
const actorBounds = {hero:[394,96,548,280], swordsman:[177,320,431,373]};

function check(receipt) {
  const {streamDuel:run,duelReceipt:game,nativeAssetReads:reads} = receipt;
  assert.equal(receipt.status,'passed',JSON.stringify(receipt));
  assert.equal(receipt.profile,'stream-duel');
  assert.ok(receipt.metalDevice);
  assert.equal(receipt.drawableSubmitted,true);
  assert.equal(receipt.releasedAtlases,1);
  assert.deepEqual(receipt.duelNativeClose,{
    before:{pages:7,color:2,linear:4,meshes:8},after:{pages:0,color:0,linear:0,meshes:0}
  });
  assert.deepEqual([game.tick,game.phase,game.heroHp,game.bladeHp,game.heroJoints,game.bladeJoints,game.pages,game.released],
    [303,'victory',120,0,47,19,7,true]);
  assert.deepEqual(game.events,times.map((tick,i)=>({
    tick,type:'hit',attacker:'lin',target:'blade',amount:damage[i],before:hp[i],after:hp[i+1]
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
  for (const [role,[x0,y0,x1,y1]] of Object.entries(actorBounds)) {
    const tiles=run.screenActors[role];
    assert.equal(tiles.length,3,role);
    for (const [index,[x,y,...rgb]] of tiles.entries()) {
      assert.ok(Number.isInteger(x) && x>=x0 && x+8<=x1 && Number.isInteger(y) && y>=y0 && y+8<=y1);
      assert.ok(tiles.slice(0,index).every(([sx,sy])=>Math.abs(x-sx)>=20 || Math.abs(y-sy)>=20));
      assert.ok(rgb.length===3 && rgb.every(c=>Number.isInteger(c) && c>=0 && c<=255));
      assert.ok(rgb.some((value,i)=>Math.abs(value-run.screenColors[0][i])>=36),role+' blends into the background');
    }
  }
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
  const {PNG}=await import('pngjs');
  const screen = PNG.sync.read(await readFile(values.screen));
  const [left,top,width,height] = first.screenViewport;
  function pixel(x,y) {
    const sx=Math.floor(screen.width*(left+width*(x+0.5)/768));
    const sy=Math.floor(screen.height*(top+height*(y+0.5)/432));
    const at=4*(sy*screen.width+sx);
    return screen.data.subarray(at,at+4);
  }
  for (const [i,[x,y]] of [[16,72],[145,411],[525,411]].entries()) {
    const expected=first.streamDuel.screenColors[i];
    assert.ok(expected.every((v,j)=>Math.abs(pixel(x,y)[j]-v)<=5),'Unexpected composed pixel at '+x+','+y);
  }
  function verifyFighter(role, samplePixel) {
    const tiles=first.streamDuel.screenActors[role];
    let matches=0;
    for (const [x,y,...expected] of tiles) {
      const sum=[0,0,0];
      for (let dy=0; dy<8; dy++) for (let dx=0; dx<8; dx++) {
        const color=samplePixel(x+dx,y+dy);
        sum.forEach((_,i)=>{sum[i]+=color[i];});
      }
      if (expected.every((v,i)=>Math.abs(sum[i]/64-v)<=14)) matches++;
    }
    assert.ok(matches>=2,'Missing composed '+role+' ('+matches+'/3 tiles match)');
  }
  for (const [role,[x0,y0,x1,y1]] of Object.entries(actorBounds)) {
    verifyFighter(role,pixel);
    // A dropped fighter must fail even if the other fighter, both HUD controls and the clear still match.
    const masked=(x,y)=>x>=x0 && x<x1 && y>=y0 && y<y1 ? first.streamDuel.screenColors[0] : pixel(x,y);
    assert.throws(()=>verifyFighter(role,masked),{code:'ERR_ASSERTION'});
  }
}
console.log('iOS Metal streamed duel, five material channels, six hits, residency, recovery and close verified.');

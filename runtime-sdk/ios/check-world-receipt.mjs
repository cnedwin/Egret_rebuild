// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {parseArgs} from 'node:util';
import {PNG} from 'pngjs';

function closeColor(actual, expected, tolerance) {
  return actual.length === 4 && actual[3] === 255 &&
    expected.every((channel,index) => Math.abs(channel - actual[index]) <= tolerance);
}
function saturated(color, channel) {
  return color[3] === 255 && color[channel] > 100 &&
    [0,1,2].filter(index => index !== channel).every(index => color[channel] - color[index] >= 50);
}
function check(receipt) {
  assert.equal(receipt.status,'passed',JSON.stringify(receipt));
  assert.equal(receipt.profile,'portable-world3d');
  assert.ok(receipt.metalDevice);
  assert.equal(receipt.drawableSubmitted,true);
  assert.equal(receipt.releasedAtlases,1);
  assert.equal(receipt.missingPageCode,2);
  assert.equal(receipt.wrongPageUsageCode,2);
  assert.equal(receipt.restoredPixelsMatch,true);
  assert.match(receipt.pixelsBefore,/^[a-f0-9]{64}$/);
  assert.match(receipt.pixelsAfter,/^[a-f0-9]{64}$/);
  assert.notEqual(receipt.pixelsBefore,receipt.pixelsAfter);
  const [before,after] = receipt.worldSamples;
  for (const frame of [before,after]) {
    assert.equal(frame.length,6);
    assert.ok(closeColor(frame[0],[18,24,38],2),'sRGB clear ' + frame[0]);
    assert.ok(closeColor(frame[1],[243,160,81],2),'2D HUD ' + frame[1]);
    assert.ok(closeColor(frame[5],[243,160,81],2),'HUD over geometry ' + frame[5]);
  }
  assert.ok(saturated(before[2],0),'front textured mesh must win depth: ' + before[2]);
  assert.ok(saturated(before[3],2),'rear mesh outside overlap: ' + before[3]);
  assert.ok(saturated(before[4],1),'second texel region of front mesh: ' + before[4]);
  assert.ok(saturated(after[2],2),'touch must uncover the rear mesh: ' + after[2]);
}
const {positionals:[file,restartFile],values} = parseArgs({
  allowPositionals:true,options:{'model-manifest':{type:'string'}}
});
const model = values['model-manifest'] &&
  JSON.parse(await readFile(values['model-manifest'],'utf8'))['gate.egret-model'];
if (values['model-manifest']) assert.ok(model?.bytes > 256*1024,'Missing multi-chunk model in packaged manifest');
function checkModel(receipt) {
  const {assetReceipt: game,nativeAssetReads: host} = receipt;
  const parts = Math.ceil(model.bytes / 65536);
  assert.deepEqual(game,{
    model:'gate.egret-model',canceledAt:131072,bytes:model.bytes,chunks:parts,
    vertices:9409,indices:55296,pages:1,disposed:true
  });
  assert.equal(host.chunkStreams,2);
  assert.equal(host.deliveredParts,parts + 2);
  assert.equal(host.deliveredBytes,model.bytes + game.canceledAt);
  assert.equal(host.canceledPulls,1);
  assert.equal(host.lateResults,1);
  assert.equal(host.liveRequests,0);
  assert.equal(host.workerOperations,0);
}
const first = JSON.parse(await readFile(file,'utf8'));
check(first);
if (model) checkModel(first);
if (restartFile) {
  const reopened = JSON.parse(await readFile(restartFile,'utf8'));
  check(reopened);
  if (model) checkModel(reopened);
  assert.deepEqual(reopened.worldSamples,first.worldSamples);
}
const screenshot = PNG.sync.read(await readFile(path.join(path.dirname(file),'screen.png')));
const [left,top,width,height] = first.screenViewport;
const points = [[2,2],[10,10],[80,60]];
for (const [i,[x,y]] of points.entries()) {
  const sx = Math.floor(screenshot.width*(left + width*(x+0.5)/160));
  const sy = Math.floor(screenshot.height*(top + height*(y+0.5)/120));
  const offset = (sy*screenshot.width + sx)*4;
  const actual = [...screenshot.data.subarray(offset,offset+4)];
  assert.ok(closeColor(actual,first.worldSamples[1][i].slice(0,3),5),
    'Unexpected composed World3D pixel at ' + x + ',' + y + ': ' + actual);
}
console.log('iOS Metal indexed textured World3D, depth, HUD, stage touch, page retirement and recovery verified.');
if (model) console.log('Packaged model bytes, chunks, native reader retirement and complete retry verified.');

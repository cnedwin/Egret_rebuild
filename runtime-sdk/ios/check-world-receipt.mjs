// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile, writeFile} from 'node:fs/promises';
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
  assert.equal(receipt.profile,skin ? 'portable-skin' : 'portable-world3d');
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
    assert.equal(frame.length,skin ? 5 : 6);
    assert.ok(closeColor(frame[0],[18,24,38],2),'sRGB clear ' + frame[0]);
    assert.ok(closeColor(frame[1],[243,160,81],2),'2D HUD ' + frame[1]);
    if (!skin) assert.ok(closeColor(frame[5],[243,160,81],2),'HUD over geometry ' + frame[5]);
  }
  if (skin) {
    assert.ok(saturated(before[2],0) && saturated(after[2],0),'root must remain anchored and textured');
    assert.ok(saturated(before[3],1) && saturated(after[3],2),'neutral green tip must uncover blue geometry');
    assert.ok(saturated(before[4],2) && saturated(after[4],1),'bent green tip must cover blue geometry');
    return;
  }
  assert.ok(saturated(before[2],0),'front textured mesh must win depth: ' + before[2]);
  assert.ok(saturated(before[3],2),'rear mesh outside overlap: ' + before[3]);
  assert.ok(saturated(before[4],1),'second texel region of front mesh: ' + before[4]);
  assert.ok(saturated(after[2],2),'touch must uncover the rear mesh: ' + after[2]);
}
const {positionals:[file,restartFile],values} = parseArgs({
  allowPositionals:true,options:{'model-manifest':{type:'string'},'skin-manifest':{type:'string'}}
});
const skin = values['skin-manifest'] && JSON.parse(await readFile(values['skin-manifest'],'utf8'));
const skinPoints = [[2,2],[10,10],[66,67],[102,67],[102,43]];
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
async function checkSkin(receipt, file, restart) {
  assert.equal(receipt.frameIndex,7);
  assert.match(receipt.neutralPacket,/^[a-f0-9]{64}$/);
  assert.match(receipt.bentPacket,/^[a-f0-9]{64}$/);
  assert.notEqual(receipt.neutralPacket,receipt.bentPacket);
  assert.deepEqual(receipt.skinReceipt,{bones:2,clips:1,vertices:6,indices:12,pages:1,pose:'bent',disposed:true});
  assert.deepEqual(Object.keys(skin),['pennant.egret-model']);
  const size = skin['pennant.egret-model'].bytes;
  assert.ok(Number.isSafeInteger(size) && size > 0);
  const reads = receipt.nativeAssetReads;
  assert.equal(reads.chunkStreams,1);
  assert.equal(reads.deliveredBytes,size);
  assert.equal(reads.deliveredParts,Math.ceil(size/65536));
  assert.equal(reads.liveRequests,0);
  assert.equal(reads.workerOperations,0);
  const rows = receipt.residentFrames;
  assert.deepEqual(rows.map(row=>row.tick),[20,21,22,23,24,25]);
  assert.deepEqual(rows.map(row=>row.definitions),[2,0,0,1,0,2]);
  const [initial,camera,pose,edited,recovered,reopened] = rows;
  assert.equal(initial.pixels,receipt.pixelsAfter);
  assert.equal(initial.packetBytes,initial.fullBytes);
  assert.ok(initial.uploadedBytes > 0);
  // The packet carries a 12-byte definition header per actual mesh upload.
  assert.equal(initial.acceptedGeometryBytes,initial.uploadedBytes + 24);
  for (const row of [camera,pose]) {
    assert.equal(row.acceptedGeometryBytes,0);
    assert.equal(row.uploadedBytes,0);
    assert.equal(row.fullBytes-row.packetBytes+4,initial.acceptedGeometryBytes);
  }
  assert.ok(saturated(initial.cameraPixel,2) && closeColor(camera.cameraPixel,[18,24,38],2));
  assert.notEqual(pose.pixels,camera.pixels,'pose-only delta must change the image');
  assert.ok(saturated(pose.geometryPixel,2) && closeColor(edited.geometryPixel,[18,24,38],2));
  assert.ok(edited.uploadedBytes > 0 && edited.uploadedBytes < initial.uploadedBytes);
  assert.equal(edited.acceptedGeometryBytes,edited.uploadedBytes+12);
  assert.equal(edited.fullBytes-edited.packetBytes+4,initial.acceptedGeometryBytes-edited.acceptedGeometryBytes);
  for (const row of rows) {
    assert.equal(row.fullBytes,initial.fullBytes);
    assert.equal(row.recoveryBytes,row === recovered ? row.fullBytes : 0);
  }
  assert.equal(recovered.packetBytes,camera.packetBytes);
  assert.equal(reopened.packetBytes,reopened.fullBytes);
  for (const row of [recovered,reopened]) {
    assert.equal(row.pixels,edited.pixels);
    assert.equal(row.uploadedBytes,initial.uploadedBytes);
    assert.equal(row.acceptedGeometryBytes,initial.acceptedGeometryBytes);
  }
  for (const [index,pose] of ['neutral','bent'].entries()) {
    const stem = path.join(path.dirname(file),(restart ? 'restart-' : '') + pose);
    const raw = await readFile(stem + '.bgra');
    assert.equal(raw.length,160*120*4);
    assert.equal(createHash('sha256').update(raw).digest('hex'), index ? receipt.pixelsAfter : receipt.pixelsBefore);
    const image = new PNG({width:160,height:120});
    for (let at = 0; at < raw.length; at += 4) {
      image.data[at] = raw[at+2];
      image.data[at+1] = raw[at+1];
      image.data[at+2] = raw[at];
      image.data[at+3] = raw[at+3];
    }
    for (const [i,[x,y]] of skinPoints.entries()) {
      const offset = 4*(160*y + x);
      assert.deepEqual([...image.data.subarray(offset,offset+4)],receipt.worldSamples[index][i]);
    }
    if (!restart) await writeFile(stem + '.png',PNG.sync.write(image));
  }
}
const first = JSON.parse(await readFile(file,'utf8'));
check(first);
if (model) checkModel(first);
if (skin) await checkSkin(first,file,false);
if (restartFile) {
  const reopened = JSON.parse(await readFile(restartFile,'utf8'));
  check(reopened);
  if (model) checkModel(reopened);
  if (skin) {
    await checkSkin(reopened,restartFile,true);
    for (const key of ['neutralPacket','bentPacket','pixelsBefore','pixelsAfter']) assert.equal(reopened[key],first[key],key);
  }
  assert.deepEqual(reopened.worldSamples,first.worldSamples);
}
const screenshot = PNG.sync.read(await readFile(path.join(path.dirname(file),'screen.png')));
const [left,top,width,height] = first.screenViewport;
const points = skin ? skinPoints : [[2,2],[10,10],[80,60]];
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
if (skin) console.log('Two-bone glTF poses, camera/pose deltas, one changed mesh, same-tick full recovery and Metal pixels verified.');

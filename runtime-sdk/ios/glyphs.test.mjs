// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import {createIosScene} from './scene.mjs';

test('the native font raster returns one coverage cell and advance per Unicode scalar', async () => {
  let calls=0, host;
  const scene=createIosScene({rasterizeGlyphs(text,cell,size,buffer) {
    calls++;
    assert.deepEqual([text,cell,size],['山A𠮷',32,24]);
    const bytes=new Uint8Array(buffer);
    assert.equal(bytes.length,96*32+3);
    bytes[33]=152; bytes.set([24,15,24],96*32);
    return true;
  }},value => { host=value; return {width:24,height:24,pages:[],capture(){},close(){}}; });
  await scene.start();
  try {
    const atlas=host.text.rasterizeGlyphs('山A𠮷',32,24);
    assert.deepEqual([atlas.width,atlas.height,atlas.columns],[96,32,3]);
    assert.equal(atlas.alpha.length,96*32);
    assert.equal(atlas.alpha[33],152);
    assert.deepEqual([...atlas.advances],[24,15,24]);
    for (const args of [['',32,24],['\ud800',32,24],['a'.repeat(1025),16,10],['山',65,24],['山',32,40]]) {
      assert.throws(()=>host.text.rasterizeGlyphs(...args));
    }
    assert.equal(calls,1);
  } finally { await scene.close(); }
  assert.throws(()=>host.text.rasterizeGlyphs('山',32,24));
  assert.equal(calls,1);
});

// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import {createEngine} from '@egret/engine';
import {createPortableScene} from './portable-scene.mjs';

test('changing the live atlas set retains shared slots and never returns a draw with partial bindings',async () => {
  const page = (slot,value) => ({slot,width:1,height:1,source:{},worldColor:true,pixels:()=>Uint8Array.of(value,0,0,255)});
  const hero=page(1,10), oldEnemy=page(2,20), shield=page(2,30), weapon=page(3,40);
  const initial=[hero,oldEnemy], next=[hero,shield,weapon];
  let active=initial, pending=initial, refuse=0, draws=0, captures=0, readFailure=false;
  const ops=[], gpu=new Map();
  const scene=createPortableScene({
    upload(slot,_width,_height,buffer) {
      const value=new Uint8Array(buffer)[0];
      ops.push(['upload',slot,value]);
      if(slot===refuse) return false;
      gpu.set(slot,value);
      return true;
    },
    release(slot) {
      ops.push(['release',slot]);
      assert.ok(gpu.delete(slot));
      return true;
    }
  },async host=>{
    const engine=await createEngine({host});
    return {width:32,height:32,pages:initial,currentPages() {
      if (readFailure) throw Error('page source temporarily unavailable');
      return active;
    },
      capture(){ captures++; active=pending; return engine.captureSharedFrame({width:32,height:32,clearAlpha:0}); },
      world3D:{encode(bytes,pages) {
        assert.deepEqual([...pages.values()],[...gpu.keys()]);
        assert.deepEqual([...pages.keys()],active.map(page=>page.source));
        draws++;
        return bytes;
      }},
      close:()=>engine.dispose()
    };
  });
  try {
    await scene.start();
    assert.ok(scene.publish());
    scene.frame(0);
    assert.deepEqual(ops.splice(0),[['upload',1,10],['upload',2,20]]);
    pending=[hero,{...shield,pixels:()=>new Uint8Array(1)}];
    assert.throws(()=>scene.frame(1),/atlas pixels/);
    assert.equal(ops.length,0);
    readFailure=true;
    assert.throws(()=>scene.frame(1),/page source temporarily unavailable/);
    readFailure=false;
    active=pending=next;
    refuse=3;
    assert.throws(()=>scene.frame(1),/publication/);
    assert.equal(draws,1);
    assert.deepEqual(ops.splice(0),[['release',2],['upload',2,30],['upload',3,40]]);
    refuse=0;
    scene.frame(1);
    scene.frame(2);
    assert.deepEqual(ops.splice(0),[['upload',3,40]]);
    pending=initial;
    scene.frame(3);
    assert.deepEqual(ops.splice(0),[['release',2],['release',3],['upload',2,20]]);
    gpu.clear(); // Fresh device epoch loses every native texture.
    assert.ok(scene.publish());
    assert.deepEqual(ops,[['upload',1,10],['upload',2,20]]);
    assert.equal(draws,4);
    assert.equal(captures,4,'retrying a read, invalid pixels or a refused upload must not advance combat twice');
  } finally { await scene.close(); }
});

test('the frozen portable host exposes the scene lifetime during asynchronous opening', async () => {
  let started;
  const observed = new Promise(resolve => { started = resolve; });
  const scene = createPortableScene({}, host => {
    started(host);
    return new Promise((_, reject) => {
      host.signal?.addEventListener('abort', () => reject(host.signal.reason), {once:true});
    });
  });
  const opening = scene.start();
  const host = await observed;
  assert.ok(Object.isFrozen(host));
  assert.ok(host.signal instanceof AbortSignal, 'The portable game must receive the scene lifetime.');
  scene.pause();
  scene.resume();
  assert.equal(host.signal.aborted, false);
  const closing = scene.close();
  assert.ok(host.signal.aborted);
  const reason = host.signal.reason;
  await Promise.all([opening, closing].map(result => assert.rejects(result, error => error === reason)));
});

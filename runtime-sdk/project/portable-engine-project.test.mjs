// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import {createImageData2D, Sprite} from '@egret/engine';
import {createPlayerProject} from './player-project.mjs';
import {openEngineProject} from './portable-engine-project.mjs';
import {createPortableScene} from './portable-scene.mjs';

test('one engine project definition captures the same 2D frames on Android and a portable host', async () => {
  function gameDefinition(events) {
    return {
      width: 32, height: 24, clearColor: 0x102030,
      create({engine, scope, publishPage}) {
        const marker = engine.stage.addChild(scope.use(new Sprite()));
        marker.graphics.beginFill(0xffffff).drawRect(0, 0, 8, 8).endFill();
        const page = n => createImageData2D({width:1,height:1,pixels:Uint8Array.of(n,0,0,255)});
        let handle = publishPage(1, page(4));
        return {
          update(elapsedMs) { marker.y = elapsedMs * .01; },
          input(event) {
            if (event.type === 'down') {
              marker.x = event.x;
              handle.release();
              handle = publishPage(1, page(8));
            }
            events.push(event.type);
          },
          pause() { events.push('pause'); },
          resume() { events.push('resume'); },
          close() { events.push('close'); handle.release(); }
        };
      }
    };
  }
  const androidEvents = [], portableEvents = [], uploaded = [], released = [];
  const android = createPlayerProject(gameDefinition(androidEvents), {
    page() {}, releasePage() {}
  });
  let now = 0;
  const portable = createPortableScene({
    upload(slot, _w, _h, data) { uploaded.push([slot,new Uint8Array(data)[0]]); return true; },
    release(slot) { released.push(slot); return true; }
  }, host => openEngineProject(gameDefinition(portableEvents), host, {clock:() => now}), 'Test', {advanced2D:true});
  await Promise.all([android.start(), portable.start()]);
  try {
    portable.publish();
    assert.deepEqual(uploaded, [[1,4]]);
    const fromAndroid = elapsed => Buffer.from(android.frame(elapsed));
    const fromPortable = tick => Buffer.from(portable.frame(tick));
    assert.deepEqual(fromAndroid(0), fromPortable(0));
    now = 16;
    assert.deepEqual(fromAndroid(now), fromPortable(1));
    assert.deepEqual(uploaded, [[1,4]], 'unchanged pages are not uploaded per frame');
    android.input({type:'down',id:1,x:8,y:8});
    assert.equal(portable.touch('down',1,8,8,32,24),true);
    now = 32;
    assert.deepEqual(fromAndroid(now), fromPortable(2));
    assert.deepEqual(uploaded, [[1,4],[1,8]]);
    assert.deepEqual(released, []);
    portable.publish();
    assert.deepEqual(uploaded, [[1,4],[1,8],[1,8]], 'fresh GPU generation gets the current page');
    portable.pause();
    assert.deepEqual(portableEvents, ['down','cancel','pause']);
    portable.resume();
    await portable.close();
    assert.deepEqual(portableEvents, ['down','cancel','pause','resume','close']);
  } finally {
    await android.close();
    await portable.close();
  }
});

test('closing an opening engine project retires the pending factory', async () => {
  let entered;
  const pending = new Promise(resolve => { entered = resolve; });
  const scene = createPortableScene({}, host => openEngineProject({
    width:8,height:8,create({signal}) {
      entered();
      return new Promise((_,reject) => signal.addEventListener('abort', () => reject(signal.reason), {once:true}));
    }
  },host), 'Test');
  const opening = scene.start();
  await pending;
  const closing = scene.close();
  await assert.rejects(opening, {name:'AbortError'});
  await assert.rejects(closing, {name:'AbortError'});
});

test('engine projects consume the portable host authority and own cached raster pages', async () => {
  const authority = Object.freeze({call: async (action, value) => ({action, value})});
  const nativeRaster = { drawText(width,height) {
    return createImageData2D({width,height,pixels:new Uint8Array(width*height*4)});
  }};
  const controller = new AbortController();
  let observed;
  const game = await openEngineProject({width:8,height:8,async create({host,raster}) {
    const response = await host.call('network.request',{op:'test'});
    const lease = await raster.acquireText(2,2,[{text:'A',size:1,x:0,y:1,maxWidth:2,color:'#ffffff'}]);
    observed = {response,usage:raster.textPageUsage()};
    return {close(){lease.release();}};
  }},{signal:controller.signal,host:authority,raster:nativeRaster});
  try {
    assert.equal(observed.response.action,'network.request');
    assert.equal(observed.usage.occupied,1);
    assert.equal(game.currentPages().length,1);
  } finally { await game.close(); }
});

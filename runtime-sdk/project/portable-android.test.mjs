// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import { createAndroidPortableProject } from './portable-android.mjs';
import { openGame } from '../ios/fixture-game.mjs';
import { PAGE, createScene } from '../scene/scene.mjs';
import { encodeProjectFrame } from '../scene/project-frame.mjs';

test('the same portable Egret game publishes one fixed Android atlas and emits the shared EGR2 bytes', async () => {
  const reference = await createScene();
  const uploads = [], releases = [];
  const player = createAndroidPortableProject({width:320, height:192, openGame}, {
    page(id,width,height,b64) { uploads.push({id,width,height,pixels:Buffer.from(b64,'base64')}); },
    releasePage(id) { releases.push(id); },
  });
  try {
    await Promise.all([player.start(),player.start()]);
    assert.deepEqual(uploads,[{id:PAGE.id,width:32,height:8,pixels:Buffer.from(reference.pageBytes())}]);
    const bindings = new Map([[reference.page,PAGE.id]]);
    for (let i=0;i<=7;i++) {
      const actual=new Uint8Array(player.frame(i*17));
      assert.deepEqual(actual,encodeProjectFrame(reference.capture(i),i,bindings));
    }
    player.pause();player.resume();
    assert.equal(uploads.length,1,'the Android player owns native restoration of admitted pages');
    const [a,b]=await Promise.all([player.close(),player.close()]);
    assert.deepEqual(a,b);
    assert.deepEqual(releases,[PAGE.id]);
    assert.throws(()=>player.frame(200),/unavailable|closed/i);
  } finally { await player.close();await reference.close(); }
});

test('Android portable input uses the same positive contact identity and lifecycle as iOS', async () => {
  const events=[], lifecycle=[], writes=new Map();
  let host;
  const player=createAndroidPortableProject({width:80,height:60,async openGame(p) {
    host=p;
    return {width:80,height:60,pages:[],capture(){throw Error('unexpected frame');},input(e){events.push(e);},
      pause(){lifecycle.push('pause');},resume(){lifecycle.push('resume');},close(){lifecycle.push('close');}};
  }},{
    saveRead(key){return JSON.stringify({value:writes.get(key)??null});},
    saveWrite(key,v){writes.set(key,v);return true;},
    saveRemove(key){writes.delete(key);return true;},
  });
  await player.start();
  host.storage.setItem('进度','白鹭😀');
  assert.equal(host.storage.getItem('进度'),'白鹭😀');
  const input=(type,id,x,y)=>player.input({type,id,x,y,dx:999,dy:999});
  assert.equal(input('down',0,10,20),true);
  assert.equal(input('down',1,30,40),true);
  assert.equal(input('move',0,-5,30),true);
  assert.equal(input('up',1,30,40),true);
  player.pause();
  assert.equal(input('up',0,10,20),false);
  player.resume();
  assert.equal(input('move',0,10,20),false);
  assert.equal(input('down',0,1,1),true);
  await player.close();
  assert.deepEqual(events,[
    {type:'down',id:1,x:10,y:20,dx:0,dy:0},
    {type:'down',id:2,x:30,y:40,dx:0,dy:0},
    {type:'move',id:1,x:-5,y:30,dx:-15,dy:10},
    {type:'up',id:2,x:30,y:40,dx:0,dy:0},
    {type:'cancel',id:1,x:-5,y:30,dx:0,dy:0},
    {type:'down',id:1,x:1,y:1,dx:0,dy:0},
    {type:'cancel',id:1,x:1,y:1,dx:0,dy:0},
  ]);
  assert.deepEqual(lifecycle,['pause','resume','close']);
  assert.throws(()=>host.storage.getItem('进度'),{name:'AbortError'});
});

test('mismatched or closing portable project retires the owner without publishing a page', async () => {
  const {promise,resolve}=Promise.withResolvers();
  let releases=0, closed=0;
  const game={width:64,height:64,pages:[],capture(){},close(){closed++;}};
  const native={page(){throw Error('late page');},releasePage(){releases++;}};
  const mismatch=createAndroidPortableProject({width:32,height:64,openGame:()=>game},native);
  await assert.rejects(mismatch.start(),/stage dimensions/i);
  await mismatch.close().catch(()=>{});
  assert.equal(closed,1);
  const other=createAndroidPortableProject({width:64,height:64,openGame:()=>promise},native);
  const opening=other.start(),closing=other.close();
  resolve(game);
  await opening;
  await closing;
  assert.equal(closed,2);
  assert.equal(releases,0);
});

test('portable opening can consume Android packaged bytes through the common asynchronous asset bridge',async () => {
  const requested=[], canceled=[];
  const result = Buffer.from([0,65,255]).toString('base64');
  let player, host;
  const native={
    readBytes(id,path) { requested.push([id,path]);queueMicrotask(()=>player.textResult(id,''));return true; },
    takeTextResult() {return result;},
    cancelReadText(id){canceled.push(id);},
  };
  player=createAndroidPortableProject({width:32,height:32,async openGame(h) {
    host=h;
    assert.deepEqual(await host.assets.readBytes('levels/a.bin'),new Uint8Array([0,65,255]));
    return {width:32,height:32,pages:[],capture(){},close(){}};
  }},native);
  await player.start();
  assert.deepEqual(requested,[[1,'levels/a.bin']]);assert.deepEqual(canceled,[]);
  await player.close();
  await assert.rejects(host.assets.readBytes('levels/a.bin'),{name:'AbortError'});
});

test('retirement is published before an asset abort can reenter the Android player',async () => {
  let player,host,again;
  const native={
    readBytes(){return true;},takeTextResult(){throw Error('late read');},
    cancelReadText(){again=player.close();}
  };
  player=createAndroidPortableProject({width:32,height:32,async openGame(h) {
    host=h;
    return {width:32,height:32,pages:[],capture(){},close(){}};
  }},native);
  await player.start();
  const reading=host.assets.readBytes('levels/a.bin');
  const cancelled=assert.rejects(reading,{name:'AbortError'});
  const closing=player.close();
  assert.strictEqual(again,closing);
  await Promise.all([closing,cancelled]);
});

test('the Android portable host forms native Unicode glyph pages within the existing raster limits', async () => {
  const calls = [];
  const characters = '风雪山神庙𠮷' + 'A'.repeat(294);
  let atlas, text;
  const player = createAndroidPortableProject({ width: 32, height: 32, openGame(host) {
    text = host.text;
    atlas = text.rasterizeGlyphs(characters, 32, 24);
    return { width: 32, height: 32, pages: [], capture() {}, close() {} };
  } }, {
    raster(encoded) {
      const request = JSON.parse(encoded);
      calls.push(request);
      assert.ok(request.runs.length <= 256);
      if (request.op === 'measure') return JSON.stringify({
        widths: request.runs.map(run => run.text === 'A' ? 13.2 : 24.7)
      });
      assert.equal(request.op, 'text');
      assert.ok(request.width * request.height <= 1024 * 1024);
      const pixels = Buffer.alloc(request.width * request.height * 4);
      for (const { x, y } of request.runs) pixels[(y * request.width + x) * 4 + 3] = 173;
      return JSON.stringify({ pixels: pixels.toString('base64') });
    }
  });
  try {
    await player.start();
    assert.equal(atlas.advances.length, 300);
    assert.deepEqual([...atlas.advances.slice(0, 7)], [25, 25, 25, 25, 25, 25, 13]);
    assert.equal(atlas.width, 32 * atlas.columns);
    assert.equal(atlas.height, 32 * Math.ceil(300 / atlas.columns));
    assert.equal(atlas.alpha.length, atlas.width * atlas.height);
    assert.equal(atlas.alpha.filter(value => value === 173).length, 300);
    assert.deepEqual(calls.filter(job => job.op === 'measure').flatMap(job => job.runs.map(run => run.text)), [...characters]);
    assert.ok(calls.filter(job => job.op === 'text').length > 1);
    const callCount = calls.length;
    assert.throws(() => text.rasterizeGlyphs(String.fromCharCode(0xd800), 32, 24), RangeError);
    assert.equal(calls.length, callCount);
  } finally {
    await player.close();
  }
  assert.throws(() => text.rasterizeGlyphs('山', 32, 24), { name: 'AbortError' });
});

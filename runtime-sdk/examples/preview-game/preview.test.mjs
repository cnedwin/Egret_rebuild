// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtemp, readFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {registerHooks} from 'node:module';
import test from 'node:test';


// Resolve the same game-facing module name installed by both native exporters.
const resolver = registerHooks({resolve(name, context, next) {
  if (name === '@egret/native-world3d') {
    return {url:new URL('../../project/portable-world3d.mjs',import.meta.url).href, shortCircuit:true};
  }
  return next(name,context);
}});
let openGame;
try { ({openGame} = await import('./game.mjs')); }
finally { resolver.deregister(); }
const temporary = await mkdtemp(path.join(tmpdir(),'egret-preview-game-'));
let modelBytes;
try {
  const project = path.join(temporary,'game');
  execFileSync(process.execPath,[fileURLToPath(new URL('./prepare.mjs',import.meta.url)),project]);
  modelBytes = await readFile(path.join(project,'pennant.egret-model'));
} finally { await rm(temporary,{recursive:true,force:true}); }

const selected = process.env.RSDK_PREVIEW_PLATFORM;
if (selected && !['android','ios'].includes(selected)) throw Error('RSDK_PREVIEW_PLATFORM must be android or ios');
for (const platform of selected ? [selected] : ['android','ios']) {
  const ios = platform === 'ios';
  const createApp = ios ? (await import('../../ios/scene.mjs')).createIosScene
    : (await import('../../project/portable-android.mjs')).createAndroidPortableProject;
  test(platform + ' preview routes input, seeks the rig and restores a paused checkpoint', async () => {
    let saved = null;
    function device() {
      const uploaded = [];
      const bridge = {
        saveRead:() => JSON.stringify({value:saved}),
        saveWrite(_key,value) { saved = value; return true; },
        page(slot) { uploaded.push(slot); }, releasePage() {},
        upload(slot) { uploaded.push(slot); return true; }
      };
      const open = host => openGame({...host, assets:{async *readChunks(name) {
        assert.equal(name,'pennant.egret-model');
        yield modelBytes;
      }}});
      const app = ios ? createApp(bridge,open) : createApp({width:320,height:192,openGame:open},bridge);
      return {
        async start() {
          await app.start();
          if (ios) assert.ok(app.publish());
          assert.deepEqual(uploaded.sort(),[1,2]);
        },
        input(type,x,y) {
          assert.ok(ios ? app.touch(type,1,x,y,320,192) : app.input({type,x,y,id:0}));
        },
        frame:() => Buffer.from(app.frame(0)),
        pause:app.pause, resume:app.resume, close:app.close
      };
    }
    function tap(app,x) { app.input('down',x,160); app.input('up',x,160); }
    function pose(packet) {
      assert.equal(packet.toString('ascii',0,4),'E3D5');
      let palette = 164;
      for (let i = 0; i < packet.readUInt32LE(12); i++) {
        palette += 12 + packet.readUInt32LE(palette+4)*68 + packet.readUInt32LE(palette+8)*4;
      }
      assert.equal(packet.readUInt32LE(palette),2);
      return packet.readFloatLE(palette+4+64+13*4);
    }
    function appearance(packet) {
      const normalized = Buffer.from(packet);
      // A cold open allocates a new geometry ID. Check its draw still refers to
      // that exact definition before comparing all binding-independent bytes.
      assert.equal(normalized.readUInt32LE(12),1);
      const definition = 164;
      const palette = definition + 12 + normalized.readUInt32LE(definition+4)*68 + normalized.readUInt32LE(definition+8)*4;
      const draw = palette + normalized.readUInt32LE(160);
      assert.equal(normalized.readUInt32LE(draw),normalized.readUInt32LE(definition));
      normalized.writeUInt32LE(0,definition);
      normalized.writeUInt32LE(0,draw);
      normalized.writeUInt32LE(0,4);
      const hud = normalized.length - normalized.readUInt32LE(8);
      normalized.writeUInt32LE(0,hud+4);
      return normalized;
    }
    let expected;
    const first = device();
    try {
      await first.start();
      assert.equal(pose(first.frame()),0);
      await new Promise(resolve => setTimeout(resolve,65));
      const running = first.frame();
      assert.ok(pose(running) > 0);
      first.pause();
      assert.throws(() => first.frame(),/unavailable/);
      await new Promise(resolve => setTimeout(resolve,65));
      first.resume();
      assert.deepEqual(appearance(first.frame()),appearance(running));
      await new Promise(resolve => setTimeout(resolve,65));
      assert.ok(pose(first.frame()) > pose(running));
      tap(first,48);
      assert.equal(JSON.parse(saved).playing,false);
      const frozen = first.frame();
      await new Promise(resolve => setTimeout(resolve,65));
      assert.deepEqual(appearance(first.frame()),appearance(frozen));
      tap(first,48);
      assert.equal(JSON.parse(saved).playing,true);
      await new Promise(resolve => setTimeout(resolve,65));
      assert.ok(pose(first.frame()) > pose(frozen));
      tap(first,136);
      const sought = JSON.parse(saved);
      first.input('down',48,160);
      first.input('cancel',48,160);
      assert.deepEqual(JSON.parse(saved),sought);
      assert.deepEqual([sought.playing,sought.position],[false,1]);
      assert.equal(pose(first.frame()),Math.fround(0.6));
      first.input('down',199,160);
      first.input('move',290,160);
      first.input('up',290,160);
      assert.equal(JSON.parse(saved).offset,192);
      expected = appearance(first.frame());
      first.pause();
      first.resume();
      assert.deepEqual(appearance(first.frame()),expected);
    } finally { await first.close(); }
    const reopened = device();
    try {
      await reopened.start();
      assert.deepEqual(appearance(reopened.frame()),expected);
    } finally { await reopened.close(); }
  });
}

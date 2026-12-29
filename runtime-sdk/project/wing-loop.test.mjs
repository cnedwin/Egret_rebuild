// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import {design,fixture} from './wing-session.fixture.mjs';

/** A game on a display of `rate` frames a second. `frame()` gives what the player draws in the next of them. */
async function open(rate,options) {
  let game;
  const {open:start,elapse} = fixture('2d',async({play,egret})=>{
    await play({...design,...options,setup(it) {
      game = it;
      options.setup?.(it,egret);
    }});
  });
  const player = await start();
  let tick = 0;
  return {game,player,elapse,frame() {
    elapse(1000/rate);
    return player.capture(tick++);
  }, [Symbol.asyncDispose]:()=>player.close()};
}
const box = (game,color) => game.sprite(graphics=>graphics.beginFill(color).drawRect(0,0,20,20).endFill());

test('a game that asks for fewer frames a second steps that often, at its own speed, and its frame stays between',async()=>{
  for (const [rate,asked,each] of [[60,30,2],[90,30,3],[120,60,2],[120,30,4],[60,60,1],[60,undefined,1],[60,1000,1]]) {
    const steps = [];
    let mover;
    await using view = await open(rate,{frameRate:asked,setup(game){mover = box(game,0xff0000);},update(dt) {
      steps.push(dt);
      mover.x += 100*dt;
    }});
    const {game,frame} = view, shown = [];
    for (let i=0;i<rate;i++) shown.push(frame());
    assert.equal(game.frameRate,asked);
    // The first frame has no time before it, so the game is not updated in it.
    assert.equal(steps.length,rate/each-1,`${asked} frames a second on ${rate} Hz`);
    assert.ok(Math.abs(steps.reduce((sum,dt)=>sum+dt,0)-(1-each/rate))<1e-6);
    assert.equal(new Set(shown).size,rate/each);
    assert.ok(shown.every((it,i)=>it===shown[i-i%each]));
  }
});

test('the rate of a game can change as it runs, and a pause is no time of it',async()=>{
  const steps = [];
  await using view = await open(60,{update(dt){steps.push(dt);}});
  const {game,player,frame} = view, run = count => {
    steps.length = 0;
    for (let i=0;i<count;i++) frame();
    return steps.length;
  };
  frame();
  assert.equal(run(60),60);
  game.frameRate = 20;
  assert.equal(run(60),20);
  assert.ok(steps.every(dt=>Math.abs(dt-.05)<1e-6));
  assert.throws(()=>{game.frameRate = 5;},{code:'PLAY_OPTIONS_INVALID'});
  assert.equal(game.frameRate,20);
  player.pause();
  view.elapse(5000);
  player.resume();
  assert.equal(run(1),0);
  assert.equal(run(6),2);
  assert.ok(steps.every(dt=>Math.abs(dt-.05)<1e-6));
  game.frameRate = undefined;
  assert.equal(run(30),30);
  assert.equal(game.browser.loop.snapshot().state,'running');
});

test('a game hears of the time that its frames take, and one that draws on demand rests between its changes',async()=>{
  const told = [];
  let mover;
  await using view = await open(60,{renderMode:'on-demand',onFrameTiming:sample=>told.push(sample),
    setup(game){mover = box(game,0x00ff00);}});
  const {game,frame} = view, settled = () => { for (let i=0;i<4;i++) frame(); told.length = 0; return frame(); };
  const rest = settled();
  assert.equal(frame(),rest);
  assert.deepEqual(told.map(({outcome})=>outcome),['retained','retained']);
  assert.ok(told.every(({callbackStartMs,callbackEndMs,updateMs})=>callbackEndMs>=callbackStartMs&&updateMs>=0));
  assert.ok(Math.abs(told[1].rafTimestampMs-told[0].rafTimestampMs-1000/60)<1e-6);
  mover.x = 50;
  const moved = frame();
  assert.notEqual(moved,rest);
  assert.equal(told.at(-1).outcome,'submitted');
  assert.equal(frame(),moved);
  for (const asked of [game,game.browser]) {
    asked.invalidate();
    frame();
    assert.equal(told.at(-1).outcome,'submitted');
    frame();
    assert.equal(told.at(-1).outcome,'retained');
  }
});

test('a frame is not kept when a picture of it has gone',async()=>{
  const seen = [];
  await using view = await open(60,{frameRate:10,async setup(game,{Bitmap}) {
    for (const value of [100,200]) {
      const texture = await game.browser.textureFromPixels(2,2,new Uint8Array(16).fill(value));
      seen.push({texture,sprite:game.browser.stage.addChild(new Bitmap(texture))});
    }
  }});
  const {frame} = view, count = it => it.commands.filter(({kind})=>kind!=='barrier').length, [picture] = seen;
  const first = frame();
  assert.equal(count(first),2);
  assert.equal(frame(),first);
  // The game takes one away between two of its steps, as when a scene ends in the answer to a request.
  picture.sprite.dispose();
  picture.texture.release();
  const next = frame();
  assert.notEqual(next,first);
  assert.equal(count(next),1,'the rest of the game is still seen');
});

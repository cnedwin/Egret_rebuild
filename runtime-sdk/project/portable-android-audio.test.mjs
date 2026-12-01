// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import { createAndroidPortableProject } from './portable-android.mjs';

function projectWith(native) {
  let host;
  const player = createAndroidPortableProject({width: 32, height: 24, openGame(services) {
    host = services;
    return {width: 32, height: 24, pages: [], capture() {}, close() {}};
  }}, native);
  return {player, get host() { return host; }};
}

test('Android forwards the portable audio contract, including frame ranges and lifecycle', async t => {
  const calls = [];
  const native = {
    audioPlay(...args) { calls.push(['play', ...args]); return 17; },
    audioGain(id, gain) { calls.push(['gain', id, gain]); return true; },
    audioStop(id) { calls.push(['stop', id]); return true; },
    audioAlive(id) { calls.push(['alive', id]); return true; },
    audioMaster(gain) { calls.push(['master', gain]); return true; },
  };
  const p = projectWith(native);
  t.after(() => p.player.close());
  await p.player.start();
  const audio = p.host.audio;
  assert.equal(audio.play('audio/cues.wav', {first: 240, count: 360, loop: true, gain: .25, pan: -.5}), 17);
  assert.equal(audio.gain(17, .75), true);
  assert.equal(audio.alive(17), true);
  p.player.pause();
  assert.equal(audio.play('audio/cues.wav'), 0);
  p.player.resume();
  assert.equal(audio.play('audio/road.wav'), 17);
  assert.equal(audio.master(.8), true);
  assert.equal(audio.stop(17), true);
  await p.player.close();
  assert.equal(audio.play('audio/road.wav'), 0);
  assert.equal(audio.stop(17), false);
  assert.deepEqual(calls, [
    ['play', 'audio/cues.wav', 240, 360, true, .25, -.5], ['gain', 17, .75], ['alive', 17],
    ['play', 'audio/road.wav', 0, 0, false, 1, 0], ['master', .8], ['stop', 17],
  ]);
});

test('Android does not advertise incomplete portable audio services', async t => {
  const p = projectWith({audioPlay() { assert.fail('partial service should never be called'); }});
  t.after(() => p.player.close());
  await p.player.start();
  assert.equal(p.host.audio, undefined);
});

test('Android negotiates game audio pause independently of the host lifecycle',async()=>{
  for(const version of [0,1,1.5]){
    const calls=[];
    const p=projectWith({audioPlay(){return 1;},audioGain(){return true;},audioStop(){return true;},
      audioAlive(){return true;},audioMaster(){return true;},audioGamePauseVersion:()=>version,
      audioGamePause(paused){calls.push(paused);return true;}});
    await p.player.start();
    try{
      assert.equal(p.host.sharedGameCapabilities.includes('audio.gamePause'),version===1);
      if(version!==1){assert.equal(p.host.audio.pauseGame,undefined);continue;}
      assert.equal(p.host.audio.pauseGame(true),true);
      p.player.pause();
      assert.equal(p.host.audio.pauseGame(false),true);
      assert.equal(p.host.audio.state,'suspended');
      p.player.resume();
      assert.equal(p.host.audio.state,'running');
      assert.deepEqual(calls,[true,false]);
    }finally{await p.player.close();}
  }
});

test('the current scene reports audio foreground and retirement before bridge invalidation', async()=>{
  const events=[];
  const p=projectWith({
    audioPlay(){return 11;},audioGain(){return true;},audioAlive(){return true;},
    audioStop(id){events.push(['stop',id]);return true;},audioMaster(){return true;}
  });
  await p.player.start();
  const audio=p.host.audio;
  assert.equal(audio.state,'running');
  const voice=audio.play('audio/a.wav');
  audio.subscribe(state=>{
    events.push([state,audio.state]);
    if(state==='closed') assert.equal(audio.stop(voice),true);
  });
  p.player.pause();
  p.player.resume();
  await p.player.close();
  assert.equal(audio.state,'closed');
  assert.deepEqual(events,[['suspended','suspended'],['running','running'],['closed','closed'],['stop',11]]);
});

test('audio tick observers belong to the actual portable scene capture, not a synthetic timer',async()=>{
  const {openGame}=await import('../ios/fixture-game.mjs');
  let ticks=0;
  let host;
  const player=createAndroidPortableProject({width:320,height:192,openGame(services) {
    host=services;
    host.audio.onTick(()=>ticks++);
    return openGame(services);
  }},{
    page(){},releasePage(){},audioPlay(){return 0;},audioGain(){return false;},
    audioAlive(){return false;},audioStop(){return false;},audioMaster(){return true;}
  });
  await player.start();
  assert.equal(ticks,0);
  player.frame(0);player.frame(17);
  assert.equal(ticks,2);
  player.pause();
  assert.throws(()=>player.frame(34));
  assert.equal(ticks,2);
  player.resume();player.frame(51);
  assert.equal(ticks,3);
  await player.close();
  assert.throws(()=>host.audio.onTick(()=>{}),{name:'AbortError'});
});

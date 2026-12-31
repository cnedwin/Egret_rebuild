// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {setMaxListeners} from 'node:events';
import test from 'node:test';
import {setFlagsFromString} from 'node:v8';
import {runInNewContext} from 'node:vm';
import {encodeWav} from '@egret/engine/kit';
import {wingCapabilities} from './wing-profile.mjs';
import {createNativeAudio} from './native-audio.mjs';
import {wingHost} from './wing-assets.mjs';
import {createPlayerAssets} from './player-text-assets.mjs';
import {design,draws,encode,fixture,renderer} from './wing-session.fixture.mjs';

test('native glyph counters share an outlined atlas, respect scope cleanup and reject invalid pages',async()=>{
  const {open,host} = fixture('2d',async({play,egret:{createBitmapText}})=>{
    await play({...design,async setup(game) {
      const counter = {characters:'0123456789−', fontSize:56, italic:true, strokeWidth:4, strokeColor:0x142020};
      for (const invalid of [{characters:'00'},{characters:'\n'},{characters:'a'.repeat(129)},
        {characters:'\ud800'},{fontSize:129},{strokeWidth:17},{fontFamilies:[]}])
        await assert.rejects(game.browser.createGlyphFont({...counter,...invalid}),/BROWSER_GAME_OPTIONS_INVALID/);
      const atlas = await game.browser.createGlyphFont(counter);
      assert.equal(atlas.pages.length,1);
      const label = createBitmapText({font:atlas.font,pages:atlas.pages,letterSpacing:-8});
      label.text='−24';
      assert.ok(label.width>60);
      label.dispose();
      atlas.dispose();
      atlas.dispose();
      const owner=game.browser.engine.createScope();
      const scoped=await game.browser.createGlyphFont({...counter,scope:owner});
      assert.ok(scoped.pages[0].value);
      owner.dispose();
      assert.throws(()=>scoped.pages[0].value,/ASSET_LEASE_RELEASED/);
      scoped.dispose();
      await assert.rejects(game.browser.createGlyphFont({...counter,scope:owner}),/BROWSER_GAME_OPTIONS_INVALID/);
    }});
  });
  const draw = host.raster.drawText;
  let paints=0;
  host.raster.drawText=(w,h,runs)=>{
    paints++;
    assert.equal(runs.map(r=>r.text).join(''),'0123456789−');
    assert.equal(runs[0].strokeWidth,4);
    assert.equal(runs[0].strokeColor,'#142020');
    assert.equal(runs[0].color,'#ffffff');
    assert.ok(runs.every(r=>r.x>=0&&r.x<w&&r.y>=0&&r.y<h));
    return draw(w,h,runs);
  };
  const game=await open();
  try { assert.equal(paints,2); }
  finally { await game.close(); }
});

test('the loops of a game are heard again after a pause, from where they were',async()=>{
  const plays=[],live=new Set(),file=encodeWav([new Float32Array(22050).fill(.5)],22050);
  let loop,running;
  const {open,host}=fixture('2d',async({play,hostPorts})=>{
    const {mixer,readBytes}=createNativeAudio(host),bytes=await readBytes('loop.wav');
    // Every effect that a game has from the start is this file, as a packed game finds each in its own.
    hostPorts.audio=Object.freeze(Object.defineProperties({},{...Object.getOwnPropertyDescriptors(mixer),decode:{value:()=>mixer.decode(bytes)}}));
    running=await play({...design,setup(game) {loop=game.sfx.loop('hum',{volume:.5});}});
  });
  Object.assign(host.audio,{state:'running',subscribe:()=>()=>{},onTick:()=>()=>{},master:()=>true,gain:()=>true,
    play(path,spec) {live.add(plays.push(spec));return plays.length;},stop:id=>live.delete(id),alive:id=>live.has(id)});
  host.assets.readChunks=async function*() {yield file;};
  const game=await open();
  try {
    game.capture(0);
    assert.deepEqual(plays.map(({first,count,loop})=>[first,count,loop]),[[0,22050,true]]);
    running.pause();
    assert.equal(live.size,0);
    running.resume();
    assert.equal(live.size,1);
    const {first,count,loop:isLoop}=plays[1];
    assert.deepEqual([first+count,isLoop],[22050,false]);
    assert(first>0);
    loop.stop(0);
    assert.equal(live.size,0);
  } finally {await game.close();}
});

// Break caught: an effect with a pitch, an effect that a game defines, or the music that the engine composes, silent in a
// player though a page plays them.
test('pitched effects, effects that a game defines and composed music are heard in a player with voices',async()=>{
  const plays=[],live=new Map(),stored=new Map(),began=[];
  let sounds,loop;
  const {open,host}=fixture('2d',async({play,hostPorts})=>{
    hostPorts.audio=createNativeAudio(host).mixer;
    await play({...design,setup(game) {
      sounds=game;
      game.sfx.define('beep',{wave:'sine',from:500,seconds:.25,decay:0});
      game.sfx.define('engine',{wave:'saw',from:90,seconds:.5,decay:0,seamless:true});
    }});
  });
  const voice=(path,spec)=>{live.set(plays.push({path,...spec}),plays.at(-1));return plays.length;};
  Object.assign(host.audio,{state:'running',subscribe:()=>()=>{},onTick:()=>()=>{},master:()=>true,gain:()=>true,
    play:()=>assert.fail('a player with voices plays all through them'),stop:id=>live.delete(id),alive:id=>live.has(id),
    voices:{play:voice,begin:()=>began.push(plays.length),gain:(id,value)=>{if(id) live.get(id).gain=value;return true;},
      rate:(id,value)=>{live.get(id).rate=value;return true;},pan:(id,value)=>{live.get(id).pan=value;return true;},position:()=>-1,
      store(name,bytes) {stored.set(name,new Uint8Array(bytes));return true;},forget:name=>stored.delete(name)}});
  const game=await open();
  const made=path=>new DataView(stored.get(path).buffer),settle=()=>new Promise(done=>setTimeout(done,20));
  try {
    await settle();
    sounds.sfx.play('beep',{pitch:1.5,pan:-.5,volume:.5});
    assert.deepEqual([plays[0].rate,plays[0].pan,plays[0].loop],[1.5,-.5,false]);
    // The player is given the samples that a page would play: a WAV of 16 bits, here of a quarter of a second.
    const beep=made(plays[0].path);
    assert.deepEqual([beep.getUint32(0),beep.getUint16(34,true)],[0x52494646,16]);
    assert(Math.abs(beep.getUint32(40,true)/2/beep.getUint32(24,true)-.25)<.03);
    loop=sounds.sfx.loop('engine',{volume:.5});
    loop.pitch=1.4;loop.pan=.25;
    const engine=live.get(plays.length);
    assert.deepEqual([engine.loop,engine.rate,engine.pan],[true,1.4,.25]);
    // The parts of a piece begin together and go round together.
    const before=plays.length;
    await sounds.music.play('battle');
    const parts=plays.slice(before);
    assert(parts.length>1);
    await settle();
    assert.equal(began.at(-1),plays.length);
    assert(!began.some(count=>count>before&&count<plays.length));
    assert.deepEqual([...new Set(parts.map(part=>[part.loop,part.start,made(part.path).getUint32(40,true)].join()))].length,1);
    sounds.music.stop(0);
    assert(parts.every((_,i)=>!live.has(before+1+i)));
  } finally {await game.close();}
});

test('a host text density measures and draws Play text at that density and keeps its logical size',async()=>{
  const run = async density => {
    const measured=[],drawn=[];
    let width;
    const {open,host} = fixture('2d',async({play})=>{
      await play({...design,async setup(game){
        const title = game.text('Play',{size:20,x:150,y:5});
        width = title.width;
        await title.ready;
      }});
    });
    if (density !== undefined) host.textDensity = density;
    const measure = host.raster.measureTextInk, draw = host.raster.drawText;
    host.raster.measureTextInk = runs => {measured.push(...runs.map(item=>item.size));return measure(runs);};
    host.raster.drawText = (w,h,runs) => {drawn.push(...runs.map(item=>item.size));return draw(w,h,runs);};
    const game = await open();
    try { return {width,measured,drawn}; }
    finally { await game.close(); }
  };
  const two = await run(), three = await run(3);
  const sizes = result => [result.measured,result.drawn].map(list=>[...new Set(list)]);
  assert.deepEqual(sizes(two),[[40],[40]]);
  assert.deepEqual(sizes(three),[[60],[60]]);
  // Only the whole raster pixels of padding around the ink follow the density.
  assert.ok(Math.abs(three.width-two.width)<1,`${two.width} ${three.width}`);
});

// Break caught: a game that asks for the pixels of its screen, as a page counts them, and does not open in a player, or
// has words there at half of the player's density.
test('a game that asks for the pixels of its screen is drawn at the density of its player',async()=>{
  const run = async asked => {
    const measured=new Set(),drawn=new Set(),errors=[],places=[];
    const {open,host} = fixture('2d',async({play,egret})=>{
      await play({...design,...asked,async setup(game){
        // Words stand on whole pixels: at half a unit where a unit has two of them.
        const title = game.text('Play',{size:20,x:150.5,y:5.5});
        await title.ready;
        const ui = egret.createSkinUi(game,{onError:error=>errors.push(error)});
        ui.shape({in:ui.screen(),x:10,y:20,width:100,height:40,radius:8});
        const label = ui.label({in:ui.screen(),x:10.3,y:20.3,size:20,text:'Skin'});
        await label.ready;
        places.push(title.width,...[title,label].map(words=>words.getChildAt(0)).map(({x,y})=>[x,y]));
        // A player that does not tell its surface gives the canvas the pixels that a page would, two to the unit.
        places.push([game.canvas.width,game.canvas.height,ui.density]);
      }});
    });
    const measure = host.raster.measureTextInk, draw = host.raster.drawText;
    host.raster.measureTextInk = runs => {for (const {text,size} of runs) if (text==='Play') measured.add(size);return measure(runs);};
    host.raster.drawText = (w,h,runs) => {for (const {size} of runs) drawn.add(size);return draw(w,h,runs);};
    const game = await open();
    try { return {bytes:encode(game,0),measured:[...measured],drawn:[...drawn],errors,places}; }
    finally { await game.close(); }
  };
  const plain = await run({});
  assert.deepEqual([plain.measured,plain.drawn,plain.errors],[[40],[40],[]]);
  assert.deepEqual(plain.places.at(-1),[design.width*2,design.height*2,2]);
  assert.deepEqual(await run({pixelRatio:'screen'}),plain);
  for (const wrong of [{pixelRatio:'window'},{pixelRatio:'screen',wholeScale:true}])
    await assert.rejects(run(wrong),{code:'PLAY_OPTIONS_INVALID'});
});

test('an outlined Play text reaches the raster, keeps its outline and stands where the plain words stand',async()=>{
  const seen=[];
  const {open,host} = fixture('2d',async({play})=>{
    await play({...design,async setup(game){
      const at = {size:20,x:150,y:60,align:'center',baseline:'middle'};
      const plain = game.text('Play',at);
      const title = game.text('Play',{...at,stroke:3,strokeColor:0x5a2a10,shadow:{color:0,offsetY:4}});
      const made = [title.width,title.height];
      await Promise.all([plain.ready,title.ready]);
      // Three units more on each side as soon as it is made; the native raster draws no shadow, which takes no room.
      assert.deepEqual([made[0]-plain.width,made[1]-plain.height],[6,6]);
      assert.deepEqual([title.width,title.height],made);
      const place = text=>{const label=text.getChildAt(0);return [label.x,label.y];};
      assert.deepEqual(place(title),place(plain));
      title.text='Go';
      await title.ready;
      title.color=0xff0000;
      await title.ready;
      title.stroke=0;
      await title.ready;
      for (const [wrong,why] of [[{stroke:-1},/^stroke is/],[{strokeColor:'red'},/strokeColor a colour$/],
        [{shadow:{}},/^shadow is/],[{shadow:null},/^shadow is/]])
        assert.throws(()=>game.text('Play',wrong),error=>error.code==='PLAY_OPTIONS_INVALID'&&why.test(error.cause.message));
    }});
  });
  const draw = host.raster.drawText;
  host.raster.drawText = (w,h,runs) => {
    for (const {text,color,strokeWidth,strokeColor} of runs) seen.push([text,color,strokeWidth,strokeColor]);
    return draw(w,h,runs);
  };
  const game = await open();
  try {
    // The raster is at twice the size of the stage, and so is the outline.
    assert.deepEqual(seen.toSorted(),[['Play','#ffffff',0,'#000000'],['Play','#ffffff',6,'#5a2a10'],
      ['Go','#ffffff',6,'#5a2a10'],['Go','#ff0000',6,'#5a2a10'],['Go','#ff0000',0,'#000000']].toSorted());
  } finally { await game.close(); }
});

test('Wing Play drives the original tap, gesture surface, scaled engine clock, assets and storage',async()=>{
  let active,marker,taps=0;
  const events=[],steps=[];
  const {open,reads,elapse} = fixture('2d',async({play,hostPorts})=>{
    hostPorts.events = {emit(type){events.push(type);}};
    active = await play({...design,background:0x123456,async setup(game){
      const area = game.rect(60,50,72,48,0xffffff);
      game.onTap(area,()=>{taps++;});
      marker = game.rect(0,140,10,10,0xe85a31);
      game.tween(marker).to({x:100},1);
      game.timeScale = .5;
      game.save('score',17);
      const title = game.text('Play',{size:20,x:150,y:5});
      assert.ok(title.width >= 40);
      await title.ready;
      await game.image('./assets/a.png',{x:80,y:160});
      await game.image('assets/a.png',{x:100,y:160});
      const pixels = Uint8ClampedArray.of(1,2,3,4,10,40,120,255);
      const lease = await game.browser.textureFromCanvas({
        width:1,height:1,
        getContext(){return {getImageData(){return {data:pixels.subarray(4)};}};}
      });
      lease.release();
      await assert.rejects(game.image('../assets/a.png'),/absent/);
    },update(dt){steps.push(dt);}});
  });
  const game = await open();
  try {
    assert.deepEqual(reads,['assets/packed.png']);
    assert.equal(active.load('score',0),17);
    const first = game.capture(0);
    assert.equal(first.clearColor,0x123456);
    assert.equal(game.capture(0),first);
    assert.ok(encode(game,0).length>24);
    const send = (type,x=60)=>game.input({type,id:7,x,y:50,dx:0,dy:0});
    send('down');send('up');
    elapse(50);game.capture(1);
    assert.equal(taps,1);
    assert.equal(steps.at(-1),.025);
    // The first positive step starts the pending motion. The next one advances it.
    elapse(50);game.capture(2);
    assert.equal(marker.x,2.5);
    const before = marker.x;
    active.pause();elapse(40);game.capture(3);
    assert.equal(marker.x,before);
    active.resume();
    send('down',220);send('move',240);
    assert.equal(active.pointer.x,240);
    game.pause();elapse(10000);game.resume();game.capture(4);
    assert.equal(marker.x,before);
    assert.deepEqual(events.filter(e=>e!=='tick'),[
      'pointerdown','pointerup','pointerdown','pointermove','pointercancel','blur','focus'
    ]);
  } finally {await game.close();}
  assert.throws(()=>game.capture(4),/closed/i);
});

test('a timer of whole frames comes with the last of them, however their seconds round',async()=>{
  const lengths=[1/60,.05,.1,.4,.5,.6,.8,1], calls=new Map(lengths.map(seconds=>[seconds,[]])), beats=[];
  let step=0;
  const {open,elapse} = fixture('2d',async({play})=>{
    await play({...design,setup(game) {
      for (const seconds of lengths) game.after(seconds,()=>calls.get(seconds).push(step));
      game.every(.1,()=>beats.push(step));
    }});
  });
  const game=await open();
  try {
    while (step<62) {step++;elapse(1000/60);game.capture(step);}
    assert.deepEqual([...calls.values()].map(steps=>steps.length),lengths.map(()=>1));
    // The first capture only starts the clock of some hosts, so all are held to the shortest one.
    const [first]=calls.get(1/60);
    assert.deepEqual([...calls.values()].map(([at])=>at-first+1),lengths.map(seconds=>Math.round(seconds*60)));
    assert.deepEqual(beats.map(at=>at-first+1),[6,12,18,24,30,36,42,48,54,60]);
  } finally {await game.close();}
});

test('Wing shares eight packaged reads and frees chunk permits on early return and abort',async()=>{
  const controller = new AbortController();
  let live = 0, peak = 0, opens = 0;
  const {assets} = wingHost({signal:controller.signal,assets:{
    async *readChunks() {
      opens++;
      live++;
      peak = Math.max(peak,live);
      try { yield Uint8Array.of(1); }
      finally { live--; }
    },
    readText(name){return name;},
    readBytes(){throw Error('decode failure');}
  }});
  const active = Array.from({length:8},()=>assets.readChunks('pack'));
  await Promise.all(active.map(iterator=>iterator.next()));
  const queued = new AbortController();
  const canceled = assets.readText('unused',queued.signal);
  queued.abort();
  await assert.rejects(canceled,{name:'AbortError'});
  const tasks = Array.from({length:20},async()=>{
    for await (const chunk of assets.readChunks('pack')) {
      assert.equal(chunk[0],1);
      break;
    }
  });
  assert.equal(opens,8);
  await Promise.all(active.map(iterator=>iterator.return()));
  await Promise.all(tasks);
  assert.deepEqual([live,peak,opens],[0,8,28]);
  await assert.rejects(assets.readBytes('missing'),/decode failure/);
  assert.equal(await assets.readText('done'),'done');
});

test('Wing admits bundled UI and a warm pack during eight stalled remote reads',async()=>{
  const lifetime=new AbortController(), opened=new Map(), waits=[];
  let transfer, peak=0;
  function hold(id,path){
    opened.set(id,path);
    peak=Math.max(peak,opened.size);
    if(path==='music.wav'||path==='hud.txt')waits.push(()=>transfer.textResult(id,''));
    return true;
  }
  const native={
    assetPackRead(path,hit){
      if(path==='music.wav'&&hit)queueMicrotask(hit);
      return path!=='hud.txt';
    },
    readAssetCache:hold,openChunks:hold,openRangeChunks:hold,readBytes:hold,readText:hold,
    nextChunk:()=>true,
    takeTextResult(id){opened.delete(id);return 'ready';},
    takeBytesResult(id){return Uint8Array.of(9);},
    cancelReadText(id){opened.delete(id);}
  };
  transfer=createPlayerAssets(native,lifetime.signal);
  const {assets}=wingHost({signal:lifetime.signal,assets:transfer.assets});
  const tick=()=>new Promise(resolve=>setImmediate(resolve));
  const slow=Array.from({length:8},(_,i)=>assets.readBytes('remote'+i+'.glb'));
  const canceled=slow.map(p=>assert.rejects(p,{name:'AbortError'}));
  const pause=new AbortController();
  const cached=assets.readRangeChunks('music.wav',0,1,pause.signal);
  const cue=cached.next(), ui=assets.readText('hud.txt');
  await tick();
  assert.deepEqual([...opened.values()].sort(),
    ['hud.txt','music.wav',...Array.from({length:6},(_,i)=>'remote'+i+'.glb')]);
  for(const ready of waits.splice(0))ready();
  assert.equal(await ui,'ready');
  assert.deepEqual((await cue).value,Uint8Array.of(9));
  // A parked iterator already owns a native slot. Abort must free it even
  // when its consumer never requests another chunk or calls return().
  pause.abort();
  const another=assets.readChunks('music.wav');
  const next=another.next();
  await tick();
  assert.equal(waits.length,1);
  waits.shift()();
  assert.equal((await next).done,false);
  await another.return();
  const queued=assets.readChunks('late.glb');
  const first=queued.next(), closed=queued.return();
  assert.equal((await first).done,true);
  await closed;
  assert.equal(peak,8);
  lifetime.abort();
  await Promise.all(canceled);
  assert.equal(opened.size,0);
});

test('a stale alias cannot turn the seventh Wing permit into another download',async()=>{
  const lifetime=new AbortController(), live=new Map(), hints=[], checks=[];
  let transfer, peak=0;
  function hold(id,path) {
    live.set(id,path);
    peak=Math.max(peak,live.size);
    return true;
  }
  const native={
    assetPackRead(path,hit){
      if (hit) hints.push(hit);
      return !path.endsWith('.txt');
    },
    readAssetCache(id,path,format,start,length){
      hold(id,path);
      checks.push([path,format,start,length]);
      queueMicrotask(()=>{
        if (path!=='cue.wav') live.delete(id);
        transfer.textResult(id,path==='cue.wav'?'':'NotReadableError');
      });
      return true;
    },
    readText:hold,readBytes:hold,openChunks:hold,openRangeChunks:hold,nextChunk:()=>true,
    takeTextResult(id){live.delete(id);return 'ready';},
    takeBytesResult(id){live.delete(id);return Uint8Array.of(42);},
    cancelReadText(id){live.delete(id);}
  };
  transfer=createPlayerAssets(native,lifetime.signal);
  const {assets}=wingHost({signal:lifetime.signal,assets:transfer.assets});
  const tick=()=>new Promise(resolve=>setImmediate(resolve));
  const downloads=Array.from({length:6},(_,i)=>assert.rejects(assets.readBytes('slow'+i+'.glb'),{name:'AbortError'}));
  const hud=assets.readText('hud.txt'), score=assets.readText('score.txt');
  const corrupt=assert.rejects(assets.readRangeChunks('music.wav',17,40).next(),{name:'NotReadableError'});
  const stale=assert.rejects(assets.readChunks('music-copy.wav').next(),{name:'NotReadableError'});
  const cue=assets.readBytes('cue.wav');
  await tick();
  assert.equal(hints.length,3);
  for(const hit of hints)hit();
  assert.deepEqual(checks,[]);
  for(const [id,path] of live)if(path==='hud.txt')transfer.textResult(id,'');
  assert.equal(await hud,'ready');
  await tick();
  assert.deepEqual(checks,[
    ['music.wav','chunks',17,40],['music-copy.wav','chunks',0,-1],['cue.wav','bytes',0,-1]
  ]);
  await Promise.all([corrupt,stale]);
  assert.deepEqual(await cue,Uint8Array.of(42));
  assert.deepEqual([peak,live.size],[8,7]);
  for(const [id,path] of live)if(path==='score.txt')transfer.textResult(id,'');
  assert.equal(await score,'ready');
  lifetime.abort();
  await Promise.all(downloads);
  assert.equal(live.size,0);
});

test('return between pack admission and the first pull never starts the transfer',async()=>{
  const lifetime=new AbortController();
  let started=0;
  const {assets}=wingHost({signal:lifetime.signal,assets:{
    [Symbol.for('egret.assetPackRead')]:()=>true,
    async *readChunks(){started++;yield Uint8Array.of(1);},
    readText(name){return name;},readBytes(){return Uint8Array.of(2);}
  }});
  for(let i=0;i<8;i++){
    const iterator=assets.readChunks('late.glb');
    const pull=iterator.next(), close=iterator.return();
    assert.equal((await pull).done,true);
    await close;
  }
  assert.equal(started,0);
  assert.equal(await assets.readText('next'),'next');
});

test('packed Wing keeps 512 waiters bounded and return interrupts a pending pull',async()=>{
  const lifetime=new AbortController(), live=new Set(), hints=[];
  setMaxListeners(520,lifetime.signal);
  const transfer=createPlayerAssets({
    assetPackRead(path,hit){if(hit)hints.push(hit);return true;},
    readAssetCache(){assert.fail('an obsolete hint started a read');},
    openChunks(id){live.add(id);return true;},nextChunk:()=>true,
    readText(id){live.add(id);return true;},takeTextResult(){return '';},
    cancelReadText(id){live.delete(id);}
  },lifetime.signal);
  const {assets}=wingHost({signal:lifetime.signal,assets:transfer.assets});
  const first=assets.readChunks('pending.glb'), pull=first.next();
  const holds=Array.from({length:517},()=>assert.rejects(assets.readText('slow'),{name:'AbortError'}));
  await assert.rejects(assets.readText('overflow'),/queue full/);
  assert.deepEqual([live.size,hints.length],[6,512]);
  const closed=first.return();
  assert.equal((await pull).done,true);
  await closed;
  assert.equal(live.size,6);
  const last=assert.rejects(assets.readText('last'),{name:'AbortError'});
  await assert.rejects(assets.readText('overflow'),/queue full/);
  lifetime.abort();
  for(const hit of hints)hit(); // Stale probes cannot resurrect canceled work.
  await Promise.all([...holds,last]);
  assert.equal(live.size,0);
});

test('a Wing page presents the live world without claiming native geometry and material encoders',async()=>{
  const encoded=['residentGeometry','streamGeometry','composableAdvancedShadows','composableUvTransform','composableBillboards']
    .map(name=>'world3d.'+name);
  const capabilities=wingCapabilities('3d').filter(name=>!encoded.includes(name));
  const page={world3D:{kind:'browser'},present:frame=>frame,capabilities};
  for(const missing of encoded){
    const native=fixture('3d',()=>assert.fail('native setup ran'));
    native.host.sharedGameCapabilities=wingCapabilities('3d').filter(name=>name!==missing);
    await assert.rejects(native.open(),error=>error.missing?.includes(missing));
  }
  const guarded=fixture('3d',()=>assert.fail('unexpected setup'));
  await assert.rejects(guarded.open(page),error=>error.missing?.includes(encoded[0]));
  delete guarded.host.sharedGameCapabilities;
  await assert.rejects(guarded.open({...page,present:undefined}),error=>error.missing?.includes(encoded[0]));
  await assert.rejects(guarded.open({...page,world3D:undefined}),error=>error.missing?.includes(encoded[0]));
  for(const missing of ['world3d','images','world3d.skinning']){
    await assert.rejects(guarded.open({...page,capabilities:capabilities.filter(id=>id!==missing)}),
      error=>error.missing?.includes(missing));
  }
  let scene;
  const browser=fixture('3d',({play3d})=>play3d({...design,setup(game){
    scene=game.scene;
    game.box(1,1,1,0x44ddaa);
  }}));
  delete browser.host.sharedGameCapabilities;
  let presented;
  const game=await browser.open({...page,present(frame,view,tick){presented={view,tick};return frame;}});
  try {
    assert.equal(game.world3D,undefined);
    assert.equal(game.currentWorld3D().scene,scene);
    const camera=game.currentWorld3D().camera;
    assert.ok(camera);
    game.present(0);
    assert.equal(presented.tick,0);
    assert.equal(presented.view.scene,scene);
    assert.equal(presented.view.camera,camera);
  } finally {await game.close();}
  const player=fixture('3d',({play3d})=>play3d({...design,setup(){}}));
  const native=await player.open({...page,capabilities:wingCapabilities('3d')});
  try {
    assert.equal(typeof native.world3D.encode,'function');
  } finally {await native.close();}
});

test('Wing refuses a missing lane before setup and rejects mismatched or duplicate launches',async()=>{
  let opened = false;
  const missing = fixture('3d',async()=>{opened=true;});
  missing.host.sharedGameCapabilities = wingCapabilities('2d');
  await assert.rejects(missing.open(),e=>e.missing?.includes('world3d'));
  assert.equal(opened,false);
  await assert.rejects(fixture('2d',({play})=>play({...design,height:1})).open(),/dimensions/);
  await assert.rejects(fixture('2d',async({play})=>{await play(design);await play(design);}).open(),/one game/);
});

test('Wing replaces repeated large alpha gradients with a shared bounded native page',async()=>{
  const {open} = fixture('2d',({play})=>play({...design,setup(game) {
    for (let i=0; i<6; i++) {
      // A glow whose falloff takes nine stops, so that its mesh is heavy enough to be drawn as a page.
      const node = game.sprite(g=>g.beginRadialGradientFill(0,-3,34,Array.from({length:9},(_,index)=>(
        {offset:index/8,color:0x123456,alpha:.98*(1-(index/8)**2)})),39).drawEllipse(-35,-44,70,82).endFill());
      node.x=40+i*45;node.y=90;
    }
  }}));
  const game = await open();
  try {
    const packet = encode(game,0);
    assert.ok(packet.length<1024);
    assert.equal(game.capture(0).commands.filter(c=>c.kind==='image').length,6);
    const [page] = game.currentPages();
    assert.equal(game.currentPages().length,1);
    const pixels = page.pixels();
    assert.equal(pixels[3],0);
    assert.ok(pixels[(Math.floor(page.height/2)*page.width+Math.floor(page.width/2))*4+3]>210);
    assert.equal(game.capture(0),game.capture(0));
    encode(game,1);
    assert.equal(game.currentPages()[0],page);
  } finally {await game.close();}
});

test('Wing Play3D renders the game scene and restores borrowed resources after success or refusal',async()=>{
  let scene,mesh,material,geometry;
  const {open} = fixture('3d',({play3d,egret})=>play3d({...design,setup(game){
    scene = game.scene;
    const renderer = game.app.renderer;
    assert.equal(renderer.canvas,game.canvas);
    assert.ok('clientWidth' in renderer.canvas);
    assert.equal(renderer.canvas.clientWidth,design.width);
    assert.equal(renderer.canvas.clientHeight,design.height);
    const resize = renderer.resizeToDisplaySize;
    // A game may wrap the renderer's public resize function while sampling
    // its quality budget. The native player owns the actual drawable.
    renderer.resizeToDisplaySize = ratio => resize.call(renderer,Math.min(1,ratio));
    assert.equal(renderer.resizeToDisplaySize(2),false);
    assert.equal(renderer.canvas.width,design.width);
    assert.equal(renderer.canvas.height,design.height);
    game.box(1,1,1,0x44ddaa);
    geometry = egret.createGeometry3D({positions:[-1,0,0,1,0,0,0,1,0]});
    geometry.setMorphTargets([{name:'rise',position:Float32Array.of(0,0,0,0,0,0,0,1,0)}]);
    material = egret.createLambertMaterial3D({side:'double',opacity:.8,depthWrite:false});
    mesh = new egret.Mesh3D(geometry,material);
    mesh.morphWeights[0]=.6;
    mesh.castShadow=true;
    scene.addChild(mesh);
  }}));
  const game = await open();
  try {
    assert.equal(game.currentWorld3D().scene,scene);
    const packet = game.world3D.encode(encode(game,0),new Map(),1,-1);
    assert.equal(Buffer.from(packet).toString('ascii',0,4),'E3DB');
    assert.ok(game.adaptations.includes('lambert-as-rough-standard'));
    assert.equal(mesh.geometry,geometry);
    assert.equal(geometry.index,undefined);
    assert.equal(material.shading,'lambert');
    assert.equal(mesh.castShadow,true);
    assert.throws(()=>game.world3D.encode(new Uint8Array(),new Map(),1,0),/HUD/);
    assert.equal(mesh.geometry,geometry);
    assert.equal(material.shading,'lambert');
    assert.equal(mesh.castShadow,true);
  } finally {
    mesh.removeFromParent();
    geometry.dispose();material.dispose();
    await game.close();
  }
});

test('Wing Play accepts authored game.scope.use for packaged, inline and generated textures',async()=>{
  const leases = [];
  const {open,abort} = fixture('2d',async({play})=>{
    await play({...design,async setup(game){
      leases.push(game.scope.use(await game.browser.loadTexture('assets/a.png')));
      leases.push(game.scope.use(await game.browser.loadTexture('data:image/png;base64,AQID')));
      leases.push(game.scope.use(await game.browser.textureFromPixels(1,1,Uint8Array.of(45,90,30,255))));
    }});
  });
  const game = await open();
  try {
    assert.equal(leases.length,3);
    for (const lease of leases) assert.ok(lease.value);
    abort();
    for (const lease of leases) assert.throws(()=>lease.value,/ASSET_LEASE_RELEASED/);
  } finally { await game.close(); }
});

test('Wing reads bounded inline PNG and JPEG through the native decoder without resolving a path',async()=>{
  const {open,reads} = fixture('2d',async({play})=>{
    await play({...design,async setup(game){
      const png = 'data:image/png;base64,AQID';
      const a = await game.browser.loadTexture(png);
      const b = await game.browser.loadTexture(png);
      assert.equal(b.value,a.value);
      await game.browser.loadTexture('data:image/jpeg;base64,AQID');
      for (const bad of ['data:image/svg+xml;base64,AQID','data:image/png,bytes',
        'data:image/png;base64,', 'data:image/png;base64,!!!=', 'data:image/jpeg;base64,' + 'A'.repeat(360000)]) {
        await assert.rejects(game.browser.loadTexture(bad));
      }
    }});
  });
  const game = await open();
  try { assert.deepEqual(reads,[]); }
  finally { await game.close(); }
});

test('a rejected Wing scene setup reaches the native frame and a successful retry clears it',async()=>{
  let active, interrupted = false;
  const failure = new Error('failed to build stage');
  const {open} = fixture('2d',async({play,hostPorts})=>{
    active = await play({...design,async setup(game){
      assert.equal(game.canvas,hostPorts.canvas);
      if (interrupted) throw failure;
      game.rect(24,24,8,8,0xffffff);
    }});
  });
  const game = await open();
  try {
    assert.ok(encode(game,0).length>24);
    interrupted = true;
    await assert.rejects(active.restart(),error=>error===failure);
    assert.throws(()=>game.capture(1),error=>error===failure);
    interrupted = false;
    await active.restart();
    assert.ok(encode(game,2).length>24);
  } finally { await game.close(); }
});

test('closing the native host retires pending Play text together with its atlas',async()=>{
  let active;
  const {open,abort} = fixture('2d',async({play})=>{active=await play(design);});
  const game = await open();
  try {
    const label = active.text('End',{x:6,y:6,size:20});
    const settled = label.ready.catch(error=>error.name);
    abort();
    assert.equal(label.isDisposed,true);
    assert.equal(await settled,'AbortError');
  } finally {await game.close();}
});

test('a host with a keyboard and a mouse sends keys and clicks to Play and starts its hints in the keyboard words',async()=>{
  const run = async desk => {
    let active;
    const seen=[],events=[];
    const {open,host,elapse} = fixture('2d',async({play,hostPorts})=>{
      hostPorts.events = {emit(type,event){if(type!=='tick')events.push(type+':'+(event.code ?? event.pointerType ?? ''));}};
      active = await play({...design,update(){seen.push([active.keys.down('right'),active.keys.axis().x,active.device]);}});
    });
    if (desk) host.keyboardAndMouse = true;
    const game = await open();
    try {
      const first = active.device;
      game.capture(0);
      // Play keeps arrows from the page: the scene hears that a listener took them.
      const taken = game.dispatchKey?.('down',{code:'ArrowRight',key:'ArrowRight'});
      elapse(50);game.capture(1);
      const held = seen.at(-1);
      game.dispatchKey?.('down',{code:'ArrowRight',key:'ArrowRight',repeat:true});
      game.dispatchKey?.('up',{code:'ArrowRight',key:'ArrowRight'});
      elapse(50);game.capture(2);
      const released = seen.at(-1);
      game.input({type:'down',id:3,x:20,y:20,dx:0,dy:0});
      game.input({type:'up',id:3,x:20,y:20,dx:0,dy:0});
      elapse(50);game.capture(3);
      return {first,taken,held,released,pointed:seen.at(-1)[2],events};
    } finally {await game.close();}
  };
  const desk = await run(true);
  assert.equal(desk.first,'keyboard');
  assert.equal(desk.taken,true);
  assert.deepEqual(desk.held,[true,1,'keyboard']);
  assert.deepEqual(desk.released,[false,0,'keyboard']);
  assert.equal(desk.pointed,'mouse');
  assert.deepEqual(desk.events,['keydown:ArrowRight','keydown:ArrowRight','keyup:ArrowRight','pointerdown:mouse','pointerup:mouse']);
  // Other native hosts keep their fingers and send no keys to Play.
  const phone = await run(false);
  assert.equal(phone.first,'touch');
  assert.notEqual(phone.taken,true);
  assert.deepEqual(phone.held,[false,0,'touch']);
  assert.equal(phone.pointed,'touch');
  assert.deepEqual(phone.events,['pointerdown:touch','pointerup:touch']);
});

// Break caught: a native player that shows a game made for one orientation turned, or refuses it. The app sets how its
// screen is held; the game is drawn, and pressed, as one that says nothing of it.
test('a game that is never pressed lets go of the controls that it has ended',async()=>{
  let active;
  const {open} = fixture('2d',async({play})=>{active=await play(design);});
  const game = await open();
  try {
    const made=[],drags=active.dragAndDrop();
    for (let i=0;i<400;i++) {
      const button=active.rect(20,20,10,10,0xffffff);
      active.onTap(button,()=>{});
      active.gestures(button,{hold(){}});
      drags.source(button,{data:()=>i});
      made.push(new WeakRef(button));
      button.dispose();
    }
    setFlagsFromString('--expose-gc');
    const gc=runInNewContext('gc');
    for (let i=0;i<3;i++) {await new Promise(resolve=>setTimeout(resolve,0));gc();}
    const kept=made.filter(ref=>ref.deref()!==undefined).length;
    assert.ok(kept<=65,`${kept} of 400 are still held`);
  } finally {await game.close();}
});

test('a game made for one orientation is drawn and pressed as the native host holds the screen',async()=>{
  const run = async given => {
    let active;
    const {open,elapse} = fixture('2d',async({play})=>{
      active = await play({...design,...given,setup(game){game.rect(60,50,72,48,0xe85a31);}});
    });
    const game = await open();
    try {
      const bytes = encode(game,0);
      game.input({type:'down',id:7,x:220,y:50,dx:0,dy:0});
      elapse(50);game.capture(1);
      const {screen,safe,orientation,pointer:{x,y}} = active;
      return {bytes,screen:{...screen},safe:{...safe},orientation,pointer:{x,y}};
    } finally {await game.close();}
  };
  const plain = await run({});
  assert.deepEqual([plain.orientation,plain.pointer],['landscape',{x:220,y:50}]);
  assert.ok(plain.bytes.length>24);
  for (const orientation of ['any','landscape','portrait']) assert.deepEqual(await run({orientation}),plain,orientation);
});

test('the window hears of a touch before the canvas and after it, and each of them can keep it from the rest',async()=>{
  const told=[],page={keep:undefined};
  const {open} = fixture('2d',async({play,hostPorts})=>{
    const hear = place => event => {
      told.push([place,event.type,event.stopped].join(' ').trim());
      if (page.keep===place) event.stopPropagation();
    };
    hostPorts.events = {capture:hear('before'),emit(type,event){if(type!=='tick')hear('after')(event);}};
    hostPorts.canvas.addEventListener('pointerdown',event=>{
      hear('canvas')(event);
      if (page.keep==='now') event.stopImmediatePropagation();
    });
    hostPorts.canvas.addEventListener('pointerdown',hear('canvas too'));
    await play(design);
  });
  const game = await open();
  const touch = keep => {
    page.keep = keep;
    game.input({type:'down',id:1,x:5,y:5,dx:0,dy:0});
    page.keep = undefined;
    game.input({type:'cancel',id:1,x:5,y:5,dx:0,dy:0});
    return told.splice(0).filter(line=>line.includes('pointerdown')).map(line=>line.replace(' pointerdown',''));
  };
  try {
    assert.deepEqual(touch(),['before','canvas','canvas too','after']);
    assert.deepEqual(touch('before'),['before']);
    assert.deepEqual(touch('canvas'),['before','canvas','canvas too here']);
    assert.deepEqual(touch('now'),['before','canvas']);
  } finally {await game.close();}
});

test('a game reaches the network of a player that reports one, and none of a player that does not',async()=>{
  const network = {request(){},connect(){},
    capabilities:async()=>({httpMethods:['GET','POST'],httpHeaders:true,webSocket:true,webSocketRedirects:'reject'})};
  for (const reported of [true,false]) {
    let services;
    const {open,host} = fixture('2d',async session=>{services=session.services;await session.play(design);});
    if (reported) Object.assign(host,{network,sharedGameCapabilities:[...host.sharedGameCapabilities,'network']});
    const game = await open();
    try {
      assert.equal(services.network,reported?network:undefined);
    } finally {await game.close();}
  }
});

test('the interface of a game is described when that is read, and not with every frame',async()=>{
  let tree, described = 0, taps = 0, name = 'Start';
  const {host,open,elapse} = fixture('2d',async({play,egret})=>{
    tree = egret.createUiSemantics();
    tree.add({id:'start',role:'button',describe:()=>{described++;return {name,bounds:{x:0,y:0,width:10,height:10}};},onActivate:()=>{taps++;}});
    await play({...design,semantics:tree,setup() {}});
  });
  draws(host);
  const session = await open();
  try {
    const frame = tick => {elapse(20);encode(session,tick,renderer);};
    frame(1);
    assert.equal(described,1);
    for (let tick=2;tick<=60;tick++) frame(tick);
    assert.equal(described,1);
    name = 'Go on';
    frame(61);
    assert.equal(described,2,'once a second for what observes it');
    name = 'Again';
    frame(62);
    assert.deepEqual([tree.snapshot.nodes.map(node=>node.name),described],[['Again'],3]);
    assert.equal(tree.snapshot.nodes.length,1);
    assert.equal(described,3,'what was read is not made again before the next frame');
    tree.perform('start','activate');
    assert.equal(taps,1);
    name = 'Last';
    assert.equal(tree.publish().nodes[0].name,'Last','a game that publishes its tree gets it as it is now');
  } finally { await session.close(); }
});

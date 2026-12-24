// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import {createAssetRef,createAssetType,createImageData2D,createTexture,isTexture} from '@egret/engine';
import {createPortableScene} from './portable-scene.mjs';
import {textureMemoryOf} from './texture-memory.mjs';
import {design,fixture,openWingGame} from './wing-session.fixture.mjs';
import {wingResidency} from './wing-residency.mjs';

const MiB = 1024 * 1024, BIG = 16 * MiB;
const sizeOf = ({width,height}) => 4 * width * height;
const page = (name,edge = 2048) => { const made = {name,width:edge,height:edge}; made.source = made; return made; };
const names = pages => [...pages].map(({name})=>name).sort().join('');

test('a player from before tells nothing of its memory and keeps its 64 MiB, and one that tells has its own numbers',()=>{
  const {upload,...old} = textureMemoryOf({});
  assert.deepEqual(old,{managed:false,budget:64*MiB,limit:64*MiB,page:16*MiB});
  assert.equal(upload,Infinity);
  const of = (budget,limit) => textureMemoryOf({textureBudget:()=>budget,textureLimit:()=>limit});
  assert.deepEqual(of(112*MiB,256*MiB),{managed:true,budget:112*MiB,limit:256*MiB,page:64*MiB,upload:16*MiB});
  // Nobody has less than before, and a budget is within its limit.
  assert.deepEqual([of(1,1).budget,of(1,1).limit,of(900*MiB,256*MiB).budget],[64*MiB,64*MiB,256*MiB]);
  for (const odd of [undefined,NaN,-1,1.5,'64']) assert.equal(of(odd,256*MiB).managed,false);
});

test('what a frame shows is always there, and what was shown longest ago goes when there is no room',()=>{
  const residency = wingResidency({budget:4*BIG,limit:16*BIG,upload:BIG},sizeOf), pages = Array.from('abcdefgh',name=>page(name));
  const show = (...list) => {
    residency.begin(list.length*BIG);
    return names(residency.plan(pages,entry=>list.includes(entry.name)));
  };
  // One new picture goes ahead in each frame, as long as there is room.
  assert.equal(show('a'),'a');
  assert.equal(show('a').length,2);
  assert.equal(show('a').length,3);
  assert.equal(show('a').length,4);
  assert.equal(show('a').length,4);
  assert.ok(show('h').includes('h'));
  assert.equal(residency.report().residentBytes<=4*BIG,true);
  // A frame may need more than stays between frames, and then more does.
  assert.match(show(...'abcdef'),/^abcdef/);
  assert.ok(residency.room>=6*BIG);
  assert.match(show('a'),/^abcdef/);
  for (let i=0;i<130;i++) show('a');
  assert.equal(residency.room,4*BIG);
  assert.ok(residency.report().residentBytes<=4*BIG);
});

test('pictures that come back again and again get more room, and none is sent twice while it is there',()=>{
  const residency = wingResidency({budget:4*BIG,limit:16*BIG,upload:BIG},sizeOf), pages = Array.from({length:8},(_,i)=>page(String(i)));
  let last;
  for (let round=0;round<12;round++) for (const {name} of pages) {
    residency.begin(BIG);
    residency.plan(pages,entry=>entry.name===name);
    if (round===10 && name==='7') last = residency.report().uploads;
  }
  const now = residency.report();
  assert.ok(now.returns>=6);
  assert.equal(now.residentPages,8);
  assert.equal(now.uploads,last,'all of them are there by then');
});

test('a warning of the system leaves what the frame shows, and a critical one keeps less from then on',()=>{
  const residency = wingResidency({budget:8*BIG,limit:16*BIG,upload:BIG},sizeOf), pages = Array.from('abcdefgh',name=>page(name));
  const show = name => { residency.begin(BIG); return names(residency.plan(pages,entry=>entry.name===name)); };
  for (let i=0;i<8;i++) show('a');
  assert.equal(show('a'),'abcdefgh');
  residency.pressure('moderate');
  assert.equal(show('a'),'a');
  assert.equal(show('a'),'a','what went is not sent again before a frame shows it');
  assert.equal(show('b'),'ab');
  assert.equal(residency.room,8*BIG);
  residency.pressure('critical');
  assert.equal(show('b'),'b');
  assert.equal(residency.room,6*BIG);
  for (let i=0;i<20000;i++) residency.begin(BIG);
  assert.equal(residency.room,8*BIG,'room comes back in a long quiet time');
});

test('a card without memory gets rid of what no frame shows, then goes without the picture for a while',()=>{
  const residency = wingResidency({budget:8*BIG,limit:16*BIG,upload:BIG},sizeOf), pages = Array.from('abc',name=>page(name)), [a,b,c] = pages;
  const isShown = entry => entry!==b, look = () => names(residency.plan(pages,isShown));
  residency.begin(2*BIG);
  look();
  residency.begin(2*BIG);
  assert.equal(look(),'abc');
  assert.equal(residency.refuse(c,isShown),true);
  assert.equal(residency.isRefused(c),false);
  assert.equal(look(),'ac');
  assert.equal(residency.refuse(c,isShown),true);
  assert.equal(residency.isRefused(c),true);
  assert.equal(look(),'a');
  assert.equal(residency.refuse(c,isShown),false);
  let isOver = false;
  for (let i=0;i<300;i++) isOver ||= residency.begin(BIG);
  assert.equal(isOver,true);
  assert.equal(look(),'ac');
  // A card that is new has nothing. The frame comes first, and what it does not show a little in each frame.
  assert.equal(names(residency.plan(pages,()=>true)),'abc');
  residency.renew();
  const alone = entry => entry===a, next = () => { residency.begin(BIG); return residency.plan(pages,alone).size; };
  assert.deepEqual([next(),next(),next(),next()],[1,2,2,2]);
  // What has to be decoded again waits for the frame that shows it.
  const other = wingResidency({budget:8*BIG,limit:16*BIG,upload:BIG},sizeOf);
  const show = shown => { other.begin(BIG); return names(other.plan(pages,entry=>entry===shown)); };
  assert.deepEqual([show(a),show(a),show(a)],['a','ab','abc']);
  other.renew(source=>source===c);
  assert.deepEqual([show(a),show(a),show(a),show(b)],['a','ac','ac','abc']);
});

/** A native player for a Wing game whose card has `card` bytes. It counts what goes there. */
function player(card,{budget = 64*MiB,limit = 256*MiB,count = 16,edge = 2048,warnings = [],isOld = false} = {}) {
  const files = Object.fromEntries(Array.from({length:count},(_,i)=>[`assets/${i}.png`,`assets/${i}.png`]));
  const slots = new Map(), log = {uploads:0,releases:0,refused:0,most:0,sent:[],pixels:[]}, bytes = () => [...slots.values()].reduce((sum,size)=>sum+size,0);
  const leases = [];
  let sprites, game, egret;
  const start = async ({egret:library,play})=>{
    egret = library;
    await play({...design,onWarning:warning=>warnings.push(warning.code),async setup(opened) {
      game = opened;
      sprites = [];
      for (const name of Object.keys(files)) {
        const lease = await game.browser.loadTexture(name), sprite = new egret.Bitmap(lease);
        leases.push(lease);
        sprite.scaleX = sprite.scaleY = 16/edge;
        sprite.visible = false;
        game.browser.stage.addChild(sprite);
        sprites.push(sprite);
      }
    }});
  }, inner = fixture('2d',start,{assets:files});
  inner.host.images.decode = () => createImageData2D({width:edge,height:edge,pixels:new Uint8Array(4*edge*edge).fill(200)});
  const bridge = {
    ...(!isOld && {textureBudget:()=>budget, textureLimit:()=>limit}),
    upload(slot,width,height,data) {
      const size = 4*width*height;
      assert.equal(data.byteLength,size);
      if (bytes()-(slots.get(slot)??0)+size>card) { log.refused++; return false; }
      slots.set(slot,size);
      log.uploads++;
      log.sent.push(size);
      if (size<MiB) log.pixels.push({slot,data:new Uint8Array(data).slice()});
      log.most = Math.max(log.most,bytes());
      return true;
    },
    release(slot) { assert.ok(slots.delete(slot)); log.releases++; return true; }
  };
  const scene = createPortableScene(bridge,host=>openWingGame({...inner.host,signal:host.signal,textureMemory:host.textureMemory},
    {...design,mode:'2d',start,assets:files}),'Test',{advanced2D:true,alphaMask:true,affineClip:true,spineTintScreen:true,groupErase:true});
  let tick = 0;
  return {
    scene, log, bytes, warnings, slots, leases, get game(){return game;}, get egret(){return egret;}, get sprites(){return sprites;},
    show(...shown) { sprites.forEach((sprite,i)=>{sprite.visible = shown.includes(i);}); return scene.frame(tick++,1,-1,tick*16); },
    async [Symbol.asyncDispose](){await scene.close();}
  };
}

test('a picture refused ahead of its frame is there when the frame comes, and one that was left out returns as soon as there is room',()=>{
  const residency = wingResidency({budget:8*BIG,limit:16*BIG,upload:BIG},sizeOf), pages = Array.from('abcd',name=>page(name)), [a,b,,d] = pages;
  const show = (...list) => {
    residency.begin(list.length*BIG);
    residency.admit(list);
    return names(residency.plan(pages,entry=>list.includes(entry)));
  };
  assert.equal(show(a),'a');
  assert.equal(show(a),'ab');
  // No frame has asked for `b` yet.
  assert.equal(residency.refuse(b,entry=>entry===a),true);
  assert.equal(residency.isRefused(b),false);
  assert.match(show(a,b),/^ab/);
  assert.equal(residency.refuse(b,()=>true),true);
  assert.equal(residency.isRefused(b),true);
  assert.doesNotMatch(show(a,b),/b/);
  assert.doesNotMatch(show(a,b,d),/b/,'a frame that needs as much as before has no room for it');
  assert.match(show(b),/b/,'alone it has the room that the other had');
});

test('a host that needs a new frame for each refusal has one that fits after a few of them',()=>{
  const small = 1024, count = 159, has = 5;
  const residency = wingResidency({budget:16*BIG,limit:16*BIG,upload:BIG},sizeOf), pages = Array.from({length:count},(_,i)=>page('p'+i,small));
  let turns = 0;
  for (;;) {
    residency.begin(count*4*MiB);
    residency.admit(pages);
    const kept = [...residency.plan(pages,()=>true)];
    if (kept.length<=has) break;
    assert.ok(residency.refuse(kept[has],()=>true));
    assert.ok(++turns<=12);
  }
  assert.deepEqual([...residency.plan(pages,()=>true)].map(({name})=>name),['p0','p1','p2','p3','p4']);
});

test('a card for a few pictures of a frame with many shows what it has room for, and the game goes on',async()=>{
  await using view = player(3*4*MiB,{edge:1024});
  await view.scene.start();
  assert.ok(view.scene.publish());
  const all = Array.from({length:16},(_,i)=>i), three = view.show(0,1,2).byteLength, few = view.show(...all).byteLength;
  assert.equal(few,three,'as many as there is room for');
  assert.equal(view.bytes(),12*MiB);
  assert.deepEqual(view.warnings,['2d-picture-memory']);
  // Each of them is there again as soon as a frame has room for it.
  for (const i of all) assert.equal(view.show(i).byteLength,view.show(0).byteLength,`picture ${i}`);
  assert.equal(view.game.browser.getFrameUsage().refusedFrames,0);
});

test('a frame may need more than 64 MiB of pictures, up to what the player tells, and one from before keeps its last frame',async()=>{
  const all = Array.from({length:16},(_,i)=>i);
  {
    await using view = player(256*MiB,{budget:64*MiB});
    await view.scene.start();
    assert.ok(view.scene.publish());
    const one = view.show(0).byteLength, many = view.show(...all).byteLength;
    assert.equal(many-one,15*(view.show(0,1).byteLength-one));
    view.show(...all);
    assert.equal(view.bytes(),256*MiB);
    assert.deepEqual(view.warnings,[]);
    // What one frame needed leaves in a while, down to what the player keeps.
    for (let i=0;i<130;i++) view.show(0);
    assert.ok(view.bytes()<=64*MiB,String(view.bytes()));
  }
  await using old = player(64*MiB,{isOld:true,count:3});
  await old.scene.start();
  assert.ok(old.scene.publish());
  const edge = 2048, bitmaps = [], type = createAssetType('large',isTexture), {assets} = old.game.browser.engine;
  assets.register(type,{load:async()=>createTexture(createImageData2D({width:edge,height:edge,pixels:new Uint8Array(BIG)})),dispose:texture=>texture.dispose()});
  for (const id of ['one','other']) {
    const bitmap = new old.egret.Bitmap(await assets.acquire(createAssetRef(type,id)));
    bitmap.visible = false;
    bitmaps.push(old.game.browser.stage.addChild(bitmap));
  }
  bitmaps[0].visible = true;
  const four = old.show(0,1,2).byteLength;
  bitmaps[1].visible = true;
  assert.equal(old.show(0,1,2).byteLength,four);
  assert.deepEqual(old.warnings,['FRAME_IMAGE_BUDGET']);
  assert.ok(old.bytes()<=64*MiB);
});

test('a picture that the game made is sent once, however many pictures are loaded besides',async()=>{
  await using view = player(256*MiB,{budget:64*MiB,count:8});
  await view.scene.start();
  assert.ok(view.scene.publish());
  const type = createAssetType('drawing',isTexture), {assets} = view.game.browser.engine;
  assets.register(type,{load:async()=>createTexture(createImageData2D({width:512,height:512,pixels:new Uint8Array(MiB).fill(90)})),dispose:texture=>texture.dispose()});
  const made = new view.egret.Bitmap(await assets.acquire(createAssetRef(type,'one')));
  view.game.browser.stage.addChild(made);
  view.show(0);
  view.show(0);
  view.log.sent.length = 0;
  for (let i=0;i<40;i++) { made.visible = i%4===0; view.show(0); }
  assert.deepEqual(view.log.sent.filter(size=>size===MiB),[]);
});

test('sixteen pictures of 2048 pixels are loaded at once and drawn in turn, and what is on the card stays bounded',async()=>{
  await using view = player(256*MiB);
  await view.scene.start();
  assert.ok(view.scene.publish());
  assert.equal(view.sprites.length,16);
  const lengths = new Set();
  for (let round=0;round<3;round++) for (let i=0;i<16;i++) lengths.add(view.show(i,(i+1)%16).byteLength);
  assert.equal(lengths.size,1,'each frame has both of its pictures');
  assert.deepEqual(view.warnings,[]);
  assert.ok(view.log.most<=256*MiB);
  const report = view.scene.textureMemory();
  assert.equal(report.residentBytes,view.bytes());
  assert.equal(report.loadedPictures,16);
  // Three rounds of sixteen are 48 pictures, and those that come back have room soon.
  assert.ok(report.uploads<48,String(report.uploads));
  const before = view.log.uploads;
  for (let i=0;i<60;i++) view.show(3,4);
  assert.ok(view.log.uploads-before<=2);
});

test('a card with less memory than it tells shows the frames all the same, and one picture too many is left out',async()=>{
  await using view = player(3*BIG);
  await view.scene.start();
  assert.ok(view.scene.publish());
  for (let i=0;i<16;i++) view.show(i);
  assert.deepEqual(view.warnings,[]);
  assert.ok(view.log.refused>0);
  const three = view.show(1,2,3).byteLength, four = view.show(1,2,3,4).byteLength;
  assert.equal(four,three);
  assert.deepEqual(view.warnings,['2d-picture-memory']);
  assert.equal(view.game.browser.getFrameUsage().refusedFrames,0);
  assert.equal(view.show(4).byteLength<three,true);
});

test('a warning of the system frees the card, a lost card is filled anew, and nothing grows in a long time',async()=>{
  await using view = player(256*MiB,{budget:128*MiB,count:6});
  await view.scene.start();
  assert.ok(view.scene.publish());
  for (let i=0;i<12;i++) view.show(0);
  assert.equal(view.bytes(),6*BIG);
  view.scene.memoryPressure('moderate');
  view.show(0);
  assert.equal(view.bytes(),BIG);
  view.slots.clear();
  assert.ok(view.scene.publish(true));
  assert.equal(view.bytes(),BIG);
  for (let i=0;i<600;i++) view.show(i%6);
  const {uploads} = view.log;
  assert.equal(view.bytes(),6*BIG);
  for (let i=0;i<600;i++) view.show(i%6);
  assert.equal(view.log.uploads,uploads);
  view.scene.memoryPressure('critical');
  view.show(1);
  assert.equal(view.bytes(),BIG);
});

test('warnings that come one after another, with frames between them or in the background, take nothing from the screen',async()=>{
  await using view = player(256*MiB,{budget:128*MiB,count:8});
  await view.scene.start();
  assert.ok(view.scene.publish());
  const three = view.show(0,1,2).byteLength;
  for (let i=0;i<40;i++) {
    view.scene.memoryPressure(i%3===0 ? 'moderate' : 'critical');
    assert.equal(view.show(0,1,2).byteLength,three);
    assert.equal(view.bytes(),3*BIG);
  }
  view.scene.pause();
  for (let i=0;i<10;i++) view.scene.memoryPressure('critical');
  view.slots.clear();
  assert.ok(view.scene.publish(true));
  view.scene.resume();
  assert.equal(view.show(0,1,2).byteLength,three);
  for (let i=0;i<300;i++) view.show(i%8);
  assert.ok(view.bytes()<=128*MiB);
  assert.deepEqual(view.warnings,[]);
});

test('a picture that a scene gives back and asks for again is not decoded twice while there is room',async()=>{
  await using view = player(256*MiB,{budget:256*MiB,count:1});
  await view.scene.start();
  assert.ok(view.scene.publish());
  view.show(0);
  assert.equal(view.scene.textureMemory().loadedPictures,1);
  const {browser} = view.game, again = await browser.loadTexture('assets/0.png');
  again.release();
  assert.equal(view.scene.textureMemory().loadedPictures,1);
});

test('a texture that the game writes to is sent again after each write, and once for each',async()=>{
  await using view = player(256*MiB,{count:1});
  await view.scene.start();
  assert.ok(view.scene.publish());
  const {browser} = view.game, lease = await browser.createWritableTexture(256,256), size = 4*256*256;
  const type = createAssetType('part',isTexture);
  browser.engine.assets.register(type,{load:async()=>createTexture(lease.value.imageData,{x:0,y:0,width:128,height:128}),dispose:texture=>texture.dispose()});
  for (const shown of [lease,await browser.engine.assets.acquire(createAssetRef(type,'one'))]) browser.stage.addChild(new view.egret.Bitmap(shown));
  const sent = () => view.log.sent.filter(bytes=>bytes===size).length, pages = view.slots.size+1;
  for (let i=0;i<4;i++) view.show();
  assert.equal(sent(),1);
  for (let i=1;i<=20;i++) {
    lease.value.write({x:i,y:0,width:2,height:1},Uint8Array.of(255,0,0,255,0,i,0,255));
    lease.value.write({x:i,y:9,width:1,height:1},Uint8Array.of(0,0,i,255));
    for (let k=0;k<3;k++) view.show();
    assert.equal(sent(),1+i);
    const last = view.log.pixels.findLast(({data})=>data.length===size).data;
    assert.deepEqual([...last.subarray(4*i,4*i+8)],[255,0,0,255,0,i,0,255]);
  }
  assert.ok(view.slots.size<=pages,'the pages of older contents are given back');
  assert.deepEqual(view.warnings,[]);
  await assert.rejects(browser.createWritableTexture(5000,1),{code:'BROWSER_GAME_OPTIONS_INVALID'});
});

test('textures are prepared before a frame shows them, a part in each frame, and what has no room is told',async()=>{
  await using view = player(256*MiB,{budget:128*MiB,count:12});
  await view.scene.start();
  assert.ok(view.scene.publish());
  for (let i=0;i<15;i++) view.show();
  view.scene.memoryPressure('moderate');
  for (let i=0;i<8;i++) view.show();
  const {browser} = view.game, some = view.leases.slice(0,4);
  const before = view.log.uploads, prepared = browser.prepareTextures(some);
  let result;
  void prepared.then(value=>{result = value;});
  for (let i=0;i<12&&result===undefined;i++) { view.show(); await new Promise(resolve=>setImmediate(resolve)); }
  assert.equal(result,true);
  assert.equal(view.log.uploads-before,4);
  view.show(0,1,2,3);
  assert.equal(view.log.uploads-before,4);
  const all = browser.prepareTextures(view.leases.map(({value})=>value),{mipmaps:true});
  for (let i=0;i<20;i++) { view.show(); await new Promise(resolve=>setImmediate(resolve)); }
  assert.equal(await all,false,'twelve have no room beside each other');
  assert.ok(view.bytes()<=128*MiB);
  await assert.rejects(browser.prepareTextures(view.leases[0]),{code:'BROWSER_GAME_OPTIONS_INVALID'});
});

test('a game may say itself that memory is short, and a warning of the system reaches what else listens',async()=>{
  await using view = player(256*MiB,{budget:128*MiB,count:6});
  await view.scene.start();
  assert.ok(view.scene.publish());
  for (let i=0;i<12;i++) view.show(0);
  assert.equal(view.bytes(),6*BIG);
  for (const odd of [undefined,'low',2]) view.egret.reportMemoryPressure(odd);
  view.show(0);
  assert.equal(view.bytes(),6*BIG);
  view.egret.reportMemoryPressure('moderate');
  view.show(0);
  assert.equal(view.bytes(),BIG);
  const key = Symbol.for('egret.engine.memoryPressure'), heard = [];
  globalThis[key] = level=>heard.push(level);
  try {
    view.scene.memoryPressure('critical');
    view.egret.reportMemoryPressure('moderate');
  } finally { delete globalThis[key]; }
  assert.deepEqual(heard,['critical','moderate']);
});

test('a picture of 4096 pixels on each side is drawn, and one that is larger is refused',async()=>{
  await using view = player(256*MiB,{budget:64*MiB,count:3,edge:4096});
  await view.scene.start();
  assert.ok(view.scene.publish());
  for (let i=0;i<9;i++) view.show(i%3);
  assert.ok(view.log.most<=256*MiB&&view.bytes()>=64*MiB);
  assert.deepEqual(view.warnings,[]);
  assert.throws(()=>createImageData2D({width:4097,height:1,pixels:new Uint8Array(4*4097)}),RangeError);
});

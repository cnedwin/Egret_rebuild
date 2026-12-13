// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import test from 'node:test';
import {createImageData2D} from '@egret/engine';
import {encodeProjectFrame} from '../scene/project-frame.mjs';
import {wingCapabilities} from './wing-profile.mjs';
import {wingHost} from './wing-assets.mjs';

// Resolve exactly the public aliases injected by the standalone game packers.
// This is a controlled service test, without a platform font renderer or GPU.
const routes = new Map([
  ['@egret/native-game','./shared-game.mjs'],
  ['@egret/native-world3d','./portable-world3d.mjs'],
  ['@egret/native-world-pages','./native-world-pages.mjs'],
  ['@egret/native-play3d-session','./native-play3d-session.mjs']
]);
const hooks = registerHooks({resolve(specifier,context,next) {
  return routes.has(specifier)
    ? {url:new URL(routes.get(specifier),import.meta.url).href,shortCircuit:true}
    : next(specifier,context);
}});
let openWingGame;
try { ({openWingGame} = await import('./wing-session.mjs')); }
finally { hooks.deregister(); }

const design = {width:320,height:200};
function fixture(mode,start,extras={}) {
  const controller = new AbortController();
  const saves = new Map(), reads = [];
  let now = 0;
  const host = {
    signal:controller.signal,
    sharedGameCapabilities:wingCapabilities(mode),
    audio:{play(){},stop(){},master(){},alive(){},gain(){}},
    storage:{
      setItem(key,value){saves.set(key,value);},
      getItem:key=>saves.get(key) ?? null,
      removeItem:key=>saves.delete(key)
    },
    images:{
      decode(bytes){
        assert.deepEqual([...bytes],[1,2,3]);
        return createImageData2D({width:1,height:1,pixels:Uint8Array.of(100,130,140,255)});
      },
      page(){},updateRegion(){}
    },
    assets:{
      readBytes(){},readText(){},
      async *readChunks(name) {reads.push(name);yield Uint8Array.of(1,2);yield Uint8Array.of(3);}
    },
    raster:{
      loadPng(){throw Error('Unpackaged image');},
      measureText(runs){return runs.map(run=>run.text.length*run.size/2);},
      graphemes(text){return Array.from(text);},
      measureTextInk(runs){return runs.map(run=>({width:run.text.length*run.size/2,
        ascent:run.size*.8,descent:run.size*.2,left:0,right:run.text.length*run.size/2,
        top:-run.size*.8,bottom:run.size*.2}));},
      drawText(width,height){return createImageData2D({width,height,pixels:new Uint8Array(width*height*4).fill(255)});}
    }
  };
  const project = {...design,mode,start,assets:{'assets/a.png':'assets/packed.png'},...extras};
  return {host,reads,open:()=>openWingGame(host,project,{clock:()=>now}),elapse:delta=>{now+=delta;}};
}

function encode(game,tick) {
  const frame = game.capture(tick);
  const pages = new Map(game.currentPages().map(({source,slot})=>[source,slot]));
  return encodeProjectFrame(frame,tick,pages);
}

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
      const node = game.sprite(g=>g.beginRadialGradientFill(0,-3,34,[
        {offset:0,color:0x123456,alpha:.98},{offset:.61,color:0x123456,alpha:.8},
        {offset:1,color:0x123456,alpha:0}
      ],39).drawEllipse(-35,-44,70,82).endFill());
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

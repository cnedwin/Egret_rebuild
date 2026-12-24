// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import { createAndroidPortableProject,createAndroidNativeWindow } from './portable-android.mjs';
import { openGame } from '../ios/fixture-game.mjs';
import { PAGE, createScene } from '../scene/scene.mjs';
import { encodeProjectFrame } from '../scene/project-frame.mjs';

test('standalone window service reflects actual replies and serializes toggles',async()=>{
  const actions=[],seen=[],lifetime=new AbortController();let fullscreen=false;
  const host={signal:lifetime.signal,sharedGameCapabilities:['host.windowControls'],host:{async call(name,{action},signal){
    assert.equal(name,'egret.windowControl');assert.equal(signal,lifetime.signal);actions.push(action);
    if(action==='toggle')fullscreen=!fullscreen;
    if(action==='focus')return {focused:true};if(action==='reload')return {accepted:true};return {fullscreen,matched:true};
  }}};
  const window=await createAndroidNativeWindow(host);assert.equal(window.fullscreen(),false);
  const off=window.onFullscreenChange(value=>seen.push(value));
  assert.deepEqual(await Promise.all([window.toggleFullscreen(),window.toggleFullscreen()]),[true,false]);
  fullscreen=true;await Promise.all([window.refresh(),window.refresh()]);assert.deepEqual(seen,[true,false,true]);
  assert.equal(await window.focus(),true);assert.equal(await window.reload(),true);off();
  assert.deepEqual(actions,['status','toggle','toggle','status','focus','reload']);lifetime.abort();
  await assert.rejects(createAndroidNativeWindow({...host,sharedGameCapabilities:[]}),/unavailable/);
});

test('opted standalone Android forwards bounded keyboard samples without treating them as touch',async()=>{
  const observed=[];let offered;
  const player=createAndroidPortableProject({width:8,height:8,openGame(host){offered=host.sharedGameCapabilities;return {
    width:8,height:8,pages:[],capture(){},close(){},dispatchKey(type,sample){observed.push([type,sample]);return true;}
  };}}, {page(){},releasePage(){},windowControlsVersion:()=>1,hostStart(){return false;},hostCancel(){},hostTake(){}});
  await player.start();try{
    assert.ok(offered.includes('input.keyboard')&&offered.includes('host.windowControls'));
    assert.equal(player.input({type:'keyDown',code:'KeyW',key:'w',repeat:false}),true);
    assert.equal(player.input({type:'keyUp',code:'KeyW',key:'w'}),true);
    assert.equal(player.input({type:'keyDown',code:'../bad',key:'x'}),false);
    assert.deepEqual(observed.map(([type,sample])=>[type,sample.code,sample.key]),[['down','KeyW','w'],['up','KeyW','w']]);
    player.pause();assert.equal(player.input({type:'keyDown',code:'KeyW',key:'w'}),false);
  }finally{await player.close();}
});

test('a player offers the senses of the phone that it names, and an older player none',async()=>{
  const native={page(){},releasePage(){},hostStart(){return false;},hostCancel(){},hostTake(){}};
  for(const [names,expected] of [[undefined,[]],['',[]],['vibrate motion location',['host.vibrate','host.motion','host.location']],
    ['location camera',['host.location']],['keepAwake',['host.keepAwake']]]){
    let offered;
    const player=createAndroidPortableProject({width:8,height:8,openGame(host){offered=host.sharedGameCapabilities;
      return {width:8,height:8,pages:[],capture(){},close(){}};}},names===undefined?native:{...native,senses:()=>names});
    await player.start();
    assert.deepEqual(offered.filter(name=>['host.vibrate','host.motion','host.location','host.keepAwake'].includes(name)),expected);
    await player.close();
  }
});

test('a player tells the languages of its system as a page does, and an older player none',async()=>{
  for(const [tags,expected] of [[undefined,undefined],['zh-Hans-CN,en-US,zh-CN',['zh-CN','en-US']],['zh-Hant-TW',['zh-TW']],
    ['sr-Latn-RS,fr',['sr-RS','fr']],['',[]]]){
    let told;
    const player=createAndroidPortableProject({width:8,height:8,openGame(host){told=host.languages;
      return {width:8,height:8,pages:[],capture(){},close(){}};}},{page(){},releasePage(){},...(tags!==undefined&&{languages:()=>tags})});
    await player.start();
    assert.deepEqual(told,expected);
    await player.close();
  }
});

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

test('a game that cannot open tells why once, in its own words',async () => {
  const wrong=new Error('No such picture'), released=[];
  const native={page(){},releasePage(slot){released.push(slot);}};
  const player=createAndroidPortableProject({width:32,height:32,async openGame(){throw wrong;}},native);
  await assert.rejects(player.start(),error=>error===wrong);
  assert.deepEqual(await player.close(),{pagesReleased:0});
  assert.deepEqual(released,[]);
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
// Use the exact authored display-capture fixtures already verified by Harmony.
test('Android renderer v6 publishes advanced 2D and 3D portable frames without a separate renderer', async () => {
  const {openGame: open2D} = await import('../harmonyos/examples/advanced-2d.mjs');
  const {openGame: open3D} = await import('../harmonyos/examples/advanced-world3d.mjs');
  const calls = [];
  const native = {
    projectFrameVersion: () => 6,
    portableWorldVersion: () => 7,
    page(slot,width,height,pixels) { calls.push(['upload',slot]); assert.equal(Buffer.from(pixels,'base64').length,width*height*4); },
    releasePage(slot) { calls.push(['release',slot]); }
  };
  const player = createAndroidPortableProject({width:128,height:96,openGame:open2D},native);
  const click = id => {
    assert.equal(player.input({type:'down',id,x:60,y:40}),true);
    assert.equal(player.input({type:'up',id,x:60,y:40}),true);
  };
  try {
    await player.start();
    const expected = ['EGR3','EGR4','EGR5','EGR6','EGR2'];
    for (let index=0;index<expected.length;index++) {
      if(index) click(index);
      assert.equal(Buffer.from(player.frame(index*16,2,index-1)).subarray(0,4).toString(),expected[index]);
    }
    assert.deepEqual(calls,[['upload',1],['release',1],['upload',1],['release',1],['upload',1]]);
  } finally { await player.close(); }
  assert.deepEqual(calls.at(-1),['release',1]);
  calls.length=0;
  const world = createAndroidPortableProject({width:192,height:128,openGame:open3D},native);
  try {
    await world.start();
    const first = Buffer.from(world.frame(0,5,-1));
    assert.equal(first.subarray(0,4).toString(),'E3D7');
    assert.equal(first.subarray(-first.readUInt32LE(8),-first.readUInt32LE(8)+4).toString(),'EGR6');
    const count = first.readUInt32LE(168);
    assert.ok(count>0);
    for(let ordinal=0;ordinal<count;ordinal++)
      assert.equal(Buffer.from(world.worldGeometryBatch(5,0,ordinal)).subarray(0,4).toString(),'E3G1');
    world.input({type:'down',id:0,x:90,y:80});
    world.input({type:'up',id:0,x:90,y:80});
    const second=Buffer.from(world.frame(16,5,0));
    assert.equal(second.readUInt32LE(168),0);
    const recovery=Buffer.from(world.recoverWorldFrame(5,1));
    assert.equal(recovery.readUInt32LE(168),count);
    assert.deepEqual(recovery.subarray(176),second.subarray(176));
    assert.deepEqual(calls,[['upload',1],['upload',2],['upload',3]]);
  } finally { await world.close(); }
  assert.deepEqual(calls.slice(-3),[['release',1],['release',2],['release',3]]);
  const old = createAndroidPortableProject({width:192,height:128,openGame:open3D},{...native,portableWorldVersion:undefined});
  try { await assert.rejects(old.start(),error=>/advanced World3D/.test(error.errors?.[0]?.message ?? error.message)); }
  finally { await old.close().catch(()=>{}); }
  let showWorld=false;
  const dynamic=createAndroidPortableProject({width:192,height:128,async openGame(host) {
    const game=await open3D(host);
    return {...game,get world3D(){return showWorld?game.world3D:undefined;}};
  }},{...native,portableWorldVersion:undefined});
  try {
    await dynamic.start();
    showWorld=true;
    assert.throws(()=>dynamic.frame(0,2,-1),/advanced World3D/);
  } finally { await dynamic.close(); }
});

test('portable Android exposes bounded image decode, raster and owned native editor events', async () => {
  const {copyImageData2DPixels,createImageData2D}=await import('@egret/engine');
  let player,host,reply,closed=0;
  const events=[],cancels=[];
  const native = {
    raster:() => JSON.stringify({widths:[3]}),
    decodeImage(encoded) {
      assert.deepEqual([...Buffer.from(encoded,'base64')],[2,3,4]);
      return JSON.stringify({width:2,height:1,pixels:Buffer.from([1,2,3,255,4,5,6,128]).toString('base64')});
    },
    hostStart(id,action,json){ assert.equal(action,'egret.editText'); reply={id,...JSON.parse(json)}; return true; },
    hostCancel(id){cancels.push(id);},
    hostTake(){return JSON.stringify({status:'confirmed',text:'测试'});}
  };
  const definition={width:32,height:32,openGame(h) {
    host=h;
    assert.deepEqual(host.raster.measureText([{text:'测',size:12}]),[3]);
    const pixels=new Uint8Array([0,2,3,4,0]);
    const image=host.images.decode(pixels.subarray(1,4));
    assert.deepEqual([...copyImageData2DPixels(image)],[1,2,3,255,4,5,6,128]);
    const page=host.images.page(1,image);
    const replacement=host.images.updateRegion(page,1,0,createImageData2D({width:1,height:1,pixels:new Uint8Array([9,8,7,255])}));
    assert.deepEqual([...replacement.pixels()],[1,2,3,255,9,8,7,255]);
    assert.deepEqual([...page.pixels()],[1,2,3,255,4,5,6,128]);
    return {width:32,height:32,pages:[],capture(){},input:e=>events.push(e),close(){closed++;}};
  }};
  player=createAndroidPortableProject(definition,native);
  await player.start();
  assert.ok(host.sharedGameCapabilities.includes('host.textEditor'));
  assert.ok(!host.sharedGameCapabilities.includes('host.textEditorPassword'));
  assert.ok(!host.sharedGameCapabilities.includes('host.textEditorValue'));
  const edit=host.host.call('egret.editText',{editorId:12});
  assert.equal(reply.editorId,12);
  assert.equal(player.input({type:'editorFocus',id:12}),true);
  assert.equal(player.input({type:'editorChange',id:12,text:'测试'}),true);
  assert.equal(player.input({type:'editorChange',id:12,text:1}),false);
  assert.equal(player.input({type:'editorFocus',id:0}),false);
  player.hostResult(reply.id,true);
  assert.deepEqual(await edit,{status:'confirmed',text:'测试'});
  assert.deepEqual(events,[{type:'editorFocus',id:12},{type:'editorChange',id:12,text:'测试'}]);
  player.pause();
  player.input({type:'editorChange',id:12,text:'late'});
  assert.equal(events.length,2);
  player.resume();
  const pending=host.host.call('egret.editText',{editorId:13});
  const cancelled=assert.rejects(pending,{name:'AbortError'});
  await player.close();
  await cancelled;
  assert.equal(closed,1);
  assert.deepEqual(cancels,[reply.id]);
  assert.throws(()=>host.images.decode(new Uint8Array([2,3,4])),{name:'AbortError'});
  // A player whose editor hides what is typed says so.
  const hiding=createAndroidPortableProject(definition,{...native,textEditorPasswordVersion:()=>1,textEditorValueVersion:()=>1});
  await hiding.start();
  assert.ok(['host.textEditorPassword','host.textEditorValue'].every(name=>host.sharedGameCapabilities.includes(name)));
  await hiding.close();
  const legacy=createAndroidPortableProject({width:32,height:32,openGame(oldHost){
    assert.equal(oldHost.raster,undefined);
    assert.equal(oldHost.images,undefined);
    return {width:32,height:32,pages:[],capture(){},close(){}};
  }},{});
  await legacy.start();
  await legacy.close();
});

test('only the explicit Android v8 transparent-world capability accepts transparent material opt-in', async () => {
  const {createPortableWorld3D}=await import('./portable-world3d.mjs');
  const {createEngine}=await import('@egret/engine');
  const {Scene3D,createPerspectiveCamera3D}=await import('@egret/engine/world3d');
  const openGame=async host=>{
    const engine=await createEngine({host}),scene=new Scene3D(),camera=createPerspectiveCamera3D();
    return {width:32,height:32,pages:[],
      world3D:createPortableWorld3D(()=>({scene,camera}),{advancedWorld3D:true,residentGeometry:true,
        streamGeometry:true,transparentMaterials:true}),
      capture:()=>engine.captureSharedFrame({width:32,height:32,clearAlpha:0,outputAlpha:'premultiplied'}),
      close:()=>engine.dispose()};
  };
  const host=v=>({projectFrameVersion:()=>6,portableWorldVersion:()=>v});
  const latest=createAndroidPortableProject({width:32,height:32,openGame},host(8));
  try { await latest.start();assert.equal(Buffer.from(latest.frame(0,1,-1)).subarray(0,4).toString(),'E3D7'); }
  finally { await latest.close(); }
  const previous=createAndroidPortableProject({width:32,height:32,openGame},host(7));
  try { await assert.rejects(previous.start(),error=>/transparent World3D/.test(error.errors?.[0]?.message??error.message)); }
  finally { await previous.close().catch(()=>{}); }
  const {createHarmonySession}=await import('../harmonyos/session.mjs');
  const harmony=createHarmonySession(openGame,{},undefined,{advancedWorld3D:true});
  try { await assert.rejects(harmony.ready,/transparent World3D/); }
  finally { await harmony.close().catch(()=>{}); }
});

test('custom fragment declarations require native World3D v9 and retire on older hosts',async()=>{
  const {createPortableWorld3D}=await import('./portable-world3d.mjs');
  const {createEngine}=await import('@egret/engine');
  const {Scene3D,createPerspectiveCamera3D,createCustomShader3D}=await import('@egret/engine/world3d');
  const openGame=async host=>{
    const engine=await createEngine({host}),scene=new Scene3D(),camera=createPerspectiveCamera3D();
    const shader=createCustomShader3D({key:'marker',glsl:'vec4 customFragment(vec4 c,vec3 p,vec3 n,vec2 uv){return c;}'});
    return {width:32,height:32,pages:[],world3D:createPortableWorld3D(()=>({scene,camera}),{
      advancedWorld3D:true,residentGeometry:true,streamGeometry:true,customFragmentPrograms:[{shader,variants:[1]}]}),
      capture:()=>engine.captureSharedFrame({width:32,height:32,clearAlpha:0,outputAlpha:'premultiplied'}),close:()=>engine.dispose()};
  };
  const host=v=>({projectFrameVersion:()=>6,portableWorldVersion:()=>v});
  const current=createAndroidPortableProject({width:32,height:32,openGame},host(9));
  try {await current.start();assert.equal(Buffer.from(current.frame(0,1,-1)).subarray(0,4).toString(),'E3D8');}
  finally {await current.close();}
  const old=createAndroidPortableProject({width:32,height:32,openGame},host(8));
  try {await assert.rejects(old.start(),error=>/effect profile/.test(error.errors?.[0]?.message??error.message));}
  finally {await old.close().catch(()=>{});}
  const {createHarmonySession}=await import('../harmonyos/session.mjs');
  const harmony=createHarmonySession(openGame,{},undefined,{advancedWorld3D:true});
  try {await assert.rejects(harmony.ready,/effect profile/);}
  finally {await harmony.close().catch(()=>{});}
});

test('native planar reflection is negotiated separately from the v9 fragment-only profile',async()=>{
  const {createPortableWorld3D}=await import('./portable-world3d.mjs');
  const {createEngine}=await import('@egret/engine');
  const {Scene3D,createPerspectiveCamera3D}=await import('@egret/engine/world3d');
  const openGame=async host=>{
    const engine=await createEngine({host}),scene=new Scene3D(),camera=createPerspectiveCamera3D();
    return {width:32,height:32,pages:[],world3D:createPortableWorld3D(()=>({scene,camera}),{
      advancedWorld3D:true,residentGeometry:true,streamGeometry:true,planarReflection:true}),
      capture:()=>engine.captureSharedFrame({width:32,height:32,clearAlpha:0,outputAlpha:'premultiplied'}),close:()=>engine.dispose()};
  };
  const host=v=>({projectFrameVersion:()=>6,portableWorldVersion:()=>v});
  const current=createAndroidPortableProject({width:32,height:32,openGame},host(10));
  try {await current.start();assert.equal(Buffer.from(current.frame(0,1,-1)).subarray(0,4).toString(),'E3D8');}
  finally {await current.close();}
  const old=createAndroidPortableProject({width:32,height:32,openGame},host(9));
  try {await assert.rejects(old.start(),error=>/effect profile/.test(error.errors?.[0]?.message??error.message));}
  finally {await old.close().catch(()=>{});}
});

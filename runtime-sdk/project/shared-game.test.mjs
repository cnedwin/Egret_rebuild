// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import {Bitmap,Sprite, createImageData2D,createEngine} from '@egret/engine';
import {Scene3D, CubeTexture3D, Texture3D, Mesh3D, createPlaneGeometry3D, createUnlitMaterial3D, createSprite3D, createPerspectiveCamera3D} from '@egret/engine/world3d';
import {defineSharedGame, openSharedGame} from './shared-game.mjs';
import {createPortableScene} from './portable-scene.mjs';
import {createPortableWorld3D} from './portable-world3d.mjs';
import {createNativeWorldPageRegistry} from './native-world-pages.mjs';
import {createAndroidPortableProject} from './portable-android.mjs';
import {createIosScene} from '../ios/scene.mjs';
import {createHarmonySession} from '../harmonyos/session.mjs';

function host(controller = new AbortController(), extras = {}) {
  return {signal: controller.signal, ...extras};
}

test('a shared definition names only known required capabilities and cannot be mutated', () => {
  const definition = defineSharedGame({width: 32, height: 16, requires: ['ui','input.touch'], create() { return {}; }});
  assert.deepEqual(definition.requires, ['ui','input.touch']);
  assert.ok(Object.isFrozen(definition));
  assert.ok(Object.isFrozen(definition.requires));
  assert.throws(() => defineSharedGame({...definition, requires: ['ui','ui']}), /duplicate/i);
  assert.throws(() => defineSharedGame({...definition, requires: ['browser.document']}), /unknown/i);
  assert.throws(() => defineSharedGame({...definition, width: 0}), /dimension/i);
});

test('missing actual capabilities refuse before setup, even with a caller claim', async () => {
  let setup = 0;
  const definition = defineSharedGame({width: 1, height: 1, requires: ['assets'], create() { setup++; return {}; }});
  await assert.rejects(openSharedGame(definition, host(undefined,{sharedGameCapabilities: ['ui']}), {
    capabilities: ['assets']
  }), {code:'SHARED_GAME_CAPABILITY_MISSING', missing:['assets']});
  await assert.rejects(openSharedGame(definition, host(), {capabilities:['assets']}),
    {code:'SHARED_GAME_CAPABILITY_MISSING', missing:['assets']});
  assert.equal(setup, 0);
});

test('native PCM dynamics requires a complete actual audio service, not a capability claim',async()=>{
  let setups=0;
  const definition=defineSharedGame({width:1,height:1,requires:['audio.nativeDynamics'],create(){setups++;return {};}});
  const partial={limiter(){return true;}};
  await assert.rejects(openSharedGame(definition,host(undefined,{sharedGameCapabilities:['audio.nativeDynamics'],audio:partial})),
    {code:'SHARED_GAME_CAPABILITY_MISSING',missing:['audio.nativeDynamics']});
  const session=createHarmonySession(async h=>{
    assert.ok(!h.sharedGameCapabilities.includes('audio.nativeDynamics'));
    await assert.rejects(openSharedGame(definition,h),{code:'SHARED_GAME_CAPABILITY_MISSING',missing:['audio.nativeDynamics']});
    return openSharedGame(defineSharedGame({width:1,height:1,requires:['ui'],create(){return {};}}),h);
  },{},undefined,false,partial);
  try{await session.ready;}finally{await session.close();}
  assert.equal(setups,0);
  const complete={...partial,play(){},gain(){},stop(){},alive(){},master(){}};
  const accepted=createHarmonySession(async h=>{
    assert.ok(h.sharedGameCapabilities.includes('audio.nativeDynamics'));
    return openSharedGame(definition,h);
  },{},undefined,false,complete);
  try{await accepted.ready;}finally{await accepted.close();}
  assert.equal(setups,1);
});
test('one captured tick survives presentation retry, pauses, closes once and permits a new game', async () => {
  let now = 10, setup = 0, closed = 0, retired = 0, fail = true;
  const updates = [], events = [], frames = [];
  const definition = defineSharedGame({width:32,height:16,clearColor:0x556677,requires:['ui'], create({engine,scope}) {
    setup++;
    scope.use({dispose(){ retired++; }});
    const marker = engine.stage.addChild(scope.use(new Sprite()));
    marker.graphics.beginFill(0xffffff).drawRect(0,0,8,8).endFill();
    return {update(time){ updates.push(time); marker.x = 2; },
      input(event) { events.push(event.type); },
      pause(){events.push('pause');},resume(){events.push('resume');},
      close(){closed++;}};
  }});
  const options = {clock:()=>now,capabilities:['ui'],present(frame,world,id) {
    assert.equal(world,undefined); frames.push({frame,id});
    if (fail) { fail=false; throw Error('presentation backpressure'); }
    return frame;
  }};
  const view = await openSharedGame(definition,host(),options);
  assert.throws(()=>view.present(0), /presentation backpressure/);
  now += 20;
  const retry = view.present(0);
  assert.equal(retry,frames[0].frame);
  assert.equal(updates.length,1);
  view.input({type:'down',id:1,x:2,y:3,dx:0,dy:0});
  view.pause(); view.resume();
  now += 20;
  assert.notEqual(view.capture(1),retry);
  assert.throws(()=>view.capture(0), /stale/i);
  assert.deepEqual(events,['down','pause','resume']);
  const closing = view.close();
  assert.equal(view.close(),closing);
  await closing;
  assert.throws(()=>view.capture(1), /closed/i);
  assert.equal(closed,1); assert.equal(retired,1);
  const reopened = await openSharedGame(definition,host(),options);
  await reopened.close();
  assert.equal(setup,2); assert.equal(closed,2); assert.equal(retired,2);
});

test('abort during setup cancels the scope and prevents an old game hanging back', async () => {
  const controller=new AbortController();
  let begin, complete, released=0, closed=0;
  const entered=new Promise(resolve=>{begin=resolve;});
  const gate=new Promise(resolve=>{complete=resolve;});
  const definition=defineSharedGame({width:3,height:3,requires:['ui'],async create({scope}) {
    scope.use({dispose(){released++;}});
    begin();
    await gate;
    return {close(){closed++;}};
  }});
  const opening=openSharedGame(definition,host(controller),{capabilities:['ui']});
  await entered;
  controller.abort(new Error('leave scene'));
  complete();
  await assert.rejects(opening,/leave scene/);
  assert.equal(released,1); assert.equal(closed,1);
});

test('a declared World3D game uses the same source with browser and native presentation', async () => {
  const definition=defineSharedGame({width:32,height:24,requires:['ui','world3d'],create({engine,scope,publishPage}){
    const scene=scope.use(new Scene3D()), camera=createPerspectiveCamera3D({fov:60,near:0.1,far:10});
    scene.addChild(camera);
    const marker=engine.stage.addChild(scope.use(new Sprite()));
    marker.graphics.beginFill(0x00ffaa).drawRect(0,0,3,3).endFill();
    publishPage(1,createImageData2D({width:1,height:1,pixels:Uint8Array.of(1,2,3,255)}));
    const extra = Object.freeze([]);
    return {world3D:()=>({scene,camera}),worldPages:()=>extra};
  }});
  const caps=['ui','world3d'];
  await assert.rejects(openSharedGame(definition,host(),{capabilities:caps}),/World3D adapter/i);
  const browser=await openSharedGame(definition,host(),{capabilities:caps,world3D:{kind:'browser'},
    present(frame,view) { assert.equal(frame.clearAlpha,0); return view; }});
  try {
    assert.equal(browser.world3D,undefined);
    assert.equal(browser.present(0).scene,browser.currentWorld3D().scene);
    assert.equal(browser.currentPages(),browser.currentPages());
  } finally {await browser.close();}
  const uploaded=[];
  const scene=createPortableScene({upload(slot){uploaded.push(slot);return true;},release(){return true;}},pHost=>
    openSharedGame(definition,pHost,{world3D:{kind:'native',compose:getView=>createPortableWorld3D(getView)}}),
  'Test',{sharedGameCapabilities:['world3d']});
  await scene.start();
  try {
    assert.equal(scene.publish(),true);
    assert.deepEqual(uploaded,[1]);
    const packet=scene.frame(0);
    assert.ok(['E3D1','E3D2'].includes(Buffer.from(packet).subarray(0,4).toString('ascii')));
  } finally {await scene.close();}
});

test('native hosts publish negotiated services and reject absent full-run raster capabilities', async () => {
  const profiles={};
  function open(name) { return h=>{
    profiles[name]=h.sharedGameCapabilities;
    return openSharedGame(defineSharedGame({width:1,height:1,requires:['ui','input.touch'],create(){return {};}}),h);
  }; }
  const android=createAndroidPortableProject({width:1,height:1,openGame:open('android')},{
    projectFrameVersion:()=>6,portableWorldVersion:()=>10,
    page(){},releasePage(){},raster(){throw Error('No raster work expected');},
    readText(){},readBytes(){},openChunks(){},nextChunk(){},takeTextResult(){},cancelReadText(){},
    saveRead(){},saveWrite(){},saveRemove(){}
  });
  const ios=createIosScene({rasterizeGlyphs(){return true;}},open('ios'));
  const harmony=createHarmonySession(open('harmony'),{},undefined,{advancedWorld3D:true});
  await Promise.all([android.start(),ios.start(),harmony.ready]);
  try {
    assert.ok(profiles.android.includes('world3d.planarReflection'));
    assert.ok(profiles.android.includes('ui.text'));
    assert.ok(profiles.android.includes('assets'));
    assert.ok(profiles.android.includes('storage'));
    assert.ok(!profiles.android.includes('audio'));
    assert.ok(profiles.ios.includes('ui.glyphs'));
    assert.ok(!profiles.ios.includes('ui.text'));
    assert.ok(!profiles.ios.includes('world3d.advanced'));
    assert.ok(profiles.harmony.includes('world3d.advanced'));
    assert.ok(!profiles.harmony.includes('world3d.planarReflection'));
    assert.ok(!profiles.harmony.includes('network'));
  } finally {await Promise.all([android.close(),ios.close(),harmony.close()]);}
});

test('a network provider must report its configured capabilities before game setup', async () => {
  let setups=0, calls=0, received;
  const definition=defineSharedGame({width:1,height:1,requires:['network'],create(services){
    setups++; received=services.network; return {};
  }});
  const provider={async capabilities(){calls++;return null;},request(){},connect(){}};
  await assert.rejects(openSharedGame(definition,host(undefined,{network:provider}),{capabilities:['network']}),
    {code:'SHARED_GAME_CAPABILITY_MISSING',missing:['network']});
  assert.equal(setups,0);
  provider.capabilities=async()=>({httpMethods:['GET'],httpHeaders:true,webSocket:false,webSocketRedirects:'unavailable'});
  const game=await openSharedGame(definition,host(undefined,{network:provider}),{capabilities:['network']});
  try {assert.equal(received,provider); assert.equal(setups,1); assert.equal(calls,1);}
  finally {await game.close();}
});

test('native World3D adapter must opt into the declared profile, not just target a capable renderer',async()=>{
  let closed=0;
  const definition=defineSharedGame({width:8,height:8,requires:['world3d','world3d.skinning'],create({scope}){
    const scene=scope.use(new Scene3D()),camera=createPerspectiveCamera3D({near:.1,far:10,fov:60});
    scene.addChild(camera);
    return {world3D:()=>({scene,camera}),close(){closed++;}};
  }});
  const options={capabilities:['world3d','world3d.skinning'],world3D:{kind:'native',compose:view=>createPortableWorld3D(view)}};
  await assert.rejects(openSharedGame(definition,host(),options),{code:'SHARED_GAME_CAPABILITY_MISSING',missing:['world3d.skinning']});
  assert.equal(closed,1);
  options.world3D.compose=view=>createPortableWorld3D(view,{skinning:true});
  const game=await openSharedGame(definition,host(),options);
  await game.close();
  assert.equal(closed,2);
});

test('a game with text opens in a HarmonyOS JSVM that has no Unicode data', async () => {
  const descriptor=Object.getOwnPropertyDescriptor(globalThis,'EgretHarmonyRaster');
  const segmenter=Object.getOwnPropertyDescriptor(Intl,'Segmenter');
  let letters, session;
  try {
    Object.defineProperty(Intl,'Segmenter',{configurable:true,value:undefined});
    globalThis.EgretHarmonyRaster={
      decodeImage(){},measureText(){},measureTextInk(){},drawText(){}
    };
    session=createHarmonySession(host=>openSharedGame(defineSharedGame({width:1,height:1,requires:['ui','ui.text','ui.glyphs'],create(){
      letters=host.raster.graphemes('夜航e\u0301灯');
      return {};
    }}),host),{});
    await session.ready;
    assert.deepEqual(letters,['夜','航','e\u0301','灯']);
  } finally {
    if (session) {
      try {await session.close();} catch { /* Failed setup is already reported by ready. */ }
    }
    if (descriptor) Object.defineProperty(globalThis,'EgretHarmonyRaster',descriptor);
    else delete globalThis.EgretHarmonyRaster;
    if (segmenter) Object.defineProperty(Intl,'Segmenter',segmenter);
    else delete Intl.Segmenter;
  }
});

test('a held native World3D adapter cannot recover or trim after game retirement', async () => {
  let calls=0, closed=0;
  const definition=defineSharedGame({width:8,height:8,requires:['world3d','world3d.residentGeometry','world3d.streamGeometry'],create({scope}){
    const scene=scope.use(new Scene3D()),camera=createPerspectiveCamera3D({near:.1,far:10,fov:60});
    scene.addChild(camera);
    return {world3D:()=>({scene,camera}),close(){closed++;}};
  }});
  const encoder={
    skinning:true,
    encode(){calls++;return new Uint8Array(1);},
    recover(){calls++;return new Uint8Array(2);},
    geometryBatch(){calls++;return new Uint8Array(3);},
    trimResidentGeometry(){calls++;}
  };
  const session=await openSharedGame(definition,host(),{capabilities:[...definition.requires,'world3d.skinning'],world3D:{kind:'native',compose:()=>encoder}});
  const adapter=session.world3D;
  assert.equal(adapter.skinning,true);
  assert.equal(adapter,session.world3D);
  assert.notEqual(adapter,encoder);
  assert.equal(adapter.recover(1,2).length,2);
  assert.equal(adapter.geometryBatch(1,2,0).length,3);
  adapter.trimResidentGeometry();
  const closing=session.close();
  for (const call of [()=>adapter.encode(),()=>adapter.recover(1,2),()=>adapter.geometryBatch(1,2,0),()=>adapter.trimResidentGeometry()])
    assert.throws(call,/closed/i);
  await closing;
  assert.throws(()=>adapter.recover(1,2),/closed/i);
  assert.equal(calls,3);
  assert.equal(closed,1);
});

test('native adapter opts into additional capabilities only when its host admitted them', async () => {
  let closed=0;
  const definition=defineSharedGame({width:8,height:8,requires:['world3d'],create({scope}){
    const scene=scope.use(new Scene3D()),camera=createPerspectiveCamera3D({near:.1,far:10,fov:60});
    scene.addChild(camera);
    return {world3D:()=>({scene,camera}),close(){closed++;}};
  }});
  const options={world3D:{kind:'native',compose:view=>createPortableWorld3D(view,{
    residentGeometry:true,streamGeometry:true,advancedWorld3D:true
  })}};
  await assert.rejects(openSharedGame(definition,host(undefined,{sharedGameCapabilities:['world3d']}),options),{
    code:'SHARED_GAME_CAPABILITY_MISSING',missing:['world3d.residentGeometry','world3d.streamGeometry','world3d.advanced']
  });
  assert.equal(closed,1);
  const game=await openSharedGame(definition,host(undefined,{sharedGameCapabilities:[
    'world3d','world3d.residentGeometry','world3d.streamGeometry','world3d.advanced'
  ]}),options);
  await game.close();
  assert.equal(closed,2);
});

test('composable shared games refuse legacy capability before factory and retire their native encoder', async()=>{
  let opened=0,closed=0;
  const definition=defineSharedGame({width:8,height:8,requires:['world3d','world3d.composable'],create({scope}){
    opened++;
    const scene=scope.use(new Scene3D()),camera=createPerspectiveCamera3D({near:.1,far:10,fov:60});
    scene.addChild(camera);
    return {world3D:()=>({scene,camera}),close(){closed++;}};
  }});
  const options={world3D:{kind:'native',compose:view=>createPortableWorld3D(view,{
    composableWorld3D:true,residentGeometry:true,streamGeometry:true
  })}};
  const older=['world3d','world3d.instancing','world3d.residentGeometry','world3d.streamGeometry','world3d.mixedMaterials'];
  await assert.rejects(openSharedGame(definition,host(undefined,{sharedGameCapabilities:older}),options),{
    code:'SHARED_GAME_CAPABILITY_MISSING',missing:['world3d.composable']
  });
  assert.equal(opened,0);
  const newer=[...older,'world3d.composable'];
  const session=await openSharedGame(definition,host(undefined,{sharedGameCapabilities:newer}),options);
  const adapter=session.world3D;
  assert.equal(adapter.composableWorld3D,true);
  const hud=new Uint8Array(24),header=new DataView(hud.buffer);
  [0x32524745,0,8,8,0,0].forEach((word,i)=>header.setUint32(i*4,word,true));
  const packet=adapter.encode(hud,new Map(),1,-1);
  assert.equal(new DataView(packet.buffer).getUint32(0,true),0x42443345);
  assert.equal(new DataView(adapter.recover(1,0).buffer).getUint32(0,true),0x42443345);
  await session.close();
  assert.throws(()=>adapter.recover(1,0),/closed/);
  assert.equal(opened,1);assert.equal(closed,1);
});

test('native alpha masks require an independent actual renderer probe across all three hosts',async()=>{
  const offered={},open=name=>async host=>{offered[name]=host.sharedGameCapabilities;return {width:1,height:1,pages:[],capture(){},close(){}};};
  const runners=[];
  for(const version of [undefined,0,1]) {
    const name=String(version),probe=version===undefined?{}:{projectMaskVersion:()=>version};
    const a=createAndroidPortableProject({width:1,height:1,openGame:open('android'+name)},
      {projectFrameVersion:()=>6,page(){},releasePage(){},...probe});
    const i=createIosScene(probe,open('ios'+name));
    const h=createHarmonySession(open('harmony'+name),{},undefined,{alphaMask:version===1});
    runners.push([a,a.start()],[i,i.start()],[h,h.ready]);
  }
  const old=createAndroidPortableProject({width:1,height:1,openGame:open('androidV5')},
    {projectFrameVersion:()=>5,projectMaskVersion:()=>1});
  runners.push([old,old.start()]);
  try{
    await Promise.all(runners.map(([,ready])=>ready));
    for(const name of ['android','ios','harmony'])for(const version of [undefined,0,1])
      assert.equal(offered[name+version].includes('ui.alphaMask'),version===1,name+version);
    assert.ok(!offered.androidV5.includes('ui.alphaMask'));
  }finally{await Promise.all(runners.map(([session])=>session.close()));}
  let opened=0;
  const definition=defineSharedGame({width:8,height:8,requires:['ui.alphaMask'],create({capabilities}){
    opened++;assert.equal(capabilities.alphaMask,true);return {};
  }});
  await assert.rejects(openSharedGame(definition,host(undefined,{sharedGameCapabilities:['ui']})),
    {code:'SHARED_GAME_CAPABILITY_MISSING',missing:['ui.alphaMask']});
  assert.equal(opened,0);
  const game=await openSharedGame(definition,host(undefined,{sharedGameCapabilities:['ui','ui.alphaMask']}));
  await game.close();assert.equal(opened,1);
});

test('composable lighting must be declared and negotiated independently of material-only E3DB',async()=>{
  let opened=0,closed=0;
  const base=['world3d','world3d.composable'], older=[...base,'world3d.instancing','world3d.residentGeometry','world3d.streamGeometry'],
    newer=[...older,'world3d.composableLighting'];
  const definition=defineSharedGame({width:8,height:8,requires:[...base,'world3d.composableLighting'],create({scope}){
    opened++;
    const scene=scope.use(new Scene3D()),camera=createPerspectiveCamera3D({near:.1,far:10,fov:60});
    scene.addChild(camera);
    return {world3D:()=>({scene,camera}),close(){closed++;}};
  }});
  assert.throws(()=>defineSharedGame({...definition,requires:['world3d','world3d.composableLighting']}),/requires.*composable/i);
  const adapter=(lighting)=>({world3D:{kind:'native',compose:view=>createPortableWorld3D(view,{
    composableWorld3D:true,residentGeometry:true,streamGeometry:true,composableLighting:lighting
  })}});
  await assert.rejects(openSharedGame(definition,host(undefined,{sharedGameCapabilities:older}),adapter(true)),{
    code:'SHARED_GAME_CAPABILITY_MISSING',missing:['world3d.composableLighting']
  });
  assert.equal(opened,0);
  await assert.rejects(openSharedGame(definition,host(undefined,{sharedGameCapabilities:newer}),adapter(false)),{
    code:'SHARED_GAME_CAPABILITY_MISSING',missing:['world3d.composableLighting']
  });
  assert.equal(closed,1);
  await assert.rejects(openSharedGame({...definition,requires:base},host(undefined,{sharedGameCapabilities:newer}),adapter(true)),/explicit.*composableLighting/i);
  assert.equal(closed,2);
  const session=await openSharedGame(definition,host(undefined,{sharedGameCapabilities:newer}),adapter(true));
  assert.equal(session.world3D.composableLighting,true);
  await session.close();
  assert.equal(closed,3);
});

test('shared native IBL demands explicit adapter, manifest and a compatible renderer',async()=>{
  const base=['world3d','world3d.composable','world3d.instancing','world3d.residentGeometry','world3d.streamGeometry'];
  const capability='world3d.composableIbl';
  const def=defineSharedGame({width:8,height:8,requires:[...base,capability],create({scope}){
    const scene=scope.use(new Scene3D()),camera=createPerspectiveCamera3D({near:.1,far:10,fov:60});
    return {world3D:()=>({scene,camera})};
  }});
  assert.throws(()=>defineSharedGame({...def,requires:['world3d',capability]}),/requires.*composable/);
  const opt=enabled=>({world3D:{kind:'native',compose:view=>createPortableWorld3D(view,{
    composableWorld3D:true,residentGeometry:true,streamGeometry:true,composableIbl:enabled})}});
  const legacy=host(undefined,{sharedGameCapabilities:base}),available=host(undefined,{sharedGameCapabilities:[...base,capability]});
  await assert.rejects(openSharedGame(def,legacy,opt(true)),{code:'SHARED_GAME_CAPABILITY_MISSING',missing:[capability]});
  await assert.rejects(openSharedGame(def,available,opt(false)),{code:'SHARED_GAME_CAPABILITY_MISSING',missing:[capability]});
  await assert.rejects(openSharedGame({...def,requires:base},available,opt(true)),/explicit.*composableIbl/);
  const session=await openSharedGame(def,available,opt(true));
  try {assert.equal(session.world3D.composableIbl,true);} finally {await session.close();}
});
test('the actual IBL packet cannot bypass the host with a forged older adapter',async()=>{
  const scene=new Scene3D(),camera=createPerspectiveCamera3D({aspect:1});
  const face={width:1,height:1,data:new Uint8Array([90,125,145,255])};
  scene.environment=new CubeTexture3D(Array(6).fill(face),{mipmaps:false});
  const registry=createNativeWorldPageRegistry(),pages=registry.capture(scene);
  const world=createPortableWorld3D(()=>({scene,camera}),{composableWorld3D:true,residentGeometry:true,streamGeometry:true,composableIbl:true});
  const cfg={advanced2D:true,instancedWorld3D:true,mixedWorld3D:true,composableWorld3D:true};
  let current=world;
  const open=async host=>{const engine=await createEngine({host});return {width:8,height:8,pages,world3D:current,capture:()=>engine.captureSharedFrame({width:8,height:8,clearAlpha:0}),close:()=>engine.dispose()};};
  const old=createPortableScene({},open,'v12',cfg);
  await assert.rejects(old.start(),/IBL profile/);await old.close().catch(()=>{});
  const modern=createPortableScene({},open,'v13',{...cfg,composableIbl:true});await modern.start();
  let packet;
  try {packet=new Uint8Array(modern.frame(0,1,-1));assert(packet.byteLength>0);}finally{await modern.close();}
  current={...world,composableIbl:undefined,encode:()=>packet};
  const forged=createPortableScene({},open,'v12',cfg);await forged.start();
  try {assert.throws(()=>forged.frame(0,1,-1),/IBL packet/);}finally{await forged.close();registry.dispose();}
});
test('surface profiles require independent explicit declarations and real host admission',async()=>{
  const base=['world3d','world3d.composable','world3d.residentGeometry','world3d.streamGeometry','world3d.instancing'];
  for(const flag of ['composableUvTransform','composableBillboards']){
    const cap='world3d.'+flag,def=defineSharedGame({width:8,height:8,requires:[...base,cap],create({scope}){
      const scene=scope.use(new Scene3D()),camera=createPerspectiveCamera3D({near:.1,far:10,fov:60});
      return {world3D:()=>({scene,camera})};
    }});
    assert.throws(()=>defineSharedGame({...def,requires:['world3d',cap]}),/requires.*composable/);
    const adapter=enabled=>({world3D:{kind:'native',compose:view=>createPortableWorld3D(view,{
      composableWorld3D:true,residentGeometry:true,streamGeometry:true,[flag]:enabled})}});
    const old=host(undefined,{sharedGameCapabilities:base}),newHost=host(undefined,{sharedGameCapabilities:[...base,cap]});
    await assert.rejects(openSharedGame(def,old,adapter(true)),{code:'SHARED_GAME_CAPABILITY_MISSING',missing:[cap]});
    await assert.rejects(openSharedGame(def,newHost,adapter(false)),{code:'SHARED_GAME_CAPABILITY_MISSING',missing:[cap]});
    await assert.rejects(openSharedGame({...def,requires:base},newHost,adapter(true)),/explicit/);
    const session=await openSharedGame(def,newHost,adapter(true));
    try {assert.equal(session.world3D[flag],true);}finally{await session.close();}
  }
});
test('actual UVT1/BIL1 packets cannot bypass independent host gates, including stale recovery adapters',async()=>{
  for(const flag of ['composableUvTransform','composableBillboards']){
    const uv=flag==='composableUvTransform',scene=new Scene3D(),camera=createPerspectiveCamera3D({aspect:1}).setPosition(0,0,5);
    if(uv){const map=new Texture3D({width:1,height:1,data:new Uint8Array([100,200,100,255])},{flipY:false});map.offset[0]=.25;
      scene.addChild(new Mesh3D(createPlaneGeometry3D(),createUnlitMaterial3D({map})));}
    else scene.addChild(createSprite3D());
    const registry=createNativeWorldPageRegistry(),pages=registry.capture(scene);
    const world=createPortableWorld3D(()=>({scene,camera}),{composableWorld3D:true,residentGeometry:true,streamGeometry:true,[flag]:true});
    const cfg={advanced2D:true,instancedWorld3D:true,mixedWorld3D:true,composableWorld3D:true};
    const message=uv?/UV transform/:/billboard/;let current=world;
    const open=async host=>{const engine=await createEngine({host});return {width:8,height:8,pages,world3D:current,capture:()=>engine.captureSharedFrame({width:8,height:8,clearAlpha:0}),close:()=>engine.dispose()};};
    const old=createPortableScene({},open,'old',{...cfg,[uv?'composableBillboards':'composableUvTransform']:true});
    await assert.rejects(old.start(),message);await old.close().catch(()=>{});
    const modern=createPortableScene({},open,'new',{...cfg,[flag]:true});await modern.start();
    let packet;try{packet=new Uint8Array(modern.frame(0,1,-1));assert(packet.byteLength>0);}finally{await modern.close();}
    current={...world,[flag]:undefined,encode:()=>packet,recover:()=>packet};
    const forged=createPortableScene({},open,'forged',cfg);await forged.start();
    try{assert.throws(()=>forged.frame(0,1,-1),message);assert.throws(()=>forged.recoverWorldFrame(1,0),message);}finally{await forged.close();registry.dispose();}
  }
});
test('linear fog and shared cube sky packets require exact independent capabilities and refuse forged recovery',async()=>{
  const common=['world3d','world3d.composable','world3d.residentGeometry','world3d.streamGeometry','world3d.instancing'];
  const cfg={advanced2D:true,instancedWorld3D:true,mixedWorld3D:true,composableWorld3D:true,composableLighting:true,composableIbl:true};
  for(const [flag,dependency,required,pattern] of [['composableLinearFog','composableLighting','world3d.composableLighting',/linear fog/i],['composableSkyCube','composableIbl','world3d.composableIbl',/sky cube/i]]){
    const cap='world3d.'+flag,scene=new Scene3D(),camera=createPerspectiveCamera3D({aspect:1}).setPosition(0,0,5);
    scene.addChild(new Mesh3D(createPlaneGeometry3D(),createUnlitMaterial3D()));
    if(flag==='composableLinearFog')scene.fog={kind:'linear',near:1,far:10,color:[.1,.2,.3]};
    else {const face={width:1,height:1,data:new Uint8Array([100,120,140,255])};scene.background=scene.environment=new CubeTexture3D(Array(6).fill(face));}
    assert.throws(()=>defineSharedGame({width:8,height:8,requires:[...common,cap],create(){return {world3D:()=>({scene,camera})};}}),/requires/);
    assert.doesNotThrow(()=>defineSharedGame({width:8,height:8,requires:[...common,required,cap],create(){return {world3D:()=>({scene,camera})};}}));
    const registry=createNativeWorldPageRegistry(),pages=registry.capture(scene);
    const world=createPortableWorld3D(()=>({scene,camera}),{composableWorld3D:true,residentGeometry:true,streamGeometry:true,[dependency]:true,[flag]:true});
    let current=world;
    const open=async host=>{const engine=await createEngine({host});return {width:8,height:8,pages,world3D:current,capture:()=>engine.captureSharedFrame({width:8,height:8,clearAlpha:0}),close:()=>engine.dispose()};};
    const old=createPortableScene({},open,'old',cfg);await assert.rejects(old.start(),pattern);await old.close().catch(()=>{});
    const modern=createPortableScene({},open,'modern',{...cfg,[flag]:true});await modern.start();
    let packet;try{packet=new Uint8Array(modern.frame(0,1,-1));assert(packet.byteLength>0);}finally{await modern.close();}
    current={...world,[flag]:undefined,encode:()=>packet,recover:()=>packet};
    const forged=createPortableScene({},open,'forged',cfg);await forged.start();
    try{assert.throws(()=>forged.frame(0,1,-1),pattern);assert.throws(()=>forged.recoverWorldFrame(1,0),pattern);}finally{await forged.close();registry.dispose();}
  }
});
test('all three native hosts gate composable lighting by their renderer version, not legacy capability claims',async()=>{
  const offered={},open=name=>async host=>{offered[name]=host.sharedGameCapabilities;return {width:1,height:1,pages:[],capture(){},close(){}};};
  const common={worldInstancingVersion:()=>1,worldMixedMaterialsVersion:()=>1,page(){},releasePage(){}};
  const runners=[];
  for(const version of [0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20]){
    const probe=version===0?{}:{worldComposableVersion:()=>version};
    const a=createAndroidPortableProject({width:1,height:1,openGame:open('android'+version)},
      {projectFrameVersion:()=>6,portableWorldVersion:()=>10,...common,...probe});
    const i=createIosScene({...common,...probe},open('ios'+version));
    const h=createHarmonySession(open('harmony'+version),{},undefined,{instancedWorld3D:true,mixedWorld3D:true,
      composableWorld3D:version>=1,composableLighting:version>=2,composableShadows:version>=3,composablePbrMaps:version>=4,composableParticles:version>=5,composableReflection:version>=6,composablePost:version>=7,composableSamplers:version>=8,composableAdvancedTransparency:version>=9,composableTiledLights:version>=10,composableSsao:version>=11,composableCustomPost:version>=11,composableLargeInstances:version>=12,composableHdrInstances:version>=12,composableIbl:version>=13,composableAdvancedShadows:version>=14,composableUvTransform:version>=15,composableBillboards:version>=16,composableLinearFog:version>=17,composableSkyCube:version>=18,composableWater:version>=19,composableThinTransmission:version>=20});
    runners.push([a,a.start()],[i,i.start()],[h,h.ready]);
  }
  try{
    await Promise.all(runners.map(([,ready])=>ready));
    for(const name of ['android','ios','harmony'])for(const version of [0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20]){
      const capabilities=offered[name+version];
      assert.equal(capabilities.includes('world3d.composable'),version>=1,name+version);
      assert.equal(capabilities.includes('world3d.composableLighting'),version>=2,name+version);
      assert.equal(capabilities.includes('world3d.composableShadows'),version>=3,name+version);
      assert.equal(capabilities.includes('world3d.composablePbrMaps'),version>=4,name+version);
      assert.equal(capabilities.includes('world3d.composableParticles'),version>=5,name+version);
      assert.equal(capabilities.includes('world3d.composableReflection'),version>=6,name+version);
      assert.equal(capabilities.includes('world3d.composablePost'),version>=7,name+version);
      assert.equal(capabilities.includes('world3d.composableSamplers'),version>=8,name+version);
      assert.equal(capabilities.includes('world3d.composableAdvancedTransparency'),version>=9,name+version);
      assert.equal(capabilities.includes('world3d.composableTiledLights'),version>=10,name+version);
      assert.equal(capabilities.includes('world3d.composableLargeInstances'),version>=12,name+version);
      assert.equal(capabilities.includes('world3d.composableHdrInstances'),version>=12,name+version);
      assert.equal(capabilities.includes('world3d.composableIbl'),version>=13,name+version);
      assert.equal(capabilities.includes('world3d.composableAdvancedShadows'),version>=14,name+version);
      assert.equal(capabilities.includes('world3d.composableUvTransform'),version>=15,name+version);
      assert.equal(capabilities.includes('world3d.composableBillboards'),version>=16,name+version);
      assert.equal(capabilities.includes('world3d.composableLinearFog'),version>=17,name+version);
      assert.equal(capabilities.includes('world3d.composableSkyCube'),version>=18,name+version);
      assert.equal(capabilities.includes('world3d.composableWater'),version>=19,name+version);
      assert.equal(capabilities.includes('world3d.composableThinTransmission'),version>=20,name+version);
      assert.equal(capabilities.includes('world3d.composableSsao'),version>=11,name+version);
      assert.equal(capabilities.includes('world3d.composableCustomPost'),version>=11&&name!=='ios',name+version);
      if(name!=='android')assert.equal(capabilities.includes('world3d.advanced'),false,name+version);
    }
  }finally{await Promise.all(runners.map(([session])=>session.close()));}
});

test('opt-in shared view services use one definition and page owner in native and browser adapters',async()=>{
  const required=['ui','ui.text','assets','input.touch','ui.views'];
  const words='营建 Build';
  let activations=0,closings=0,opened=0,now=10;const raw=[];
  const definition=defineSharedGame({width:320,height:180,requires:required,async create({views,engine,scope,raster,publishTransientPage,publishPage}){
    opened++;
    const ordinary=scope.use(await raster.acquireText(12,12,[{text:"A",size:12,x:0,y:0,maxWidth:12,color:"#ffffff"}]));
    engine.stage.addChild(scope.use(new Bitmap(ordinary)));
    const transient=publishTransientPage(createImageData2D({width:1,height:1,pixels:Uint8Array.of(255,255,255,255)}));scope.use({dispose:()=>transient.release()});
    assert.throws(()=>publishPage(192,createImageData2D({width:1,height:1,pixels:Uint8Array.of(255,255,255,255)})),/Texture page ID/);
    const view=views.show({root:{type:'panel',name:'sheet',width:280,height:150,children:[
      {type:'button',name:'buy',x:10,y:10,width:140,height:40,text:words},
      {type:'image',name:'icon',x:180,y:10,width:32,height:32,src:'icon.png'}
    ]}},{bind:{buy:{tap(){activations++;}}}});
    await view.textReady('buy');
    return {input(event){raw.push(event.type);},close(){view.close();closings++;}};
  }});
  const raster={
    loadPng(){throw Error('unused');},
    measureText(runs){return runs.map(run=>run.text.length*run.size/2);},
    graphemes(text){return Array.from(text);},
    measureTextInk(runs){return runs.map(run=>({width:run.text.length*run.size/2,ascent:run.size*.8,descent:run.size*.2,left:0,right:run.text.length*run.size/2,top:-run.size*.8,bottom:run.size*.2}));},
    drawText(width,height){return createImageData2D({width,height,pixels:new Uint8Array(width*height*4).fill(255)});}
  };
  const assets={readText(){},readBytes(){},async *readChunks(){yield Uint8Array.of(1,2,3);}};
  const bitmap=()=>createImageData2D({width:2,height:2,pixels:new Uint8Array(16).fill(255)});
  await assert.rejects(openSharedGame(definition,host(undefined,{assets,raster,sharedGameCapabilities:required})),error=>error.missing?.includes('ui.views'));
  for(const mode of ['native','browser']){
    const extras=mode==='native'?{sharedGameCapabilities:required,images:{decode:bitmap}}:{decodeViewImage:async()=>bitmap()};
    const session=await openSharedGame(definition,host(undefined,{...extras,assets,raster}),{clock:()=>now,capabilities:required});
    await new Promise(resolve=>setTimeout(resolve,0));
    let frame=session.capture(0),pages=session.currentPages();assert(frame.pages.some(page=>pages.some(native=>native.source===page.source)));
    assert(pages.length>=4);assert(pages.some(page=>page.slot<=191));assert(pages.some(page=>page.slot>=192));assert.equal(new Set(pages.map(page=>page.slot)).size,pages.length);
    assert.equal(session.capture(0),frame);assert.equal(session.currentPages(),pages);
    session.input({type:'down',id:1,x:30,y:30,dx:0,dy:0});
    session.input({type:'up',id:1,x:30,y:30,dx:0,dy:0});
    session.input({type:'down',id:2,x:30,y:30,dx:0,dy:0});session.input({type:'move',id:2,x:310,y:170,dx:280,dy:140});session.input({type:'up',id:2,x:310,y:170,dx:0,dy:0});
    session.input({type:'down',id:3,x:310,y:170,dx:0,dy:0});session.input({type:'up',id:3,x:310,y:170,dx:0,dy:0});
    now+=20;frame=session.capture(1);session.pause();session.resume();
    await session.close();
  }
  assert.equal(activations,2);assert.equal(closings,2);assert.equal(opened,2);assert.deepEqual(raw,["down","up","down","up"]);
});

test('native affine clips require both renderer version seven and the independent clip capability',async()=>{
  const offered={},sessions=[];
  const open=name=>async host=>{offered[name]=host.sharedGameCapabilities;return {width:1,height:1,pages:[],capture(){},close(){}};};
  for(const [frame,clip] of [[undefined,undefined],[6,1],[7,0],[7,'1'],[7,1]]){
    const label=String(frame)+'-'+String(clip)+'-'+typeof clip;
    const probes={...(frame!==undefined&&{projectFrameVersion:()=>frame}),...(clip!==undefined&&{projectClipVersion:()=>clip})};
    const a=createAndroidPortableProject({width:1,height:1,openGame:open('android'+label)},{page(){},releasePage(){},...probes});
    const i=createIosScene(probes,open('ios'+label));
    const h=createHarmonySession(open('harmony'+label),{},undefined,{projectFrameVersion:frame,projectClipVersion:clip});
    sessions.push([a,a.start()],[i,i.start()],[h,h.ready]);
  }
  try{
    await Promise.all(sessions.map(([,ready])=>ready));
    for(const [name,available] of Object.entries(offered))assert.equal(available.includes('ui.affineClip'),name.endsWith('7-1-number'),name);
  }finally{await Promise.all(sessions.map(([session])=>session.close()));}
  let opened=0;
  const definition=defineSharedGame({width:8,height:8,requires:['ui.affineClip'],create({engine,scope,capabilities}){
    opened++; assert.equal(capabilities.affineClip,true);
    const panel=engine.stage.addChild(scope.use(new Sprite()));panel.x=4;panel.rotation=25;panel.clipRect={x:0,y:0,width:4,height:4};
    panel.graphics.beginFill(0xff0000).drawRect(-3,-3,12,12).endFill(); return {};
  }});
  await assert.rejects(openSharedGame(definition,host(undefined,{sharedGameCapabilities:['ui']})),{code:'SHARED_GAME_CAPABILITY_MISSING',missing:['ui.affineClip']});
  assert.equal(opened,0);
  const session=await openSharedGame(definition,host(undefined,{sharedGameCapabilities:['ui','ui.affineClip']}));
  await session.close();assert.equal(opened,1);
});

test('an E3DB adapter cannot return an affine HUD to a renderer without the actual clip capability',async()=>{
  const {createAffineClipProbe}=await import('../scene/project-affine-clip-probe.mjs');
  const {encodeProjectFrame}=await import('../scene/project-frame.mjs');
  const probe=await createAffineClipProbe('nested');
  const scene=new Scene3D(),camera=createPerspectiveCamera3D({aspect:1.2}).setPosition(0,0,4).lookAt(0,0,0);
  scene.addChild(camera);
  const original=createPortableWorld3D(()=>({scene,camera}),{composableWorld3D:true,residentGeometry:true,streamGeometry:true});
  const hud=encodeProjectFrame(probe.capture(true),0,probe.pages,{affineClip:true});
  const world={...original,encode(_old,pages,epoch,previous,dataPages){return original.encode(hud,pages,epoch,previous,dataPages);}};
  const captured={...probe.capture(true),commands:[],pages:[],regions:[],geometries:[],materials:[]};
  for(const enabled of [false,true]){
    const hostScene=createPortableScene({upload(){return true;},release(){return true;}},async()=>({width:24,height:20,pages:[],capture(){return captured;},world3D:world,close(){}}),'Test',{
      advanced2D:true,affineClip:enabled,instancedWorld3D:true,mixedWorld3D:true,composableWorld3D:true,sharedGameCapabilities:['ui.affineClip']});
    try{
      await hostScene.start();hostScene.publish();
      if(enabled)assert.equal(new DataView(hostScene.frame(0,1,-1)).getUint32(0,true),0x42443345);
      else assert.throws(()=>hostScene.frame(0,1,-1),/affine HUD packet requires/);
    }finally{await hostScene.close();}
  }
  await probe.close();
});

test('native Spine tint requires frame8 plus independent tint version, not inherently clip version, and erasers its second one',async()=>{
  const offered={},sessions=[];
  const open=name=>async host=>{offered[name]=host.sharedGameCapabilities;return {width:1,height:1,pages:[],capture(){},close(){}};};
  for(const [frame,tint,clip] of [[undefined,undefined,undefined],[7,1,1],[8,0,1],[8,'1',1],[8,1,0],[8,1,1],[7,2,1],[8,'2',1],[8,2,0],[8,2,1]]){
    const label=String(frame)+'-'+String(tint)+'-'+typeof tint+'-'+String(clip);
    const probes={projectFrameVersion:()=>frame,projectTintVersion:()=>tint,projectClipVersion:()=>clip};
    const a=createAndroidPortableProject({width:1,height:1,openGame:open('android'+label)},{page(){},releasePage(){},...probes});
    const i=createIosScene(probes,open('ios'+label));
    const h=createHarmonySession(open('harmony'+label),{},undefined,{projectFrameVersion:frame,projectTintVersion:tint,projectClipVersion:clip});
    sessions.push([a,a.start()],[i,i.start()],[h,h.ready]);
  }
  try{
    await Promise.all(sessions.map(([,ready])=>ready));
    for(const [name,available] of Object.entries(offered)){
      assert.equal(available.includes('ui.spineTintScreen'),/8-[12]-number-[01]$/.test(name),name);
      assert.equal(available.includes('ui.groupErase'),/8-2-number-[01]$/.test(name),name);
    }
  }finally{await Promise.all(sessions.map(([session])=>session.close()));}
});

test('a phone has custom 2D shaders where its renderer has them and its host takes, tells of and gives back programs',async()=>{
  const open=(offered,name)=>async host=>{offered[name]=host.sharedGameCapabilities.includes('ui.customShader2D');return {width:1,height:1,pages:[],capture(){},close(){}};};
  const offered={},sessions=[],frames={projectFrameVersion:()=>8,projectTintVersion:()=>2,projectClipVersion:()=>1};
  const programs={shader2dLanguage:()=>'glsl',shader2d:()=>true,shader2dState:()=>1,shader2dLog:()=>'{}',releaseShader2d(){}};
  const {shader2dLog,...silent}=programs;
  for(const [name,given] of Object.entries({whole:{projectShaderVersion:()=>1,...programs},none:{projectShaderVersion:()=>0,...programs},silent:{projectShaderVersion:()=>1,...silent},older:{}})){
    const a=createAndroidPortableProject({width:1,height:1,openGame:open(offered,'android '+name)},{page(){},releasePage(){},...frames,...given});
    sessions.push([a,a.start()]);
  }
  for(const [name,shaders] of Object.entries({whole:{version:1,register(){},state(){},log(){},release(){}},none:{version:0},older:undefined})){
    const h=createHarmonySession(open(offered,'harmony '+name),{},undefined,{projectFrameVersion:8,projectTintVersion:2,projectClipVersion:1,shaders});
    sessions.push([h,h.ready]);
  }
  try{
    await Promise.all(sessions.map(([,ready])=>ready));
    assert.deepEqual(Object.keys(offered).filter(name=>offered[name]).sort(),['android whole','harmony whole']);
  }finally{await Promise.all(sessions.map(([session])=>session.close()));}
});

test('adapter-supplied EGR8 HUD must obey both actual tint and any used clip capability',async()=>{
  const {createSpineTintProbe,LOGICAL}=await import('../scene/project-spine-tint-probe.mjs');
  const {encodeProjectFrame}=await import('../scene/project-frame.mjs');
  for(const kind of ['both','affine-mapped']){
    const probe=await createSpineTintProbe(kind);
    try{
      const scene=new Scene3D(),camera=createPerspectiveCamera3D({aspect:1.5}).setPosition(0,0,4).lookAt(0,0,0);scene.addChild(camera);
      const original=createPortableWorld3D(()=>({scene,camera}),{composableWorld3D:true,residentGeometry:true,streamGeometry:true});
      const hud=encodeProjectFrame(probe.capture(true),0,probe.pages,{affineClip:true,spineTintScreen:true});
      const world={...original,encode(_old,pages,epoch,previous,dataPages){return original.encode(hud,pages,epoch,previous,dataPages);}};
      const captured={...probe.capture(true),commands:[],pages:[],regions:[],geometries:[],materials:[]};
      for(const [tint,clip] of [[false,false],[false,true],[true,false],[true,true]]){
        const hostScene=createPortableScene({upload(){return true;},release(){return true;}},async()=>({width:LOGICAL[0],height:LOGICAL[1],pages:[],capture(){return captured;},world3D:world,close(){}}),'Test',{
          advanced2D:true,spineTintScreen:tint,affineClip:clip,instancedWorld3D:true,mixedWorld3D:true,composableWorld3D:true,sharedGameCapabilities:['ui.spineTintScreen','ui.affineClip']});
        try{
          await hostScene.start();hostScene.publish();
          if(tint&&(kind!=='affine-mapped'||clip))assert.equal(new DataView(hostScene.frame(0,1,-1)).getUint32(0,true),0x42443345);
          else assert.throws(()=>hostScene.frame(0,1,-1),/Spine tint HUD packet requires/);
        }finally{await hostScene.close();}
      }
    }finally{await probe.close();}
  }
});

test('native confirm requires explicit views and actual host measurement admission',async()=>{
  assert.throws(()=>defineSharedGame({width:1,height:1,requires:['ui.confirm'],create(){return {};}}),/ui.confirm requires ui.views/);
  const required=['ui','ui.text','ui.views','ui.confirm','assets','input.touch'];let opened=0;
  const definition=defineSharedGame({width:1,height:1,requires:required,create({views}){opened++;assert.equal(typeof views.confirm,'function');return {};}});
  const common={assets:{readText(){},readBytes(){},async *readChunks(){}},images:{decode(){}}};
  const raster={loadPng(){},measureText(){return[];},measureTextInk(){return[];},graphemes(){return[];},drawText(){}};
  await assert.rejects(openSharedGame(definition,host(undefined,{...common,raster,sharedGameCapabilities:required.filter(x=>x!=='ui.confirm')})),e=>e.missing?.includes('ui.confirm'));assert.equal(opened,0);
  const live=await openSharedGame(definition,host(undefined,{...common,raster,sharedGameCapabilities:required}));await live.close();assert.equal(opened,1);
});

test('native drag/drop explicitly requires ui.views plus actual host raster/media',async()=>{
 assert.throws(()=>defineSharedGame({width:1,height:1,requires:['ui.dragAndDrop'],create(){return {};}}),/ui.dragAndDrop requires ui.views/);
 const required=['ui','ui.text','ui.views','ui.dragAndDrop','assets','input.touch'];let opened=0;const def=defineSharedGame({width:1,height:1,requires:required,create({views}){opened++;assert.equal(typeof views.dragAndDrop,'function');return {};}});
 const common={assets:{readText(){},readBytes(){},async *readChunks(){}},images:{decode(){}}},raster={loadPng(){},measureText(){return[];},measureTextInk(){return[];},graphemes(){return[];},drawText(){}};
 await assert.rejects(openSharedGame(def,host(undefined,{...common,raster,sharedGameCapabilities:required.filter(x=>x!=='ui.dragAndDrop')})),e=>e.missing?.includes('ui.dragAndDrop'));assert.equal(opened,0);
 const live=await openSharedGame(def,host(undefined,{...common,raster,sharedGameCapabilities:required}));await live.close();assert.equal(opened,1);
});
test('retained project pages coexist with the opt-in view partition and capability admission',async()=>{
  const required=['ui','ui.text','assets','input.touch','ui.views','ui.confirm','ui.dragAndDrop','ui.staticLayers'];
  let layerPages,received=0;
  const staticLayers={};
  const raster={loadPng(){throw Error('unused');},measureText:runs=>runs.map(run=>run.text.length*run.size/2),
    measureTextInk:runs=>runs.map(run=>({width:run.text.length*run.size/2,ascent:run.size*.8,descent:run.size*.2,left:0,right:run.text.length*run.size/2,top:-run.size*.8,bottom:run.size*.2})),graphemes:text=>Array.from(text),
    drawText(width,height){return createImageData2D({width,height,pixels:new Uint8Array(width*height*4).fill(255)});}};
  const assets={readText(){},readBytes(){},async *readChunks(){}};
  const definition=defineSharedGame({width:320,height:180,requires:required,async create({views,scope,publishPage,staticLayers:layers}){
    assert.equal(layers,staticLayers);assert.equal(typeof views.confirm,'function');assert.equal(typeof views.dragAndDrop,'function');
    const image=createImageData2D({width:1,height:1,pixels:Uint8Array.of(255,255,255,255)});
    publishPage(191,image);assert.throws(()=>publishPage(192,image),/Texture page ID/);
    assert.deepEqual(layerPages().map(page=>page.slot),[191]);
    const view=views.show({root:{type:'button',name:'buy',width:150,height:40,text:'购买 Buy'}},{bind:{buy:{tap(){received++;}}}});
    await view.textReady('buy');return {close(){view.close();}};
  }});
  const adapter=host(undefined,{sharedGameCapabilities:required,raster,assets,images:{decode(){}},
    createStaticLayers(owner){assert.equal(typeof owner,'function');layerPages=owner;return staticLayers;}});
  const game=await openSharedGame(definition,adapter);
  try{
    const frame=game.capture(0),pages=game.currentPages();
    assert(frame.pages.some(page=>pages.some(native=>native.source===page.source)));
    assert(pages.some(page=>page.slot===191));assert(pages.some(page=>page.slot>=224));
    assert.equal(new Set(pages.map(page=>page.slot)).size,pages.length);
    assert.deepEqual(layerPages().map(page=>page.slot),[191]);
    game.input({type:'down',id:1,x:20,y:20,dx:0,dy:0});game.input({type:'up',id:1,x:20,y:20,dx:0,dy:0});assert.equal(received,1);
  }finally{await game.close();}
});

test('a game that fills its surface gives its frames another stage, before it opens and when the surface changes', async () => {
  const told = [], safe = {x:0,y:0,width:1,height:1};
  const game = await openSharedGame(defineSharedGame({width:32,height:16,requires:['ui'],create({resizeStage}) {
    resizeStage({width:48,height:16,scale:1,safe});
    assert.throws(()=>resizeStage({width:48,height:4097,scale:1,safe}),/stage dimensions/);
    return {resize(viewport){told.push(viewport.revision);resizeStage({width:20,height:40,scale:1,safe});}};
  }}),host(),{capabilities:['ui']});
  const sizes = tick => { const {width,height} = game.capture(tick); return [width,height,game.width,game.height]; };
  assert.deepEqual(sizes(0),[48,16,48,16]);
  game.resize({revision:2});
  assert.deepEqual([sizes(1),told],[[20,40,20,40],[2]]);
  await game.close();
  assert.throws(()=>game.resize({revision:3}),/closed/);
  const fixed = await openSharedGame(defineSharedGame({width:32,height:16,requires:['ui'],create(){return {};}}),host(),{capabilities:['ui']});
  assert.deepEqual([fixed.width,fixed.height,fixed.resize],[32,16,undefined]);
  await fixed.close();
});

test('a game takes keys only on a host with a keyboard and a mouse, and may keep its own member named key', async () => {
  const pressed = [];
  const open = (extras, member) => openSharedGame(defineSharedGame({width:8,height:8,requires:['ui'], create() {
    return {update(){}, ...member};
  }}), host(new AbortController(), extras), {capabilities:['ui']});
  const plain = await open({}, {key:'save-slot-1'});
  assert.equal(plain.dispatchKey, undefined);
  await plain.close();
  const phone = await open({}, {key(type, sample) { pressed.push(['phone',type,sample.code]); return true; }});
  assert.equal(phone.dispatchKey, undefined);
  await phone.close();
  const desk = await open({keyboardAndMouse:true}, {key(type, sample) { pressed.push(['desk',type,sample.code]); return true; }});
  assert.equal(desk.dispatchKey('down',{code:'KeyA',key:'a'}), true);
  assert.equal(desk.dispatchKey('up',{code:'KeyA',key:'a'}), true);
  await desk.close();
  assert.deepEqual(pressed, [['desk','down','KeyA'],['desk','up','KeyA']]);
});

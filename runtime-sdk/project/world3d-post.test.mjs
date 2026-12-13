// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import { encodeWorldPost } from './world3d-post.mjs';

test('PST1 is an explicit bounded scene-linear post contract',()=>{
  const bytes=encodeWorldPost({exposure:1.1,bloom:{threshold:1.42,knee:.36,intensity:.18,levels:6},
    fxaa:true,vignette:.35,brightness:1,contrast:1.13,saturation:.94});
  const v=new DataView(bytes.buffer);
  assert.equal(bytes.length,48);assert.equal(Buffer.from(bytes.subarray(0,4)).toString(),'PST1');
  assert.deepEqual([v.getUint32(4,true),v.getUint32(8,true),v.getUint32(12,true)],[3,6,0]);
  assert.deepEqual(Array.from({length:8},(_,i)=>v.getFloat32(16+i*4,true)),
    [1.1,1.42,.36,.18,.35,1,1.13,.94].map(Math.fround));
  const plain=new DataView(encodeWorldPost({}).buffer);
  assert.deepEqual([plain.getUint32(4,true),plain.getUint32(8,true)],[0,0]);
  assert.deepEqual(Array.from({length:8},(_,i)=>plain.getFloat32(16+i*4,true)),[1,0,0,0,0,1,1,1]);
});
test('post options reject unknowns, unbounded levels and non-finite controls',()=>{
  for(const value of [
    {exposure:Infinity},{contrast:2.1},{vignette:-.1},{fxaa:'yes'},{gamma:2.2},
    {bloom:{levels:7}},{bloom:{levels:0}},{bloom:{threshold:-1}},
    {bloom:{knee:8}},{bloom:{knee:1.1}},{bloom:{intensity:9}},{bloom:{unknown:1}},
    {brightness:NaN},{saturation:-1},{bloom:null}
  ])assert.throws(()=>encodeWorldPost(value),/Native World3D post/);
});

// The actual resident adapter composes post state alongside the existing frame
// and captures recovery bytes rather than re-reading mutable effect settings.
test('resident E3DB post lane opt-in and exact recovery',async()=>{
  const {createPortableWorld3D}=await import('./portable-world3d.mjs');
  const {Scene3D,Mesh3D,createBoxGeometry3D,createPerspectiveCamera3D,createUnlitMaterial3D}=await import('@egret/engine/world3d');
  const scene=new Scene3D(); scene.background=[.1,.2,.3];
  const camera=createPerspectiveCamera3D({aspect:1.5});camera.setPosition(0,0,4).lookAt(0,0,0);
  scene.addChild(new Mesh3D(createBoxGeometry3D(),createUnlitMaterial3D({color:[1,.5,0]})));
  let post={exposure:1.25,bloom:{levels:3}};
  const options={composableWorld3D:true,residentGeometry:true,streamGeometry:true};
  const callback=()=>({scene,camera,post});
  const hud=new Uint8Array(24),h=new DataView(hud.buffer);
  [0x32524745,1,144,96,0,0].forEach((n,i)=>h.setUint32(i*4,n,true));
  assert.throws(()=>createPortableWorld3D(callback,options).encode(hud,new Map(),1,0),/post opt-in/);
  const world=createPortableWorld3D(callback,{...options,composablePost:true});
  const packet=world.encode(hud,new Map(),1,0);
  const lane=bytes=>{
    let v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
    const offset=bytes.length-v.getUint32(8,true)-(v.getUint32(16,true)>>>16);
    assert.equal(v.getUint32(offset,true),0x31584657);
    assert.equal(v.getUint32(offset+16,true),0x31545350);
    return bytes.slice(offset+24,offset+72);
  };
  assert.deepEqual(lane(packet),encodeWorldPost(post));
  h.setUint32(4,2,true);post={exposure:2};
  const second=world.encode(hud,new Map(),1,1);post={exposure:.5};
  assert.deepEqual(lane(world.recover(1,2)),lane(second));
  assert.equal(new DataView(second.buffer).getUint32(168,true),0);
});

test('post capability must be independently negotiated and declared by the adapter',async()=>{
  const {createEngine}=await import('@egret/engine');
  const {createPortableScene}=await import('./portable-scene.mjs');
  const {createPortableWorld3D}=await import('./portable-world3d.mjs');
  const {Scene3D,Mesh3D,createBoxGeometry3D,createPerspectiveCamera3D,createStandardMaterial3D}=await import('@egret/engine/world3d');
  const scene=new Scene3D();scene.background=[0,0,0];
  const camera=createPerspectiveCamera3D();camera.setPosition(0,0,4).lookAt(0,0,0);
  scene.addChild(new Mesh3D(createBoxGeometry3D(),createStandardMaterial3D()));
  const world=createPortableWorld3D(()=>({scene,camera,post:{}}),{composableWorld3D:true,residentGeometry:true,streamGeometry:true,composablePost:true});
  let current=world,offered;
  const open=async host=>{offered=host.sharedGameCapabilities;const engine=await createEngine({host});
    return {width:144,height:96,pages:[],world3D:current,capture:()=>engine.captureSharedFrame({width:144,height:96,clearAlpha:0}),close:()=>engine.dispose()};};
  const config={advanced2D:true,instancedWorld3D:true,mixedWorld3D:true,composableWorld3D:true};
  const old=createPortableScene({},open,'v6',config);
  await assert.rejects(old.start(),/composable post/i);await old.close().catch(()=>{});
  const modern=createPortableScene({},open,'v7',{...config,composablePost:true});
  await modern.start();assert.ok(offered.includes('world3d.composablePost'));await modern.close();
  const hud=new Uint8Array(24),v=new DataView(hud.buffer);[0x32524745,0,144,96,0,0].forEach((n,i)=>v.setUint32(i*4,n,true));
  const packet=world.encode(hud,new Map(),1,-1);
  current={...world,composablePost:undefined,encode:()=>packet,recover:()=>packet};
  const forged=createPortableScene({},open,'v7',{...config,composablePost:true});await forged.start();
  try{assert.throws(()=>forged.frame(0,1,-1),/post packet/);}finally{await forged.close();}
});

// Follow the Android player's elapsed milliseconds and the iOS host clock through the real
// adapters, packet encoder and recovery path. No wall-clock sleeps or browser simulation.
async function nativeFixture(platform, {diagnostics=false, noClock=false, clockThrows=false, advanced=false, worldFrameStatusV1}={}) {
  const {createEngine}=await import('@egret/engine');
  const {Scene3D,Mesh3D,createBoxGeometry3D,createPerspectiveCamera3D,createDirectionalLight3D,createStandardMaterial3D}=await import('@egret/engine/world3d');
  const {createPortableWorld3D}=await import('./portable-world3d.mjs');
  const {createAndroidPortableProject}=await import('./portable-android.mjs');
  const {createIosScene}=await import('../ios/scene.mjs');
  const scene=new Scene3D(),camera=createPerspectiveCamera3D();
  const geometry=createBoxGeometry3D(),material=createStandardMaterial3D();
  scene.background=[0,0,0];
  camera.setPosition(0,0,4).lookAt(0,0,0);
  const sun=createDirectionalLight3D({castShadow:true});
  if(advanced)sun.shadow.cascades=4;
  sun.setPosition(0,8,4).lookAt(0,0,0);
  scene.addChild(sun);
  scene.addChild(new Mesh3D(geometry,material));
  const post=Object.freeze({bloom:Object.freeze({intensity:.35}),fxaa:true});
  const view={scene,camera,post,shadows:Object.freeze({mapSize:2048})};
  const world=createPortableWorld3D(()=>view,{residentGeometry:true,streamGeometry:true,composableWorld3D:true,
    composableLighting:true,composableShadows:true,composableAdvancedShadows:advanced,composablePost:true,composableCustomPost:platform==='android',composableSceneScale:platform==='android'});
  const width=144,height=96;
  async function openGame(host) {
    const engine=await createEngine({host});
    return {width,height,pages:[],world3D:world,
      capture:()=>{ms+=captureMs;return engine.captureSharedFrame({width,height,clearAlpha:0});},close:()=>engine.dispose()};
  }
  let ms=5000,index=0,epoch=1,captureMs=0;
  const bridge={projectFrameVersion:()=>8,portableWorldVersion:()=>10,worldInstancingVersion:()=>1,
    worldMixedMaterialsVersion:()=>1,worldComposableVersion:()=>20,worldSceneScaleVersion:()=>1,
    diagnostics,worldFrameStatusV1,...(!noClock&&{now(){
      if(clockThrows)throw Error('clock unavailable');
      return ms;
    }})};
  const android=platform==='android';
  const session=android?createAndroidPortableProject({width,height,openGame},bridge):createIosScene(bridge,openGame);
  await session.start();
  if(!android)assert.ok(session.publish());
  const read=buffer=>{
    const v=new DataView(buffer),word=at=>v.getUint32(at,true);
    const hudAt=buffer.byteLength-word(8);
    const start=hudAt-(word(16)>>>16);
    assert.equal(word(start),0x31584657);
    const records=new Map();
    for(let offset=start+16;offset<hudAt;offset+=8+word(offset+4))records.set(word(offset),offset+8);
    const bloom=records.get(0x31545350),shadow=records.get(0x3154494c);
    const atlas=records.get(0x32444853);
    const shd2=atlas===undefined?undefined:new Uint8Array(buffer,atlas,word(atlas-4));
    return {levels:word(bloom+8),size:shadow===undefined?0:word(shadow+8),shd2,hud:new Uint8Array(buffer,hudAt),batches:word(168)};
  };
  function next(delta=50,previous=index-1) {
    ms+=delta-captureMs;
    const data=read(session.frame(android?(noClock?undefined:ms):index,epoch,previous));
    index++;
    return data;
  }
  return {view,sun,post,next,session,setCapture(ms){captureMs=ms;},advance(count,delta=50){
    let frame;
    for(let i=0;i<count;i++)frame=next(delta);
    return frame;
  },changeEpoch(){epoch++;},recover(){return read(session.recoverWorldFrame(epoch,index-1));},
    async close(){await session.close();geometry.dispose();material.dispose();}};
}

for (const platform of ['android','ios']) {
  test(platform+' budgets the explicit native cadence, including game capture time',async()=>{
    for(const target of [30,60,90,120]){
      const f=await nativeFixture(platform,{worldFrameStatusV1:()=>target});
      try {
        const budget=1000/target;
        assert.equal(f.advance(target*3,budget).levels,4,'healthy '+target+' Hz');
        f.setCapture(budget*1.1);
        assert.equal(f.advance(target*2,budget*1.5).levels,4,'capture exceeds the '+target+' Hz budget');
        f.setCapture(0);
        assert.equal(f.advance(target*3,budget*1.5).levels,2,'draw misses the '+target+' Hz budget');
      }finally{await f.close();}
    }
  });

  test(platform+' protects thermal headroom, then recovers one tier at a time at 30 Hz',async()=>{
    let heat=2,reads=0;
    const f=await nativeFixture(platform,{worldFrameStatusV1(){reads++;return heat*256+30;}});
    const step=1000/30;
    try{
      const first=f.next(step);
      assert.equal(reads,0,'no unacknowledged sample');
      assert.equal(f.advance(90,step).levels,3,'sustained pressure caps detail despite healthy pacing');
      assert.equal(f.advance(300,step).levels,3,'moderate pressure cannot oscillate or force the lowest tier');
      assert.ok(reads>=12&&reads<=14,'one scalar per second');
      heat=3;
      const hot=f.advance(90,step);
      assert.equal(hot.levels,2);
      assert.deepEqual(hot.hud.subarray(8),first.hud.subarray(8));
      const before=reads;
      heat=1;
      assert.equal(f.recover().levels,2,'replay keeps its original detail');
      assert.equal(reads,before);
      assert.equal(f.advance(300,step).levels,2,'cooling is not a prompt upgrade');
      assert.equal(f.advance(360,step).levels,3,'one step after cooling and healthy windows');
      assert.equal(f.advance(300,step).levels,4);
    }finally{await f.close();}
  });

  test(platform+' can undo thermal reductions under legacy 30 Hz pacing or CPU-only pressure',async()=>{
    for(const capture of [0,38]){
      let pressure=3;
      const f=await nativeFixture(platform,{worldFrameStatusV1:()=>pressure*256});
      try{
        f.setCapture(capture);
        const delta=capture?40:1000/30;
        assert.equal(f.advance(110,delta).levels,2);
        pressure=1;
        assert.equal(f.advance(250,delta).levels,2);
        assert.equal(f.advance(720,delta).levels,4,'cooldown can restore only the removed detail');
      }finally{await f.close();}
    }
  });

  test(platform+' cooling preserves the render reduction made before heat',async()=>{
    let pressure=1;
    const f=await nativeFixture(platform,{worldFrameStatusV1:()=>pressure*256});
    try{
      assert.equal(f.advance(43).levels,3);
      pressure=3;
      assert.equal(f.advance(100,1000/30).levels,2);
      pressure=1;
      assert.equal(f.advance(1000,1000/30).levels,3);
    }finally{await f.close();}
  });

  test(platform+' restores one heat step after a separate draw reduction or successful trial',async()=>{
    for(const trial of [false,true]){
      let pressure=2;
      const f=await nativeFixture(platform,{worldFrameStatusV1:()=>pressure*256});
      try{
        assert.equal(f.advance(90,1000/30).levels,3,'heat takes one step');
        if(trial){
          assert.equal(f.advance(105,20).levels,2,'50 Hz starts a trial');
          assert.equal(f.advance(135,1000/60).levels,2,'a faster renderer retains the reduction');
        }else{
          assert.equal(f.advance(65,50).levels,2,'draw pressure takes a separate step');
        }
        pressure=1;
        if(trial)f.setCapture(38);
        assert.equal(f.advance(1000,trial?40:1000/30).levels,3,'cooling must leave the draw step in place');
      }finally{await f.close();}
    }
  });

  test(platform+' restarts measurement when the native target changes and discards stale heat',async()=>{
    let status=120;
    const f=await nativeFixture(platform,{worldFrameStatusV1(){
      if(status===null)throw Error('sensor unavailable');
      return status;
    }});
    try{
      f.next();
      f.advance(60,1000/60);
      status=60;
      assert.equal(f.advance(180,1000/60).levels,4,'do not charge 60 Hz for a previous 120 Hz shortfall');
      for(status of [0,123,1024,NaN,1.5,-1,null]){
        assert.equal(f.advance(110,1000/30).levels,4,'old pacing if the optional signal is malformed or unavailable');
      }
      status=3*256;
      assert.equal(f.advance(210,1000/60).levels,2,'unknown cadence still allows real thermal protection');
      status=null;
      assert.equal(f.advance(2000,1000/60).levels,4,'a failed read cannot pin hot status forever');
      status=3*256+60;
      f.session.pause();f.session.resume();
      assert.equal(f.next(3000).levels,4,'resuming starts a new sample window');
      assert.equal(f.advance(190,1000/60).levels,2);
      status=60;
      f.changeEpoch();
      assert.equal(f.advance(170,1000/60).levels,4,'a new renderer cannot inherit the old hot reading');
    }finally{await f.close();}
  });

  test(platform+' never polls thermal state in diagnostics or without a foreground clock',async()=>{
    for(const options of [{diagnostics:true},{noClock:true}]){
      let reads=0;
      const f=await nativeFixture(platform,{...options,worldFrameStatusV1(){reads++;return 3*256+120;}});
      try{
        assert.equal(f.advance(100).levels,4);
        assert.equal(reads,0);
      }finally{await f.close();}
    }
  });

  test(platform+' protects slow game capture and still responds to a slower renderer',async()=>{
    const f=await nativeFixture(platform);
    try {
      f.setCapture(38);
      assert.equal(f.advance(140,40).levels,4);
      assert.equal(f.recover().size,2048);
      f.setCapture(0);
      assert.equal(f.advance(121,40).levels,2);
      assert.equal(f.recover().size,512);
    }finally{await f.close();}
  });

  test(platform+' refits SHD2 cascades to the adaptive atlas and retries the captured low tier',async()=>{
    const {RenderList3D,planShadowAtlas3D}=await import('@egret/engine/world3d');
    const f=await nativeFixture(platform,{advanced:true});
    const list=new RenderList3D();
    try {
      const {scene,camera}=f.view;
      const check=(frame,size)=>{
        assert.equal(frame.size,0,'LIT1 must not claim the SHD2 atlas');
        const {shd2}=frame;
        assert.ok(shd2);
        const view=new DataView(shd2.buffer,shd2.byteOffset,shd2.byteLength);
        assert.equal(view.getUint32(8,true),size);
        assert.equal(view.getUint32(12,true),4);
        assert.equal(view.getUint32(16,true),1);
        list.build(scene,camera);
        const plan=planShadowAtlas3D(list,size,true,camera);
        for(const [i,tile] of plan.tiles.entries()) {
          const offset=80+i*80;
          assert.deepEqual(Array.from({length:16},(_,j)=>view.getFloat32(offset+4*j,true)),Array.from(tile.matrix));
          assert.equal(view.getFloat32(offset+72,true),Math.fround(tile.radiusPixels));
        }
      };
      const high=f.next();
      check(high,2048);
      check(f.advance(40),1024);
      const low=f.advance(40);
      check(low,512);
      assert.equal(f.sun.shadow.mapSize,0);
      assert.equal(f.view.shadows.mapSize,2048);
      f.sun.shadow.radius=129;
      const retry=f.recover();
      assert.deepEqual(retry.shd2,low.shd2,'the retry must not recompute from the live shadow');
      assert.deepEqual(retry.hud,low.hud);
      check(f.next(),1024);
      f.sun.shadow.radius=257;
      check(f.next(),2048);
      f.sun.shadow.radius=1;
      f.sun.shadow.mapSize=1024;
      check(f.next(),2048);
      f.sun.shadow.mapSize=0;
      check(f.next(),512);
      const foreground=scene.children.find(node=>node.kind==='mesh');
      foreground.setScale(2);
      check(f.next(),2048);
      foreground.setScale(1);
      check(f.next(),2048); // Within the release band.
      foreground.setScale(.8);
      check(f.next(),512);
      foreground.setScale(1);
      check(f.next(),512);
      assert.deepEqual(f.advance(1360,1000/60).shd2,high.shd2,'sustained recovery restores the full atlas and matrices');
      check(f.advance(85),512);
      f.sun.shadow.radius=513;
      assert.throws(()=>f.next(),/filter radius/);
      f.sun.shadow.radius=1;
      f.view.shadows={mapSize:2049};
      assert.throws(()=>f.next(),/invalid advanced shadow atlas/);
    } finally {list.clear();await f.close();}
  });

  test(platform+' follows live native frame intervals, preserving fixed pacing, the HUD and recovery',async()=>{
    const f=await nativeFixture(platform);
    try {
      const first=f.next();
      assert.equal(first.levels,4);assert.equal(first.size,2048);
      assert.equal(f.advance(210,1000/30).levels,4,'stable 30 Hz is intentional');
      const medium=f.advance(43);
      assert.equal(medium.levels,3);assert.equal(medium.size,1024);
      const low=f.advance(41);
      assert.equal(low.levels,2);assert.equal(low.size,512);assert.equal(low.batches,0);
      assert.deepEqual(low.hud.subarray(8),first.hud.subarray(8));
      assert.equal(f.view.post,f.post);assert.equal(f.view.shadows.mapSize,2048);
      f.view.post={bloom:{levels:6}};
      const retry=f.recover();
      assert.equal(retry.levels,2);assert.equal(retry.size,512);assert.deepEqual(retry.hud,low.hud);
      assert.ok(retry.batches>0);
      assert.equal(f.next().levels,6,'authored bloom is fixed');
      f.view.post=f.post;
      f.view.shadows={mapSize:128};
      assert.equal(f.next().size,128);
      f.view.shadows={mapSize:2048};
      f.sun.shadow.radius=350;
      assert.equal(f.next().size,1024,'a large filter still fits the medium map at low quality');
      f.sun.shadow.radius=600;
      assert.equal(f.next().size,2048,'only the original map fits this filter');
      f.sun.shadow.radius=1;
      const high=f.advance(1360,1000/60);
      assert.equal(high.levels,4);assert.equal(high.size,2048);
      assert.equal(f.advance(85).levels,2);
      f.session.pause();f.session.resume();
      assert.equal(f.next(3000).levels,4,'resuming starts a new timing window');
      assert.equal(f.advance(85).levels,2);
      f.changeEpoch();
      assert.equal(f.next().levels,4,'a new renderer starts with a clean history');
    } finally {await f.close();}
  });
}

test('adaptation keeps scene scale and authored post intact and refuses bad data under pressure',async()=>{
  const f=await nativeFixture('android');
  try {
    assert.equal(f.advance(85).levels,2);
    f.view.sceneScale={width:72,height:48,pixelWidth:144,pixelHeight:96};
    const manual=f.next();
    assert.equal(manual.levels,4);assert.equal(manual.size,2048);
    delete f.view.sceneScale;
    f.view.post={fxaa:true};
    delete f.view.shadows;
    const plain=f.next();
    assert.equal(plain.levels,0);assert.equal(plain.size,0);
    f.view.shadows={mapSize:2048};
    f.view.post={bloom:{levels:7}};
    assert.throws(()=>f.next(),/bloom levels/);
    f.view.post=f.post;
    f.advance(85);
    f.view.shadows={mapSize:2049};
    assert.throws(()=>f.next(),/shadow map size/);
  } finally {await f.close();}
});

test('without a live clock or during Apple diagnostics the authored frame stays fixed',async()=>{
  for(const [platform,options] of [['ios',{diagnostics:true}],['ios',{noClock:true}],['ios',{clockThrows:true}],['android',{noClock:true}]]) {
    const f=await nativeFixture(platform,options);
    try {
      const result=f.advance(110);
      assert.equal(result.size,2048);assert.equal(result.levels,4);
    }finally{await f.close();}
  }
});

test('a stopped clock or unacknowledged frame cannot accumulate pressure',async()=>{
  const f=await nativeFixture('android');
  try {
    assert.equal(f.advance(110,0).levels,4);
    for(let i=0;i<100;i++)assert.equal(f.next(50,-1).levels,4);
    assert.equal(f.advance(85).levels,2);
    assert.equal(f.next(50,-1).levels,4);
  } finally {await f.close();}
});

test('lowering the tier never enlarges a directional shadow map',async()=>{
  const f=await nativeFixture('android');
  try {
    f.sun.shadow.radius=350;
    const medium=f.advance(43),low=f.advance(43);
    assert.equal(medium.levels,3);assert.equal(medium.size,1024);
    assert.equal(low.levels,2);assert.equal(low.size,1024);
  } finally {await f.close();}
});

test('a different scene on the same adapter starts without prior pressure',async()=>{
  const {Scene3D}=await import('@egret/engine/world3d');
  const f=await nativeFixture('ios');
  try {
    assert.equal(f.advance(39).levels,4);
    const scene=new Scene3D();
    scene.background=[0,0,0];
    for(const child of [...f.view.scene.children])scene.addChild(child);
    let reads=0;
    Object.defineProperty(f.view,'scene',{get(){reads++;return scene;}});
    const fresh=f.advance(4);
    assert.equal(reads,4);
    assert.equal(fresh.levels,4);assert.equal(fresh.size,2048);
    assert.equal(f.advance(40).levels,3);
  } finally {await f.close();}
});

for(const mode of ['scene scale','custom post']) {
  test('leaving fixed '+mode+' starts sampling from the authored tier',async()=>{
    let polls=0;
    const f=await nativeFixture('android',{worldFrameStatusV1(){polls++;return 60;}});
    try {
      const scale={width:72,height:48,pixelWidth:144,pixelHeight:96};
      const custom={key:'test',glsl:'vec3 customPost(vec3 c,vec2 at){return c;}',uniforms:new Float32Array(16)};
      let reads=0;
      if(mode==='scene scale')Object.defineProperty(f.view,'sceneScale',{configurable:true,get(){reads++;return scale;}});
      else f.view.post={...f.post,get custom(){reads++;return custom;}};
      const fixed=f.advance(90);
      assert.equal(reads,90);assert.equal(polls,0);
      assert.equal(fixed.levels,4);assert.equal(fixed.size,2048);
      delete f.view.sceneScale;
      f.view.post=f.post;
      const fresh=f.next();
      assert.equal(fresh.levels,4);assert.equal(fresh.size,2048);
      assert.equal(f.advance(85).levels,2);
    } finally {await f.close();}
  });
}

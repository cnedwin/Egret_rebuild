// SPDX-License-Identifier: Apache-2.0
import test from 'node:test';import assert from 'node:assert/strict';
import {createEngine,createEventType,Sprite,DisplayObjectContainer,Mesh2D,createAssetType,createAssetRef,createTexture,createImageData2D,createSharedGeometry2D} from '@egret/engine';
import {createSpineContentLoader,createSpineInstance,createSpineDisplay} from '@egret/spine';
import {host} from '../../../tests/helpers/engine.mjs';import {fixture,ports,atlas,codes} from './fixtures.mjs';import {renderingSource} from './renderingFixture.mjs';
const tick=(id,delta=0)=>({tickId:id,elapsedSeconds:id,deltaSeconds:delta}),frame=s=>s.engine.captureSharedFrame({width:64,height:64});
async function setup(t,source=renderingSource(),atlasText=atlas,control={},playbackOptions={}){const diagnostics=[],engine=await createEngine({host:host().adapter,onDiagnostic:d=>diagnostics.push(d)}),data=fixture({skeleton:source,atlasText}),p=ports(data,control),loader=createSpineContentLoader(engine,engine.createScope(),data.manifest,p.factory),scope=engine.createScope(),group=loader.load(scope,['e_json']);await group.ready;const player=createSpineInstance(group.getSpine('e_json'),engine.createScope(),playbackOptions);t.after(async()=>{await loader.close();await engine.dispose();});return{engine,loader,group,player,scope,p,diagnostics,view(options,owner=engine.createScope()){const view=createSpineDisplay(player,owner,{colorProfile:'egret-shared-linear/1',...options});engine.stage.addChild(view.node);return view;}};}
const draws=f=>f.commands.filter(c=>c.kind==='mesh');
test('genuine ordered multipage geometry interleaves with ordinary graphics and retains copied frames',async t=>{
 const s=await setup(t),a=new Sprite(),b=new Sprite();a.graphics.beginFill(0x00ff00).drawRect(0,0,2,2);b.graphics.beginFill(0xffff00).drawRect(0,0,2,2);s.engine.stage.addChild(a);const view=s.view();s.engine.stage.addChild(b);const before=frame(s);assert.deepEqual(before.commands.map(c=>c.kind),['rect','mesh','mesh','rect']);assert.equal(before.pages.length,2);assert.equal(view.getStatus().commands,2);const nodes=[view.node.getChildAt(0).getChildAt(0),view.node.getChildAt(0).getChildAt(1)];s.player.setAnimation(0,'move');s.player.advance(tick(1,.06));const after=frame(s);assert.equal(view.node.getChildAt(0).getChildAt(0),nodes[0]);assert.equal(view.node.getChildAt(0).getChildAt(1),nodes[1]);assert.ok(Math.abs(before.geometries[0].positions[0]+6-after.geometries[0].positions[0])<1e-5);assert.notEqual(before.geometries[0],after.geometries[0]);assert.ok(Object.isFrozen(before.geometries[0].positions));assert.equal(s.p.textures.length,2);
});
for(const [blend,expected]of [['normal','normal'],['additive','add-accumulate'],['multiply','multiply-factor'],['screen','screen']])test('explicit shared blend and packed tint '+blend,async t=>{const s=await setup(t,renderingSource({blend,tint:true}));s.view();const f=frame(s),c=draws(f)[1],g=f.geometries[c.geometryIndex];assert.equal(f.materials[c.materialIndex].blend,expected);assert.ok(Math.abs(g.lightColors[0]-128/255)<1e-6);assert.ok(Math.abs(g.lightColors[3]-128/255)<1e-6);assert.ok(Math.abs(g.darkColors[0]-128/255)<1e-6);});
for(const weighted of [false,true])test('Core mesh used ranges with authored positions weighted='+weighted,async t=>{const s=await setup(t,renderingSource({mesh:true,weighted}));s.view();const f=frame(s),g=f.geometries[draws(f)[1].geometryIndex];assert.equal(g.vertexCount,4);assert.equal(g.indexCount,6);[...g.positions].sort((a,b)=>a-b).forEach((v,i)=>assert.ok(Math.abs(v-[-4,-4,0,0,4,4,8,8][i])<1e-5));});
test('Core polygon clipping is copied into ordinary shared mesh triangles',async t=>{const s=await setup(t,renderingSource({clip:true}));s.view();const f=frame(s);assert.equal(draws(f).length,2);for(const g of f.geometries)for(let i=0;i<g.positions.length;i+=2)assert.ok(g.positions[i]>=-1e-5&&g.positions[i]<=4+1e-5);});
test('retained weighted and tinted frames keep every copied channel across repeated poses and attachment changes',async t=>{
 const s=await setup(t,renderingSource({mesh:true,weighted:true,tint:true}));s.view();
 const channels=['positions','uvs','lightColors','darkColors','indices'];
 const copy=f=>f.geometries.map(g=>Object.fromEntries(channels.map(name=>[name,[...g[name]]])));
 const retained=[];
 function retain(f){
  for(const g of f.geometries)for(const name of channels)assert.ok(Object.isFrozen(g[name]),name+' must be immutable');
  retained.push({frame:f,values:copy(f)});
 }
 s.player.setAnimation(0,'move',{loop:true});s.player.advance(tick(1,.01));
 const first=frame(s);assert.equal(draws(first).length,2);retain(first);
 for(let id=2;id<=18;id++){
  s.player.advance(tick(id,.01));
  const next=frame(s);
  assert.equal(draws(next).length,2);
  if(id===2)assert.notDeepEqual(copy(next).map(g=>g.positions),retained[0].values.map(g=>g.positions));
  if(id%3===0)retain(next);
 }
 // Reuse the renderer with a different skin and draw order, then a frame with no attachments.
 s.player.setSkin('alternate');s.player.setAnimation(0,'swap');s.player.advance(tick(19,.01));retain(frame(s));
 s.player.setAnimation(0,'hide');s.player.advance(tick(20,.01));assert.equal(draws(frame(s)).length,0);
 s.player.setSkin('default');s.player.setAnimation(0,'move');s.player.advance(tick(21,.06));assert.equal(draws(frame(s)).length,2);
 // Previously returned frames must retain exact positions, UVs, both tint channels and indices.
 for(const saved of retained)assert.deepEqual(copy(saved.frame),saved.values);
});
test('draw order and hide publish complete topology and restore without new page acquisition',async t=>{const s=await setup(t),v=s.view();s.player.setAnimation(0,'swap');s.player.advance(tick(1));const f=frame(s);assert.equal(f.pages[0].source.pixels,undefined);assert.equal(v.getStatus().commands,2);s.player.setAnimation(0,'hide');s.player.advance(tick(2));assert.equal(draws(frame(s)).length,0);s.player.setSkin('default');s.player.setAnimation(0,'move');s.player.advance(tick(3));assert.equal(draws(frame(s)).length,2);assert.equal(s.p.textures.length,2);});
test('display failure preserves committed animation and retains only the prior visual',async t=>{
 const raw=renderingSource();raw.slots[1].attachment=null;raw.animations.show={slots:{second:{attachment:[{time:0,name:'blue'}]}}};const s=await setup(t,raw),view=s.view({maxCommands:1}),before=frame(s),snapshot=s.player.getSnapshot();s.player.setAnimation(0,'show');assert.throws(()=>s.player.advance(tick(1)),e=>codes(e).includes('SPINE_DISPLAY_COMMAND_LIMIT'));assert.equal(s.player.getSnapshot().state,'running');assert.equal(s.player.getSnapshot().revision,snapshot.revision+1);assert.equal(s.player.getSnapshot().tickId,1);assert.deepEqual(frame(s).geometries,before.geometries);assert.equal(view.getStatus().commands,1);
});
for(const mode of ['view','node','scope','player','group','loader'])test('display retirement owns no independent page lease: '+mode,async t=>{const s=await setup(t),owner=s.engine.createScope(),view=s.view(undefined,owner),held=frame(s);if(mode==='view')view.dispose();if(mode==='node')view.node.dispose();if(mode==='scope')owner.dispose();if(mode==='player')s.player.dispose();if(mode==='group')s.group.dispose();if(mode==='loader')await s.loader.close();assert.equal(view.getStatus().isDisposed,true);assert.equal(draws(frame(s)).length,0);assert.equal(held.pages.length,2);assert.ok(held.geometries.length);if(['view','node','scope'].includes(mode)){s.player.advance(tick(1,.01));assert.equal(s.loader.getStatus().liveSetups,1);const again=s.view();assert.equal(again.getStatus().commands,2);}});
test('one display per player, genuine same-Engine scope and option admission',async t=>{const s=await setup(t);assert.throws(()=>createSpineDisplay({...s.player},s.engine.createScope()));const foreign=await createEngine({host:host().adapter});t.after(()=>foreign.dispose());assert.throws(()=>createSpineDisplay(s.player,foreign.createScope()));assert.throws(()=>createSpineDisplay(s.player,s.engine.createScope(),{get maxCommands(){throw Error('getter must not run');}}));const v=s.view();assert.throws(()=>s.view());v.dispose();assert.equal(s.view().getStatus().commands,2);});
test('unsupported atlas sampling and capacity refuse construction without faulting playback',async t=>{const s=await setup(t,renderingSource(),atlas.replaceAll('Nearest,Nearest','MipMapLinearLinear,Linear'));assert.throws(()=>s.view(),e=>codes(e).includes('SPINE_DISPLAY_SAMPLING_UNSUPPORTED'));s.player.advance(tick(1));assert.equal(s.player.getSnapshot().state,'running');});
test('display geometry budget refusal does not close the instance or group',async t=>{const s=await setup(t);assert.throws(()=>s.view({maxVertices:4}),e=>codes(e).includes('SPINE_DISPLAY_GEOMETRY_LIMIT'));assert.equal(s.loader.getStatus().liveInstances,1);assert.equal(s.view().getStatus().vertices,8);});
test('parent transform and hidden display do not drive animation time',async t=>{const s=await setup(t),v=s.view();v.node.x=20;v.node.y=10;v.node.scaleX=-2;v.node.visible=false;s.player.setAnimation(0,'move');s.player.advance(tick(1,.06));assert.equal(draws(frame(s)).length,0);v.node.visible=true;const d=draws(frame(s))[0];assert.equal(d.matrix.a,-2);assert.equal(d.matrix.tx,20);assert.equal(s.player.getSnapshot().tickId,1);});
test('caller topology corruption refuses drawing without partial geometry publication',async t=>{const s=await setup(t),v=s.view(),before=v.getStatus();v.node.addChild(new DisplayObjectContainer());assert.throws(()=>s.player.advance(tick(1)),e=>codes(e).includes('SPINE_DISPLAY_TOPOLOGY_CHANGED'));assert.deepEqual(v.getStatus(),before);});
test('event callback observes committed drawing and disposal removes it immediately',async t=>{const s=await setup(t);s.player.dispose();const seen=[];let view;const player=createSpineInstance(s.group.getSpine('e_json'),s.engine.createScope(),{onEvent:e=>{seen.push({kind:e.kind,x:frame(s).geometries[0]?.positions[0]});view.dispose();}});view=createSpineDisplay(player,s.engine.createScope(),{colorProfile:'egret-shared-linear/1'});s.engine.stage.addChild(view.node);player.setAnimation(0,'move');player.advance(tick(1,.05));assert.equal(seen.length,3);assert.ok(Math.abs(seen[0].x-1)<1e-5);assert.equal(seen[1].x,undefined);assert.equal(view.getStatus().isDisposed,true);});

test('color profile must be selected explicitly and inspection reports it',async t=>{const s=await setup(t);assert.throws(()=>createSpineDisplay(s.player,s.engine.createScope()),e=>codes(e).includes('SPINE_DISPLAY_OPTIONS_INVALID'));assert.throws(()=>createSpineDisplay(s.player,s.engine.createScope(),{colorProfile:'legacy-gamma'}),e=>codes(e).includes('SPINE_DISPLAY_COLOR_PROFILE_REQUIRED'));assert.equal(s.view().getStatus().colorProfile,'egret-shared-linear/1');});
test('Scope closure during option capture cannot publish a display participant',async t=>{const s=await setup(t),scope=s.engine.createScope(),options=new Proxy({colorProfile:'egret-shared-linear/1'},{ownKeys(target){scope.dispose();return Reflect.ownKeys(target);}});assert.throws(()=>createSpineDisplay(s.player,scope,options));assert.equal(s.player.getSnapshot().state,'running');assert.equal(s.view().getStatus().commands,2);});

test('render children expose no lease or Mesh authority and reject foreign cleanup ownership',async t=>{const s=await setup(t),v=s.view(),node=v.node.getChildAt(0).getChildAt(0);assert.equal(node.textureLease,undefined);const foreign=s.engine.createScope();assert.throws(()=>foreign.use(node));v.dispose();assert.equal(node.isDisposed,true);assert.equal(s.loader.getStatus().liveSetups,1);});
test('external second-page retirement cannot partially publish earlier geometry',async t=>{const s=await setup(t),v=s.view(),before=frame(s),old=v.node.getChildAt(0).getChildAt(0).geometry;s.p.textures[1].dispose();s.player.setAnimation(0,'move');assert.throws(()=>s.player.advance(tick(1,.05)));assert.equal(v.getStatus().revision,1);assert.equal(s.player.getSnapshot().revision,1);assert.equal(s.player.getSnapshot().state,'running');v.node.getChildAt(0).getChildAt(1).visible=false;assert.deepEqual(frame(s).geometries[0],before.geometries[0]);assert.equal(before.geometries.length,2);});
test('detached adapter children are retired with their display',async t=>{const s=await setup(t),v=s.view(),container=v.node.getChildAt(0),node=container.getChildAt(0);container.removeChild(node);v.dispose();assert.equal(node.isDisposed,true);});

test('opaque mesh binding authenticates inputs, forbids lease reads, and rejects stale tokens',async t=>{
 const s=await setup(t),type=createAssetType('opaque-test',v=>!!v),ref=createAssetRef(type,'opaque-test');s.engine.assets.register(type,{async load(){return createTexture(createImageData2D({width:1,height:1,pixels:new Uint8Array([255,255,255,255])}));},dispose(v){v.dispose();}});const lease=await s.engine.assets.acquire(ref);t.after(()=>lease.release());
 const geometry=x=>createSharedGeometry2D({positions:new Float32Array([x,0,x+2,0,x,2]),uvs:new Float32Array([0,0,1,0,0,1]),lightColors:new Float32Array(12).fill(1),darkColors:new Float32Array(9),indices:new Uint16Array([0,1,2])});
 assert.throws(()=>Mesh2D.createBinding({},geometry(0)));assert.throws(()=>Mesh2D.createBinding(lease,{}));const binding=Mesh2D.createBinding(lease,geometry(0)),scope=s.engine.createScope();scope.use(binding);s.engine.stage.addChild(binding.node);assert.equal(binding.node.textureLease,undefined);assert.throws(()=>Reflect.apply(Object.getOwnPropertyDescriptor(Mesh2D.prototype,'textureLease').get,binding.node,[]));assert.throws(()=>Reflect.apply(Mesh2D.prototype.setContent,binding.node,[lease,geometry(1)]));
 const first=binding.prepare(lease,geometry(1)),stale=binding.prepare(lease,geometry(2));first.commit();assert.throws(()=>stale.commit(),e=>e.code==='MESH_BINDING_STALE');assert.equal(frame(s).geometries[0].positions[0],1);
 const cancelled=binding.prepare(lease,geometry(3));cancelled.abort();assert.throws(()=>cancelled.commit());const late=binding.prepare(lease,geometry(4));scope.dispose();assert.equal(binding.node.isDisposed,true);assert.throws(()=>late.commit());assert.equal(lease.value.width,1);
});
test('opaque binding cannot transfer across Engines and released input cannot commit',async t=>{
 const s=await setup(t),type=createAssetType('opaque-release',v=>!!v),ref=createAssetRef(type,'opaque-release');s.engine.assets.register(type,{async load(){return createTexture(createImageData2D({width:1,height:1,pixels:new Uint8Array(4)}));},dispose(v){v.dispose();}});const lease=await s.engine.assets.acquire(ref),g=createSharedGeometry2D({positions:new Float32Array([0,0,1,0,0,1]),uvs:new Float32Array([0,0,1,0,0,1]),lightColors:new Float32Array(12).fill(1),darkColors:new Float32Array(9),indices:new Uint16Array([0,1,2])}),binding=Mesh2D.createBinding(lease,g),other=await createEngine({host:host().adapter});t.after(()=>other.dispose());assert.throws(()=>other.createScope().use(binding));const pending=binding.prepare(lease,g);lease.release();assert.throws(()=>pending.commit());binding.dispose();assert.equal(binding.node.isDisposed,true);
});

test('old-node cleanup callbacks see committed pose and cannot resurrect disposed display',async t=>{const s=await setup(t),v=s.view(),leaf=v.node.getChildAt(0).getChildAt(0),seen=[];leaf.on(createEventType('retire-observer'),()=>{},{signal:{aborted:false,addEventListener(){},removeEventListener(){seen.push(s.player.getSnapshot().revision);s.player.dispose();}}});s.player.setAnimation(0,'swap');s.player.advance(tick(1));assert.deepEqual(seen,[1]);assert.equal(s.player.isDisposed,true);assert.equal(v.node.isDisposed,true);assert.equal(v.getStatus().isDisposed,true);});
test('postcommit retirement failures preserve the new pose and drawing',async t=>{const s=await setup(t),v=s.view(),leaf=v.node.getChildAt(0).getChildAt(0);leaf.on(createEventType('retire-failure'),()=>{},{signal:{aborted:false,addEventListener(){},removeEventListener(){throw Error('assigned retired-listener failure');}}});s.player.setAnimation(0,'swap');s.player.advance(tick(1));assert.ok(s.diagnostics.some(d=>d.code==='EVENT_LISTENER_CLEANUP_FAILED'));assert.equal(s.player.getSnapshot().revision,1);assert.equal(s.player.getSnapshot().state,'running');assert.equal(v.getStatus().revision,2);assert.equal(draws(frame(s)).length,2);});
test('detached internal containers retire with their display',async t=>{const s=await setup(t),v=s.view(),container=v.node.getChildAt(0);v.node.removeChild(container);v.dispose();assert.equal(container.isDisposed,true);});

for(const mode of ['topology','manual'])test('all draw bindings retire before reentrant group page release: '+mode,async t=>{const observed=[],control={},s=await setup(t,renderingSource(),atlas,control),v=s.view(),container=v.node.getChildAt(0),first=container.getChildAt(0),second=container.getChildAt(1);control.retireTexture=()=>observed.push(second.isDisposed);first.on(createEventType('page-retirement'),()=>{},{signal:{aborted:false,addEventListener(){},removeEventListener(){s.group.dispose();}}});if(mode==='manual')v.dispose();else{s.player.setAnimation(0,'swap');s.player.advance(tick(1));}assert.deepEqual(observed,[true,true]);assert.equal(v.getStatus().isDisposed,true);assert.equal(second.isDisposed,true);});

test('draw refusal delivers committed events and permits a later valid visual without replay',async t=>{
 const raw=renderingSource();raw.slots[1].attachment=null;raw.animations.show={slots:{second:{attachment:[{time:0,name:'blue'}]}}};
 const delivered=[];let s; s=await setup(t,raw,atlas,{}, {onEvent:event=>delivered.push({kind:event.kind,animation:event.animation,tick:s.player.getSnapshot().tickId,state:s.player.getSnapshot().state})});
 const view=s.view({maxCommands:1}),prior=view.getStatus();s.player.setAnimation(0,'show');
 assert.throws(()=>s.player.advance(tick(1,.01)),error=>error.code==='SPINE_INSTANCE_RENDER_FAILED'&&codes(error).includes('SPINE_DISPLAY_COMMAND_LIMIT'));
 assert.equal(s.player.getSnapshot().state,'running');assert.equal(s.player.getSnapshot().elapsedSeconds,.01);assert.deepEqual(view.getStatus(),prior);
 assert.deepEqual(delivered.filter(e=>e.kind==='start'),[{kind:'start',animation:'show',tick:1,state:'running'}]);
 assert.throws(()=>s.player.advance(tick(1,.01)),error=>error.code==='SPINE_INSTANCE_TICK_INVALID');
 s.player.setAnimation(0,'hide');s.player.advance(tick(2,.01));assert.equal(view.getStatus().commands,0);assert.equal(view.getStatus().revision,prior.revision+1);assert.equal(s.player.getSnapshot().state,'running');
 assert.equal(delivered.filter(e=>e.kind==='start'&&e.animation==='show').length,1);
});

test('interleaved differently posed displays retain independent immutable geometry through reused staging',async t=>{
 const s=await setup(t,renderingSource({mesh:true,weighted:true,tint:true})),left=s.view();
 const rightPlayer=createSpineInstance(s.group.getSpine('e_json'),s.engine.createScope());
 const right=createSpineDisplay(rightPlayer,s.engine.createScope(),{colorProfile:'egret-shared-linear/1'});s.engine.stage.addChild(right.node);right.node.x=20;
 s.player.setAnimation(0,'move',{loop:true});rightPlayer.setAnimation(0,'move',{loop:true});
 const channels=['positions','uvs','lightColors','darkColors','indices'];
 const copy=f=>f.geometries.map(g=>channels.map(k=>Array.from(g[k])));
 const retained=[];
 for(let i=1;i<=24;i++){
  s.player.advance(tick(i,.01));rightPlayer.advance(tick(i,.02));
  const f=frame(s);assert.equal(draws(f).length,4);
  if(i%4===0)retained.push({f,values:copy(f)});
 }
 assert.notDeepEqual(retained[0].values,retained.at(-1).values);
 for(const saved of retained)assert.deepEqual(copy(saved.f),saved.values);
 left.dispose();assert.equal(draws(frame(s)).length,2);
 for(const saved of retained)assert.deepEqual(copy(saved.f),saved.values);
 right.dispose();
});

test('unchanged poses reuse frozen geometry, slot snapshots, and captured mesh commands across frames',async t=>{
 const s=await setup(t,renderingSource({mesh:true,weighted:true,tint:true}));s.view();
 s.player.setAnimation(0,'move',{loop:true});
 const snap1=s.player.advance(tick(1,.05)),f1=frame(s);
 s.player.setPaused(true);
 const snap2=s.player.advance(tick(2,.05)),f2=frame(s);
 assert.equal(snap2.slots,snap1.slots);
 assert.equal(snap2.bones,snap1.bones);
 assert.equal(f2.geometries[0],f1.geometries[0]);
 assert.equal(f2.geometries[1],f1.geometries[1]);
 assert.equal(draws(f2)[0],draws(f1)[0]);
 assert.equal(draws(f2)[1],draws(f1)[1]);
});

test('animated and resting Spine geometries expose lazy cached getters and compare accurately via typed slabs',async t=>{
 const s=await setup(t,renderingSource({mesh:true,weighted:true,tint:true}));
 s.view();
 s.player.setAnimation(0,'move',{loop:true});
 s.player.advance(tick(1,.02));
 const f1=frame(s);
 s.player.advance(tick(2,.02));
 const f2=frame(s);
 assert.notEqual(f2.geometries[0],f1.geometries[0]);
 s.player.setPaused(true);
 s.player.advance(tick(3,.02));
 const f3=frame(s);
 assert.equal(f3.geometries[0],f2.geometries[0]);
 assert.equal(f3.geometries[1],f2.geometries[1]);
 for(const g of f3.geometries){
  for(const field of ['positions','uvs','lightColors','darkColors','indices']){
   const desc=Object.getOwnPropertyDescriptor(g,field);
   assert.equal(typeof desc?.get,'function');
   assert.equal(g[field],g[field]);
   assert.equal(Object.isFrozen(g[field]),true);
  }
 }
});

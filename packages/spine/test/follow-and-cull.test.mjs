// SPDX-License-Identifier: Apache-2.0
// Bone followers and opt-in culling of a Spine display, through the public entries only.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createEngine,Sprite,DisplayObjectContainer} from '@egret/engine';
import {createCamera2D} from '@egret/engine/camera';
import {createSpineContentLoader,createSpineInstance,createSpineDisplay} from '@egret/spine';
import {host} from '../../../tests/helpers/engine.mjs';
import {fixture,ports,codes} from './fixtures.mjs';
import {renderingSource} from './renderingFixture.mjs';

const tick=(tickId,deltaSeconds=0)=>({tickId,elapsedSeconds:tickId,deltaSeconds});
const near=(actual,expected,message)=>assert.ok(Math.abs(actual-expected)<1e-5,`${message??''} ${actual} != ${expected}`);
const draws=f=>f.commands.filter(c=>c.kind==='mesh');
function source(){
 const raw=renderingSource();
 raw.animations.turn={bones:{root:{rotate:[{time:0,value:90}]}}};
 return raw;
}
async function setup(t,raw=source(),playerOptions){
 const engine=await createEngine({host:host().adapter}),data=fixture({skeleton:raw}),p=ports(data),loader=createSpineContentLoader(engine,engine.createScope(),data.manifest,p.factory),group=loader.load(engine.createScope(),['e_json']);await group.ready;
 const asset=group.getSpine('e_json'),player=createSpineInstance(asset,engine.createScope(),playerOptions);
 t.after(async()=>{await loader.close();await engine.dispose();});
 return {engine,loader,group,asset,player,frame:()=>engine.captureSharedFrame({width:64,height:64}),view(parent=engine.stage,owner=engine.createScope()){const view=createSpineDisplay(player,owner,{colorProfile:'egret-shared-linear/1'});parent.addChild(view.node);return view;}};
}
const centre=g=>{let x=0,y=0;for(let i=0;i<g.positions.length;i+=2){x+=g.positions[i];y+=g.positions[i+1];}return [x/(g.positions.length/2),y/(g.positions.length/2)];};

test('a follower stands where its bone is drawn, with y pointing down, above the skeleton',async t=>{
 const s=await setup(t),v=s.view(),follower=v.followBone('child'),mark=new Sprite();
 mark.graphics.beginFill(0x00ff00).drawRect(-1,-1,2,2);follower.addChild(mark);
 assert.ok(follower instanceof DisplayObjectContainer);assert.equal(follower.parent,v.node);assert.equal(v.getStatus().followers,1);
 // Placed at once, from the pose already drawn.
 near(follower.x,4);near(follower.y,0);
 v.node.x=20;v.node.y=30;
 s.player.setAnimation(0,'rise');const snap=s.player.advance(tick(1,.12));
 near(snap.bones[1].worldY,4,'Spine counts y upward');
 near(follower.x,snap.bones[1].worldX);near(follower.y,-snap.bones[1].worldY);
 const f=s.frame();assert.deepEqual(f.commands.map(c=>c.kind),['mesh','mesh','rect']);
 const [cx,cy]=centre(f.geometries[draws(f)[1].geometryIndex]);near(cx,follower.x);near(cy,follower.y);
 const at=follower.localToGlobal(0,0);near(at.x,24);near(at.y,26);
});

test('a follower turns with its bone the way the drawing does, unless asked not to',async t=>{
 const s=await setup(t),v=s.view(),turned=v.followBone('child'),upright=v.followBone('child',{rotation:false}),unscaled=v.followBone('child',{scale:false});
 s.player.setAnimation(0,'turn');s.player.advance(tick(1));
 // The root turns 90 degrees counter-clockwise as Spine shows it: the child, four units along it, stands above the root.
 const f=s.frame(),[cx,cy]=centre(f.geometries[draws(f)[1].geometryIndex]);near(cx,0);near(cy,-4);
 for(const follower of [turned,upright,unscaled]){near(follower.x,0);near(follower.y,-4);}
 near(turned.rotation,-90);const ahead=turned.localToGlobal(1,0);near(ahead.x,0);near(ahead.y,-5);
 near(upright.rotation,0);near(upright.skewX,0);const level=upright.localToGlobal(1,0);near(level.x,1);near(level.y,-4);
 near(unscaled.rotation,-90);near(unscaled.scaleX,1);near(Math.abs(unscaled.scaleY),1);
});

test('a follower mirrors and scales with the skeleton; one that does not turn is never mirrored',async t=>{
 const s=await setup(t),v=s.view(),full=v.followBone('child'),unscaled=v.followBone('child',{scale:false}),tag=v.followBone('child',{rotation:false,scale:false});
 s.player.setTransform(0,0,-2,1);s.player.advance(tick(1));
 const f=s.frame(),[cx]=centre(f.geometries[draws(f)[1].geometryIndex]);near(cx,-8);
 for(const follower of [full,unscaled,tag]){near(follower.x,-8);near(follower.y,0);}
 let p=full.localToGlobal(1,0);near(p.x,-10);near(p.y,0);p=full.localToGlobal(0,1);near(p.x,-8);near(p.y,1);
 p=unscaled.localToGlobal(1,0);near(p.x,-9);near(p.y,0);p=unscaled.localToGlobal(0,1);near(p.x,-8);near(p.y,1);
 assert.deepEqual([tag.rotation,tag.scaleX,tag.scaleY,tag.skewX,tag.skewY],[0,1,1,0,0]);
});

test('followers move with every committed drawing and stay above a rebuilt skeleton',async t=>{
 const s=await setup(t),v=s.view(),follower=v.followBone('root');follower.addChild(new Sprite()).graphics.beginFill(0xff0000).drawRect(0,0,1,1);
 s.player.setAnimation(0,'move');s.player.advance(tick(1,.06));near(follower.x,6);
 // Draw order and visibility changes rebuild the skeleton's meshes; the follower stays last.
 s.player.setAnimation(0,'swap');s.player.advance(tick(2));assert.equal(v.node.getChildAt(v.node.numChildren-1),follower);assert.deepEqual(s.frame().commands.map(c=>c.kind),['mesh','mesh','rect']);
 s.player.setAnimation(0,'hide');s.player.advance(tick(3));assert.deepEqual(s.frame().commands.map(c=>c.kind),['rect']);
 s.player.setAnimation(0,'move');s.player.advance(tick(4,.03));assert.deepEqual(s.frame().commands.map(c=>c.kind),['mesh','mesh','rect']);near(follower.x,3);
 // A seek rebuilds the playback; the follower takes its pose.
 const ticket=s.player.seek({elapsedSeconds:.06+.03});while(!ticket.step());ticket.commit();near(follower.x,s.player.getSnapshot().bones[0].worldX);
});

test('a follower is ended by disposing it; the display disposes the rest and spares foreign-owned children',async t=>{
 const s=await setup(t),owner=s.engine.createScope(),v=s.view(undefined,owner),first=v.followBone('root'),second=v.followBone('child');
 const kept=s.engine.createScope().use(new Sprite()),loose=new Sprite();second.addChild(kept);second.addChild(loose);
 first.dispose();assert.equal(v.getStatus().followers,1);s.player.setAnimation(0,'move');s.player.advance(tick(1,.06));assert.equal(v.getStatus().followers,1);near(second.x,10);
 v.dispose();assert.equal(second.isDisposed,true);assert.equal(loose.isDisposed,true);assert.equal(kept.isDisposed,false);assert.equal(kept.parent,undefined);
 assert.throws(()=>v.followBone('root'),e=>codes(e).includes('SPINE_DISPLAY_DISPOSED'));
});

test('follower admission refuses unknown bones, odd options and too many followers',async t=>{
 const s=await setup(t),v=s.view(),before=v.getStatus();
 for(const bad of [undefined,'','missing',7])assert.throws(()=>v.followBone(bad),e=>codes(e).includes('SPINE_DISPLAY_BONE_INVALID'));
 for(const options of [null,7,{rotation:1},{scale:'yes'},{other:true},{get rotation(){throw Error('getter must not run');}}])assert.throws(()=>v.followBone('root',options),e=>codes(e).includes('SPINE_DISPLAY_OPTIONS_INVALID'));
 assert.deepEqual(v.getStatus(),before);
 for(let i=0;i<32;i++)v.followBone('root');assert.throws(()=>v.followBone('root'),e=>codes(e).includes('SPINE_DISPLAY_FOLLOWER_LIMIT'));
 // Removing a follower by hand is a change of topology, as for the skeleton's own meshes.
 v.node.removeChild(v.node.getChildAt(1));assert.throws(()=>s.player.advance(tick(1)),e=>codes(e).includes('SPINE_DISPLAY_TOPOLOGY_CHANGED'));
});

test('without a cull view an out-of-view display still animates',async t=>{
 const s=await setup(t),v=s.view();v.node.x=5000;s.player.setAnimation(0,'move',{loop:true});
 const snap=s.player.advance(tick(1,.05));near(snap.elapsedSeconds,.05);assert.equal(v.getStatus().culled,false);
});

test('a culled display stands still: no time, no event, no drawing, and resumes where it stood',async t=>{
 const seen=[],s=await setup(t,source(),{onEvent:e=>seen.push(e.kind)}),v=s.view();v.setCullView({x:0,y:0,width:64,height:64});
 s.player.setAnimation(0,'move',{loop:true});s.player.advance(tick(1,.01));assert.equal(v.getStatus().culled,false);
 v.node.x=500;const before=s.player.getSnapshot(),drawn=v.getStatus(),events=seen.length;
 const skipped=s.player.advance(tick(2,.05));
 assert.equal(skipped.elapsedSeconds,before.elapsedSeconds);assert.equal(skipped.tickId,2);assert.equal(skipped.revision,before.revision);assert.deepEqual(skipped.events,[]);assert.deepEqual(skipped.bones,before.bones);assert.ok(Object.isFrozen(skipped));
 assert.equal(seen.length,events);assert.equal(v.getStatus().revision,drawn.revision);assert.equal(v.getStatus().culled,true);
 // Ticks keep their order while culled.
 assert.throws(()=>s.player.advance(tick(2,.01)),e=>codes(e).includes('SPINE_INSTANCE_TICK_INVALID'));
 v.node.x=0;const back=s.player.advance(tick(3,.01));near(back.elapsedSeconds,before.elapsedSeconds+.01);assert.equal(v.getStatus().culled,false);assert.ok(v.getStatus().revision>drawn.revision);
});

test('hidden, detached and off-stage displays are culled',async t=>{
 const s=await setup(t),parent=s.engine.stage.addChild(new DisplayObjectContainer()),v=s.view(parent);v.setCullView({x:0,y:0,width:64,height:64});s.player.setAnimation(0,'move',{loop:true});
 let elapsed=0,id=0;const step=()=>{const snap=s.player.advance(tick(++id,.01));const moved=snap.elapsedSeconds>elapsed;elapsed=snap.elapsedSeconds;return moved;};
 assert.equal(step(),true);
 v.node.visible=false;assert.equal(step(),false);v.node.visible=true;assert.equal(step(),true);
 parent.visible=false;assert.equal(step(),false);parent.visible=true;assert.equal(step(),true);
 s.engine.stage.removeChild(parent);assert.equal(step(),false);s.engine.stage.addChild(parent);assert.equal(step(),true);
});

test('commands given while culled apply with no time and are drawn, so a move into view is seen',async t=>{
 const s=await setup(t),v=s.view();v.setCullView({x:0,y:0,width:64,height:64});s.player.setAnimation(0,'move',{loop:true});s.player.advance(tick(1,.01));
 v.node.x=500;assert.equal(s.player.advance(tick(2,.02)).elapsedSeconds,.01);
 s.player.setTransform(-500,0);const moved=s.player.advance(tick(3,.02));near(moved.elapsedSeconds,.01);near(moved.bones[0].worldX,-499);
 const f=s.frame();assert.equal(draws(f).length,2);assert.equal(v.getStatus().culled,true);
 near(s.player.advance(tick(4,.02)).elapsedSeconds,.03);assert.equal(v.getStatus().culled,false);
});

test('a margin widens the view, and an empty drawing is never culled',async t=>{
 const s=await setup(t),v=s.view();s.player.setAnimation(0,'move',{loop:true});s.player.advance(tick(1));
 v.node.x=70;v.setCullView({x:0,y:0,width:64,height:64});near(s.player.advance(tick(2,.01)).elapsedSeconds,0);
 v.setCullView({x:0,y:0,width:64,height:64},4);near(s.player.advance(tick(3,.01)).elapsedSeconds,.01);
 s.player.setAnimation(0,'hide');s.player.advance(tick(4,.01));assert.equal(draws(s.frame()).length,0);
 v.node.x=5000;v.setCullView({x:0,y:0,width:64,height:64});near(s.player.advance(tick(5,.01)).elapsedSeconds,.03);assert.equal(v.getStatus().culled,false);
});

test('culling follows a camera that moves the world',async t=>{
 const s=await setup(t),world=s.engine.stage.addChild(new DisplayObjectContainer()),v=s.view(world),camera=createCamera2D({world,width:64,height:64});
 t.after(()=>camera.dispose());v.setCullView({x:0,y:0,width:64,height:64});s.player.setAnimation(0,'move',{loop:true});
 camera.lookAt(0,0);camera.update(0);near(s.player.advance(tick(1,.01)).elapsedSeconds,.01);
 camera.lookAt(1000,1000);camera.update(0);near(s.player.advance(tick(2,.01)).elapsedSeconds,.01);assert.equal(v.getStatus().culled,true);
 camera.lookAt(0,0);camera.update(0);near(s.player.advance(tick(3,.01)).elapsedSeconds,.02);
});

test('cull view admission and turning culling off',async t=>{
 const s=await setup(t),v=s.view();
 for(const view of [null,7,{x:0,y:0,width:0,height:5},{x:0,y:0,width:5,height:-1},{x:Number.NaN,y:0,width:5,height:5},{x:0,y:0,width:5},{x:0,y:0,width:5,height:5,z:1},{get x(){throw Error('getter must not run');},y:0,width:5,height:5}])assert.throws(()=>v.setCullView(view),e=>codes(e).includes('SPINE_DISPLAY_CULL_VIEW_INVALID'));
 for(const margin of [-1,Number.POSITIVE_INFINITY,'4'])assert.throws(()=>v.setCullView({x:0,y:0,width:5,height:5},margin),e=>codes(e).includes('SPINE_DISPLAY_CULL_VIEW_INVALID'));
 v.node.x=5000;s.player.setAnimation(0,'move',{loop:true});v.setCullView({x:0,y:0,width:64,height:64});near(s.player.advance(tick(1,.01)).elapsedSeconds,0);
 v.setCullView(undefined);near(s.player.advance(tick(2,.01)).elapsedSeconds,.01);assert.equal(v.getStatus().culled,false);
 v.dispose();assert.throws(()=>v.setCullView(undefined),e=>codes(e).includes('SPINE_DISPLAY_DISPOSED'));
});

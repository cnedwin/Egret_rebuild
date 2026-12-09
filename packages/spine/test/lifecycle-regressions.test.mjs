// SPDX-License-Identifier: Apache-2.0
// Regressions for classes of Spine defect reported against other engines: skin changes, retirement, final frames,
// node transforms, bounds, opacity and turning, reset and interrupted mixes. Public entries only.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createEngine,copyImageData2DPixels} from '@egret/engine';
import {createSpineContentLoader,createSpineInstance,createSpineDisplay} from '@egret/spine';
import {host} from '../../../tests/helpers/engine.mjs';
import {fixture,ports} from './fixtures.mjs';
import {renderingSource} from './renderingFixture.mjs';

const tick=(tickId,deltaSeconds=0)=>({tickId,elapsedSeconds:tickId,deltaSeconds});
const near=(actual,expected,message)=>assert.ok(Math.abs(actual-expected)<1e-5,`${message??''} ${actual} != ${expected}`);
const draws=f=>f.commands.filter(c=>c.kind==='mesh');
const names=snap=>snap.slots.map(slot=>slot.attachment);
function source(){
 const raw=renderingSource({outfit:true});
 raw.animations.turn={bones:{root:{rotate:[{time:0,value:90}]}}};
 raw.animations.fade={slots:{first:{rgba:[{time:0,color:'ffffffff'},{time:.1,color:'ffffff00'}]}}};
 return raw;
}
async function setup(t,playerOptions){
 const engine=await createEngine({host:host().adapter}),data=fixture({skeleton:source()}),p=ports(data),loader=createSpineContentLoader(engine,engine.createScope(),data.manifest,p.factory),group=loader.load(engine.createScope(),['e_json']);await group.ready;
 const asset=group.getSpine('e_json'),player=createSpineInstance(asset,engine.createScope(),playerOptions);
 t.after(async()=>{await loader.close();await engine.dispose();});
 const view=(instance=player,owner=engine.createScope())=>{const v=createSpineDisplay(instance,owner,{colorProfile:'egret-shared-linear/1'});engine.stage.addChild(v.node);return v;};
 return {engine,loader,group,asset,player,p,view,frame:()=>engine.captureSharedFrame({width:64,height:64})};
}
// Each fixture page is one colour: red for a.png, blue for b.png.
const pageOf=f=>draws(f).map(c=>[...copyImageData2DPixels(f.pages[f.regions[c.regionIndex].pageIndex].source)].slice(0,4).join());

test('1. a skin change while paused keeps tracks, queue, mixing and events, draws at once and leaves siblings alone',async t=>{
 const seen=[],s=await setup(t,{onEvent:e=>seen.push(e.kind+':'+e.animation)}),a=s.player,b=createSpineInstance(s.asset,s.engine.createScope());
 const va=s.view(),vb=s.view(b);
 a.setAnimation(0,'move',{loop:true});a.setAnimation(1,'rise',{loop:true});a.advance(tick(1,.05));
 a.setAnimation(0,'hold',{mixSeconds:.1});a.addAnimation(0,'move',{delaySeconds:5});a.advance(tick(2,.02));
 a.setPaused(true);a.advance(tick(3,.02));
 const before=a.getSnapshot(),events=seen.length,drawn=s.frame(),sibling=s.frame().geometries.slice(2);
 a.setSkins(['blue-first','red-second']);const after=a.advance(tick(4,.5));
 assert.deepEqual(after.tracks,before.tracks);assert.equal(after.elapsedSeconds,before.elapsedSeconds);assert.deepEqual(after.bones,before.bones);
 assert.equal(seen.length,events,'a skin change delivers no event again');assert.deepEqual(names(after),['first-blue','second-red']);
 const now=s.frame();assert.notDeepEqual(pageOf(now).slice(0,2),pageOf(drawn).slice(0,2),'the new pages are drawn on the paused tick');
 assert.deepEqual(names(b.getSnapshot()),['red','blue']);assert.deepEqual(now.geometries.slice(2),sibling);assert.equal(vb.getStatus().revision,1);
 a.setPaused(false);a.advance(tick(5,.01));assert.ok(a.getSnapshot().tracks[0].trackTime>before.tracks[0].trackTime);assert.equal(a.getSnapshot().tracks[0].queued,1);void va;
});

test('2. retiring a display or player in either order leaves no drawing and no stale reference',async t=>{
 const s=await setup(t),first=s.view();s.player.dispose();assert.equal(first.getStatus().isDisposed,true);first.dispose();first.node.dispose();assert.equal(draws(s.frame()).length,0);
 const player=createSpineInstance(s.asset,s.engine.createScope()),second=s.view(player);second.node.dispose();player.setAnimation(0,'move');player.advance(tick(1,.06));assert.equal(draws(s.frame()).length,0);
 // A new display on the same player draws the current pose, not the retired one's.
 const third=s.view(player);near(s.frame().geometries[0].positions[0],2);assert.equal(third.getStatus().commands,2);player.dispose();third.dispose();assert.equal(s.loader.getStatus().liveInstances,0);
 // A player that was never advanced, and never drawn, disposes quietly.
 createSpineInstance(s.asset,s.engine.createScope()).dispose();
});

test('3. a finished one-shot and a finished finite animation hold their last frame and drawing',async t=>{
 const s=await setup(t),v=s.view(),b=createSpineInstance(s.asset,s.engine.createScope());
 s.player.setAnimation(0,'move');b.setAnimation(0,'move',{plays:2});
 for(let id=1;id<=30;id++){s.player.advance(tick(id,.1));b.advance(tick(id,.1));}
 near(s.player.getSnapshot().bones[0].worldX,12);near(b.getSnapshot().bones[0].worldX,12);
 const held=s.frame().geometries[0],revision=v.getStatus().revision;s.player.advance(tick(31,.1));
 assert.deepEqual(s.frame().geometries[0],held);assert.equal(v.getStatus().revision,revision+1);
});

test('4. moving the node redraws with no animation, while paused and after a track is cleared',async t=>{
 const s=await setup(t),v=s.view(),matrix=()=>draws(s.frame())[0].matrix;
 v.node.x=10;near(matrix().tx,10);
 s.player.setTransform(5,0);s.player.advance(tick(1));near(s.frame().geometries[0].positions[0]+matrix().tx,11);
 s.player.setAnimation(0,'move');s.player.setPaused(true);s.player.advance(tick(2));v.node.y=7;near(matrix().ty,7);
 s.player.clearTrack(0);s.player.setPaused(false);s.player.advance(tick(3,.05));v.node.x=-3;near(matrix().tx,-3);
});

test('5. bounds include the skeleton place and bone offsets, as drawn',async t=>{
 const s=await setup(t),v=s.view();s.player.setTransform(10,5);s.player.advance(tick(1));
 const xs=[],ys=[];for(const g of s.frame().geometries)for(let i=0;i<g.positions.length;i+=2){xs.push(g.positions[i]);ys.push(g.positions[i+1]);}
 const bounds=v.node.getBounds();near(bounds.x,Math.min(...xs));near(bounds.y,Math.min(...ys));near(bounds.width,Math.max(...xs)-Math.min(...xs));near(bounds.height,Math.max(...ys)-Math.min(...ys));
 near(bounds.x,6);near(bounds.y,-9);near(bounds.width,12);near(bounds.height,8);
});

test('6. a slot at zero opacity draws nothing; a turn is drawn the way Spine shows it',async t=>{
 const s=await setup(t);s.view();
 s.player.setAnimation(0,'fade');s.player.advance(tick(1,.05));assert.equal(draws(s.frame()).length,2);
 s.player.advance(tick(2,.06));assert.equal(draws(s.frame()).length,1,'the transparent slot is not drawn');
 s.player.setAnimation(0,'turn');s.player.advance(tick(3));const snap=s.player.getSnapshot();near(snap.bones[1].worldX,0);near(snap.bones[1].worldY,4);
 // Spine's y points up and the drawing's down: the child, turned counter-clockwise, is drawn above the root.
 const f=s.frame(),g=f.geometries[draws(f).length-1],ys=[];for(let i=1;i<g.positions.length;i+=2)ys.push(g.positions[i]);near(Math.max(...ys),0);near(Math.min(...ys),-8);
});

test('8. a seek back to the start leaves no animation or drawing state behind',async t=>{
 const s=await setup(t,{seek:{}}),v=s.view();s.player.setAnimation(0,'move',{loop:true});const start=s.player.advance(tick(1)),first=s.frame().geometries;
 for(let id=2;id<=6;id++)s.player.advance(tick(id,.03));s.player.setSkins(['blue-first']);s.player.advance(tick(7,.01));
 const ticket=s.player.seek({elapsedSeconds:0});while(!ticket.step());const back=ticket.commit();
 assert.deepEqual(back.bones,start.bones);assert.deepEqual(back.tracks,start.tracks);assert.deepEqual(back.skins,[]);assert.deepEqual(back.events,[]);assert.deepEqual(s.frame().geometries,first);assert.equal(v.getStatus().commands,2);
});

test('9. a mix interrupted by another transition continues from the pose it reached',async t=>{
 const s=await setup(t),a=s.player;a.setAnimation(0,'move');a.advance(tick(1,.06));
 const xs=[a.getSnapshot().bones[0].worldX];let id=1;
 const run=(name,count)=>{a.setAnimation(0,name,{mixSeconds:.1});for(let i=0;i<count;i++)xs.push(a.advance(tick(++id,.01)).bones[0].worldX);};
 run('hold',5);const first=xs.length;run('move',8);const second=xs.length;run('hold',6);
 for(const at of [first,second]){const jump=Math.abs(xs[at]-xs[at-1]);assert.ok(jump<1,`interrupting a mix jumped by ${jump}`);}
});

// SPDX-License-Identifier: Apache-2.0
// Binary skeletons say what their JSON twins say: the same draw orders and sequences load to the same result, and each
// draw-order, sequence or non-finite input the JSON admission refuses has a binary twin refused before Core acts on it.
// Twins that would stop or exhaust an unguarded reader run in the bounded child of binary-draw-order.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createEngine} from '@egret/engine';
import {createSpineContentLoader,createSpineInstance,createSpineDisplay} from '@egret/spine';
import * as Core from '@esotericsoftware/spine-core';
import {host} from '../../../tests/helpers/engine.mjs';
import {fixture,ports,codes,source,atlas} from './fixtures.mjs';
import {encodeSkeleton} from './binaryFixture.mjs';
const tick=(tickId,deltaSeconds=0)=>({tickId,elapsedSeconds:tickId,deltaSeconds});
const off=(slot,offset=0)=>({slot,offset});
const LIMIT='SPINE_BINARY_LIMIT_FAILED';
// The fixture with a third slot, drawn last at setup and ten units to the right, so that every draw tells its slot.
function three(animations={}){
 const s=source();s.slots.push({name:'third',bone:'root',attachment:'blue'});s.skins[0].attachments.third={blue:{x:10,width:2,height:2}};
 Object.assign(s.animations,animations);return s;
}
const regions='blue01\nbounds: 0,0,2,2\nblue02\nbounds: 0,0,1,1\nblue100000\nbounds: 0,0,2,2\n',sequenced=atlas+regions;
async function open(t,{skeleton,atlasText=atlas,replace}){
 const engine=await createEngine({host:host().adapter}),data=fixture({skeleton,atlasText,includeBinary:true}),p=ports(data,replace?{replace}:{}),loader=createSpineContentLoader(engine,engine.createScope(),data.manifest,p.factory);
 t.after(async()=>{await loader.close();await engine.dispose();});
 return {engine,data,load:async id=>{const group=loader.load(engine.createScope(),[id]);await group.ready;return group.getSpine(id);},refused:async id=>{const group=loader.load(engine.createScope(),[id]);let found;await assert.rejects(group.ready,e=>{found=codes(e);return true;});return found;}};
}
// Where each slot is drawn, in the order drawn: the first x of every region quad of every draw.
const order=f=>f.commands.filter(c=>c.kind==='mesh').flatMap(c=>{const q=f.geometries[c.geometryIndex].positions,x=[];for(let i=0;i<q.length;i+=8)x.push(Math.round(q[i]*100)/100);return x;});
async function played(s,asset,name,steps){
 const scope=s.engine.createScope(),player=createSpineInstance(asset,scope),view=createSpineDisplay(player,scope,{colorProfile:'egret-shared-linear/1'});s.engine.stage.addChild(view.node);
 const frame=()=>s.engine.captureSharedFrame({width:64,height:64}),seen=[frame()];let id=1;
 player.setAnimation(0,name,{plays:1});player.advance(tick(id++,0));seen.push(frame());
 for(let n=0;n<steps;n++){for(let i=0;i<4;i++)player.advance(tick(id++,.125));seen.push(frame());}
 scope.dispose();return seen;
}
// The order Core alone reads from the same bytes and applies at the same times.
function alone(bytes,atlasText,name,times){
 const data=new Core.SkeletonBinary(new Core.AtlasAttachmentLoader(new Core.TextureAtlas(atlasText))).readSkeletonData(bytes),skeleton=new Core.Skeleton(data),state=new Core.AnimationState(new Core.AnimationStateData(data));
 skeleton.setupPose();state.setAnimation(0,name,false);let last=0;
 return times.map(time=>{state.update(time-last);last=time;state.apply(skeleton);return skeleton.drawOrder.pose.map(slot=>slot.data.name);});
}

test('SBA01 draw-order keys moving a slot forward or back, a key restoring the setup order and a folder load from binary as JSON and Core alone order them',async t=>{
 const skeleton=three({
  order:{drawOrder:[{time:0,offsets:[off('third',-2)]},{time:.5,offsets:[off('first',2)]},{time:1}]},
  folder:{drawOrderFolder:[{slots:['first','third'],keys:[{time:0,offsets:[off('third',-1)]},{time:1}]}]}
 });
 const s=await open(t,{skeleton}),json=await s.load('e_json'),binary=await s.load('e_binary'),x={first:-1,second:0,third:9};
 assert.deepEqual({...binary.info,format:'json'},json.info);
 for(const [name,expected] of [['order',[['third','first','second'],['second','third','first'],['first','second','third']]],['folder',[['third','second','first'],['third','second','first'],['first','second','third']]]]){
  assert.deepEqual(alone(encodeSkeleton(skeleton),atlas,name,[0,.5,1]),expected,name);
  const a=await played(s,json,name,2),b=await played(s,binary,name,2);
  assert.deepEqual(b.map(order),a.map(order),name);
  assert.deepEqual(a.map(order),[['first','second','third'],...expected].map(names=>names.map(n=>x[n])),name);
  assert.deepEqual(b.map(f=>f.geometries),a.map(f=>f.geometries),name);
 }
});

test('SBA02 a draw-order key whose move collides, leaves the slots or names more moves than slots is refused in both formats',async t=>{
 const cases=[
  {drawOrder:[{time:0,offsets:[off('first',1),off('third',-1)]}]},
  {drawOrder:[{time:0,offsets:[off('third',-3)]}]},
  {drawOrder:[{time:0,offsets:[off('second',2)]}]},
  {drawOrder:[{time:0,offsets:[off('first'),off('second'),off('third'),off('third')]}]},
  {drawOrderFolder:[{slots:['first','third'],keys:[{time:0,offsets:[off('third',1)]}]}]},
  {drawOrderFolder:[{slots:['first','second'],keys:[{time:0,offsets:[off('first',-1)]}]}]}
 ];
 for(const [index,animation] of cases.entries()){
  const s=await open(t,{skeleton:three({idle:animation})}),json=await s.refused('e_json'),binary=await s.refused('e_binary');
  assert.ok(json.includes('SPINE_JSON_DRAW_ORDER_FAILED')||json.includes('SPINE_JSON_LIMIT_FAILED'),index+' '+json);
  assert.ok(binary.includes(LIMIT),index+' '+binary);
 }
});

test('SBA03 sequences load from binary as from JSON, a first frame number beyond the file size included',async t=>{
 const skeleton=source();
 skeleton.skins[0].attachments.second.blue={path:'blue',sequence:{count:2,start:1,digits:2,setup:1},width:2,height:2};
 skeleton.skins[0].attachments.first.red={path:'blue',sequence:{count:1,start:100000},width:2,height:2};
 const s=await open(t,{skeleton,atlasText:sequenced}),json=await s.load('e_json'),binary=await s.load('e_binary');
 assert.deepEqual({...binary.info,format:'json'},json.info);
 const a=await played(s,json,'idle',0),b=await played(s,binary,'idle',0);
 assert.deepEqual(b.map(f=>f.geometries),a.map(f=>f.geometries));
 assert.deepEqual(b.map(f=>f.regions),a.map(f=>f.regions));
});

test('SBA04 a sequence the JSON limits refuse is refused in binary before Core makes or looks up its frames',async t=>{
 const twin=sequence=>{const s=source();s.skins[0].attachments.second.blue={path:'blue',sequence,width:2,height:2};return s;};
 for(const sequence of [{count:4097},{count:2,digits:9},{count:2,setup:2},{count:1,start:2147483648}]){
  const s=await open(t,{skeleton:twin(sequence),atlasText:sequenced}),json=await s.refused('e_json'),binary=await s.refused('e_binary');
  assert.ok(json.includes('SPINE_JSON_LIMIT_FAILED'),JSON.stringify(sequence)+json);
  assert.ok(binary.includes(LIMIT),JSON.stringify(sequence)+binary);
 }
 // Negative fields have no JSON spelling that reaches Core; in binary they are refused as well.
 for(const sequence of [{count:-1},{count:2,start:-1},{count:2,digits:-1},{count:2,setup:-1}]){
  const s=await open(t,{skeleton:twin(sequence),atlasText:sequenced});
  assert.ok((await s.refused('e_binary')).includes(LIMIT),JSON.stringify(sequence));
 }
 // Frames are charged to the ledger the JSON admission keeps, at its limit: ten sequences of 4096 frames load in both
 // formats and an eleventh is refused in both, in binary before Core makes or looks up its frames.
 const frames=atlas+Array.from({length:4096},(_,i)=>'blue'+(i+1)+'\nbounds: 0,0,1,1\n').join('');
 const many=n=>{const s=source();s.skins[0].attachments.second={blue:{width:2,height:2}};for(let i=0;i<n;i++)s.skins[0].attachments.second['s'+i]={path:'blue',sequence:{count:4096},width:2,height:2};return s;};
 const fits=await open(t,{skeleton:many(10),atlasText:frames});await fits.load('e_json');await fits.load('e_binary');
 const over=await open(t,{skeleton:many(11),atlasText:frames}),json=await over.refused('e_json'),binary=await over.refused('e_binary');
 assert.ok(json.includes('SPINE_JSON_LIMIT_FAILED'),json);
 assert.ok(binary.includes(LIMIT),binary);
});

test('SBA05 a number that is not finite is refused in binary as in JSON, where no pose can hold it',async t=>{
 for(const value of [Infinity,-Infinity,NaN]){
  const skeleton=source();skeleton.bones[1].x=value;
  const s=await open(t,{skeleton,replace:{e_json:JSON.stringify(source()).replace('"x":1','"x":1e999')}});
  assert.ok((await s.refused('e_binary')).includes(LIMIT),String(value));
  assert.ok((await s.refused('e_json')).includes('SPINE_JSON_SHAPE_FAILED'));
 }
 const skeleton=source();skeleton.animations.idle={bones:{child:{rotate:[{time:0,value:0},{time:Infinity,value:1}]}}};
 const s=await open(t,{skeleton});
 assert.ok((await s.refused('e_binary')).includes(LIMIT));
});

test('SBA06 clipping polygons load from binary as from JSON, and one with more vertices than JSON allows is refused before its vertices are read',async t=>{
 const clipped=cut=>{const s=source();s.slots.unshift({name:'clip',bone:'root',attachment:'cut'});s.skins[0].attachments.clip={cut:{type:'clipping',end:'second',...cut}};return s;};
 const square=[0,4,0,-4,4,-4,4,4];
 for(const cut of [{vertexCount:4,vertices:square},{vertexCount:4,vertices:[0,1,2,3].flatMap(i=>[1,i%2,square[i*2],square[i*2+1],1])}]){
  const s=await open(t,{skeleton:clipped(cut)}),json=await s.load('e_json'),binary=await s.load('e_binary');
  assert.deepEqual({...binary.info,format:'json'},json.info);
  const a=await played(s,json,'idle',0),b=await played(s,binary,'idle',0);
  assert.ok(a[0].geometries.length>0);
  assert.deepEqual(b.map(f=>f.geometries),a.map(f=>f.geometries));
 }
 // A polygon is clipped and triangulated every frame it is drawn: 32,768 vertices at most, as in JSON. A weighted
 // polygon's count is refused too, though no bytes follow it.
 const box=s=>{s.skins[0].attachments.clip.cut.type='boundingbox';return s;};
 for(const skeleton of [clipped({vertexCount:32769,vertices:Array.from({length:65538},(_,i)=>i%7)}),clipped({vertexCount:60000,vertices:[]}),box(clipped({vertexCount:32769,vertices:[]}))]){
  const s=await open(t,{skeleton}),json=await s.refused('e_json'),binary=await s.refused('e_binary');
  assert.ok(json.includes('SPINE_JSON_LIMIT_FAILED'),json);
  assert.ok(binary.includes(LIMIT),binary);
 }
});

test('SBA07 the admission follows the Core 4.3.13 reader: the members it checks are there, and are as they were after every read',async t=>{
 const pinned=JSON.parse(readFileSync(new URL('../package.json',import.meta.url),'utf8')).dependencies['@esotericsoftware/spine-core'];
 const installed=JSON.parse(readFileSync(new URL('../package.json',import.meta.resolve('@esotericsoftware/spine-core')),'utf8')).version;
 // A later Core is a deliberate change of this test: the admission refuses a read it does not follow.
 assert.deepEqual([pinned,installed],['4.3.13','4.3.13']);
 const members=()=>({
  readInt:Core.BinaryInput.prototype.readInt,readFloat:Core.BinaryInput.prototype.readFloat,
  newFloatArray:Core.Utils.newFloatArray,newShortArray:Core.Utils.newShortArray,
  readAnimation:Core.SkeletonBinary.prototype.readAnimation,readSequence:Core.SkeletonBinary.prototype.readSequence,readVertices:Core.SkeletonBinary.prototype.readVertices,
  update:Core.Sequence.prototype.update,propertyIds:Object.getOwnPropertyDescriptor(Core.DrawOrderFolderTimeline,'propertyIds'),
  orderEntries:Object.getOwnPropertyDescriptor(Core.DrawOrderTimeline.prototype,'getFrameEntries'),
  folderEntries:Object.getOwnPropertyDescriptor(Core.DrawOrderFolderTimeline.prototype,'getFrameEntries')
 });
 const before=members();
 assert.deepEqual(Object.entries(before).filter(([,v])=>typeof v==='function').map(([k,v])=>[k,v.length]),[['readInt',1],['readFloat',0],['newFloatArray',1],['newShortArray',1],['readAnimation',4],['readSequence',2],['readVertices',2],['update',1]]);
 assert.equal(typeof before.propertyIds.value,'function');
 assert.equal(before.propertyIds.value.length,1);
 // Both draw-order timelines take their entries from Timeline while Core constructs them.
 assert.deepEqual([before.orderEntries,before.folderEntries],[undefined,undefined]);
 assert.equal(Core.DrawOrderTimeline.prototype.getFrameEntries,Core.Timeline.prototype.getFrameEntries);
 const skeleton=three({order:{drawOrder:[{time:0,offsets:[off('third',-2)]}]},folder:{drawOrderFolder:[{slots:['first','third'],keys:[{time:0,offsets:[off('third',-1)]}]}]}});
 skeleton.skins[0].attachments.second.blue={path:'blue',sequence:{count:2,start:1,digits:2},width:2,height:2};
 const s=await open(t,{skeleton,atlasText:sequenced});await s.load('e_binary');
 assert.deepEqual(members(),before);
 const bad=three({order:{drawOrder:[{time:0,offsets:[off('third',-3)]}]}});
 const r=await open(t,{skeleton:bad});await r.refused('e_binary');
 assert.deepEqual(members(),before);
});

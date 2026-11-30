// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import {createEngine} from '@egret/engine';
import {createPortableScene} from './portable-scene.mjs';
import {createPortableCompressedPage,loadPortableKtx2Page} from './portable-world3d.mjs';
import {inspectEtc2Packet} from './world-etc2-packet.mjs';
import {createAndroidPortableProject} from './portable-android.mjs';
import {createIosScene} from '../ios/scene.mjs';
import {createHarmonySession} from '../harmonyos/session.mjs';
function source(width=256,height=256){
 const levels=[];let w=width,h=height;
 do {levels.push(new Uint8Array(Math.ceil(w/4)*Math.ceil(h/4)*16).fill(levels.length+3));if(w===1&&h===1)break;w=Math.max(1,w>>1);h=Math.max(1,h>>1);}while(true);
 return {width,height,format:'etc2-rgba8',levels};
}
function ktx2(src,format=152){
 const header=80+24*src.levels.length,data=new Uint8Array(header+src.levels.reduce((n,l)=>n+l.length,0)),v=new DataView(data.buffer);
 data.set([0xab,0x4b,0x54,0x58,0x20,0x32,0x30,0xbb,0x0d,0x0a,0x1a,0x0a]);
 [format,1,src.width,src.height,0,0,1,src.levels.length,0].forEach((n,i)=>v.setUint32(12+4*i,n,true));
 let at=header;for(const [i,l] of src.levels.entries()){v.setBigUint64(80+i*24,BigInt(at),true);v.setBigUint64(88+i*24,BigInt(l.length),true);v.setBigUint64(96+i*24,BigInt(l.length),true);data.set(l,at);at+=l.length;}
 return data;
}
test('complete ETC2 mip packet has exact sizes, role and immutable compressed source; other formats/partial chains refuse',()=>{
 const original=source(),page=createPortableCompressedPage(7,original,{worldColor:true,worldData:true});const bytes=page.pixels();
 const info=inspectEtc2Packet(bytes);assert.deepEqual([info.width,info.height,info.levelCount,info.roles],[256,256,9,3]);
 assert.equal(info.payloadBytes,87408);assert.equal(bytes.length,87428);assert.ok(bytes.length<256*256*4/2);
 original.levels[0].fill(99);bytes.fill(0);assert.equal(page.pixels()[20],3);
 assert.throws(()=>createPortableCompressedPage(7,{...original,format:'bc7'},{worldColor:true}),/ETC2/i);
 assert.throws(()=>createPortableCompressedPage(7,{...original,levels:original.levels.slice(0,-1)},{worldColor:true}),/mip/i);
 assert.throws(()=>createPortableCompressedPage(7,original,{}),/role/i);
 for(const bad of [bytes, page.pixels().subarray(0,-1),new Uint8Array(page.pixels().length+1)])assert.throws(()=>inspectEtc2Packet(bad),/ETC2/i);
});
test('KTX2 helper uses complete direct blocks, bounded chunk reading, abort and exact level index',async()=>{
 const file=ktx2(source(7,5));let closed=0;
 const assets={async *readChunks(){try{for(let i=0;i<file.length;i+=13)yield file.slice(i,i+13);}finally{closed++;}}};
 const result=await loadPortableKtx2Page(assets,'atlas.ktx2',{slot:4,worldColor:true});assert.equal(result.colorSpace,'srgb');assert.equal(result.source.format,'etc2-rgba8');
 assert.deepEqual([result.page.width,result.page.height,result.page.slot],[7,5,4]);assert.equal(closed,1);
 const malformed=file.slice(),v=new DataView(malformed.buffer);v.setBigUint64(104,v.getBigUint64(80,true),true);
 await assert.rejects(loadPortableKtx2Page({async *readChunks(){yield malformed;}},'bad.ktx2',{slot:4,worldColor:true}),/level|overlap/i);
 const other=ktx2(source(7,5),145);await assert.rejects(loadPortableKtx2Page({async *readChunks(){yield other;}},'bad.ktx2',{slot:4,worldColor:true}),/ETC2/i);
 const stop=new AbortController();await assert.rejects(loadPortableKtx2Page({async *readChunks(){try{yield file.subarray(0,20);stop.abort(new Error('cancelled'));yield file.subarray(20);}finally{closed++;}}},'stop.ktx2',{slot:4,worldColor:true,signal:stop.signal}),/cancelled/);assert.equal(closed,2);
});
test('native page gate and replacement restore the same immutable compressed bytes but exclude HUD ownership',async()=>{
 let pages=Object.freeze([createPortableCompressedPage(7,source(8,8),{worldColor:true})]);const calls=[];let refusal=false,captures=0;
 const open=async host=>{const engine=await createEngine({host});return {width:8,height:8,pages,currentPages:()=>pages,capture:()=>{captures++;return engine.captureSharedFrame({width:8,height:8,clearAlpha:0});},world3D:{encode(hud,colors,epoch,id,data){assert.equal(colors.size,pages.length);if(pages.length){assert.equal(colors.get(pages[0].source),7);assert.equal(data.has(pages[0].source),false);}return hud;}},close:()=>engine.dispose()};};
 const bridge={upload(){throw Error('compressed page must never become RGBA');},uploadEtc2(slot,data){calls.push(['upload',slot,new Uint8Array(data)]);return !refusal;},release(slot){calls.push(['release',slot]);return true;}};
 const old=createPortableScene(bridge,open,'old',{});await assert.rejects(old.start(),/ETC2/i);await old.close().catch(()=>{});
 const scene=createPortableScene(bridge,open,'new',{compressedEtc2:true});await scene.start();assert.equal(scene.publish(),true);const first=calls[0][2];
 scene.frame(0);assert.equal(calls.length,1);scene.publish();assert.deepEqual(calls[1][2],first);
 pages=Object.freeze([createPortableCompressedPage(7,source(4,4),{worldColor:true})]);
 refusal=true;assert.throws(()=>scene.frame(1),/publication refused/);const at=captures;refusal=false;scene.frame(1);assert.equal(captures,at);
 assert.deepEqual(calls.slice(2).map(c=>c.slice(0,2)),[['upload',7],['upload',7]]);assert.deepEqual(calls[2][2],calls[3][2]);
 pages=Object.freeze([]);scene.frame(2);assert.deepEqual(calls.at(-1),['release',7]);await scene.close();
});
test('all runtime bridge versions independently gate compressed feature',async()=>{
 const offers={};const open=name=>async host=>{offers[name]=host.sharedGameCapabilities;return {width:1,height:1,pages:[],capture(){},close(){}};};
 const no={page(){},releasePage(){},projectFrameVersion:()=>6,portableWorldVersion:()=>10};const yes={...no,pageEtc2(){return true;},worldCompressedEtc2Version:()=>1};
 const sessions=[createAndroidPortableProject({width:1,height:1,openGame:open('a0')},no),createAndroidPortableProject({width:1,height:1,openGame:open('a1')},yes),createIosScene({},open('i0')),createIosScene({uploadEtc2(){},worldCompressedEtc2Version:()=>1},open('i1'))];
 const h0=createHarmonySession(open('h0'),{},undefined,{}),h1=createHarmonySession(open('h1'),{},undefined,{compressedEtc2:true});
 try{await Promise.all([...sessions.map(s=>s.start()),h0.ready,h1.ready]);for(const p of ['a','i','h']){assert.ok(!offers[p+'0'].includes('world3d.compressedEtc2'));assert.ok(offers[p+'1'].includes('world3d.compressedEtc2'));}}
 finally{await Promise.all([...sessions,h0,h1].map(s=>s.close()));}
});

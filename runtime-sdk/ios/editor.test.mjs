// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import {createIosScene} from './scene.mjs';
import { openEngineProject } from '../project/portable-engine-project.mjs';

async function fixture(bridge={textEditorVersion:()=>1,editorWake(){}}) {
  let host;
  const events=[];
  const scene=createIosScene(bridge,async value=>{
    host=value;
    return {width:80,height:60,pages:[],capture(){},input(event){events.push(event);},close(){}};
  });
  await scene.start();
  return {scene,host,events};
}

test('iOS editor negotiates the real provider and shares request identity, UTF-16 limits and event ordering',async()=>{
  const {scene,host,events}=await fixture();
  assert.ok(host.sharedGameCapabilities.includes('host.textEditor'));
  const call=host.host.call('egret.editText',{text:'中\n文',maxLength:4,editorId:8});
  const [first]=scene.editorRequests();
  assert.deepEqual(first.options,{text:'中 文',multiline:false,digitsOnly:false,maxLength:4,inputMode:'text',editorId:8});
  assert.equal(scene.editorNativeEvent(first.id,'change','before'),false);
  assert.equal(scene.editorNativeEvent(first.id,'focus',''),true);
  assert.equal(scene.editorNativeEvent(first.id,'focus',''),false);
  assert.equal(scene.editorNativeEvent(first.id,'change','中abc😀'),true);
  assert.deepEqual(events,[{type:'editorFocus',id:8},{type:'editorChange',id:8,text:'中abc'}]);
  const next=host.host.call('egret.editText',{text:'1中2',multiline:true,digitsOnly:true,inputMode:'tel',maxLength:2});
  assert.deepEqual(await call,{status:'canceled'});
  const [retire,second]=scene.editorRequests();
  assert.deepEqual(retire,{id:first.id,cancel:true});
  assert.equal(second.options.text,'12');
  assert.equal(scene.editorResult(first.id,true,'stale'),false);
  assert.equal(scene.editorResult(second.id,true,'3字45'),true);
  assert.deepEqual(await next,{status:'confirmed',text:'34'});
  await scene.close();
});

test('iOS editor aborts and closes pending dialogs, pauses before old callbacks and resumes with new identity',async()=>{
  let wakes=0;
  const {scene,host}=await fixture({textEditorVersion:()=>1,editorWake(){wakes++;}});
  const controller=new AbortController();
  const canceled=host.host.call('egret.editText',{},controller.signal);
  const [first]=scene.editorRequests();
  controller.abort();
  await assert.rejects(canceled,{name:'AbortError'});
  assert.deepEqual(scene.editorRequests(),[{id:first.id,cancel:true}]);
  const hidden=host.host.call('egret.editText',{multiline:true,text:'你好\nhello'});
  const [second]=scene.editorRequests();
  scene.pause();
  assert.deepEqual(await hidden,{status:'canceled'});
  assert.deepEqual(scene.editorRequests(),[{id:second.id,cancel:true}]);
  assert.equal(scene.editorResult(second.id,true,'stale'),false);
  await assert.rejects(host.host.call('egret.editText',{}),/foreground/);
  scene.resume();
  const final=host.host.call('egret.editText',{multiline:true,text:'你好\nhello'});
  const [third]=scene.editorRequests();
  assert.notEqual(third.id,second.id);
  assert.equal(third.options.text,'你好\nhello');
  const closing=scene.close();
  await assert.rejects(final,{name:'AbortError'});
  await closing;
  assert.deepEqual(scene.editorRequests(),[]);
  assert.equal(scene.editorResult(third.id,true,'stale'),false);
  assert.ok(wakes>=6);
});

test('older and malformed iOS binaries never advertise native editing or unrelated channel services',async()=>{
  for(const bridge of [{},{textEditorVersion:()=>1},{textEditorVersion:()=> '1',editorWake(){}},
    {textEditorVersion:()=>0,editorWake(){}}]){
    const {scene,host}=await fixture(bridge);
    assert.ok(!host.sharedGameCapabilities.includes('host.textEditor'));
    assert.equal(scene.editorRequests,undefined);
    await assert.rejects(host.host.call('egret.editText',{}),{name:'NotSupportedError'});
    await scene.close();
  }
  const {scene,host}=await fixture();
  await assert.rejects(host.host.call('network.fetch',{}),/unavailable/);
  await scene.close();
});

test('a player that hides what is typed says so, and its editor is asked for a password of one line',async()=>{
  const older=await fixture();
  assert.ok(!older.host.sharedGameCapabilities.includes('host.textEditorPassword'));
  await older.scene.close();
  const {scene,host}=await fixture({textEditorVersion:()=>1,textEditorPasswordVersion:()=>1,editorWake(){}});
  assert.ok(host.sharedGameCapabilities.includes('host.textEditorPassword'));
  const call=host.host.call('egret.editText',{text:'secret',password:true,maxLength:20});
  const [{id,options}]=scene.editorRequests();
  assert.deepEqual([options.password,options.text,options.multiline],[true,'secret',false]);
  scene.editorResult(id,true,'changed');
  assert.deepEqual(await call,{status:'confirmed',text:'changed'});
  await assert.rejects(host.host.call('egret.editText',{password:true,multiline:true}));
  await scene.close();
});

test('a player that lets a game write into its open field says so, and is woken for it',async()=>{
  const older=await fixture();
  assert.ok(!older.host.sharedGameCapabilities.includes('host.textEditorValue'));
  await older.scene.close();
  let services,editor,wakes=0;
  const scene=createIosScene({textEditorVersion:()=>1,textEditorValueVersion:()=>1,editorWake(){wakes++;}},
    host=>openEngineProject({width:8,height:8,create(value){services=value;return {};}},host,{clock:()=>0}));
  await scene.start();
  const result=services.editText({text:'',onFocus(given){editor=given;},onChange(text){editor.setText(text.replace(/[0-9]/g,''));}});
  const [{id}]=scene.editorRequests();
  scene.editorNativeEvent(id,'focus','');
  const before=wakes;
  scene.editorNativeEvent(id,'change','a1');
  assert.equal(wakes,before+1);
  assert.deepEqual(scene.editorRequests(),[{id,text:'a',was:'a1'}]);
  scene.editorResult(id,true,'a');
  assert.deepEqual(await result,{status:'confirmed',text:'a'});
  await scene.close();
});

test('ordinary shared project receives the existing editor callbacks and cancellation result',async()=>{
  const bridge={textEditorVersion:()=>1,editorWake(){}};
  let services;
  const changes=[];
  const scene=createIosScene(bridge,host=>openEngineProject({width:8,height:8,create(value){services=value;return {};}},host,{clock:()=>0}));
  try{
    await scene.start();
    const result=services.editText({text:'old',multiline:true,onFocus:()=>changes.push('focus'),onChange:text=>changes.push(text)});
    const [job]=scene.editorRequests();
    assert.equal(job.options.editorId,1);
    scene.editorNativeEvent(job.id,'focus','');
    scene.editorNativeEvent(job.id,'change','新\n文');
    scene.editorResult(job.id,true,'新\n文');
    assert.deepEqual(await result,{status:'confirmed',text:'新\n文'});
    assert.deepEqual(changes,['focus','新\n文']);
    const pending=services.editText({text:'keep'});
    const [second]=scene.editorRequests();
    scene.editorResult(second.id,false,'discard');
    assert.deepEqual(await pending,{status:'canceled'});
  }finally{await scene.close();}
});

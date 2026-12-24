// SPDX-License-Identifier: Apache-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHarmonySession } from './session.mjs';
import { openEngineProject } from '../project/portable-engine-project.mjs';
import { createPlayerNetwork } from '../project/network.mjs';

function scene(owner) {
  return {width:8,height:8,pages:[],capture(){},input(event){owner.events.push(event);},close(){}};
}
test('local editor request works offline, settles once and filters old edit events',async()=>{
  const owner={events:[]};
  let host;
  const session=createHarmonySession(value=>{host=value;return scene(owner);});
  try{
    await session.ready;
    await assert.rejects(createPlayerNetwork(host.host).request('https://unit.example'),{name:'NotSupportedError'});
    const first=host.host.call('egret.editText',{text:'abc',multiline:false,editorId:8,maxLength:5});
    const [opened]=session.editorRequests();
    assert.deepEqual(opened,{id:opened.id,options:{text:'abc',multiline:false,digitsOnly:false,maxLength:5,inputMode:'text',editorId:8}});
    assert.equal(session.editorEvent(opened.id,'focus',''),true);
    assert.equal(session.editorEvent(opened.id,'focus',''),false);
    assert.equal(session.editorEvent(opened.id,'change','你abc😀'),true);
    assert.deepEqual(owner.events,[{type:'editorFocus',id:8},{type:'editorChange',id:8,text:'你abc'}]);
    const next=host.host.call('egret.editText',{text:'line 1\nline 2',multiline:true,editorId:9});
    assert.deepEqual(await first,{status:'canceled'});
    const jobs=session.editorRequests();
    assert.deepEqual(jobs.map(job=>[job.id,!!job.cancel]),[[opened.id,true],[opened.id+1,false]]);
    assert.equal(session.editorEvent(opened.id,'change','late'),false);
    assert.equal(session.editorResult(opened.id,true,'late'),false);
    assert.equal(session.editorResult(jobs[1].id,true,'新\n文字'),true);
    assert.deepEqual(await next,{status:'confirmed',text:'新\n文字'});
    assert.equal(session.editorResult(jobs[1].id,true,'late'),false);
  }finally{await session.close();}
});
test('a game learns whether the editor of its host hides a password',async()=>{
  for(const textEditorPassword of [false,true]){
    let capabilities;
    const session=createHarmonySession(value=>{capabilities=value.sharedGameCapabilities;return scene({events:[]});},{},undefined,{textEditorPassword});
    await session.ready;
    assert.deepEqual(['host.textEditor','host.textEditorPassword'].map(name=>capabilities.includes(name)),[true,textEditorPassword]);
    await session.close();
  }
});
test('what a game writes into its open field reaches the host once, and only after the words that it was told last',async()=>{
  for(const textEditorValue of [false,true]){
    const events=[];
    let host,services;
    const session=createHarmonySession(value=>{host=value;return openEngineProject({width:8,height:8,create(given){services=given;return {};}},value,{clock:()=>0});},{},undefined,{textEditorValue});
    await session.ready;
    assert.equal(host.sharedGameCapabilities.includes('host.textEditorValue'),textEditorValue);
    let editor;
    const result=services.editText({text:'a',maxLength:4,onFocus(given){editor=given;events.push('focus');},onChange:text=>events.push(text)});
    const [{id}]=session.editorRequests();
    session.editorEvent(id,'focus','');
    if(!textEditorValue){
      // An older host is not asked for what it cannot do.
      assert.equal(editor,undefined);
      session.editorResult(id,false,'');
      assert.deepEqual(await result,{status:'canceled'});
      await session.close();
      continue;
    }
    editor.setText('a');
    assert.deepEqual(session.editorRequests(),[],'words that it has are not written');
    session.editorEvent(id,'change','a1');
    editor.setText('a');
    editor.setText('ab');
    assert.deepEqual(session.editorRequests(),[{id,text:'ab',was:'a1'}],'of two before the host asks the last one counts');
    editor.setText('abcdef');
    assert.deepEqual(session.editorRequests(),[{id,text:'abcd',was:'ab'}]);
    // What is typed meanwhile makes it stale.
    editor.setText('x');
    session.editorEvent(id,'change','abc2');
    assert.deepEqual(session.editorRequests(),[]);
    editor.setText('y');
    assert.deepEqual(session.editorRequests(),[{id,text:'y',was:'abc2'}]);
    assert.throws(()=>editor.setText(1),RangeError);
    await assert.rejects(host.host.call('egret.setEditorText',{editorId:1,text:'z'}),/Invalid editor text/);
    assert.equal(session.editorResult(id,true,'y'),true);
    assert.deepEqual(await result,{status:'confirmed',text:'y'});
    // Its field is closed, and that of another is not written into.
    const next=services.editText({text:'n',onFocus(){}});
    const [other]=session.editorRequests();
    session.editorEvent(other.id,'focus','');
    editor.setText('late');
    assert.deepEqual(session.editorRequests(),[]);
    session.editorResult(other.id,false,'');
    await next;
    assert.deepEqual(events,['focus','a1','abc2']);
    await session.close();
  }
});
test('editor cancellation, background, close, validation and network isolation share the session lifetime',async()=>{
  let host;
  const s=createHarmonySession(value=>{host=value;return scene({events:[]});},{},undefined,true);
  try{
    await s.ready;
    await assert.rejects(host.host.call('egret.editText',{text:'x',maxLength:8193}),/length/);
    for(const wrong of [{password:1},{password:true,multiline:true}])
      await assert.rejects(host.host.call('egret.editText',wrong),/Invalid editor request/);
    const secret=host.host.call('egret.editText',{text:'x',password:true});
    const [hidden]=s.editorRequests();
    assert.equal(hidden.options.password,true);
    assert.equal(s.editorResult(hidden.id,true,'xy'),true);
    assert.deepEqual(await secret,{status:'confirmed',text:'xy'});
    const ctrl=new AbortController();
    const first=host.host.call('egret.editText',{text:'a1二2',inputMode:'tel',digitsOnly:true,maxLength:3},ctrl.signal);
    const [job]=s.editorRequests();
    assert.equal(job.options.text,'12');
    ctrl.abort();await assert.rejects(first,{name:'AbortError'});
    assert.deepEqual(s.editorRequests(),[{id:job.id,cancel:true}]);
    const net=createPlayerNetwork(host.host).request('https://unit.example');
    const next=host.host.call('egret.editText',{text:'old'});
    s.pause();
    assert.deepEqual(await next,{status:'canceled'});
    await assert.rejects(host.host.call('egret.editText',{text:'not foreground'}),/foreground/);
    const [networkJob]=s.networkRequests();
    assert.ok(networkJob && networkJob.id !== job.id);
    s.resume();
    assert.deepEqual(s.networkRequests(),[]); // Pulled exactly once while editor was paused.
    s.networkResult(networkJob.id,true,'{"status":200,"body":""}');
    await net;
    const canceled=host.host.call('egret.editText',{text:'discard'});
    const [canceledJob]=s.editorRequests();
    assert.equal(s.editorResult(canceledJob.id,false,'discard'),true);
    assert.deepEqual(await canceled,{status:'canceled'});
    const closing=host.host.call('egret.editText',{text:'live'});
    const catchClose=assert.rejects(closing,{name:'AbortError'});
    await s.close();await catchClose;
    assert.equal(s.editorRequests().length,0);
  }finally{await s.close();}
});
test('portable engine project retains the Android editText API and editor callbacks',async()=>{
  let services;
  const changes=[];
  const session=createHarmonySession(host=>openEngineProject({width:8,height:8,create(value){services=value;return {};}},
    host,{clock:()=>0}));
  try{
    await session.ready;
    const result=services.editText({text:'old',onFocus:()=>changes.push('focus'),onChange:text=>changes.push(text)});
    const [job]=session.editorRequests();
    assert.equal(job.options.editorId,1);
    session.editorEvent(job.id,'focus','');session.editorEvent(job.id,'change','new');
    session.editorResult(job.id,true,'new');
    assert.deepEqual(await result,{status:'confirmed',text:'new'});
    assert.deepEqual(changes,['focus','new']);
  }finally{await session.close();}
});

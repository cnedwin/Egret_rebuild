// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import {createIosScene} from './scene.mjs';
import {createPlayerNetwork} from '../project/network.mjs';

async function fixture(bridge) {
  let host;
  const scene=createIosScene(bridge,async value=>{
    host=value;
    return {width:80,height:60,pages:[],capture(){},close(){}};
  });
  await scene.start();
  return {scene,host,network:createPlayerNetwork(host.host)};
}
const actual={networkVersion:()=>1,networkWake(){},networkClose(){}};
test('iOS native network uses the existing HTTPS/WSS mailbox and remains separately admitted from text editing',async()=>{
  let wakes=0;
  const {scene,host,network}=await fixture({...actual,networkWake(){wakes++;}});
  assert.ok(host.sharedGameCapabilities.includes('network'));
  assert.ok(!host.sharedGameCapabilities.includes('host.textEditor'));
  const request=network.request('https://unit.example/data',{method:'POST',contentType:'application/octet-stream',
    bytes:new Uint8Array([1,2,3]),headers:{'x-request-id':'fixture'}});
  const [job]=scene.networkRequests();
  assert.equal(JSON.parse(job.json).body,'AQID');
  scene.networkResult(job.id,true,'{"status":200,"body":"AQID","headers":{"etag":"test"}}');
  assert.deepEqual(await request,{status:200,bytes:new Uint8Array([1,2,3]),headers:{etag:'test'}});
  const open=network.connect('wss://unit.example');
  const [job2]=scene.networkRequests();
  assert.equal(JSON.parse(job2.json).op,'open');
  scene.networkResult(job2.id,true,'null');
  const socket=await open;
  const read=socket.receive();
  const [job3]=scene.networkRequests();
  scene.networkResult(job3.id,true,'{"done":false,"body":"AAE=","sequence":1}');
  await Promise.resolve();await Promise.resolve();await Promise.resolve();
  const [ack]=scene.networkRequests();assert.equal(JSON.parse(ack.json).sequence,1);
  scene.networkResult(ack.id,true,'null');
  assert.deepEqual(await read,{done:false,bytes:new Uint8Array([0,1])});
  const close=socket.close();
  const [job4]=scene.networkRequests();
  scene.networkResult(job4.id,true,'null');await close;
  assert.ok(wakes>=5);
  await scene.close();
});

test('iOS simultaneous editor/network retire independently and close rejects pending host calls',async()=>{
  let nativeCloses=0;
  const {scene,host,network}=await fixture({...actual,networkClose(){nativeCloses++;},textEditorVersion:()=>1,editorWake(){}});
  assert.ok(host.sharedGameCapabilities.includes('network'));
  assert.ok(host.sharedGameCapabilities.includes('host.textEditor'));
  const abort=new AbortController();
  const http=network.request('https://unit.example',{signal:abort.signal});
  const [job]=scene.networkRequests();
  const edit=host.host.call('egret.editText',{text:'旧'});
  const [editor]=scene.editorRequests();
  abort.abort();await assert.rejects(http,{name:'AbortError'});
  assert.deepEqual(scene.networkRequests(),[{id:job.id,cancel:true}]);
  scene.networkResult(job.id,true,'{"status":200,"body":""}');
  scene.pause();assert.deepEqual(await edit,{status:'canceled'});
  assert.equal(scene.editorResult(editor.id,true,'late'),false);
  // Network requests are independently owned and are not editor foreground UI.
  const alive=network.request('https://unit.example');
  const [job2]=scene.networkRequests();
  scene.resume();
  scene.networkResult(job2.id,false,'NETWORK_INVALID_REQUEST');
  await assert.rejects(alive,/NETWORK_INVALID_REQUEST/);
  const pending=network.request('https://unit.example');
  const [job3]=scene.networkRequests();
  const closing=scene.close();
  await assert.rejects(pending,{name:'AbortError'});await closing;
  scene.networkResult(job3.id,true,'{"status":200,"body":""}');
  assert.deepEqual(scene.networkRequests(),[]);
  assert.equal(nativeCloses,1);
  await scene.close();assert.equal(nativeCloses,1);
});

test('older/malformed iOS providers never advertise networking; editor-only hosts remain offline',async()=>{
  for(const bridge of [{},{networkVersion:()=>1},{networkVersion:()=>1,networkWake(){}},{...actual,networkVersion:()=>0},{...actual,networkVersion:()=>1.5},
    {...actual,networkVersion:()=> '1',textEditorVersion:()=>1,editorWake(){}}]){
    const {scene,host,network}=await fixture(bridge);
    assert.ok(!host.sharedGameCapabilities.includes('network'));
    await assert.rejects(network.capabilities(),/no channel service|unavailable/);
    await scene.close();
  }
});

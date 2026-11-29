// SPDX-License-Identifier: Apache-2.0
// Execute the prepared game bridge in an isolated JS context. ArkUI touch and
// system keyboards require physical-device validation and are not simulated here.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import vm from 'node:vm';

if(process.argv.length!==3)throw Error('Usage: check-editor-panel.mjs <prepared-project>');
const context=vm.createContext({});
vm.runInContext(await readFile(resolve(process.argv[2],'entry/src/main/resources/rawfile/scene.js'),'utf8'),context);
const poll=()=>new Promise(resolve=>setImmediate(resolve));
for(let tick=0;tick<30&&context.EgretHarmonyStatus.state==='opening';tick++){
  context.EgretHarmonyTick(16*tick);
  await poll();
}
assert.equal(context.EgretHarmonyStatus.state,'ready',context.EgretHarmonyStatus.message);
function tap(x,y){
  assert.equal(context.EgretHarmonyPointer('down',1,x,y),true);
  assert.equal(context.EgretHarmonyPointer('up',1,x,y),true);
}
function job(){
  const jobs=JSON.parse(context.EgretHarmonyEditorRequests());
  assert.equal(jobs.length,1);
  return jobs[0];
}
const capture=tick=>Buffer.from(context.EgretHarmonyFrame(tick));
context.EgretHarmonyPages();
const initial=capture(0);
tap(48,48);
const single=job();
assert.equal(single.options.text,'Egret7');
assert.equal(single.options.multiline,false);
context.EgretHarmonyEditorEvent(single.id,'focus','');
context.EgretHarmonyEditorEvent(single.id,'change','Egret7X');
context.EgretHarmonyEditorResult(single.id,true,'Egret7X');
await poll();
const confirmed=capture(1);
assert.notDeepEqual(initial,confirmed);
tap(136,48);
const multi=job();
assert.equal(multi.options.text,'First\n第二行');
assert.equal(multi.options.multiline,true);
context.EgretHarmonyEditorResult(multi.id,true,'First\n第二行X');
await poll();
const multiline=capture(2);
assert.notDeepEqual(initial,multiline);
tap(48,48);
const background=job();
context.EgretHarmonyPause();
await poll();
context.EgretHarmonyResume();
assert.equal(context.EgretHarmonyEditorResult(background.id,true,'late'),false);
assert.deepEqual(JSON.parse(context.EgretHarmonyEditorRequests()),[{id:background.id,cancel:true}]);
const canceled=capture(3);
assert.notDeepEqual(confirmed,canceled);
tap(48,48);
const retry=job();
assert.notEqual(retry.id,background.id);
await context.EgretHarmonyClose();
assert.equal(context.EgretHarmonyStatus.state,'closed');
assert.equal(context.EgretHarmonyEditorResult(retry.id,true,'late'),false);
assert.deepEqual(JSON.parse(context.EgretHarmonyEditorRequests()),[]);
console.log('Prepared editor panel: single, multiline, cancellation, reopen and late result checks passed (bare JS context).');

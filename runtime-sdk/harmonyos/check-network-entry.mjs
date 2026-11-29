// SPDX-License-Identifier: Apache-2.0
// Verify the prepared bundle and opt-in project contract with a mailbox double.
// The physical network and TLS are exercised separately on a signed HAP.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import vm from 'node:vm';

const [project] = process.argv.slice(2);
if (!project) throw new Error('Supply a prepared network-probe project');
const at = file => path.join(project,file);
const profile = JSON.parse(await readFile(at('build-profile.json5'),'utf8'));
assert.equal(profile.app.products[0].compatibleSdkVersion,'6.1.0(23)');
const module = JSON.parse(await readFile(at('entry/src/main/module.json5'),'utf8'));
assert.ok(module.module.requestPermissions.some(permission => permission.name === 'ohos.permission.INTERNET'));
const source = await readFile(at('entry/src/main/resources/rawfile/scene.js'),'utf8');
const context = vm.createContext({});
vm.runInContext(source,context,{timeout:10000});
for(let tick=0;tick<24 && context.EgretHarmonyStatus.state==='opening';tick++) {
  context.EgretHarmonyTick(tick*16);
  await new Promise(resolve=>setImmediate(resolve));
}
assert.equal(context.EgretHarmonyStatus.state,'ready',context.EgretHarmonyStatus.message);
assert.equal(context.EgretHarmonyHasNetwork,true);
const jobs = JSON.parse(context.EgretHarmonyNetworkRequests());
assert.equal(jobs.length,1);
assert.deepEqual(JSON.parse(jobs[0].json),{op:'http',url:'https://denied.invalid',method:'GET'});
const before = Buffer.from(context.EgretHarmonyFrame(0,1,-1));
context.EgretHarmonyNetworkResult(jobs[0].id,false,'NETWORK_INVALID_REQUEST');
await new Promise(resolve=>setImmediate(resolve));
// The probe now paints its third marker green. Use the same frame tick to
// exclude numeric tick fields from this comparison.
const after = Buffer.from(context.EgretHarmonyFrame(0,1,-1));
assert.notDeepEqual(after,before);
assert.deepEqual(JSON.parse(context.EgretHarmonyNetworkRequests()),[]);
await context.EgretHarmonyClose();
assert.equal(context.EgretHarmonyStatus.state,'closed');
console.log('Prepared network game: permission, API floor, mailbox reply, cancellation and closure pass.');

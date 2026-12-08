// SPDX-License-Identifier: Apache-2.0
// Fixed opt-in M1.5 C collector. Source review and exact policy precede launch.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';
import { collectRecoveryNativeInputs } from './resource-recovery-source.mjs';
import { compareRecoveryPixels, screenshotRGBA } from './resource-recovery-oracle.mjs';
import { samePhysicalPath, ownerRelativePath, fingerprintFile, canonicalTextBytes, physicalPathKey } from '../lib/file-identity.mjs';
import { checkNodeVersion, checkPlaywrightPackages } from '../lib/tool-versions.mjs';
const root=fs.realpathSync(fileURLToPath(new URL('../../',import.meta.url)));
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const errorRecord=error=>({name:error?.name??'Error',message:String(error?.message??error).slice(0,16000)});
const namePattern=/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
// Fixed artifact encoding only: preserve the complete JSON value and original raw bytes.
export function encodeRecoveryArtifact(value,retainedBytes=0){
  assert.ok(Number.isSafeInteger(retainedBytes)&&retainedBytes>=0&&retainedBytes<=512*1024*1024,'C artifact quota');
  const bytes=Buffer.isBuffer(value)?value:canonicalTextBytes(JSON.stringify(value));
  assert.ok(bytes.length<=16*1024*1024&&bytes.length<=512*1024*1024-retainedBytes,'C artifact quota');
  return bytes;
}
const cases=Object.freeze([{id:'C01-gl-primary',backend:'gl',mode:'sustained'},{id:'C02-gpu-primary',backend:'gpu',mode:'sustained'},
  {id:'C03-gpu-borrowed',backend:'gpu',mode:'borrowed-retained'},{id:'C04-gl-loss-close',backend:'gl',mode:'loss-close'},
  {id:'C05-gl-restore-close',backend:'gl',mode:'restore-close'},{id:'C06-gpu-loss-close',backend:'gpu',mode:'loss-close'},
  {id:'C07-gpu-acquire-close',backend:'gpu',mode:'restore-close'}]);
// The browser runs headed by default. EGRET_GATE_HEADLESS=1 asks for headless, so that
// no window takes the screen; the wrapper reads the same variable, and the collector
// it spawns inherits it. Any other value is refused rather than read as headed.
export function recoveryHeadless(env){
  const values=Object.keys(env).filter(key=>key.toUpperCase()==='EGRET_GATE_HEADLESS').map(key=>env[key]).filter(value=>value!==undefined&&value!=='');
  if(values.length===0)return false;
  if(values.length===1&&values[0]==='1')return true;
  throw Error('EGRET_GATE_HEADLESS accepts only 1 (headless); leave it unset for the headed default');
}
// Headless Chromium has fallen back to software rendering before; a headless run
// measures only the hardware GPU process, as the browser itself reports it.
const softwareRenderer=/swiftshader|basic render|warp|llvmpipe|software/i;
export function recoveryGpuAcceleration(info){
  const gpu=info?.gpu,aux=gpu?.auxAttributes??{},status=gpu?.featureStatus??{},text=value=>typeof value==='string'?value:null;
  const row={glRenderer:text(aux.glRenderer),glImplementationParts:text(aux.glImplementationParts),webgl:text(status.webgl),webgpu:text(status.webgpu),gpuCompositing:text(status.gpu_compositing)};
  const hardware=Boolean(row.glRenderer?.trim())&&Boolean(row.glImplementationParts?.trim())&&!softwareRenderer.test(row.glRenderer)&&!softwareRenderer.test(row.glImplementationParts)&&row.webgl==='enabled'&&row.webgpu==='enabled'&&row.gpuCompositing==='enabled';
  return {status:hardware?'HARDWARE':'NOT-HARDWARE',...row};
}
async function bounded(label,operation,deadline){const remaining=deadline-performance.now();assert.ok(remaining>0,'C collector deadline: '+label);let timer;const work=Promise.resolve().then(operation);try{return await Promise.race([work,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('C collector deadline: '+label)),remaining);})]);}finally{clearTimeout(timer);}}
function options(args){
  assert.equal(args.length,6);const out={};
  for(let index=0;index<args.length;index+=2){
    assert.ok(['--playwright','--channel','--executable','--output'].includes(args[index]));
    assert.ok(!Object.hasOwn(out,args[index]));assert.equal(typeof args[index+1],'string');out[args[index]]=args[index+1];
  }
  assert.ok(Object.hasOwn(out,'--playwright')&&Object.hasOwn(out,'--output'));
  assert.ok(Object.hasOwn(out,'--channel')!==Object.hasOwn(out,'--executable'),'Select exactly one browser');
  if(Object.hasOwn(out,'--channel'))assert.equal(out['--channel'],'msedge');
  else physicalPathKey(out['--executable']);
  assert.ok(path.isAbsolute(out['--playwright'])&&path.isAbsolute(out['--output']));return out;
}
function selectBrowser(opt){
  if(!Object.hasOwn(opt,'--executable'))return {launch:{channel:'msedge'},record:{channel:'msedge'},verifyStable(){}};
  // Capture raw executable identity; never normalize binary bytes or infer the launched version.
  const identity=()=>{const absolute=fs.realpathSync(opt['--executable']),pin=fingerprintFile(path.dirname(absolute),path.basename(absolute));return {path:absolute,bytes:pin.bytes,sha256:pin.sha256};};
  const executable=identity();
  return {launch:{executablePath:executable.path},record:{executable},verifyStable(){assert.deepEqual(identity(),executable,'C browser executable changed');}};
}
function validateCatalog(c){assert.equal(c.schemaVersion,1);assert.deepEqual([c.width,c.height],[256,256]);assert.equal(c.profile,'egret.shared-frame2d/1');assert.deepEqual(c.cycleOrder,['replace','cancel-before-fetch','cancel-native-decode','cancel-native-upload','binding-conflict']);
  assert.deepEqual(c.policy,{cycles:100,losses:10,foregroundMs:1800000,slotMs:15000,slots:120,networkMbps:10,latencyMs:80,coldTargetMs:5000,retainedTargetMs:2000,reloadTargetMs:5000,maxJsGzipBytes:1048576,maxInitialAssetBytes:4194304,maxDecodedCpuBytes:134217728,maxReadyBytes:33554432,maxReadyEntries:256,maxReusableBytes:33554432,maxInFlightUploadBytes:67108864,maxTemporaryBytes:33554432});
  assert.equal(c.slots.length,120);assert.equal(c.slots.filter(s=>s.kind==='cycle').length,100);assert.equal(c.slots.filter(s=>s.kind==='loss').length,10);assert.equal(c.pressure.length,40);
  for(let index=0;index<120;index++){const slot=c.slots[index];assert.equal(slot.index,index);assert.equal(slot.atMs,index*15000);if(index<110){const within=index%11,round=Math.floor(index/11);assert.equal(slot.kind,within===10?'loss':'cycle');if(within===10){assert.equal(slot.lossIndex,round);assert.equal(slot.reload,round%2===1);}else{assert.equal(slot.cycleIndex,round*10+within);assert.equal(slot.mode,c.cycleOrder[slot.cycleIndex%5]);}}else assert.equal(slot.kind,'interaction');}}
// Independent fixed observation order. The browser may not select its own
// expected colors, omit pressure pages, or relabel a replay as presentation.
function expectedObservations(def,catalog){
  const rows=[];let variant='a',atlas=0,interaction=false,input=0;
  const add=(channel,label,kind='scene',pageIds=[])=>rows.push({channel,label,kind,state:{variant,atlas,interaction},pageIds});
  const click=()=>{atlas=1-atlas;interaction=!interaction;add('readback','input-'+input++);};
  add('readback','startup-first');click();
  if(def.mode==='sustained'){
    for(const [pass,start,count]of[['first',0,16],['second',16,16],['third',32,8]])add('readback','pressure-'+pass,'pressure',catalog.pressure.slice(start,start+count).map(row=>row.id));
    add('presentation','pressure-cancel-preserves-third','pressure',catalog.pressure.slice(32,40).map(row=>row.id));
    add('readback','pressure-revisit','pressure',catalog.pressure.slice(0,16).map(row=>row.id));add('readback','pressure-return-to-scene');
    for(const slot of catalog.slots){if(slot.kind==='cycle'){add('readback','cycle-'+slot.cycleIndex+'-old');if(slot.mode==='replace'){add('presentation','cycle-'+slot.cycleIndex+'-new-before-commit');variant=variant==='a'?'b':'a';add('readback','cycle-'+slot.cycleIndex+'-new');}
        else{add('presentation','cycle-'+slot.cycleIndex+'-refused-presentation');add('readback','cycle-'+slot.cycleIndex+'-old-preserved');}}
      else if(slot.kind==='loss')add('readback','loss-'+slot.lossIndex+(slot.reload?'-reload':'-retained'));click();}
  }else if(def.mode==='borrowed-retained')add('readback','loss-0-retained');
  return rows;
}
function networkCheckpoint(input,run,checkpoint){
  const {kind,row,timeOrigin}=checkpoint;assert.ok(Number.isFinite(timeOrigin));
  const requested=run.network.filter(value=>value.phase==='request');
  const complete=request=>{const events=run.network.filter(value=>value.id===request.id),response=events.find(value=>value.phase==='response'),finished=events.find(value=>value.phase==='finished');assert.ok(response&&response.status===200&&!response.fromDiskCache&&!response.fromServiceWorker);assert.ok(finished&&finished.encodedDataLength>0&&!events.some(value=>value.phase==='failed'));return {id:request.id,url:request.url,requestedAt:request.wallTime*1000-timeOrigin,encodedDataLength:finished.encodedDataLength,responseAt:response.timestamp,finishedAt:finished.timestamp};};
  if(kind==='startup'){
    const initial=requested.filter(value=>value.wallTime*1000-timeOrigin<=row.interactionMatchedAt);assert.ok(initial.length>0);const resources=initial.filter(value=>!new URL(value.url).pathname.endsWith('.html'));const receipts=resources.map(complete);assert.ok(!initial.some(value=>/\/p[0-3][0-9]\.png$/.test(new URL(value.url).pathname)),'pressure may not precede cold startup');
    const initialAssetBytes=resources.filter(value=>!/\.m?js$/.test(new URL(value.url).pathname)).reduce((sum,value)=>sum+complete(value).encodedDataLength,0);assert.ok(initialAssetBytes<=4194304);assert.ok(row.interactionMatchedAt<=5000);return {status:'COMPLETE',initialAssetBytes,requests:receipts};
  }
  const started=kind==='cycle'?row.invalidatedAt:row.requestedAt,selected=requested.filter(value=>value.wallTime*1000-timeOrigin>=started&&new URL(value.url).pathname.includes('/resource-recovery-assets/assets/'));
  const targetPaths=(row.targetIds??[]).map(id=>{const entry=input.manifest.entries.find(value=>value.id===id);assert.ok(entry);return '/tools/shared-rendering/resource-recovery-assets/'+entry.artifact.path;});
  if((kind==='cycle'&&row.mode==='cancel-before-fetch')||(kind==='loss'&&!row.reload)){assert.equal(selected.length,0);assert.equal(row.pngAfter,row.pngBefore);return {status:'COMPLETE',requests:[],actualDecodeCalls:0};}
  assert.ok(selected.length>=1&&selected.length<=2);assert.ok(selected.every(value=>targetPaths.includes(new URL(value.url).pathname)&&value.method==='GET'));assert.equal(new Set(selected.map(value=>value.url)).size,selected.length);
  if(kind==='cycle'&&row.mode==='cancel-native-decode'){assert.ok(row.pngAfter-row.pngBefore>=1&&row.pngAfter-row.pngBefore<=2);assert.ok(selected.some(value=>run.network.some(event=>event.id===value.id&&event.phase==='finished')));return {status:'COMPLETE',requests:selected.map(value=>({id:value.id,url:value.url,events:run.network.filter(event=>event.id===value.id)})),actualDecodeCalls:row.pngAfter-row.pngBefore};}
  assert.equal(selected.length,2);assert.deepEqual(selected.map(value=>new URL(value.url).pathname).sort(),targetPaths.slice().sort());assert.equal(row.pngAfter-row.pngBefore,2);
  if(kind==='loss'){assert.equal(row.newLoads.length,2);for(const value of row.newLoads){const previous=row.oldResources.find(old=>old.ref===value.ref);assert.ok(previous&&value.resourceGeneration>previous.resourceGeneration&&value.imageId!==previous.imageId);}}
  return {status:'COMPLETE',requests:selected.map(complete),actualDecodeCalls:row.pngAfter-row.pngBefore};
}
// Fixed public diagnostic schema, not a generic observer or SDK private import.
const sourceFields=['jobs','queuedNetwork','queuedDecode','retryWaiting','activeNetwork','activeDecode','encodedCreditBytes','ownedEncodedBytes','borrowedChunkBytes','quarantinedJobs'];
const providerFields=['jobs','encodedCreditBytes','ownedEncodedBytes','blobLogicalBytes','activeDecodes','bitmapLogicalBytes','rasterLogicalBytes','readbackCpuBytes','materializedCpuBytes','quarantinedJobs','unknownNativeObjects'];
const hostFields={pending:['frames','uploadCreditBytes','pageCreditBytes','readbackCreditBytes','geometryCreditBytes','colorCreditBytes'],cpu:['canonicalBytes','scratchBytes','temporaryBytes'],images:['readyBytes','readyEntries','pinnedReadyBytes','pinnedReadyEntries','allocatedLogicalBytes','reservedCreditBytes'],reusable:['idleBytes','idleEntries','leasedBytes','leasedEntries','reservedBytes','reservedEntries','detachedBytes','detachedEntries','unknownBytes','unknownEntries'],unknownNative:['knownLogicalBytes','objects']};
const applicationFields=['imageBytes','images','frames','frameReferences','frameCommands','geometryBytes','geometries','readbackBytes','readbackArrays','serializationValues','assetBytes'];
const totalFields=['pageWriteCalls','pageWriteBytes','readyCapacityEvictions'];
function integers(value,fields){assert.ok(value&&typeof value==='object'&&!Array.isArray(value));assert.deepEqual(Object.keys(value).sort(),fields.slice().sort());for(const field of fields)assert.ok(Number.isSafeInteger(value[field])&&value[field]>=0,field);}
function gauges(status,fields,previous){assert.deepEqual(Object.keys(status).sort(),['current','highWater','saturated']);assert.equal(status.saturated,false);integers(status.current,fields);integers(status.highWater,fields);for(const field of fields){assert.ok(status.highWater[field]>=status.current[field]);if(previous)assert.ok(status.highWater[field]>=previous.highWater[field]);}}
function hostGauges(status,previous){assert.deepEqual(Object.keys(status).sort(),['current','highWater','saturated','totals']);assert.equal(status.saturated,false);assert.deepEqual(Object.keys(status.current).sort(),Object.keys(hostFields).sort());assert.deepEqual(Object.keys(status.highWater).sort(),Object.keys(hostFields).sort());for(const [group,fields]of Object.entries(hostFields)){integers(status.current[group],fields);integers(status.highWater[group],fields);for(const field of fields){assert.ok(status.highWater[group][field]>=status.current[group][field]);if(previous)assert.ok(status.highWater[group][field]>=previous.highWater[group][field]);}}integers(status.totals,totalFields);for(const field of totalFields)if(previous)assert.ok(status.totals[field]>=previous.totals[field]);}
export function validateRecoveryAccounting(native,def){
  assert.deepEqual(def,cases.find(value=>value.id===def.id));assert.equal(native.id,def.id);assert.equal(native.backend,def.backend);assert.equal(native.mode,def.mode);assert.equal(native.status,'COMPLETE');assert.equal(native.cleanup.safe,true);
  const accounting=native.accounting;assert.deepEqual(Object.keys(accounting).sort(),['afterRelease','applicationHighWater','beforeRelease','inventory','released','samples','schemaVersion','scope']);assert.equal(accounting.schemaVersion,2);assert.equal(typeof accounting.scope,'string');assert.ok(Array.isArray(accounting.samples)&&accounting.samples.length>0&&accounting.samples.length<=4096);assert.equal(accounting.released,true);
  const sampleFor=row=>{assert.ok(row&&Number.isSafeInteger(row.accountingSample));const sample=accounting.samples[row.accountingSample];assert.ok(sample&&sample.id===row.accountingSample&&sample.label===row.label);return sample;};
  let previous;for(const [index,sample]of accounting.samples.entries()){
    assert.deepEqual(Object.keys(sample).sort(),['application','at','id','label','provider','resources','sameTask','source','textCacheImageBytes']);assert.equal(sample.id,index);assert.ok(typeof sample.label==='string'&&sample.label.length<=160&&Number.isFinite(sample.at));if(previous)assert.ok(sample.at>=previous.at);assert.ok(Number.isSafeInteger(sample.textCacheImageBytes)&&sample.textCacheImageBytes>=0);
    gauges(sample.source,sourceFields,previous?.source);gauges(sample.provider,providerFields,previous?.provider);hostGauges(sample.resources,previous?.resources);
    const s=sample.source.current,p=sample.provider.current,h=sample.resources.current,a=sample.application,t=sample.sameTask;
    const {textImageBytes,selectedFrameId,...application}=a;integers(application,applicationFields);assert.ok(Number.isSafeInteger(textImageBytes)&&textImageBytes>=0&&textImageBytes<=a.imageBytes);assert.ok(selectedFrameId===null||(Number.isSafeInteger(selectedFrameId)&&selectedFrameId>0));
    assert.ok(a.images<=1024&&a.frames<=1024&&a.geometries<=128&&a.readbackArrays<=4);assert.equal(a.frameReferences,a.frames+(selectedFrameId===null?0:1));assert.equal(a.readbackBytes,a.readbackArrays*262144);assert.ok(a.serializationValues<=a.readbackArrays*262144);
    assert.ok(s.jobs<=132&&s.activeNetwork<=4&&s.activeDecode<=2&&s.queuedNetwork+s.queuedDecode+s.retryWaiting<=128&&s.encodedCreditBytes<=33554432&&s.ownedEncodedBytes<=s.encodedCreditBytes);assert.ok(s.quarantinedJobs<=s.jobs);
    assert.ok(p.jobs<=4&&p.activeDecodes<=2&&p.encodedCreditBytes<=33554432&&p.ownedEncodedBytes<=p.encodedCreditBytes&&p.quarantinedJobs<=p.jobs);
    assert.ok(sample.source.highWater.jobs<=132&&sample.source.highWater.activeNetwork<=4&&sample.source.highWater.activeDecode<=2&&sample.source.highWater.encodedCreditBytes<=33554432&&sample.source.highWater.ownedEncodedBytes<=33554432&&sample.provider.highWater.jobs<=4&&sample.provider.highWater.activeDecodes<=2&&sample.provider.highWater.encodedCreditBytes<=33554432&&sample.provider.highWater.ownedEncodedBytes<=33554432);
    assert.equal(h.cpu.temporaryBytes,h.cpu.canonicalBytes+h.cpu.scratchBytes);assert.ok(sample.resources.highWater.cpu.temporaryBytes<=33554432);assert.ok(h.pending.frames<=2&&h.pending.uploadCreditBytes<=67108864&&sample.resources.highWater.pending.frames<=2&&sample.resources.highWater.pending.uploadCreditBytes<=67108864);
    assert.ok(h.images.readyBytes<=33554432&&h.images.readyEntries<=256&&h.images.pinnedReadyBytes<=h.images.readyBytes&&h.images.pinnedReadyEntries<=h.images.readyEntries);assert.ok(sample.resources.highWater.images.readyBytes<=33554432&&sample.resources.highWater.images.readyEntries<=256);
    integers(t,['sourceOwnedEncodedBytes','providerOwnedEncodedBytes','encodedOwnedBytes','decodedCpuBytes','callerReadbackBytes','callerGeometryBytes','callerAssetBytes','providerNativeLogicalBytes','textUnaliasedBytes','reusableAllocatedLogicalBytes','reusableReturnCapacityBytes','reusablePolicyBytes']);
    assert.equal(t.sourceOwnedEncodedBytes,s.ownedEncodedBytes);assert.equal(t.providerOwnedEncodedBytes,p.ownedEncodedBytes);assert.equal(t.encodedOwnedBytes,s.ownedEncodedBytes+p.ownedEncodedBytes);assert.equal(t.textUnaliasedBytes,Math.max(0,sample.textCacheImageBytes-a.textImageBytes));assert.equal(t.decodedCpuBytes,a.imageBytes+p.readbackCpuBytes+p.materializedCpuBytes+t.textUnaliasedBytes);assert.ok(t.decodedCpuBytes<=134217728);assert.equal(t.callerReadbackBytes,a.readbackBytes);assert.equal(t.callerGeometryBytes,a.geometryBytes);assert.equal(t.callerAssetBytes,a.assetBytes);
    assert.equal(t.providerNativeLogicalBytes,p.blobLogicalBytes+p.bitmapLogicalBytes+p.rasterLogicalBytes);assert.equal(t.reusableAllocatedLogicalBytes,h.reusable.idleBytes+h.reusable.leasedBytes+h.reusable.detachedBytes+h.reusable.unknownBytes);assert.equal(t.reusableReturnCapacityBytes,h.reusable.reservedBytes);assert.equal(t.reusablePolicyBytes,h.reusable.idleBytes+h.reusable.reservedBytes);assert.ok(t.reusablePolicyBytes<=33554432);
    previous=sample;
  }
  integers(accounting.applicationHighWater,applicationFields);for(const field of applicationFields)assert.equal(accounting.applicationHighWater[field],Math.max(...accounting.samples.map(row=>row.application[field])));
  const before=sampleFor(accounting.beforeRelease),after=sampleFor(accounting.afterRelease),inventory=accounting.inventory;
  assert.deepEqual(Object.keys(inventory).sort(),['frames','geometries','images']);
  assert.equal(before.label,'application-before-release');assert.equal(after.label,'application-after-release');assert.equal(after.id,accounting.samples.length-1);assert.equal(before.id+1,after.id);
  for(const [name,limit,key]of[['images',1024,'id'],['geometries',128,'id'],['frames',1024,'frameId']]){assert.ok(Array.isArray(inventory[name])&&inventory[name].length<=limit);assert.equal(new Set(inventory[name].map(row=>row[key])).size,inventory[name].length);for(const row of inventory[name])assert.ok(Number.isSafeInteger(row[key])&&row[key]>0);}
  assert.equal(inventory.images.length,before.application.images);assert.equal(inventory.images.reduce((sum,row)=>sum+row.bytes,0),before.application.imageBytes);assert.equal(inventory.images.filter(row=>row.kind==='frame-text').reduce((sum,row)=>sum+row.bytes,0),before.application.textImageBytes);assert.equal(inventory.geometries.length,before.application.geometries);assert.equal(inventory.geometries.reduce((sum,row)=>sum+row.bytes,0),before.application.geometryBytes);assert.equal(inventory.frames.length,before.application.frames);
  const images=new Map(inventory.images.map(row=>[row.id,row])),geometries=new Map(inventory.geometries.map(row=>[row.id,row]));for(const row of inventory.images){assert.deepEqual(Object.keys(row).sort(),['bytes','id','kind']);assert.ok(['manifest','frame-text'].includes(row.kind));assert.ok(Number.isSafeInteger(row.bytes)&&row.bytes>0);}for(const row of inventory.geometries){assert.deepEqual(Object.keys(row).sort(),['bytes','id','kind']);assert.equal(row.kind,'shared2d');assert.ok(Number.isSafeInteger(row.bytes)&&row.bytes>0);}
  const references=(ids,owners)=>{assert.ok(Array.isArray(ids)&&ids.length<=owners.size);assert.equal(new Set(ids).size,ids.length);assert.ok(ids.every(id=>Number.isSafeInteger(id)&&id>0&&owners.has(id)));};
  for(const row of inventory.frames){assert.deepEqual(Object.keys(row).sort(),['archiveReferences','category','commands','frameId','geometryIds','imageIds','selectedReferences']);assert.equal(row.archiveReferences,1);assert.equal(row.selectedReferences,row.frameId===before.application.selectedFrameId?1:0);assert.ok(typeof row.category==='string'&&Number.isSafeInteger(row.commands)&&row.commands>=0);references(row.imageIds,images);references(row.geometryIds,geometries);}
  assert.equal(inventory.frames.reduce((sum,row)=>sum+row.archiveReferences+row.selectedReferences,0),before.application.frameReferences);assert.equal(inventory.frames.reduce((sum,row)=>sum+row.commands,0),before.application.frameCommands);
  for(const field of applicationFields)assert.equal(after.application[field],0);assert.equal(after.application.textImageBytes,0);assert.equal(after.application.selectedFrameId,null);for(const field of sourceFields)assert.equal(after.source.current[field],0);for(const field of providerFields)assert.equal(after.provider.current[field],0);for(const [group,fields]of Object.entries(hostFields))for(const field of fields)assert.equal(after.resources.current[group][field],0);
  assert.ok(after.source.highWater.ownedEncodedBytes>0&&after.source.highWater.activeNetwork>0&&after.source.highWater.activeDecode>0);assert.ok(after.provider.highWater.ownedEncodedBytes>0&&after.provider.highWater.activeDecodes>0&&after.provider.highWater.materializedCpuBytes>0);assert.equal(after.provider.highWater.unknownNativeObjects,0);assert.ok(accounting.applicationHighWater.readbackBytes>=262144&&accounting.applicationHighWater.serializationValues>=262144&&accounting.applicationHighWater.geometryBytes>0&&accounting.applicationHighWater.assetBytes>0);
  if(def.mode==='sustained'){
    assert.ok(accounting.applicationHighWater.imageBytes>=40*1048576);assert.deepEqual(native.pressure.map(row=>row.pass),['first','second','third','cancel-revisit','revisit']);
    const first=sampleFor(native.pressure[0].readyCounters),finish=sampleFor(native.pressureAfter),begin=sampleFor(native.pressureBefore),revisit=native.pressure.at(-1);
    assert.ok(first.resources.highWater.cpu.canonicalBytes>=16*1048576&&first.resources.highWater.cpu.scratchBytes>=1048576&&first.resources.highWater.cpu.temporaryBytes>=17*1048576);assert.ok(first.resources.current.pending.frames===1&&first.resources.current.images.allocatedLogicalBytes>=16*1048576);
    // Cold pages held by a ready upload are not yet READY-cache entries. Warm
    // candidate stages supply the existing-residency pin witness separately.
    assert.ok(accounting.samples.some(row=>row.label.endsWith('-ready')&&row.resources.current.images.pinnedReadyBytes>0&&row.resources.current.images.pinnedReadyEntries>0));
    assert.ok(finish.resources.totals.readyCapacityEvictions>begin.resources.totals.readyCapacityEvictions);assert.ok(sampleFor(revisit.counters).resources.totals.pageWriteCalls>sampleFor(revisit.beforeCounters).resources.totals.pageWriteCalls);
    for(const row of native.cycles){const delta=sampleFor(row.warmAfter).resources.totals.pageWriteCalls-sampleFor(row.before).resources.totals.pageWriteCalls;assert.equal(delta,0);assert.equal(row.warmPageWriteCalls,delta);sampleFor(row.after);}
  }
  return {status:'COMPLETE',samples:accounting.samples.length,sourceHighWater:after.source.highWater,providerHighWater:after.provider.highWater,hostHighWater:after.resources.highWater,hostTotals:after.resources.totals,applicationHighWater:accounting.applicationHighWater,scope:'Exact per-owner lifetime maxima and synchronous current projections at retained checkpoints. Maxima from unrelated instants are not added. Caller readback/geometry/asset bytes and overlapping reusable return-capacity credit remain separate; no native physical-memory claim.'};
}
export async function main(args){
  const opt=options(args),headless=recoveryHeadless(process.env);checkNodeVersion();assert.equal(process.platform,'win32');assert.equal(process.arch,'x64');assert.equal(process.execArgv.length,0);for(const key of Object.keys(process.env))if(['NODE_OPTIONS','NODE_PATH'].includes(key.toUpperCase()))assert.ok(!process.env[key]);
  const selection=selectBrowser(opt);
  const installed=fs.realpathSync(opt['--playwright']),output=path.resolve(opt['--output']);assert.ok(!fs.existsSync(output));assert.ok(samePhysicalPath(path.dirname(output),fs.realpathSync(path.dirname(output))));
  const require=createRequire(path.join(installed,'package.json')),core=fs.realpathSync(path.dirname(require.resolve('playwright-core/package.json'))),dependencyPins=[];
  for(const owner of [installed,core])dependencyPins.push({owner,...fingerprintFile(owner,'package.json')});
  // The matrix names the oldest Playwright admitted; the report records the version that ran.
  const playwrightVersion=checkPlaywrightPackages(...[installed,core].map(owner=>JSON.parse(fs.readFileSync(path.join(owner,'package.json')))));
  const input=collectRecoveryNativeInputs(root);validateCatalog(input.catalog);for(const owner of [root,installed,core,...Object.values(input.owners)]){assert.ok(!samePhysicalPath(owner,output));let contained=false;try{ownerRelativePath(owner,output);contained=true;}catch{}assert.equal(contained,false);}
  fs.mkdirSync(output);const artifacts=[];let artifactBytes=0,sealed=false;
  function save(name,value){assert.ok(!sealed&&namePattern.test(name));const bytes=encodeRecoveryArtifact(value,artifactBytes);fs.writeFileSync(path.join(output,name),bytes,{flag:'wx'});artifactBytes+=bytes.length;const row={name,bytes:bytes.length,sha256:hash(bytes)};artifacts.push(row);return row;}
  const report={schemaVersion:2,status:'INCOMPLETE',started:new Date().toISOString(),node:process.version,playwright:playwrightVersion,launch:{...selection.record,headless,additionalFlags:[],viewport:{width:256,height:256},deviceScaleFactor:1},
    scope:'Fixed combined genuine scene; native resource/staging cycles, loss/reload, pressure and foreground duration. No physical memory/GC or M1.2 FPS claim.',
    inputs:save('input-closure.json',input.record),catalog:save('fixed-catalog.json',input.catalog),cases,dependencies:dependencyPins,runs:[],errors:[],cleanupFailures:[],requests:[],coverageGaps:[
      {id:'C-SOURCE-RETAINED-PEAK',status:'OPEN',reason:'Requires successful validation of actual source/provider owner snapshots and bounded application retention in every native case.'},
      {id:'C-PRIVATE-RESIDENCY-PEAK',status:'OPEN',reason:'Requires actual Host snapshots, same-instant temporary peak, READY/return-capacity bounds and pressure eviction/reupload witnesses.'}],acceptanceStatus:'OPEN'};
  const deadline=performance.now()+4800000;let browser,server,origin,ending=false;const lateClosures=[];
  const hardStop=setTimeout(()=>{ending=true;report.cleanupFailures.push({name:'HardDeadline',message:'C 4,860,000 ms lifetime exceeded; pending native cleanup unknown'});report.finished=new Date().toISOString();try{save('hard-stop.json',report);}finally{sealed=true;process.exit(3);}},4860000);
  const served=new Map();for(const [route,body]of input.routes){const type=route.endsWith('.js')||route.endsWith('.mjs')?'text/javascript; charset=utf-8':route.endsWith('.json')?'application/json':route.endsWith('.ttf')?'font/ttf':'image/png';const compress=type.startsWith('text/javascript')||type==='application/json';served.set(route,{raw:body,body:compress?gzipSync(body,{level:9}):body,type,gzip:compress});}
  let allJsGzipBytes=0;for(const [route,row]of served)if(route.endsWith('.js')||route.endsWith('.mjs'))allJsGzipBytes+=row.body.length;
  for(const def of cases){const bootstrap='import {runRecoveryCase} from "/tools/shared-rendering/resource-recovery-window.mjs";const catalog=await (await fetch("/tools/shared-rendering/resource-recovery-assets/catalog.json")).json();globalThis.__recoveryRun=runRecoveryCase('+JSON.stringify(def)+',catalog);';
    const html=Buffer.from('<!doctype html><html><head><meta charset="utf-8"><link rel="icon" href="data:,"><style>html,body{margin:0;background:#000;width:256px;height:256px;overflow:hidden}canvas{display:block;width:256px;height:256px}</style><script type="importmap">'+JSON.stringify(input.importMap)+'</script></head><body><canvas id="shared" width="256" height="256"></canvas><script type="module">'+bootstrap+'</script></body></html>');
    served.set('/'+def.id+'.html',{raw:html,body:gzipSync(html,{level:9}),gzip:true,type:'text/html; charset=utf-8'});save(def.id+'-bootstrap.json',{htmlBytes:html.length,htmlSha256:hash(html),inlineJsGzipBytes:gzipSync(Buffer.from(bootstrap),{level:9}).length,allJsGzipBytes});assert.ok(allJsGzipBytes+gzipSync(Buffer.from(bootstrap),{level:9}).length<=1048576,'C combined app JS gzip cap');}
  report.allJsGzipBytes=allJsGzipBytes;
  try{
    server=createServer((request,response)=>{if(report.requests.length===65536){report.eventOverflow=true;response.writeHead(429);response.end();return;}const url=new URL(request.url,'http://127.0.0.1');const item=request.method==='GET'&&!url.search&&!url.pathname.includes('%')?served.get(url.pathname):undefined;
      report.requests.push({path:request.url,at:Date.now(),status:item?200:404,bodyBytes:item?.body.length??0,rawBytes:item?.raw.length??0});response.writeHead(item?200:404,{'content-type':item?.type??'text/plain','cache-control':'no-store','content-length':item?.body.length??9,...(item?.gzip?{'content-encoding':'gzip'}:{})});response.end(item?.body??'not found');});
    await bounded('server',()=>new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);}),deadline);origin='http://127.0.0.1:'+server.address().port;
    const {chromium}=await import(pathToFileURL(path.join(installed,'index.mjs')).href);input.verifyStable();selection.verifyStable();browser=await bounded('browser',()=>chromium.launch({...selection.launch,headless,timeout:20000}).then(value=>{if(ending){const p=value.close();p.catch(()=>undefined);lateClosures.push(p);}return value;}),deadline);report.browser=browser.version();
    const browserSession=await browser.newBrowserCDPSession();try{report.nativeSystemInfo=await browserSession.send('SystemInfo.getInfo');report.browserVersion=await browserSession.send('Browser.getVersion');}catch(cause){report.nativeSystemInfoUnavailable=errorRecord(cause);}finally{await browserSession.detach();}
    if(headless){report.gpuAcceleration=recoveryGpuAcceleration(report.nativeSystemInfo);assert.equal(report.gpuAcceleration.status,'HARDWARE','C headless requires the browser to report its hardware GPU process');}
    for(const def of cases){input.verifyStable();const run={id:def.id,status:'INCOMPLETE',observations:[],presentations:[],checkpoints:[],network:[],console:[],pageErrors:[],samples:[],cleanup:[]};report.runs.push(run);let context,page,cdp,processSession,native,sampleTimer,sampleWork,runEnding=false,requestSerial=0,observationIndex=0,inputIndex=0;const requestIds=new Map(),until=Math.min(deadline,performance.now()+(def.mode==='sustained'?2020000:140000)),pendingBindings=new Set(),expected=expectedObservations(def,input.catalog);
      const step=(label,operation)=>bounded(def.id+':'+label,operation,until);
      const emit=(list,value,limit)=>{if(list.length<limit)list.push(value);else run.overflow=true;};
      const binding=(work)=>{const p=Promise.resolve().then(work);pendingBindings.add(p);p.finally(()=>pendingBindings.delete(p)).catch(()=>undefined);return p;};
      const verifyObservation=(channel,row)=>{assert.deepEqual({channel,label:row.label,kind:row.kind,state:row.state,pageIds:row.pageIds},expected[observationIndex]);observationIndex++;};
      try{
        context=await step('context',()=>browser.newContext({viewport:{width:256,height:256},deviceScaleFactor:1,serviceWorkers:'block'}).then(value=>{context=value;if(runEnding||ending){const close=value.close();close.catch(()=>undefined);lateClosures.push(close);}return value;}));
        await step('exact-origin-route',()=>context.route('**/*',async route=>{const request=route.request(),url=new URL(request.url());if(url.origin!==origin||request.method()!=='GET'||url.search||!served.has(url.pathname)){emit(run.pageErrors,{name:'UnexpectedRequest',message:request.url()},128);await route.abort();}else await route.continue();}));
        page=await step('page',()=>context.newPage());page.setDefaultTimeout(20000);page.on('pageerror',cause=>emit(run.pageErrors,errorRecord(cause),128));page.on('console',message=>emit(run.console,{type:message.type(),text:message.text().slice(0,8000)},256));await page.bringToFront();
        cdp=await context.newCDPSession(page);await cdp.send('Network.enable');await cdp.send('Network.clearBrowserCache');await cdp.send('Network.setCacheDisabled',{cacheDisabled:true});await cdp.send('Network.setBypassServiceWorker',{bypass:true});await cdp.send('Network.emulateNetworkConditions',{offline:false,latency:80,downloadThroughput:1250000,uploadThroughput:1250000,connectionType:'other'});run.networkConditions={method:'Network.emulateNetworkConditions',latency:80,downloadBytesPerSecond:1250000,uploadBytesPerSecond:1250000,cacheDisabled:true,clearBrowserCache:true,serviceWorkers:'block',bypassServiceWorker:true};
        cdp.on('Network.requestWillBeSent',event=>{const id=++requestSerial;if(requestIds.size<512)requestIds.set(event.requestId,id);else run.overflow=true;emit(run.network,{phase:'request',id,url:event.request.url,method:event.request.method,timestamp:event.timestamp,wallTime:event.wallTime,initiatorType:event.initiator.type},8192);if(new URL(event.request.url).origin!==origin)emit(run.pageErrors,{name:'ExternalRequest',message:event.request.url},128);});
        cdp.on('Network.responseReceived',event=>emit(run.network,{phase:'response',id:requestIds.get(event.requestId),status:event.response.status,fromDiskCache:event.response.fromDiskCache,fromServiceWorker:event.response.fromServiceWorker,protocol:event.response.protocol,encodedDataLength:event.response.encodedDataLength,timestamp:event.timestamp},8192));
        cdp.on('Network.loadingFinished',event=>{emit(run.network,{phase:'finished',id:requestIds.get(event.requestId),encodedDataLength:event.encodedDataLength,timestamp:event.timestamp},8192);requestIds.delete(event.requestId);});
        cdp.on('Network.loadingFailed',event=>{emit(run.network,{phase:'failed',id:requestIds.get(event.requestId),errorText:event.errorText,canceled:event.canceled,timestamp:event.timestamp},8192);requestIds.delete(event.requestId);});
        await page.exposeBinding('__dispatchRecoveryInput',(_source,row)=>binding(async()=>{assert.ok(!runEnding);assert.equal(row.caseId,def.id);assert.equal(row.label,inputIndex===0?'startup':'slot-'+(inputIndex-1));assert.ok(inputIndex<(def.mode==='sustained'?121:1));inputIndex++;assert.equal(row.x,208);assert.equal(row.y,216);await page.mouse.click(208,216);return true;}));
        await page.exposeBinding('__retainRecoveryObservation',(_source,row)=>binding(async()=>{assert.ok(!runEnding);assert.equal(row.caseId,def.id);assert.ok(namePattern.test(row.label));verifyObservation('readback',row);assert.ok(run.observations.length<512);const rb=row.readback;assert.deepEqual([rb.width,rb.height,rb.format,rb.colorSpace,rb.alphaMode],[256,256,'rgba8unorm','srgb','opaque']);assert.ok(['rgba8unorm','bgra8unorm'].includes(rb.sourceFormat));for(const field of ['frameId','serial','generation'])assert.ok(Number.isSafeInteger(rb[field])&&rb[field]>0);assert.ok(Array.isArray(rb.bytes)&&rb.bytes.length===262144&&rb.bytes.every(value=>Number.isInteger(value)&&value>=0&&value<=255));const bytes=Buffer.from(rb.bytes),comparison=compareRecoveryPixels(input.catalog,row,bytes),raw=save(def.id+'-'+row.label+'.rgba',bytes),{bytes:discard,...metadata}=rb;const observed={label:row.label,kind:row.kind,state:row.state,pageIds:row.pageIds,metadata,raw,...comparison};run.observations.push(observed);return {pass:comparison.pass,raw};}));
        await page.exposeBinding('__captureRecoveryPresentation',(_source,row)=>binding(async()=>{assert.ok(!runEnding);assert.equal(row.caseId,def.id);assert.ok(namePattern.test(row.label));verifyObservation('presentation',row);assert.ok(run.presentations.length<128);const png=await page.screenshot({type:'png',clip:{x:0,y:0,width:256,height:256}}),bytes=screenshotRGBA(png),comparison=compareRecoveryPixels(input.catalog,row,bytes),raw=save(def.id+'-'+row.label+'.png',png);run.presentations.push({label:row.label,kind:row.kind,state:row.state,pageIds:row.pageIds,raw,...comparison});return {pass:comparison.pass,raw};}));
        await page.exposeBinding('__retainRecoveryCheckpoint',(_source,row)=>binding(async()=>{assert.ok(!runEnding);assert.equal(row.caseId,def.id);assert.ok(['startup','cycle','loss'].includes(row.kind));const settleBy=Math.min(until,performance.now()+2000);while(requestIds.size&&performance.now()<settleBy)await new Promise(resolve=>setTimeout(resolve,10));assert.equal(requestIds.size,0,'actual CDP requests must settle at the fixed checkpoint');const checkpoint={...row,networkIndex:run.network.length};run.checkpoints.push(checkpoint);checkpoint.network=networkCheckpoint(input,run,row);return true;}));
        // These are actual browser/process observations, not GPU memory estimates.
        // Unsupported sampling remains explicit and does not borrow logical peaks.
        try{await cdp.send('Performance.enable');processSession=await browser.newBrowserCDPSession();}catch(cause){run.sampleUnavailable=errorRecord(cause);}
        const sample=()=>{if(sampleWork||runEnding)return;sampleWork=(async()=>{const row={at:Date.now(),kind:'browser-metrics-and-process-cpu'};try{row.page=await cdp.send('Performance.getMetrics');if(processSession)row.process=await processSession.send('SystemInfo.getProcessInfo');}catch(cause){row.unavailable=errorRecord(cause);}emit(run.samples,row,256);})().finally(()=>{sampleWork=undefined;});sampleWork.catch(()=>undefined);};
        sample();sampleTimer=setInterval(sample,15000);
        await step('navigate',()=>page.goto(origin+'/'+def.id+'.html',{waitUntil:'load'}));await step('window-result',async()=>{native=await page.evaluate(async()=>{while(!globalThis.__recoveryRun)await new Promise(resolve=>setTimeout(resolve,0));return await globalThis.__recoveryRun;});});
        run.native=save(def.id+'-native.json',native);run.nativeStatus=native.status;if(native.status==='UNEXECUTED'){run.status='UNEXECUTED';run.unavailable=native.failure;throw Error('C native route unavailable; retained without acceptance');}assert.equal(native.status,'COMPLETE');assert.equal(observationIndex,expected.length);assert.equal(native.cleanup.safe,true);assert.equal(native.cleanup.pending.length,0);assert.equal(native.cleanup.errors.length,0);assert.equal(native.checks.every(row=>row.pass),true);assert.ok(run.observations.every(row=>row.pass)&&run.presentations.every(row=>row.pass));assert.equal(run.pageErrors.length,0);assert.ok(!run.console.some(row=>row.type==='error'));assert.ok(!run.overflow);
        // HTTP and native receipts remain retained independently. Failed/canceled
        // requests are expected only in the explicitly assigned cancellation rows.
        assert.ok(run.network.filter(row=>row.phase==='response').every(row=>!row.fromDiskCache&&!row.fromServiceWorker));
        if(def.mode==='sustained'){assert.equal(native.cycles.length,100);assert.equal(native.losses.length,10);assert.equal(native.interactions.length,121);assert.ok(native.foreground.finishedAt-native.foreground.startedAt>=1800000);assert.equal(native.losses.filter(row=>row.reload).length,5);assert.ok(native.losses.every(row=>row.elapsedMs<=row.targetMs));}
        run.accounting=validateRecoveryAccounting(native,def);run.status='COMPLETE';
      }catch(cause){run.failure=errorRecord(cause);}
      finally{runEnding=true;if(sampleTimer!==undefined)clearInterval(sampleTimer);try{if(pendingBindings.size||sampleWork)await bounded(def.id+':bindings-and-sample',()=>Promise.allSettled([...pendingBindings,...(sampleWork?[sampleWork]:[])]),Math.min(deadline,performance.now()+20000));}catch(cause){run.cleanup.push(errorRecord(cause));}
        if(cdp)try{await cdp.detach();}catch(cause){run.cleanup.push(errorRecord(cause));}if(processSession)try{await processSession.detach();}catch(cause){run.cleanup.push(errorRecord(cause));}if(context)try{await bounded(def.id+':context.close',()=>context.close(),Math.min(deadline,performance.now()+20000));run.contextClosed=true;}catch(cause){run.cleanup.push(errorRecord(cause));}
        run.pendingNativeRequestsAtRealmDisposal=requestIds.size;if(run.pageErrors.length||run.cleanup.length||pendingBindings.size||requestIds.size)run.status='INCOMPLETE';input.verifyStable();save(def.id+'-network.json',run.network);}
    }
    report.observedStatus=report.runs.every(run=>run.status==='COMPLETE')?'COMPLETE':'INCOMPLETE';
    // Close the two named gaps only from actual seven-case schema/accounting
    // validation together with the original native, pixel and cleanup evidence.
    if(report.observedStatus==='COMPLETE'&&report.runs.length===7&&report.runs.every(run=>run.accounting?.status==='COMPLETE'))for(const gap of report.coverageGaps){gap.status='CLOSED';gap.evidence=report.runs.map(run=>({caseId:run.id,native:run.native,accountingStatus:run.accounting.status}));delete gap.reason;}
    report.status=report.observedStatus==='COMPLETE'&&report.coverageGaps.every(row=>row.status==='CLOSED')?'COMPLETE':'INCOMPLETE';
  }catch(cause){report.errors.push(errorRecord(cause));}
  finally{ending=true;if(browser)try{await bounded('browser.close',()=>browser.close(),performance.now()+20000);report.browserClosed=true;}catch(cause){report.cleanupFailures.push(errorRecord(cause));}
    if(server)try{await bounded('server.close',()=>new Promise((resolve,reject)=>server.close(cause=>cause?reject(cause):resolve())),performance.now()+10000);report.serverClosed=true;}catch(cause){report.cleanupFailures.push(errorRecord(cause));}
    try{await bounded('late-browser-closures',()=>Promise.allSettled(lateClosures),performance.now()+20000);}catch(cause){report.cleanupFailures.push(errorRecord(cause));}
    try{selection.verifyStable();if(selection.record.executable)report.browserExecutableStable=true;input.verifyStable();for(const pin of dependencyPins)assert.deepEqual(fingerprintFile(pin.owner,pin.path),{path:pin.path,bytes:pin.bytes,sha256:pin.sha256});report.inputsStable=true;}catch(cause){report.cleanupFailures.push(errorRecord(cause));}
    if(report.cleanupFailures.length||!report.browserClosed||!report.serverClosed||report.eventOverflow)report.status='INCOMPLETE';report.acceptanceStatus=report.status==='COMPLETE'?'COMPLETE':'OPEN';report.finished=new Date().toISOString();save('report.json',report);for(const row of artifacts){const body=fs.readFileSync(path.join(output,row.name));assert.equal(body.length,row.bytes);assert.equal(hash(body),row.sha256);}save('artifacts.json',{schemaVersion:1,artifacts});sealed=true;clearTimeout(hardStop);}
  if(report.status!=='COMPLETE')process.exitCode=1;return report;
}

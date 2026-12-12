// SPDX-License-Identifier: Apache-2.0
// Fixed current browser entry; absent capabilities and child failures never pass.
import fs from 'node:fs';import path from 'node:path';import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';import {createRequire} from 'node:module';
import {fingerprintFile,samePhysicalPath,ownerRelativePath,canonicalTextBytes} from './lib/file-identity.mjs';
import assert from 'node:assert/strict';
import {validateRecoveryAccounting,recoveryGpuAcceleration,recoveryHeadless} from './shared-rendering/resource-recovery-collector.mjs';
import {compareRecoveryPixels,screenshotRGBA} from './shared-rendering/resource-recovery-oracle.mjs';
import {MATRIX as matrix,MINIMUMS,NODE_RULE,isAllowedNode,isAllowedPlaywright,checkPlaywrightPackages} from './lib/tool-versions.mjs';
const root=fileURLToPath(new URL('..',import.meta.url));
export function parseBrowserOptions(args){
 const result={};for(let i=0;i<args.length;i+=2){const key=args[i];if(!['--suite','--playwright','--output','--snapshot','--snapshot-sha256'].includes(key)||Object.hasOwn(result,key.slice(2))||!args[i+1])throw Error('Expected unique --suite, --playwright and --output values');result[key.slice(2)]=args[i+1];}
 const selected=matrix.current.find(row=>row.id===result.suite);
 if(!selected||!result.playwright||!result.output)throw Error('A declared current suite and installed package/output are required');
 if(selected.snapshot){if(!result.snapshot||!path.isAbsolute(result.snapshot)||!/^\w{64}$/.test(result['snapshot-sha256']??'')||!/^[a-f0-9]+$/.test(result['snapshot-sha256']))throw Error('Reviewed absolute snapshot and lowercase SHA-256 required');}
 else if(result.snapshot||result['snapshot-sha256'])throw Error('This suite does not accept a source snapshot');return result;
}

/** Refuse inherited loaders before creating outputs or spawning a collector. */
export function assertBrowserEnvironment(env){
 for(const key of Object.keys(env))if(['NODE_OPTIONS','NODE_PATH'].includes(key.toUpperCase())&&env[key])throw Error('Inherited Node loader configuration is not accepted: '+key);
}

/** The longer foreground run is the sole exception to the existing timeout. */
export function browserTimeoutForSuite(suite){
 if(!matrix.current.some(row=>row.id===suite))throw Error('Unknown current browser suite');
 return suite==='resource-recovery'?4920000:300000;
}

// Fixed reviewed schedule. Reading the fixture data below never imports the SDK.
const sharedCaseIds=['A00-endpoints','A01-alpha-flat','A02-alpha-opaque','B00-black-white',
 'B01-nongray-equal-alpha','B02-nongray-vary-alpha','B03-two-color-alpha','C00-singleton-trim',
 'C01-one-by-five','C02-odd-all-rotations','C03-opposite-contact','D00-domain-choice','D01-address-seams',
 'D02-nearest-floor','E00-region-interpolation','E01-page-seam-interpolation','E02-nine-slice-seams',
 'E03-nine-slice-zero-center','E04-clip-coverage','F00-blends-transparent','F01-blends-opaque',
 'F02-order-and-factor','F03-mixed-opaque','G00-world3d-layers0','G01-world3d-layers1','G02-world3d-layers2',
 'G03-world3d-layers3','H00-size-pair','H01-size-pair','H02-size-pair'];
const sharedControls=[
 ['N01-encoded-average','B00-black-white','wx0.5-wy0.5',0],
 ['N02-missing-source-decode','A01-alpha-flat','nongray-a255',1],
 ['N03-missing-dark','B03-two-color-alpha','dark-only-black',0],
 ['N04-double-pma','A01-alpha-flat','white-a128',0],
 ['N05-no-trim-coverage','C00-singleton-trim','single-bounded-left',3],
 ['N06-page-clamp-for-region','H00-size-pair','H-16x16-bounded-left',2],
 ['N07-css-multiply','F02-order-and-factor','factor-transparent-white',0],
 ['N08-skip-transparent-resolve','A01-alpha-flat','white-a128',0],
 ['N09-world3d-flat-vertex-color','G00-world3d-layers0','p0',0],
 ['N10-rgba-bgra-swap','A00-endpoints','red',0],
 ['N11-painter-reorder','F02-order-and-factor','A-B-A',0],
];
function sharedCompletion(receipt,output){
 const need=(value,label)=>{if(!value)throw Error('Incomplete shared WebGPU receipt: '+label);};
 const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
 const empty=value=>Array.isArray(value)&&value.length===0;
 const pin=value=>Number.isSafeInteger(value?.bytes)&&value.bytes>0&&/^[a-f0-9]{64}$/.test(value.sha256);
 const artifact=(value,name)=>{
  need(value?.name===name&&/^[A-Za-z0-9][A-Za-z0-9._-]{0,95}$/.test(name)&&pin(value),'artifact identity');
  const actual=fingerprintFile(output,name);need(actual.bytes===value.bytes&&actual.sha256===value.sha256,'artifact changed: '+name);
 };
 const manifest=JSON.parse(fs.readFileSync(new URL('./shared-rendering/native-cases.json',import.meta.url),'utf8'));
 const controls=JSON.parse(fs.readFileSync(new URL('./shared-rendering/native-controls.json',import.meta.url),'utf8'));
 need(same(manifest.cases.map(row=>row.id),sharedCaseIds)&&manifest.cases.reduce((n,row)=>n+row.points.length,0)===321,'fixed cases');
 need(same(controls.map(row=>[row.id,row.caseId,row.pointId]),sharedControls.map(row=>row.slice(0,3))),'fixed controls');
 const schedule=sharedCaseIds.map(id=>['positive',id]);
 for(const [id,caseId] of sharedControls)schedule.push(['baseline-'+id,caseId],[id,caseId],['restored-'+id,caseId]);
 // The receipt states the Node and Playwright that ran; any version the matrix minimums admit is accepted.
 need(receipt.schemaVersion===1&&receipt.status==='PASS'&&isAllowedNode(receipt.node)&&isAllowedPlaywright(receipt.playwright)&&typeof receipt.browser==='string'&&receipt.browser.length>0,'environment/status');
 need(receipt.launch?.channel===matrix.channel&&receipt.launch.headless===true&&receipt.launch.deviceScaleFactor===1&&empty(receipt.launch.additionalFlags),'launch');
 need(receipt.counts?.cases===30&&receipt.counts.points===321&&receipt.counts.controls===11,'counts');
 need(empty(receipt.errors)&&empty(receipt.cleanupFailures)&&receipt.browserClosed===true&&receipt.serverClosed===true&&receipt.identitiesStable===true,'errors/retirement/identity');
 need(Array.isArray(receipt.requests)&&receipt.requests.length>0&&receipt.requests.every(row=>row.status===200),'requests');
 need(Array.isArray(receipt.runs)&&same(receipt.runs.map(row=>[row.mode,row.caseId]),schedule),'63-run schedule');
 need(Array.isArray(receipt.controls)&&same(receipt.controls.map(row=>row.id),sharedControls.map(row=>row[0])),'11 assigned controls');
 artifact(receipt.input,'input-closure.json');
 function idle(value,closed){
  const host=value?.hostStatus,shared=value?.sharedStatus;
  need(host?.state===(closed?'closed':'active')&&host.lastSerial===1&&host.pendingFrames===0&&host.pendingUploadBytes===0
   &&host.pendingReadbackBytes===0&&host.firstFailure===null&&host.callbackFailureCount===0&&host.lastCallbackFailure===null
   &&host.cleanupOutcome===(closed?'safe':'not-started'),'Host pending/cleanup');
  need(shared?.pendingGeometryBytes===0&&shared.pendingColorBytes===0&&shared.pendingCanonicalBytes===0&&same(shared.host,host),'shared pending');
 }
 // A G case draws through the World3D WebGPU renderer, which borrows the case's device: the two meshes and every
 // screen layer are submitted, nothing is culled, and every resource, the renderer and the device are retired.
 function world3d(native,def){
  const w=def.world3d,layers=w.layers.length,cleanup=native.cleanup;
  need(native.kind==='world3d'&&empty(native.rendererDeviceLost)&&native.beforeObservation?.rendererDeviceLost===0&&native.beforeObservation.uncaptured===0,'World3D native errors');
  need(same(native.inputs?.meshes?.map(row=>[row.id,row.renderOrder]),w.meshes.map(row=>[row.id,row.renderOrder]))
   &&same(native.inputs.layers?.map(row=>[row.id,row.rgba,row.opacity,row.renderOrder]),w.layers.map(row=>[row.id,row.rgba,row.opacity,row.renderOrder])),'World3D inputs');
  const info=native.render?.targetInfo;
  need(same(native.render?.target,w.renderer.target)&&info?.frame===1&&info.drawCalls===2+layers&&info.triangles===2+2*layers&&info.culled===0,'World3D target draw');
  const labels=['material',...w.meshes.map(row=>'geometry:'+row.id),...w.layers.map(row=>'layer:'+row.id),'target'];
  need(cleanup?.resourcesDisposed===true&&same(cleanup.resources?.map(row=>row.label),labels)&&cleanup.resources.every(row=>row.disposed===true)
   &&cleanup.rendererDisposed===true&&cleanup.deviceDestroyed===true&&cleanup.lossSettled===true&&empty(cleanup.pendingActors)&&empty(cleanup.failures),'World3D retirement');
 }
 for(const [index,row] of receipt.runs.entries()){
  const def=manifest.cases.find(value=>value.id===row.caseId),native=row.native,cleanup=native?.cleanup;
  const assigned=sharedControls.find(value=>value[0]===row.mode);
  need(row.contextClosed===true&&row.failure===null&&empty(row.errors),'run/context failure');
  need(native?.caseId===row.caseId&&native.status==='COMPLETE'&&native.failure===null&&native.deviceAcquired===true
   &&native.adapter&&native.adapter.isFallbackAdapter!==true&&native.device&&native.observationRetained===true,'actual native completion');
  need(native.unexpectedDeviceLoss===false&&native.overflow===false&&empty(native.uncaptured),'native errors');
  need(native.deviceLoss?.reason==='destroyed'&&native.deviceLoss.destroyRequested===true,'expected device loss');
  if(def.world3d)world3d(native,def);
  else{
   need(empty(native.hostDiagnostics)&&empty(native.engineDiagnostics),'Host diagnostics');
   need(cleanup?.scopeClosed===true&&cleanup.engineClosed===true&&cleanup.hostClosed===true&&cleanup.deviceDestroyed===true
    &&cleanup.lossSettled===true&&empty(cleanup.pendingActors)&&empty(cleanup.failures),'native retirement');
   idle(native.beforeObservation,false);idle(cleanup,true);
   const regions=[...new Set(def.draws.map(draw=>draw.regionId).filter(id=>id!==undefined))];
   need(same(native.inputs?.regions?.map(value=>value.id),regions)&&same(cleanup.textures?.map(value=>value.id),regions)
    &&cleanup.textures.every(value=>value.disposed===true&&value.providerDisposals===1),'resource retirement');
   need(native.frame?.frameId===1&&native.frame.profile==='egret.shared-frame2d/1'&&native.frame.width===256
    &&native.frame.height===256&&native.frame.outputAlpha===def.outputAlpha,'captured frame');
  }
  need(Array.isArray(row.observations)&&row.observations.length===1,'one raw observation');
  const observation=row.observations[0],readback=observation.readback;
  need(readback?.width===256&&readback.height===256&&readback.format==='rgba8unorm'&&readback.colorSpace==='srgb'
   &&readback.alphaMode===def.outputAlpha&&(def.world3d?readback.sourceFormat==='rgba8unorm-srgb'&&readback.renderFrame===1
    :readback.serial===1&&readback.frameId===native.frame.frameId&&['rgba8unorm','bgra8unorm'].includes(readback.sourceFormat)),'readback');
  const prefix=String(index+1).padStart(3,'0')+'-'+row.mode+'-'+row.caseId;
  need(observation.raw?.bytes===262144,'raw extent');artifact(observation.raw,prefix+'.rgba');
  need(Array.isArray(observation.pngs)&&observation.pngs.length===2,'background screenshots');
  for(const [i,color] of ['black','white'].entries())artifact(observation.pngs[i],prefix+'-'+color+'.png');
  const raw=fs.readFileSync(path.join(output,observation.raw.name));
  need(Array.isArray(observation.samples)&&same(observation.samples.map(value=>value.id),def.points.map(value=>value.id)),'named samples');
  for(const [i,sample] of observation.samples.entries()){
   const point=def.points[i],offset=4*(point.y*256+point.x),actual=[...raw.subarray(offset,offset+4)];
   const differences=actual.map((value,channel)=>Math.abs(value-point.expectedRGBA[channel]));
   const failed=point.channels.filter(channel=>differences[channel]>point.tolerance[channel]);
   const bleed=point.bleed?actual[point.bleed.channel]>point.bleed.max:false;
   need(same(sample.actual,actual)&&same(sample.expected,point.expectedRGBA)&&same(sample.tolerance,point.tolerance)
    &&same(sample.channels,point.channels)&&same(sample.differences,differences)&&same(sample.failedChannels,failed)
    &&sample.bleedFailure===bleed&&sample.coverageOnly===(point.coverageOnly===true)&&sample.pass===(!failed.length&&!bleed),'raw sample result');
  }
  need(Array.isArray(observation.representationFailures)&&observation.pass===(observation.samples.every(value=>value.pass)&&!observation.representationFailures.length),'observation result');
  if(assigned){const sample=observation.samples.find(value=>value.id===assigned[2]);need(observation.pass===false&&sample?.failedChannels.includes(assigned[3]),'assigned numeric channel');}
  else need(observation.pass===true&&empty(observation.representationFailures),'healthy baseline/restoration');
 }
 // The collector owns source-bound mutation and closure qualification. Require
 // the retained outcome and artifact identities, never infer them from PASS.
 for(const [index,row] of receipt.controls.entries()){
  const [id,,point,channel]=sharedControls[index],control=controls[index];
  const assigned=receipt.runs[30+3*index+1].observations[0].samples.find(value=>value.id===point);
  need(row.witness===point&&row.channel===channel&&same(row.observed,assigned.actual)&&row.baseline===true&&row.restored===true
   &&row.assignedFailure===true&&row.file===control.file&&row.from===control.from&&row.to===control.to
   &&pin(row.original)&&row.original.sha256!==row.changed?.sha256,'control evidence');
  artifact(row.changed,id+'-module.js');
 }
 return {status:receipt.status,browser:receipt.browser,playwright:receipt.playwright};
}

// The WebGL2 counterpart runs the same thirty cases. Its controls are anchored on WebGL2 emissions; N10 checks the
// readback row order the GL Host normalizes, where the WebGPU control swaps the storage channels.
const sharedGLControls=[...sharedControls.slice(0,9),['N10-GL-row-normalization-omitted','A00-endpoints','red',0],sharedControls[10]];
// A software rasterizer is the GL counterpart of a WebGPU fallback adapter; the window refuses it, and so does this reader.
const softwareGLRenderer=/SwiftShader|Basic Render Driver|llvmpipe|softpipe/i;
function sharedWebGL2Completion(receipt,output){
 const need=(value,label)=>{if(!value)throw Error('Incomplete shared WebGL2 receipt: '+label);};
 const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
 const empty=value=>Array.isArray(value)&&value.length===0;
 const pin=value=>Number.isSafeInteger(value?.bytes)&&value.bytes>0&&/^[a-f0-9]{64}$/.test(value.sha256);
 const artifact=(value,name)=>{
  need(value?.name===name&&/^[A-Za-z0-9][A-Za-z0-9._-]{0,95}$/.test(name)&&pin(value),'artifact identity');
  const actual=fingerprintFile(output,name);need(actual.bytes===value.bytes&&actual.sha256===value.sha256,'artifact changed: '+name);
 };
 const manifest=JSON.parse(fs.readFileSync(new URL('./shared-rendering/native-cases.json',import.meta.url),'utf8'));
 const controls=JSON.parse(fs.readFileSync(new URL('./shared-rendering/gl-native-controls.json',import.meta.url),'utf8'));
 need(same(manifest.cases.map(row=>row.id),sharedCaseIds)&&manifest.cases.reduce((n,row)=>n+row.points.length,0)===321,'fixed cases');
 need(same(controls.map(row=>[row.id,row.caseId,row.pointId]),sharedGLControls.map(row=>row.slice(0,3))),'fixed controls');
 const schedule=sharedCaseIds.map(id=>['positive',id]);
 for(const [id,caseId] of sharedGLControls)schedule.push(['baseline-'+id,caseId],[id,caseId],['restored-'+id,caseId]);
 need(receipt.schemaVersion===1&&receipt.status==='PASS'&&isAllowedNode(receipt.node)&&isAllowedPlaywright(receipt.playwright)&&typeof receipt.browser==='string'&&receipt.browser.length>0,'environment/status');
 need(receipt.launch?.channel===matrix.channel&&receipt.launch.headless===true&&receipt.launch.deviceScaleFactor===1&&empty(receipt.launch.additionalFlags),'launch');
 need(same(receipt.counts,{cases:30,points:321,channels:1236,bleeds:104,controls:11}),'counts');
 need(empty(receipt.errors)&&empty(receipt.cleanupFailures)&&receipt.browserClosed===true&&receipt.serverClosed===true
  &&receipt.identitiesStable===true&&receipt.artifactsStable===true&&!receipt.eventOverflow,'errors/retirement/identity');
 need(Array.isArray(receipt.requests)&&receipt.requests.length>0&&receipt.requests.every(row=>row.status===200),'requests');
 need(Array.isArray(receipt.runs)&&same(receipt.runs.map(row=>[row.mode,row.caseId]),schedule),'63-run schedule');
 need(Array.isArray(receipt.controls)&&same(receipt.controls.map(row=>row.id),sharedGLControls.map(row=>row[0])),'11 assigned controls');
 artifact(receipt.input,'input-closure.json');
 // The GL Host reports its context generation as well; every case runs one generation and retires every pooled page.
 function idle(value,closed){
  const host=value?.hostStatus,shared=value?.sharedStatus;
  need(host?.state===(closed?'closed':'active')&&host.generation===1&&host.generationFailure===null&&host.lastSerial===1
   &&host.pendingFrames===0&&host.pendingUploadBytes===0&&host.pendingReadbackBytes===0&&host.firstFailure===null
   &&host.callbackFailureCount===0&&host.lastCallbackFailure===null&&host.cleanupOutcome===(closed?'safe':'not-started'),'Host pending/cleanup');
  const r=shared?.retention;
  need(shared?.pendingGeometryBytes===0&&shared.pendingColorBytes===0&&shared.pendingCanonicalBytes===0&&same(shared.host,host)
   &&r&&r.reservedBytes===0&&r.reservedEntries===0&&r.unknownBytes===0&&r.unknownEntries===0&&r.unknownNativeBytes===0&&r.unknownNativeObjects===0
   &&(!closed||r.idleBytes===0&&r.idleEntries===0),'shared pending/retention');
 }
 // A G case draws through the World3D WebGL2 renderer on the case's own context: the two meshes and every screen layer
 // are submitted, nothing is culled, no GL error is raised, and every resource and the renderer are retired.
 function world3d(native,def){
  const w=def.world3d,layers=w.layers.length,cleanup=native.cleanup;
  need(native.kind==='world3d'&&empty(native.rendererContextLost)&&empty(native.glErrors)
   &&same(native.beforeObservation,{rendererContextLost:0,contextEvents:0,glErrors:0}),'World3D native errors');
  need(same(native.inputs?.meshes?.map(row=>[row.id,row.renderOrder]),w.meshes.map(row=>[row.id,row.renderOrder]))
   &&same(native.inputs.layers?.map(row=>[row.id,row.rgba,row.opacity,row.renderOrder]),w.layers.map(row=>[row.id,row.rgba,row.opacity,row.renderOrder])),'World3D inputs');
  const info=native.render?.targetInfo;
  need(same(native.render?.target,w.renderer.target)&&info?.frame===1&&info.drawCalls===2+layers&&info.triangles===2+2*layers&&info.culled===0,'World3D target draw');
  const labels=['material',...w.meshes.map(row=>'geometry:'+row.id),...w.layers.map(row=>'layer:'+row.id),'target'];
  need(cleanup?.resourcesDisposed===true&&same(cleanup.resources?.map(row=>row.label),labels)&&cleanup.resources.every(row=>row.disposed===true)
   &&cleanup.rendererDisposed===true&&empty(cleanup.pendingActors)&&empty(cleanup.failures),'World3D retirement');
 }
 for(const [index,row] of receipt.runs.entries()){
  const def=manifest.cases.find(value=>value.id===row.caseId),native=row.native,cleanup=native?.cleanup;
  const assigned=sharedGLControls.find(value=>value[0]===row.mode);
  need(row.contextClosed===true&&row.failure===null&&empty(row.errors),'run/context failure');
  need(native?.caseId===row.caseId&&native.status==='COMPLETE'&&native.failure===null&&native.contextAcquired===true
   &&native.observationRetained===true&&native.overflow===false&&empty(native.contextEvents),'actual native completion');
  const unmasked=native.context?.unmasked;
  need(typeof unmasked?.renderer==='string'&&unmasked.renderer.length>0&&!softwareGLRenderer.test(unmasked.renderer),'hardware WebGL renderer');
  if(def.world3d)world3d(native,def);
  else{
   need(empty(native.hostDiagnostics)&&empty(native.engineDiagnostics),'Host diagnostics');
   need(cleanup?.scopeClosed===true&&cleanup.engineClosed===true&&cleanup.hostClosed===true
    &&empty(cleanup.pendingActors)&&empty(cleanup.failures),'native retirement');
   idle(native.beforeObservation,false);idle(cleanup,true);
   const regions=[...new Set(def.draws.map(draw=>draw.regionId).filter(id=>id!==undefined))];
   need(same(native.inputs?.regions?.map(value=>value.id),regions)&&same(cleanup.textures?.map(value=>value.id),regions)
    &&cleanup.textures.every(value=>value.disposed===true&&value.providerDisposals===1),'resource retirement');
   need(native.frame?.frameId===1&&native.frame.profile==='egret.shared-frame2d/1'&&native.frame.width===256
    &&native.frame.height===256&&native.frame.outputAlpha===def.outputAlpha,'captured frame');
  }
  need(Array.isArray(row.observations)&&row.observations.length===1,'one raw observation');
  const observation=row.observations[0],readback=observation.readback;
  need(readback?.width===256&&readback.height===256&&readback.format==='rgba8unorm'&&readback.colorSpace==='srgb'
   &&readback.alphaMode===def.outputAlpha&&(def.world3d?readback.sourceFormat==='srgb8-alpha8'&&readback.renderFrame===1
    :readback.serial===1&&readback.frameId===native.frame.frameId&&readback.sourceFormat==='rgba8unorm'),'readback');
  const prefix=String(index+1).padStart(3,'0')+'-'+row.mode+'-'+row.caseId;
  need(observation.raw?.bytes===262144,'raw extent');artifact(observation.raw,prefix+'.rgba');
  need(Array.isArray(observation.pngs)&&observation.pngs.length===2,'background screenshots');
  for(const [i,color] of ['black','white'].entries())artifact(observation.pngs[i],prefix+'-'+color+'.png');
  const raw=fs.readFileSync(path.join(output,observation.raw.name));
  need(Array.isArray(observation.samples)&&same(observation.samples.map(value=>value.id),def.points.map(value=>value.id)),'named samples');
  for(const [i,sample] of observation.samples.entries()){
   const point=def.points[i],offset=4*(point.y*256+point.x),actual=[...raw.subarray(offset,offset+4)];
   const differences=actual.map((value,channel)=>Math.abs(value-point.expectedRGBA[channel]));
   const failed=point.channels.filter(channel=>differences[channel]>point.tolerance[channel]);
   const bleed=point.bleed?actual[point.bleed.channel]>point.bleed.max:false;
   need(same(sample.actual,actual)&&same(sample.expected,point.expectedRGBA)&&same(sample.tolerance,point.tolerance)
    &&same(sample.channels,point.channels)&&same(sample.differences,differences)&&same(sample.failedChannels,failed)
    &&sample.bleedFailure===bleed&&sample.coverageOnly===(point.coverageOnly===true)&&sample.pass===(!failed.length&&!bleed),'raw sample result');
  }
  need(Array.isArray(observation.representationFailures)&&observation.pass===(observation.samples.every(value=>value.pass)&&!observation.representationFailures.length),'observation result');
  if(assigned){const sample=observation.samples.find(value=>value.id===assigned[2]);need(observation.pass===false&&sample?.failedChannels.includes(assigned[3]),'assigned numeric channel');}
  else need(observation.pass===true&&empty(observation.representationFailures),'healthy baseline/restoration');
 }
 // The collector owns source-bound mutation: it served the changed module only after its reviewed pins held. The
 // receipt names the reviewed control and original emission, and keeps the changed module it served.
 for(const [index,row] of receipt.controls.entries()){
  const [id,,point,channel]=sharedGLControls[index],control=controls[index];
  const assigned=receipt.runs[30+3*index+1].observations[0].samples.find(value=>value.id===point);
  need(row.witness===point&&row.channel===channel&&same(row.observed,assigned.actual)&&row.baseline===true&&row.restored===true
   &&row.assignedFailure===true&&row.file===control.file&&row.from===control.from&&row.to===control.to
   &&row.original?.bytes===control.original.bytes&&row.original.sha256===control.original.sha256&&row.original.sha256!==row.changed?.sha256
   &&row.observedDifference===assigned.differences[channel]&&row.observedDifference>row.tolerance,'control evidence');
  artifact(row.changed,id+'-module.js');
 }
 return {status:receipt.status,browser:receipt.browser,playwright:receipt.playwright};
}

const recoveryCases=[{id:'C01-gl-primary',backend:'gl',mode:'sustained'},{id:'C02-gpu-primary',backend:'gpu',mode:'sustained'},
 {id:'C03-gpu-borrowed',backend:'gpu',mode:'borrowed-retained'},{id:'C04-gl-loss-close',backend:'gl',mode:'loss-close'},
 {id:'C05-gl-restore-close',backend:'gl',mode:'restore-close'},{id:'C06-gpu-loss-close',backend:'gpu',mode:'loss-close'},
 {id:'C07-gpu-acquire-close',backend:'gpu',mode:'restore-close'}];
const recoveryCycleModes=['replace','cancel-before-fetch','cancel-native-decode','cancel-native-upload','binding-conflict'];
function recoveryObservations(def){
 const rows=[];let variant='a',atlas=0,interaction=false,input=0;
 const add=(channel,label,kind='scene',pageIds=[])=>rows.push({channel,label,kind,state:{variant,atlas,interaction},pageIds});
 const click=()=>{atlas=1-atlas;interaction=!interaction;add('readback','input-'+input++);};
 const pages=(start,count)=>Array.from({length:count},(_,index)=>'e_p'+String(start+index).padStart(2,'0'));
 add('readback','startup-first');click();
 if(def.mode==='sustained'){
  for(const [pass,start,count]of[['first',0,16],['second',16,16],['third',32,8]])add('readback','pressure-'+pass,'pressure',pages(start,count));
  add('presentation','pressure-cancel-preserves-third','pressure',pages(32,8));add('readback','pressure-revisit','pressure',pages(0,16));add('readback','pressure-return-to-scene');
  for(let slot=0;slot<120;slot++){
   if(slot<110){const round=Math.floor(slot/11),within=slot%11;
    if(within===10)add('readback','loss-'+round+(round%2?'-reload':'-retained'));
    else{const index=round*10+within,mode=recoveryCycleModes[index%5];add('readback','cycle-'+index+'-old');
     if(mode==='replace'){add('presentation','cycle-'+index+'-new-before-commit');variant=variant==='a'?'b':'a';add('readback','cycle-'+index+'-new');}
     else{add('presentation','cycle-'+index+'-refused-presentation');add('readback','cycle-'+index+'-old-preserved');}}
   }click();
  }
 }else if(def.mode==='borrowed-retained')add('readback','loss-0-retained');
 return rows;
}
function resourceRecoveryCompletion(output,headless){
 const need=(value,label)=>{if(!value)throw Error('Incomplete resource recovery receipt: '+label);};
 const empty=value=>Array.isArray(value)&&value.length===0;
 const finite=value=>typeof value==='number'&&Number.isFinite(value)&&value>=0;
 const namePattern=/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
 const read=name=>{need(namePattern.test(name),'artifact name');const stat=fs.lstatSync(path.join(output,name));need(stat.isFile()&&!stat.isSymbolicLink()&&stat.size>0&&stat.size<=16777216,'artifact extent');fingerprintFile(output,name);return fs.readFileSync(path.join(output,name));};
 const receipt=JSON.parse(read('report.json')),index=JSON.parse(read('artifacts.json'));
 need(receipt.schemaVersion===2&&receipt.status==='COMPLETE'&&receipt.acceptanceStatus==='COMPLETE'&&receipt.observedStatus==='COMPLETE','status');
 need(isAllowedNode(receipt.node)&&isAllowedPlaywright(receipt.playwright)&&typeof receipt.browser==='string'&&receipt.browser.length>0,'environment');
 assert.deepEqual(receipt.launch,{channel:matrix.channel,headless,additionalFlags:[],viewport:{width:256,height:256},deviceScaleFactor:1});
 // Headless is opt-in (EGRET_GATE_HEADLESS=1) and must have run on the hardware GPU process the browser reports.
 if(headless){assert.deepEqual(receipt.gpuAcceleration,recoveryGpuAcceleration(receipt.nativeSystemInfo));need(receipt.gpuAcceleration.status==='HARDWARE','hardware GPU');}
 assert.deepEqual(receipt.cases,recoveryCases);need(Array.isArray(receipt.runs)&&receipt.runs.length===7,'seven runs');assert.deepEqual(receipt.runs.map(row=>row.id),recoveryCases.map(row=>row.id));
 need(empty(receipt.errors)&&empty(receipt.cleanupFailures)&&receipt.browserClosed===true&&receipt.serverClosed===true&&receipt.inputsStable===true&&!receipt.eventOverflow,'outer cleanup');
 need(Array.isArray(receipt.requests)&&receipt.requests.length>0&&receipt.requests.every(row=>row.status===200),'server receipts');need(Number.isSafeInteger(receipt.allJsGzipBytes)&&receipt.allJsGzipBytes>0&&receipt.allJsGzipBytes<=1048576,'gzip budget');
 need(Array.isArray(receipt.coverageGaps)&&receipt.coverageGaps.length===2,'two gaps');assert.deepEqual(receipt.coverageGaps.map(row=>row.id),['C-SOURCE-RETAINED-PEAK','C-PRIVATE-RESIDENCY-PEAK']);
 for(const gap of receipt.coverageGaps){need(gap.status==='CLOSED','open diagnostic gap');assert.deepEqual(gap.evidence,receipt.runs.map(run=>({caseId:run.id,native:run.native,accountingStatus:'COMPLETE'})));}
 need(index.schemaVersion===1&&Array.isArray(index.artifacts)&&index.artifacts.length>0&&index.artifacts.length<=2048,'artifact index');
 const inventory=new Map();let bytes=0;for(const pin of index.artifacts){need(namePattern.test(pin.name)&&pin.name!=='artifacts.json'&&!inventory.has(pin.name),'unique artifact name');need(Number.isSafeInteger(pin.bytes)&&pin.bytes>0&&pin.bytes<=16777216&&/^[a-f0-9]{64}$/.test(pin.sha256),'artifact pin');bytes+=pin.bytes;inventory.set(pin.name,pin);}need(bytes<=536870912,'artifact total');
 assert.deepEqual(fs.readdirSync(output).sort(),[...inventory.keys(),'artifacts.json'].sort());
 const verified=new Map();function artifact(pin,name){need(pin?.name===name,'named artifact');assert.deepEqual(pin,inventory.get(name));if(!verified.has(name)){const body=read(name),actual=fingerprintFile(output,name);need(actual.bytes===pin.bytes&&actual.sha256===pin.sha256,'changed artifact '+name);verified.set(name,true);return body;}return fs.readFileSync(path.join(output,name));}
 artifact(inventory.get('report.json'),'report.json');artifact(receipt.inputs,'input-closure.json');const catalog=JSON.parse(artifact(receipt.catalog,'fixed-catalog.json'));
 assert.deepEqual([catalog.schemaVersion,catalog.width,catalog.height,catalog.profile],[1,256,256,'egret.shared-frame2d/1']);assert.deepEqual(catalog.cycleOrder,recoveryCycleModes);
 assert.deepEqual(catalog.policy,{cycles:100,losses:10,foregroundMs:1800000,slotMs:15000,slots:120,networkMbps:10,latencyMs:80,coldTargetMs:5000,retainedTargetMs:2000,reloadTargetMs:5000,maxJsGzipBytes:1048576,maxInitialAssetBytes:4194304,maxDecodedCpuBytes:134217728,maxReadyBytes:33554432,maxReadyEntries:256,maxReusableBytes:33554432,maxInFlightUploadBytes:67108864,maxTemporaryBytes:33554432});
 assert.deepEqual(catalog.variants,{a:['e_a0','e_a1'],b:['e_b0','e_b1']});assert.deepEqual(catalog.pressure,Array.from({length:40},(_,i)=>({id:'e_p'+String(i).padStart(2,'0'),rgba:[i*5+20,240-i*4,80,255]})));
 assert.deepEqual(catalog.references?.base,[{id:'resource-0',x:24,y:24,key:'resource0'},{id:'resource-1',x:72,y:24,key:'resource1'},
  {id:'mesh',x:136,y:24,rgba:[0,255,255,255]},{id:'atlas',x:200,y:24,key:'atlas'},{id:'clip-inside',x:24,y:88,rgba:[0,0,255,255]},
  {id:'clip-outside',x:64,y:88,rgba:[0,0,0,255]},{id:'transparent-order',x:120,y:88,rgba:[188,0,188,255],tolerance:1},
  {id:'text-block',x:18,y:212,rgba:[255,255,255,255]},{id:'text-space',x:38,y:212,rgba:[0,0,0,255]},
  {id:'interaction',x:208,y:216,key:'interaction'},{id:'clear',x:248,y:248,rgba:[0,0,0,255]}]);
 need(Array.isArray(catalog.slots)&&catalog.slots.length===120,'slot count');for(let i=0;i<120;i++){const within=i%11,round=Math.floor(i/11),expected=i>=110?{index:i,atMs:i*15000,kind:'interaction'}:within===10?{index:i,atMs:i*15000,kind:'loss',lossIndex:round,reload:round%2===1}:{index:i,atMs:i*15000,kind:'cycle',cycleIndex:round*10+within,mode:recoveryCycleModes[(round*10+within)%5]};assert.deepEqual(catalog.slots[i],expected);}
 for(const [i,run]of receipt.runs.entries()){
  const def=recoveryCases[i];need(run.status==='COMPLETE'&&run.nativeStatus==='COMPLETE'&&run.contextClosed===true&&!run.failure&&!run.overflow&&empty(run.pageErrors)&&empty(run.cleanup)&&run.pendingNativeRequestsAtRealmDisposal===0,'run cleanup');need(Array.isArray(run.console)&&!run.console.some(row=>row.type==='error'),'console errors');
  assert.deepEqual(run.networkConditions,{method:'Network.emulateNetworkConditions',latency:80,downloadBytesPerSecond:1250000,uploadBytesPerSecond:1250000,cacheDisabled:true,clearBrowserCache:true,serviceWorkers:'block',bypassServiceWorker:true});
  const native=JSON.parse(artifact(run.native,def.id+'-native.json'));assert.deepEqual(validateRecoveryAccounting(native,def),run.accounting);
  const cleanup=native.cleanup;need(empty(cleanup.errors)&&empty(cleanup.pending)&&cleanup.providerPending===0&&cleanup.liveProviderValues===0&&cleanup.disposalExactlyOnce===true&&cleanup.nativeObserverValid===true&&cleanup.finalDiagnosticsValid===true,'original owners');
  need(cleanup.finalHost?.state==='closed'&&cleanup.finalHost.cleanupOutcome==='safe'&&cleanup.finalSession?.state==='closed','Host close');need(cleanup.png?.pending===0&&cleanup.png.issued>0&&!cleanup.png.overflow&&!cleanup.png.untracked&&empty(cleanup.png.failures),'PNG settlement');need(cleanup.pressure?.restored===true&&!cleanup.pressure.active&&!cleanup.pressure.overflow&&empty(cleanup.pressure.failures),'pressure observer restoration');
  if(def.backend==='gpu'&&def.mode!=='borrowed-retained'){const a=cleanup.acquisitions;need(a?.restored===true&&a.pendingRequests===0&&a.pendingLost===0&&!a.overflow&&!a.untracked&&empty(a.failures),'actual acquisition drain');if(def.mode==='sustained')need(a.requests?.length===11&&a.devices?.length===11&&new Set(a.devices.map(row=>row.id)).size===11,'eleven actual generations');}
  need(Array.isArray(native.checks)&&native.checks.length>0&&native.checks.every(row=>row.pass===true)&&!native.failure&&!native.accountingFailure&&!native.sampleFailure,'native checks');need(Array.isArray(native.visibility)&&native.visibility.length>0&&native.visibility.every(row=>row.state==='visible'&&row.focused===true),'foreground');
  need(finite(native.startup?.interactionMatchedAt)&&native.startup.interactionMatchedAt<=5000&&finite(native.startup.firstFrameAt)&&native.startup.firstFrameAt<=native.startup.interactionMatchedAt,'cold timing');
  need(native.interactions?.length===(def.mode==='sustained'?121:1)&&native.interactions.every(row=>row.trusted===true&&finite(row.dispatchedAt)&&finite(row.matchedAt)&&row.matchedAt>=row.dispatchedAt),'trusted inputs');
  if(def.mode==='sustained'){
   need(native.cycles?.length===100&&native.losses?.length===10&&native.foreground?.requiredMs===1800000&&finite(native.foreground.startedAt)&&finite(native.foreground.finishedAt)&&native.foreground.finishedAt-native.foreground.startedAt>=1800000,'primary schedule');
   for(const [n,row]of native.cycles.entries()){need(row.index===n&&row.mode===recoveryCycleModes[n%5]&&finite(row.startedAt)&&finite(row.finishedAt)&&row.finishedAt>=row.startedAt,'cycle schedule');if(row.mode==='replace'){const p=row.publication;need(finite(p?.readyAt)&&p.readyAt<=p.commitStartedAt&&p.commitStartedAt<=p.submittedAt&&p.submittedAt<=p.completedAt&&p.completedAt<=p.matchedAt,'publication phase order');}else need(typeof row.refusal?.message==='string','assigned refusal');}
  }else need(native.cycles?.length===0&&native.losses?.length===1,'separate case schedule');
  for(const [n,row]of native.losses.entries()){need(row.index===n&&row.reload===(def.mode==='sustained'&&n%2===1)&&finite(row.lostAt)&&row.lostAt>=row.requestedAt,'native loss');if(def.mode==='sustained'||def.mode==='borrowed-retained'){need(row.targetMs===(row.reload?5000:2000)&&finite(row.elapsedMs)&&row.elapsedMs<=row.targetMs&&row.elapsedMs===row.matchedAt-row.lostAt&&row.readyAt<=row.matchedAt,'recovery timing');}else need(finite(row.closedAt)&&row.closedAt>=row.lostAt,'loss/restore close');}
  const expected=recoveryObservations(def);for(const [channel,key]of[['readback','observations'],['presentation','presentations']]){
   const selected=expected.filter(row=>row.channel===channel);need(run[key]?.length===selected.length,'complete '+channel+' schedule');
   for(const [n,row]of run[key].entries()){
    assert.deepEqual({channel,label:row.label,kind:row.kind,state:row.state,pageIds:row.pageIds},selected[n]);const raw=artifact(row.raw,def.id+'-'+row.label+(channel==='readback'?'.rgba':'.png'));const pixels=channel==='readback'?raw:screenshotRGBA(raw);
    if(channel==='readback'){need(raw.length===262144,'RGBA extent');const rb=row.metadata;need(rb?.width===256&&rb.height===256&&rb.format==='rgba8unorm'&&rb.colorSpace==='srgb'&&rb.alphaMode==='opaque'&&['rgba8unorm','bgra8unorm'].includes(rb.sourceFormat),'readback shape');for(const key of ['frameId','serial','generation'])need(Number.isSafeInteger(rb[key])&&rb[key]>0,'readback identity');}
    const compared=compareRecoveryPixels(catalog,row,pixels);need(compared.pass===true,'reference pixels');assert.deepEqual({samples:row.samples,invalidAlpha:row.invalidAlpha,pass:row.pass},compared);
   }
  }
  need(run.checkpoints?.length===(def.mode==='sustained'?111:def.mode==='borrowed-retained'?2:1),'network checkpoints');assert.deepEqual(run.checkpoints.map(row=>row.kind),['startup',...(def.mode==='sustained'?catalog.slots.filter(row=>row.kind!=='interaction').map(row=>row.kind):def.mode==='borrowed-retained'?['loss']:[])]);need(run.checkpoints.every(row=>row.caseId===def.id&&row.network?.status==='COMPLETE'),'network checkpoint success');need(run.checkpoints[0].network.initialAssetBytes<=4194304,'initial assets');
  const network=JSON.parse(artifact(inventory.get(def.id+'-network.json'),def.id+'-network.json'));assert.deepEqual(network,run.network);need(network.length>0&&network.filter(row=>row.phase==='response').every(row=>!row.fromDiskCache&&!row.fromServiceWorker),'uncached network');
  const bootstrap=JSON.parse(artifact(inventory.get(def.id+'-bootstrap.json'),def.id+'-bootstrap.json'));need(bootstrap.allJsGzipBytes===receipt.allJsGzipBytes&&Number.isSafeInteger(bootstrap.inlineJsGzipBytes)&&bootstrap.inlineJsGzipBytes>0&&bootstrap.allJsGzipBytes+bootstrap.inlineJsGzipBytes<=1048576,'bootstrap gzip');
 }
 for(const [name,pin]of inventory)artifact(pin,name);
 return {status:'COMPLETE',browser:receipt.browser,playwright:receipt.playwright,...(headless?{headless:true}:{})};
}

// The shader census passes only when every variant it enumerated compiled, on a hardware adapter, in a headed default
// launch, with its inputs unchanged, no lint finding and both covering designs holding every pair their clauses admit.
function shaderVariantsCompletion(output){
 const need=(value,label)=>{if(!value)throw Error('Incomplete shader variant receipt: '+label);};
 const empty=value=>Array.isArray(value)&&value.length===0;
 const read=name=>JSON.parse(fs.readFileSync(path.join(output,name),'utf8'));
 const report=read('report.json'),variants=read('variants.json'),lint=read('lint.json');
 need(report.schemaVersion===1&&report.status==='PASS'&&report.failure===null&&isAllowedNode(report.node)&&isAllowedPlaywright(report.playwright)&&typeof report.browser==='string'&&report.browser.length>0,'environment/status');
 need(report.launch?.channel===matrix.channel&&report.launch.headless===false&&empty(report.launch.additionalFlags),'launch');
 need(empty(report.failures)&&empty(report.uncaptured)&&report.deviceLost===null&&empty(report.pageErrors),'failures');
 need(report.identitiesStable===true&&report.browserClosed===true&&report.serverClosed===true&&Array.isArray(report.inputs)&&report.inputs.length>0,'retirement/identity');
 need(Array.isArray(report.requests)&&report.requests.length>0&&report.requests.every(row=>row.status===200),'requests');
 need(report.environment?.webgpu?.adapter?.isFallbackAdapter===false&&typeof report.environment.webgl2?.renderer==='string','adapters');
 for(const [backend,unit] of [['webgpu','modules'],['webgl2','programs']]){
  const rows=variants[backend],counts=report.counts?.[backend];
  need(Array.isArray(rows)&&rows.length>0&&new Set(rows.map(row=>row.id)).size===rows.length,backend+' variants');
  need(counts?.[unit]===rows.length&&counts.passed===rows.length&&counts.failed===0&&counts.missing===0&&rows.every(row=>row.status==='pass'),backend+' results');
 }
 need(Array.isArray(lint)&&lint.length===variants.webgpu.length&&lint.every(row=>empty(row.findings))&&report.counts.lint?.modules===lint.length&&report.counts.lint.withFindings===0,'lint');
 for(const space of ['wgsl','glsl']){const design=report.design?.[space];need(design&&JSON.stringify(design)===JSON.stringify(variants.design?.[space])&&design.admittedPairs>0&&design.heldAdmittedPairs===design.admittedPairs&&empty(design.unreachableValues),space+' design');}
 return {status:report.status,browser:report.browser,playwright:report.playwright};
}

/** A zero exit is necessary, but never substitutes for a suite completion receipt. */
// Both desktop targets run the same collectors and source-bound negative controls.
// Record the physical target separately. Only the two shared suites have a Metal witness.
export function browserTarget(suite,platform,arch){
 if(!matrix.current.some(row=>row.id===suite))return undefined;
 if(platform===matrix.platform&&arch===matrix.architecture)return 'windows-x64';
 if(platform==='darwin'&&arch==='arm64'&&matrix.appleMetalSuites.includes(suite))return 'apple-metal';
 return undefined;
}
export function verifyMetalObservations(suite,runs){
 if(!matrix.appleMetalSuites.includes(suite)||!Array.isArray(runs)||runs.length!==63)throw Error('Expected 63 Apple GPU observations');
 for(const row of runs){
  const adapter=row.native?.adapter,renderer=row.native?.context?.unmasked?.renderer;
  const ok=suite==='shared-webgpu'
   ?adapter?.isFallbackAdapter!==true&&adapter?.info?.vendor==='apple'&&/^metal-\d+$/i.test(adapter.info.architecture)
   :typeof renderer==='string'&&!softwareGLRenderer.test(renderer)&&/Metal Renderer: Apple M[0-9]+/i.test(renderer);
  if(!ok)throw Error('Apple Metal hardware identity missing from '+suite);
 }
}
export function readCompletion(suite,output,stdout,{headless=false,metal=false}={}){
 if(typeof headless!=='boolean')throw Error('The requested launch mode must be a boolean');
 if(suite==='resource-recovery')return resourceRecoveryCompletion(output,headless);
 if(suite==='shared-webgpu'||suite==='shared-webgl2'){
  const receipt=JSON.parse(fs.readFileSync(path.join(output,'result.json'),'utf8'));
  const completion=(suite==='shared-webgpu'?sharedCompletion:sharedWebGL2Completion)(receipt,output);
  if(metal)verifyMetalObservations(suite,receipt.runs);
  return completion;
 }
 if(suite==='shader-variants')return shaderVariantsCompletion(output);
 throw Error('Unknown completion suite');
}

export function runBrowser(args){
 assertBrowserEnvironment(process.env);
 const options=parseBrowserOptions(args);
 // The resource-recovery collector inherits and checks the same environment.
 const headless=options.suite==='resource-recovery'&&recoveryHeadless(process.env);
 const target=browserTarget(options.suite,process.platform,process.arch);
 if(!isAllowedNode(process.version)||process.execArgv.length||!target)throw Error('Selected Windows x64 (or Apple silicon for shared pixel suites) / Node '+NODE_RULE+' without extra flags required; this is '+process.version);
 // .node-version stays the repository's default Node; the gate runs on any Node the minimum admits, and only
 // requires that default to be admitted too.
 if(!isAllowedNode(fs.readFileSync(path.join(root,'.node-version'),'utf8').trim()))throw Error('The repository default Node in .node-version must be '+NODE_RULE);
 if(!path.isAbsolute(options.playwright)||!path.isAbsolute(options.output))throw Error('Absolute installed package and fresh output paths required');
 const installed=fs.realpathSync.native(options.playwright),output=path.resolve(options.output);
 const parent=path.dirname(output);
 if(!samePhysicalPath(parent,fs.realpathSync.native(parent))||fs.existsSync(output))throw Error('Output requires a canonical existing parent and absent child');
 for(const owner of [root,installed]){
  if(samePhysicalPath(owner,output))throw Error('Output overlaps an input owner');
  let inside=false;try{ownerRelativePath(owner,output);inside=true;}catch{}if(inside)throw Error('Output is inside an input owner');
 }
 const packagePin=fingerprintFile(installed,'package.json'),meta=JSON.parse(fs.readFileSync(path.join(installed,'package.json')));
 const require=createRequire(path.join(installed,'package.json')),core=path.dirname(require.resolve('playwright-core/package.json'));
 const corePin=fingerprintFile(core,'package.json'),coreMeta=JSON.parse(fs.readFileSync(path.join(core,'package.json')));
 const playwrightVersion=checkPlaywrightPackages(meta,coreMeta);
 let overlapsCore=samePhysicalPath(core,output);try{ownerRelativePath(core,output);overlapsCore=true;}catch{}if(overlapsCore)throw Error('Output overlaps the installed core');
 const selected=matrix.current.find(row=>row.id===options.suite);
 let snapshotPin=null;
 if(selected.snapshot){snapshotPin=fingerprintFile(path.dirname(options.snapshot),path.basename(options.snapshot));if(snapshotPin.sha256!==options['snapshot-sha256'])throw Error('Reviewed snapshot digest differs');}
 const pins=[fingerprintFile(root,'tools/browser-verify.mjs'),fingerprintFile(root,'tools/browser-tool-matrix.json'),fingerprintFile(root,'tools/lib/tool-versions.mjs'),fingerprintFile(root,selected.script)];
 fs.mkdirSync(output);const childOutput=path.join(output,'artifacts');
 const childArgs=[path.join(root,selected.script),'--playwright',installed,...(selected.repository?['--repository',root]:[]),...(selected.snapshot?['--snapshot',options.snapshot]:[]),...(selected.channel?['--channel',matrix.channel]:[]),'--output',childOutput];
 const started=new Date().toISOString();
 const result=spawnSync(process.execPath,childArgs,{cwd:root,windowsHide:true,encoding:'utf8',timeout:browserTimeoutForSuite(options.suite),maxBuffer:64*1024*1024});
 fs.writeFileSync(path.join(output,'stdout.log'),result.stdout??'');fs.writeFileSync(path.join(output,'stderr.log'),result.stderr??'');
 const stable=(!snapshotPin||JSON.stringify(fingerprintFile(path.dirname(options.snapshot),path.basename(options.snapshot)))===JSON.stringify(snapshotPin))&&pins.every(pin=>JSON.stringify(fingerprintFile(root,pin.path))===JSON.stringify(pin))&&JSON.stringify(fingerprintFile(installed,'package.json'))===JSON.stringify(packagePin)&&JSON.stringify(fingerprintFile(core,'package.json'))===JSON.stringify(corePin);
 let completion=null,completionError=null;try{completion=readCompletion(options.suite,childOutput,result.stdout??'',{headless,metal:target==='apple-metal'});}catch(error){completionError=error.message;}
 if(completion&&completion.playwright!==playwrightVersion){completionError='The suite recorded Playwright '+completion.playwright+', not the checked '+playwrightVersion;completion=null;}
 // Record the versions that ran, and the minimums they were admitted under.
 const report={platform:process.platform,architecture:process.arch,target,snapshot:snapshotPin,completion,completionError,schemaVersion:1,suite:options.suite,node:process.version,playwright:playwrightVersion,minimums:MINIMUMS,channel:matrix.channel,started,finished:new Date().toISOString(),exitCode:result.status,signal:result.signal,error:result.error?.message??null,inputs:pins,stable,status:!result.error&&result.status===0&&stable&&completion?'PASS':'INCOMPLETE',limits:['Only the selected suite and its recorded domain.','No phone, performance, complete engine or independent OS process-retirement acceptance.','Advanced and historical collectors retain separate obligations.']};
 fs.writeFileSync(path.join(output,'result.json'),canonicalTextBytes(JSON.stringify(report,null,2)));
 console.log(JSON.stringify(report));if(report.status!=='PASS')throw Error('Browser suite did not pass; inspect retained stdout/stderr and child artifacts');return report;
}
if(process.argv[1]&&samePhysicalPath(path.resolve(process.argv[1]),fileURLToPath(import.meta.url)))runBrowser(process.argv.slice(2));

// SPDX-License-Identifier: Apache-2.0
// Finite Node producers; source/cache verification remains the runner's authority.
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
import {types} from 'node:util';
import {createAtlasImportPlan} from '@egret/project/atlas';
import {createSpineImportPlan} from '@egret/project/spine';
import {decodeContentPng} from './png.mjs';
import {inspectFontArtifact} from '@egret/contracts/resources';
import {KTX2_ENCODER_OPTIONS,loadedKtx2Codec,readKtx2PageInfo} from './ktx2.mjs';
const require=createRequire(import.meta.url);
const {parseTree:parseJsonTree}=require('jsonc-parser');
const PNGJS_VERSION=JSON.parse(readFileSync(require.resolve('pngjs/package.json'),'utf8')).version;
const SOURCE_LIMIT=8388608,ARTIFACT_LIMIT=4194304,WORK_LIMIT=268435456,OUTPUT_LIMIT=536870912;
const signature=[137,80,78,71,13,10,26,10];
const mappings=Object.freeze({
  'egret.font':Object.freeze({kind:'font',format:'egret.font/1',reference:'none',dependency:undefined}),
  'egret.png':Object.freeze({kind:'image',format:'png/1',reference:'rgba8/1',dependency:undefined}),
  // The same PNG source as a KTX2 file of UASTC 4x4 blocks holding its 2D page, by the encoder its options name.
  'egret.ktx2-uastc':Object.freeze({kind:'image',format:'ktx2-uastc/1',reference:'rgba8/1',dependency:undefined}),
  'egret.aseprite-atlas':Object.freeze({kind:'atlas',format:'egret.atlas/1',reference:'none',dependency:'image'}),
  'egret.sequence':Object.freeze({kind:'sequence',format:'egret.sequence/1',reference:'none',dependency:'atlas'}),
  'egret.atlas-pages':Object.freeze({kind:'atlas',format:'egret.atlas-pages/1',reference:'none',dependency:'images'}),
  // Spine 4.3: the atlas text over its PNG pages, and a skeleton exported as JSON or binary over that atlas. Each is
  // kept as it was exported, once it has been read through; the runtime reads the same bytes.
  'egret.spine-atlas':Object.freeze({kind:'spine-atlas',format:'spine-atlas/4.3-1',reference:'none',dependency:'pages'}),
  'egret.spine-json':Object.freeze({kind:'spine',format:'spine-json/4.3-1',reference:'none',dependency:'spine-atlas'}),
  'egret.spine-binary':Object.freeze({kind:'spine',format:'spine-binary/4.3-1',reference:'none',dependency:'spine-atlas'}),
});
const SPINE_CORE='4.3.13',SPINE_ATLAS_LIMIT=262144,SPINE_SKELETON_LIMIT=4194304;
function fault(code,message,cause){const error=new Error(message,cause===undefined?undefined:{cause});error.code='CONTENT_IMPORT_'+code;return error;}
function exact(value,keys){
  if(value===null||typeof value!=='object'||Array.isArray(value)||![null,Object.prototype].includes(Object.getPrototypeOf(value)))return false;
  const found=Reflect.ownKeys(value);
  return found.length===keys.length&&found.every(key=>typeof key==='string'&&keys.includes(key)&&Object.hasOwn(Object.getOwnPropertyDescriptor(value,key),'value'));
}
const integer=(value,min,max)=>Number.isSafeInteger(value)&&!Object.is(value,-0)&&value>=min&&value<=max;
const text=value=>typeof value==='string'&&!/\p{Surrogate}/u.test(value);
function canonical(value){
  if(value===null||typeof value!=='object')return JSON.stringify(value);
  if(Array.isArray(value))return '['+value.map(canonical).join(',')+']';
  return '{'+Object.keys(value).sort().map(key=>JSON.stringify(key)+':'+canonical(value[key])).join(',')+'}';
}
/** Actual pinned public-package identity, never a caller assertion. */
export function getContentProducer(){
  // The producer's versions are part of every artifact's build key and of its recipe, and a PNG's bytes depend on the
  // zlib of the Node that wrote it: another Node would make other keys for the same sources, so it is refused, fonts
  // included, rather than allowed to build artifacts the project cannot match.
  if(process.versions.node!=='26.7.0'||PNGJS_VERSION!=='7.0.0'||typeof process.versions.zlib!=='string'||!process.versions.zlib)throw fault('PRODUCER','Content builds, fonts included, need Node 26.7.0 exactly and pngjs 7.0.0; this is Node '+process.versions.node+'. The producer\'s versions are part of every build key and recipe, and compressed images depend on the zlib of that Node, so another version would build artifacts the project cannot match. Use Node 26.7.0, the version package.json pins.');
  return Object.freeze({nodeVersion:process.versions.node,pngjsVersion:PNGJS_VERSION,zlibVersion:process.versions.zlib});
}
function admitEntry(entry){
  const actual=getContentProducer();
  if(!entry||!exact(entry.importer,['id','version'])||entry.importer.version!=='1.0.0'||!Object.hasOwn(mappings,entry.importer.id))throw fault('INPUT','Content importer must be one of the registered 1.0.0 producers.');
  const mapping=mappings[entry.importer.id],settings=entry.settings;
  if(entry.resourceKind!==mapping.kind||entry.artifactFormatVersion!==mapping.format||!exact(settings,['recipeSchemaVersion','options','producer','outputFormatVersion','referenceFormatVersion'])||settings.recipeSchemaVersion!==1||settings.outputFormatVersion!==mapping.format||settings.referenceFormatVersion!==mapping.reference||!exact(settings.producer,['nodeVersion','pngjsVersion','zlibVersion'])||Object.keys(actual).some(key=>settings.producer[key]!==actual[key]))throw fault('INPUT','Content kind, artifact format, settings envelope and actual producer identity must match the selected finite importer.');
  const ktx2=entry.importer.id==='egret.ktx2-uastc';
  if(ktx2&&(!exact(settings.options,Object.keys(KTX2_ENCODER_OPTIONS))||canonical(settings.options)!==canonical(KTX2_ENCODER_OPTIONS)))throw fault('INPUT','A KTX2 entry is built by the encoder its options name, and this tool has Basis Universal '+KTX2_ENCODER_OPTIONS.basisUniversalVersion+' (encoder wasm '+KTX2_ENCODER_OPTIONS.encoderWasmSha256+') at UASTC quality '+KTX2_ENCODER_OPTIONS.uastcQuality+', effort level '+KTX2_ENCODER_OPTIONS.uastcEffortLevel+' and Zstd level '+KTX2_ENCODER_OPTIONS.zstdLevel+'.');
  if(ktx2?false:mapping.kind==='font'?(!exact(settings.options,['family','flavor'])||!text(settings.options.family)||!settings.options.family.length||settings.options.family.length>256||/[\u0000-\u001f\u007f]/u.test(settings.options.family)||!['truetype','opentype'].includes(settings.options.flavor)):mapping.dependency==='images'?!exact(settings.options,[]):mapping.kind==='spine-atlas'?!spinePageNames(settings.options):mapping.kind==='spine'?!exact(settings.options,['coreVersion'])||settings.options.coreVersion!==SPINE_CORE:mapping.kind==='atlas'?!exact(settings.options,['pageName'])||!text(settings.options.pageName)||!settings.options.pageName:!exact(settings.options,[]))throw fault('INPUT','Only the finite importer options are supported.');
  if(!Array.isArray(entry.dependencies)||(mapping.dependency==='images'?!integer(entry.dependencies.length,1,16):mapping.dependency==='pages'?entry.dependencies.length!==settings.options.pageNames.length:entry.dependencies.length!==(mapping.dependency?1:0)))throw fault('INPUT','Content importer requires its exact declared dependency count.');
  return mapping;
}
function spinePageNames(options){
  if(!exact(options,['coreVersion','pageNames'])||options.coreVersion!==SPINE_CORE||!Array.isArray(options.pageNames)||!integer(options.pageNames.length,1,16))return false;
  const names=options.pageNames;
  return new Set(names).size===names.length&&names.every(name=>text(name)&&name.length>0&&name.length<=255&&!/[\u0000-\u001f\u007f]/u.test(name));
}
const typedPrototype=Object.getPrototypeOf(Uint8Array.prototype);
const backingGetter=Object.getOwnPropertyDescriptor(typedPrototype,'buffer').get;
const offsetGetter=Object.getOwnPropertyDescriptor(typedPrototype,'byteOffset').get;
const lengthGetter=Object.getOwnPropertyDescriptor(typedPrototype,'byteLength').get;
const backingLengthGetter=Object.getOwnPropertyDescriptor(ArrayBuffer.prototype,'byteLength').get;
const resizableGetter=Object.getOwnPropertyDescriptor(ArrayBuffer.prototype,'resizable').get;
const detachedGetter=Object.getOwnPropertyDescriptor(ArrayBuffer.prototype,'detached').get;
function view(value){
  try{
    if(!types.isUint8Array(value))throw new TypeError('Uint8Array required.');
    const backing=Reflect.apply(backingGetter,value,[]);Reflect.apply(backingLengthGetter,backing,[]);
    if(Reflect.apply(resizableGetter,backing,[])||Reflect.apply(detachedGetter,backing,[]))throw new TypeError('Fixed attached owned bytes required.');
    return Buffer.from(backing,Reflect.apply(offsetGetter,value,[]),Reflect.apply(lengthGetter,value,[]));
  }catch(cause){throw fault('INPUT','Content bytes must be a Uint8Array over a fixed attached ArrayBuffer.',cause);}
}
function header(bytes){
  if(bytes.length<33||signature.some((n,i)=>bytes[i]!==n)||bytes.readUInt32BE(8)!==13||![73,72,68,82].every((value,index)=>bytes[12+index]===value))return undefined;
  const width=bytes.readUInt32BE(16),height=bytes.readUInt32BE(20),color=bytes[25];
  if(!width||!height||bytes[24]!==8||![2,6].includes(color)||bytes[26]!==0||bytes[27]!==0||bytes[28]!==0)return undefined;
  if(width>4096||height>4096||width*height>4194304)throw fault('LIMIT','PNG exceeds the admitted 4096 edge or 4194304 pixel bound.');
  return {width,height,scanlineBytes:height*(1+width*(color===2?3:4)),rgbaBytes:width*height*4};
}
function dependencyFor(entry,dependencies,mapping){
  if(!Array.isArray(dependencies)||dependencies.length!==entry.dependencies.length)throw fault('INPUT','Dependency records must exactly match the admitted ordered dependencies.');
  if(!mapping.dependency)return undefined;
  const dependency=dependencies[0];
  if(!exact(dependency,['entry','outputs'])||dependency.entry?.id!==entry.dependencies[0]||admitEntry(dependency.entry).kind!==mapping.dependency||!Array.isArray(dependency.outputs))throw fault('INPUT','Dependency identity, kind and ordinal must match the admitted entry.');
  const outputs=dependency.outputs,roles=mapping.dependency==='image'?['primary','rgba']:['primary'];
  if(outputs.length!==roles.length||roles.some(name=>outputs.filter(o=>o?.name===name).length!==1))throw fault('INPUT','Dependency must supply its exact intrinsic output roles.');
  for(const output of outputs){
    const expected=output.name==='rgba'?'application/octet-stream':mapping.dependency==='image'?(dependency.entry.importer.id==='egret.ktx2-uastc'?'image/ktx2':'image/png'):mapping.dependency==='spine-atlas'?'text/plain':'application/json';
    if(!exact(output,['name','mediaType','bytes'])||output.mediaType!==expected)throw fault('INPUT','Dependency output media type or shape is invalid.');
    view(output.bytes);
  }
  return dependency;
}
/** A page's size from its image dependency: the PNG header, or the KTX2 header, which keeps the picture's own size. */
function pageSize(dependency,primary){
  if(dependency.entry.importer.id!=='egret.ktx2-uastc')return header(primary);
  const info=readKtx2PageInfo(primary);return {width:info.width,height:info.height,rgbaBytes:info.width*info.height*4};
}
function provenance(value){
  if(!value||!['origin','license','notice'].every(key=>text(value[key])))throw fault('PROFILE','Atlas metadata and page require actual origin, license and notice provenance strings.');
  return {origin:value.origin,license:value.license,notice:value.notice,...(value.sha256===undefined?{}:{sha256:value.sha256})};
}
function decodeText(bytes){
  if(bytes.length>ARTIFACT_LIMIT)throw fault('LIMIT','Atlas metadata and intrinsic artifacts are limited to 4 MiB.');
  try{return new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes);}catch(cause){throw fault('PROFILE','Metadata requires valid UTF-8 text.',cause);}
}
function artifact(value,remainingOutputBytes){
  const bytes=Buffer.from(canonical(value),'utf8');
  if(bytes.length>ARTIFACT_LIMIT||bytes.length>remainingOutputBytes)throw fault('LIMIT','Canonical content artifact exceeds its 4 MiB or remaining output budget.');
  return {outputs:[{name:'primary',mediaType:'application/json',bytes}],scanlineBytes:0};
}
function validLayout(layout,width,height){return exact(layout,['sourceWidth','sourceHeight','trimX','trimY','packedRotation'])&&integer(layout.sourceWidth,1,65535)&&integer(layout.sourceHeight,1,65535)&&integer(layout.trimX,0,65535)&&integer(layout.trimY,0,65535)&&layout.trimX+width<=layout.sourceWidth&&layout.trimY+height<=layout.sourceHeight&&layout.packedRotation===0;}
function validFrame(frame,width,height,sequence){
  return exact(frame,sequence?['x','y','width','height','durationSeconds','layout']:['name','x','y','width','height','layout'])&&integer(frame.x,0,width)&&integer(frame.y,0,height)&&integer(frame.width,1,width)&&integer(frame.height,1,height)&&frame.x+frame.width<=width&&frame.y+frame.height<=height&&validLayout(frame.layout,frame.width,frame.height);
}
function parseAtlas(bytes){
  let value,source;
  try{source=decodeText(bytes);value=JSON.parse(source);}catch(cause){if(cause?.code==='CONTENT_IMPORT_LIMIT')throw cause;throw fault('PROFILE','Atlas dependency must contain canonical egret.atlas/1 JSON.',cause);}
  const invalid=()=>{throw fault('PROFILE','Atlas dependency must contain the exact bounded normalized atlas and sequence schema.');};
  if(!exact(value,['format','pageDependency','width','height','frames','sequenceInput'])||value.format!=='egret.atlas/1'||value.pageDependency!==0||!integer(value.width,1,4096)||!integer(value.height,1,4096)||value.width*value.height>4194304||!Array.isArray(value.frames)||!integer(value.frames.length,1,1024)||!exact(value.sequenceInput,['atlasWidth','atlasHeight','frames'])||value.sequenceInput.atlasWidth!==value.width||value.sequenceInput.atlasHeight!==value.height||!Array.isArray(value.sequenceInput.frames)||value.sequenceInput.frames.length!==value.frames.length)invalid();
  const names=new Set();let nameUnits=0,total=0;const first=value.frames[0]?.layout;
  for(let index=0;index<value.frames.length;index++){
    const frame=value.frames[index],sequence=value.sequenceInput.frames[index];
    if(!validFrame(frame,value.width,value.height,false)||!validFrame(sequence,value.width,value.height,true)||!text(frame.name)||!frame.name||frame.name.length>128||Buffer.byteLength(frame.name)>1024||names.has(frame.name))invalid();
    names.add(frame.name);nameUnits+=frame.name.length;if(nameUnits>32768)invalid();
    if(frame.layout.sourceWidth!==first.sourceWidth||frame.layout.sourceHeight!==first.sourceHeight||['x','y','width','height'].some(key=>frame[key]!==sequence[key])||canonical(frame.layout)!==canonical(sequence.layout))invalid();
    const duration=sequence.durationSeconds,milliseconds=Math.round(duration*1000),next=total+duration;
    if(typeof duration!=='number'||!Number.isFinite(duration)||!integer(milliseconds,1,65535)||duration!==milliseconds/1000||!Number.isFinite(next)||next<=total)invalid();
    total=next;
  }
  if(canonical(value)!==source)invalid();
  return value;
}

/** Strict authored JSON with duplicate-key refusal; no source normalization. */
function authoredAtlasPages(source){
  const textValue=decodeText(source),errors=[];let tree,value;
  try{tree=parseJsonTree(textValue,errors,{allowTrailingComma:false,disallowComments:true});value=JSON.parse(textValue);}catch(cause){throw fault('PROFILE','Invalid authored atlas-pages JSON.',cause);}
  if(!tree||errors.length)throw fault('PROFILE','Invalid authored atlas-pages JSON.');
  let nodes=0;function visit(node,depth){if(++nodes>524288||depth>64)throw fault('LIMIT','Atlas-pages source structure exceeds limits.');if(node.type==='object'){const keys=new Set();for(const property of node.children??[]){const key=property.children?.[0]?.value;if(keys.has(key))throw fault('PROFILE','Duplicate JSON property in atlas-pages source.');keys.add(key);}}for(const child of node.children??[])visit(child,depth+1);}visit(tree,0);return value;
}
function buildAtlasPages(entry,source,dependencies,remainingOutputBytes){
  if(source.length>ARTIFACT_LIMIT)throw fault('LIMIT','Atlas-pages source exceeds4MiB.');
  const value=authoredAtlasPages(source),invalid=()=>{throw fault('PROFILE','Atlas-pages requires bounded named pages and trimmed/rotated frame metadata.');};
  if(!exact(value,['format','pages'])||value.format!=='egret.atlas-pages-source/1'||!Array.isArray(value.pages)||value.pages.length!==entry.dependencies.length
    ||!Array.isArray(dependencies)||dependencies.length!==entry.dependencies.length)invalid();
  const pages=[],pageNames=new Set();let total=0,units=0;
  const validName=name=>text(name)&&name.length>0&&name.length<=128&&!/[\u0000-\u001f\u007f]/u.test(name);
  for(let index=0;index<value.pages.length;index++){
    const page=value.pages[index];if(!exact(page,['name','frames'])||!validName(page.name)||pageNames.has(page.name)||!Array.isArray(page.frames)||!integer(page.frames.length,1,1024))invalid();
    pageNames.add(page.name);total+=page.frames.length;units+=page.name.length;if(total>8192)invalid();
    const dependency=dependencyFor({...entry,dependencies:[entry.dependencies[index]]},[dependencies[index]],{dependency:'image'});
    const primary=view(dependency.outputs.find(output=>output.name==='primary').bytes),rgba=view(dependency.outputs.find(output=>output.name==='rgba').bytes),dimensions=pageSize(dependency,primary);
    if(primary.length>SOURCE_LIMIT||!dimensions||rgba.length!==dimensions.rgbaBytes)throw fault('INPUT','Atlas page must be the exact verified PNG or KTX2 dependency with its RGBA reference.');
    const names=new Set(),frames=[];let pageNameUnits=0;
    for(const frame of page.frames){
      if(!exact(frame,['name','x','y','width','height','layout'])||!validName(frame.name)||names.has(frame.name)||!integer(frame.x,0,dimensions.width)||!integer(frame.y,0,dimensions.height)
        ||!integer(frame.width,1,dimensions.width)||!integer(frame.height,1,dimensions.height)||frame.x+frame.width>dimensions.width||frame.y+frame.height>dimensions.height)invalid();
      names.add(frame.name);units+=frame.name.length;pageNameUnits+=frame.name.length;if(units>262144||pageNameUnits>32768)invalid();const layout=frame.layout;
      if(!exact(layout,['sourceWidth','sourceHeight','trimX','trimY','packedRotation'])||!integer(layout.sourceWidth,1,65535)||!integer(layout.sourceHeight,1,65535)||!integer(layout.trimX,0,65535)||!integer(layout.trimY,0,65535)||(layout.packedRotation!==0&&layout.packedRotation!==90))invalid();
      if(layout.trimX+(layout.packedRotation===90?frame.height:frame.width)>layout.sourceWidth||layout.trimY+(layout.packedRotation===90?frame.width:frame.height)>layout.sourceHeight)invalid();
      frames.push({name:frame.name,x:frame.x,y:frame.y,width:frame.width,height:frame.height,layout:{...layout}});
    }
    pages.push({name:page.name,pageDependency:index,width:dimensions.width,height:dimensions.height,frames});
  }
  return artifact({format:'egret.atlas-pages/1',pages},remainingOutputBytes);
}

const spineProvenance=value=>{try{return provenance(value);}catch(cause){throw fault('SPINE','A Spine source requires origin, license and notice provenance strings.',cause);}};
function spineRefused(what,result){
  const first=result.diagnostics.find(d=>d.severity==='error')??result.diagnostics[0];
  return fault('SPINE',what+' was refused by the Spine 4.3 reader: '+first.code+(first.pointer?' at '+first.pointer:'')+' ('+first.message+')',result.diagnostics);
}
/** The atlas, read with a skeleton of one bone so that only the atlas and its pages are judged. */
const ATLAS_PROBE=JSON.stringify({skeleton:{spine:SPINE_CORE},bones:[{name:'root'}]});
function spinePlan(entry,skeletonText,atlasEntry,atlasText){
  const names=atlasEntry.settings.options.pageNames;
  return createSpineImportPlan({
    skeleton:{id:entry.id,text:skeletonText,provenance:spineProvenance(entry.provenance)},
    atlas:{id:atlasEntry.id,text:atlasText,provenance:spineProvenance(atlasEntry.provenance)},
    pages:names.map((pageName,index)=>({pageName,assetId:atlasEntry.dependencies[index],provenance:spineProvenance(atlasEntry.provenance)}))
  });
}
function buildSpineAtlas(entry,source,dependencies,remainingOutputBytes){
  if(source.length>SPINE_ATLAS_LIMIT||source.length>remainingOutputBytes)throw fault('LIMIT','A Spine atlas is limited to 256 KiB.');
  if(!Array.isArray(dependencies)||dependencies.length!==entry.dependencies.length)throw fault('INPUT','Dependency records must exactly match the admitted ordered dependencies.');
  const atlasText=decodeText(source),result=spinePlan({id:'atlas-probe',provenance:entry.provenance},ATLAS_PROBE,entry,atlasText);
  if(!result.ok)throw spineRefused('The Spine atlas',result);
  const names=entry.settings.options.pageNames;
  if(result.value.pages.length!==names.length)throw fault('SPINE','The Spine atlas must declare exactly the named pages.');
  for(const page of result.value.pages){
    const index=names.indexOf(page.name);
    const dependency=dependencyFor({...entry,dependencies:[entry.dependencies[index]]},[dependencies[index]],{dependency:'image'});
    const primary=view(dependency.outputs.find(output=>output.name==='primary').bytes),dimensions=header(primary);
    if(!dimensions)throw fault('INPUT','A Spine atlas page must be a verified PNG dependency.');
    // A page whose size the export wrote differs from its picture would map every region onto the wrong pixels.
    if(page.width!==0&&page.height!==0&&(page.width!==dimensions.width||page.height!==dimensions.height))throw fault('SPINE','Spine atlas page '+page.name+' is '+page.width+'x'+page.height+' but its image is '+dimensions.width+'x'+dimensions.height+'.');
  }
  return {outputs:[{name:'primary',mediaType:'text/plain',bytes:new Uint8Array(source)}],scanlineBytes:0};
}
/** The editor version a Spine binary was exported by: after the 8-byte hash, a string counted by a varint plus one. */
function spineBinaryVersion(bytes){
  let at=8,length=0,shift=0,byte;
  do{if(at>=bytes.length||shift>28)return undefined;byte=bytes[at++];length|=(byte&127)<<shift;shift+=7;}while(byte&128);
  if(length<2||length>33||at+length-1>bytes.length)return undefined;
  try{return new TextDecoder('utf-8',{fatal:true}).decode(bytes.subarray(at,at+length-1));}catch{return undefined;}
}
function buildSpineSkeleton(entry,source,dependency,remainingOutputBytes){
  if(source.length>SPINE_SKELETON_LIMIT||source.length>remainingOutputBytes)throw fault('LIMIT','A Spine skeleton is limited to 4 MiB.');
  const atlasEntry=dependency.entry,atlasText=decodeText(view(dependency.outputs[0].bytes));
  if(entry.importer.id==='egret.spine-binary'){
    const version=spineBinaryVersion(source);
    if(version===undefined||!/^4\.3\.\d+$/u.test(version))throw fault('SPINE','A Spine binary must be exported by a 4.3 release; this one reads '+(version===undefined?'no version':JSON.stringify(version))+'.');
    const result=spinePlan({id:entry.id,provenance:entry.provenance},ATLAS_PROBE,atlasEntry,atlasText);
    if(!result.ok)throw spineRefused('The Spine atlas',result);
    return {outputs:[{name:'primary',mediaType:'application/octet-stream',bytes:new Uint8Array(source)}],scanlineBytes:0};
  }
  const result=spinePlan(entry,decodeText(source),atlasEntry,atlasText);
  if(!result.ok)throw spineRefused('The Spine skeleton',result);
  return {outputs:[{name:'primary',mediaType:'application/json',bytes:new Uint8Array(source)}],scanlineBytes:0};
}

/** Synchronous owned intrinsic bytes; PNG work charges both bounded decompressions. */
export function buildContentResource(entry,sourceBytes,dependencies,{remainingScanlineBytes=WORK_LIMIT,remainingOutputBytes=OUTPUT_LIMIT}={}){
  const mapping=admitEntry(entry),source=view(sourceBytes);
  if(!integer(remainingScanlineBytes,0,WORK_LIMIT)||!integer(remainingOutputBytes,0,OUTPUT_LIMIT))throw fault('LIMIT','Remaining content work/output budgets must be bounded nonnegative safe integers.');
  if(mapping.dependency==='images'){
    if(new Set(entry.dependencies).size!==entry.dependencies.length||entry.dependencies.some(id=>typeof id!=='string'||!id))throw fault('INPUT','Atlas page dependencies must be distinct resource IDs.');
    return buildAtlasPages(entry,source,dependencies,remainingOutputBytes);
  }
  if(mapping.dependency==='pages'){
    if(new Set(entry.dependencies).size!==entry.dependencies.length||entry.dependencies.some(id=>typeof id!=='string'||!id))throw fault('INPUT','Atlas page dependencies must be distinct resource IDs.');
    return buildSpineAtlas(entry,source,dependencies,remainingOutputBytes);
  }
  const dependency=dependencyFor(entry,dependencies,mapping);
  if(mapping.kind==='spine')return buildSpineSkeleton(entry,source,dependency,remainingOutputBytes);
  if(mapping.kind==='font'){
    if(source.length>33554432||source.length>remainingOutputBytes)throw fault('LIMIT','Font source/output exceeds the declared budget.');
    let info;try{info=inspectFontArtifact(source);}catch(cause){throw fault('FONT','Standalone SFNT admission refused.',cause);}
    if(info.format!==entry.settings.options.flavor)throw fault('FONT','Declared SFNT flavor differs.');
    return {outputs:[{name:'primary',mediaType:info.format==='truetype'?'font/ttf':'font/otf',bytes:new Uint8Array(source)}],scanlineBytes:0};
  }
  if(mapping.kind==='image'){
    // A KTX2 entry decodes the same PNG; its primary output, the encoded file, is counted once it is made.
    const ktx2=entry.importer.id==='egret.ktx2-uastc',kept=ktx2?0:source.length;
    if(source.length>SOURCE_LIMIT)throw fault('LIMIT','PNG encoded source exceeds 8 MiB.');
    const reserved=header(source);
    if(reserved&&(2*reserved.scanlineBytes>remainingScanlineBytes||kept+reserved.rgbaBytes>remainingOutputBytes))throw fault('LIMIT','PNG two-pass scanline work or complete primary/RGBA output exceeds the remaining budget.');
    const codec=ktx2?loadedKtx2Codec():undefined;
    if(ktx2&&!codec)throw fault('KTX2','A KTX2 entry needs the encoder loaded first: await loadKtx2Codec() from tools/content/ktx2.mjs.');
    const decoded=decodeContentPng(source),work=2*decoded.scanlineBytes;
    if(work>remainingScanlineBytes||kept+decoded.rgba.length>remainingOutputBytes)throw fault('LIMIT','PNG decoded work or output exceeds the remaining budget.');
    if(!ktx2)return {outputs:[{name:'primary',mediaType:'image/png',bytes:new Uint8Array(source)},{name:'rgba',mediaType:'application/octet-stream',bytes:decoded.rgba}],scanlineBytes:work};
    const file=codec.encode(decoded.width,decoded.height,decoded.rgba);
    if(file.length+decoded.rgba.length>remainingOutputBytes)throw fault('LIMIT','KTX2 file and RGBA output exceed the remaining budget.');
    return {outputs:[{name:'primary',mediaType:'image/ktx2',bytes:file},{name:'rgba',mediaType:'application/octet-stream',bytes:decoded.rgba}],scanlineBytes:work};
  }
  if(source.length>ARTIFACT_LIMIT)throw fault('LIMIT','Atlas and sequence metadata sources are limited to 4 MiB.');
  if(mapping.kind==='atlas'){
    const primary=view(dependency.outputs.find(o=>o.name==='primary').bytes),rgba=view(dependency.outputs.find(o=>o.name==='rgba').bytes),dimensions=pageSize(dependency,primary);
    if(primary.length>SOURCE_LIMIT||!dimensions||rgba.length!==dimensions.rgbaBytes)throw fault('INPUT','Image dependency must contain a bounded PNG or KTX2 header and exact owned RGBA reference length.');
    const result=createAtlasImportPlan({profile:'aseprite-json-array-1.3.18.6-v1',source:{id:'metadata',text:decodeText(source),provenance:provenance(entry.provenance)},page:{pageName:entry.settings.options.pageName,assetId:'page0',width:dimensions.width,height:dimensions.height,provenance:provenance(dependency.entry.provenance)}});
    if(!result.ok)throw fault('PROFILE','Atlas metadata was refused by the supported Aseprite planner: '+result.diagnostics[0].code,result);
    return artifact({format:'egret.atlas/1',pageDependency:0,width:dimensions.width,height:dimensions.height,frames:result.value.spriteSheetFrames,sequenceInput:result.value.sequenceInput},remainingOutputBytes);
  }
  if(!entry.source||!dependency.entry.source||entry.source.id!==dependency.entry.source.id||entry.source.sha256!==dependency.entry.source.sha256||entry.source.byteLength!==dependency.entry.source.byteLength)throw fault('INPUT','Sequence and atlas must reference the same verified metadata source identity and digest.');
  const atlas=parseAtlas(view(dependency.outputs[0].bytes));
  return artifact({format:'egret.sequence/1',atlasDependency:0,sequenceInput:atlas.sequenceInput},remainingOutputBytes);
}

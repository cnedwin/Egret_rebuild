// SPDX-License-Identifier: Apache-2.0
import {copyImageData2DPixels,createAssetRef,createAssetType,createTexture,isTexture} from '@egret/engine';
import {createPointerInput,createKeyboardInput} from '@egret/engine/input';
import {createUiSemantics} from '@egret/engine/ui/semantics';
import {createNativeAtlasLabels} from './native-atlas-labels.mjs';

let hostId=0;
const same=(a,b)=>a.length===b.length&&a.every((value,index)=>value===b[index]);
function pathName(name) {
  if(typeof name!=='string'||!name||name.length>1024||name.includes('\\')||name.includes(':')||
    /[\x00-\x1f\x7f]/.test(name)||name.split('/').some(part=>!part||part==='.'||part==='..'))
    throw TypeError('Expected a manifest-relative native image path');
  return name;
}
function plan(value) {
  if(!value||![value.width,value.height].every(n=>Number.isInteger(n)&&n>0&&n<=4096)||
    !Number.isFinite(value.scale)||value.scale<=0||!value.safe||
    !['x','y','width','height'].every(key=>Number.isFinite(value.safe[key]))||
    value.safe.x<0||value.safe.y<0||value.safe.width<0||value.safe.height<0||
    value.safe.x+value.safe.width>value.width+1e-6||value.safe.y+value.safe.height>value.height+1e-6)
    throw TypeError('Expected a native logical screen plan');
  return Object.freeze({...value,safe:Object.freeze({...value.safe})});
}

/**
 * Native source-compatible pieces of the Egret overlay game. The real platform
 * supplies logical screen projection and contacts; there are no DOM/canvas
 * stand-ins. The caller still coordinates World3D, frame and startup ownership.
 */
export function createNativeUiHost({engine,host,screen,scope,
  clock=()=>performance.now(),firstImageSlot=192,lastImageSlot=223,labelOptions={}}={}) {
  if(!engine?.assets||typeof engine.createScope!=='function'||!host?.signal||!host.raster||
    typeof host.assets?.readChunks!=='function'||typeof host.images?.decode!=='function'||
    !Number.isInteger(firstImageSlot)||!Number.isInteger(lastImageSlot)||
    firstImageSlot<1||lastImageSlot>255||firstImageSlot>lastImageSlot||
    typeof clock!=='function'||!Number.isFinite(clock()))
    throw TypeError('Native UI services unavailable');
  if(host.signal.aborted)throw host.signal.reason;
  const firstLabelSlot=labelOptions.firstSlot??224,lastLabelSlot=labelOptions.lastSlot??255;
  if(firstImageSlot<=lastLabelSlot&&lastImageSlot>=firstLabelSlot)throw RangeError('Native UI page ranges overlap');
  let current=plan(screen),frame=Object.freeze({width:current.width,height:current.height}),
    revision=0,closed=false,interactive=true,merged=Object.freeze([]);
  const sessions=new Map(),listeners=new Set(),resident=new Map(),byTexture=new WeakMap(),bySource=new Map(),references=new Map();
  const scopeCreated=scope===undefined;
  scope??=engine.createScope();
  if(!scope?.signal)throw TypeError('Native UI requires an engine Scope');
  if(scope.signal.aborted)throw scope.signal.reason;
  let atlas,pointer,keyboard,semantics;
  try {
    atlas=createNativeAtlasLabels({...labelOptions,engine,scope,raster:host.raster});
    pointer=createPointerInput({engine,scope,width:frame.width,height:frame.height,size:()=>frame});
    keyboard=createKeyboardInput({engine,scope});
    semantics=createUiSemantics();
  } catch(error) {
    for(const resource of [atlas,pointer,keyboard,semantics,scopeCreated?scope:undefined])
      try{resource?.dispose();}catch{/* Preserve the initial admission failure. */}
    throw error;
  }
  const imageType=createAssetType('egret.native.ui.image.'+(++hostId),isTexture);
  const check=()=>{
    if(host.signal.aborted)throw host.signal.reason;
    if(scope.signal.aborted)throw scope.signal.reason;
    if(closed)throw Error('Native UI host closed');
  };
  const stopPointer=pointer.observe(({kind,contact})=>{
    if((kind==='end'||kind==='cancel')&&sessions.get(contact.session.pointerId)===contact.session)
      sessions.delete(contact.session.pointerId);
  });
  function slot() {
    for(let id=firstImageSlot;id<=lastImageSlot;id++)if(!resident.has(id))return id;
    throw RangeError('Native UI image slot budget reached');
  }
  async function read(name,signal) {
    check();
    const chunks=[];let length=0;
    for await(const bytes of host.assets.readChunks(name,signal)) {
      check();
      if(!(bytes instanceof Uint8Array)||!bytes.length||bytes.length>16*1024*1024-length)
        throw RangeError('Native UI encoded image exceeds 16 MiB');
      chunks.push(bytes);length+=bytes.length;
    }
    if(!length)throw Error('Native UI encoded image is empty');
    const result=new Uint8Array(length);let offset=0;
    for(const bytes of chunks){result.set(bytes,offset);offset+=bytes.length;}
    return result;
  }
  engine.assets.register(imageType,{
    async load(ref,context) {
      const name=references.get(ref.id);
      if(!name)throw Error('Unowned native UI texture');
      const bytes=await read(name,context.signal);check();
      if(context.signal.aborted)throw context.signal.reason;
      const image=host.images.decode(bytes,context.signal);check();
      if(context.signal.aborted)throw context.signal.reason;
      if(!image||!Number.isInteger(image.width)||!Number.isInteger(image.height)||
        image.width<1||image.height<1||image.width>4096||image.height>4096||image.width*image.height>4194304)
        throw RangeError('Invalid native UI texture dimensions');
      let entry=bySource.get(image);
      if(!entry) {
        const occupied=[...resident.values()].reduce((total,page)=>total+page.width*page.height*4,0);
        if(occupied+image.width*image.height*4>24*1024*1024)throw RangeError('Native UI image byte budget reached');
        const id=slot(),page=Object.freeze({slot:id,source:image,width:image.width,height:image.height,
          pixels:()=>copyImageData2DPixels(image)});
        entry={page,refs:0};
      }
      const texture=createTexture(image);
      if(!entry.refs) {resident.set(entry.page.slot,entry.page);bySource.set(image,entry);}
      entry.refs++;byTexture.set(texture,entry);
      return texture;
    },
    dispose(texture) {
      const entry=byTexture.get(texture);
      if(entry&&--entry.refs===0) {
        const {page}=entry;
        if(resident.get(page.slot)===page)resident.delete(page.slot);
        if(bySource.get(page.source)===entry)bySource.delete(page.source);
      }
      byTexture.delete(texture);texture.dispose();
    }
  });
  async function loadTexture(name) {
    check();name=pathName(name);
    if(!references.has(name)&&references.size>=2048)throw RangeError('Native UI image reference limit reached');
    references.set(name,name);
    const lease=await engine.assets.acquire(createAssetRef(imageType,name),{signal:scope.signal});
    if(closed||host.signal.aborted||scope.signal.aborted){lease.release();check();}
    return scope.use(lease);
  }
  function resize(value) {
    check();
    const next=plan(value);
    if(JSON.stringify(next)===JSON.stringify(current))return false;
    // Old logical sessions never continue through a changed projection.
    pointer.cancelAll('viewport');sessions.clear();keyboard.cancel('blur');
    pointer.setViewportRevision(++revision);
    current=next;frame=Object.freeze({width:next.width,height:next.height});
    for(const listener of [...listeners])listener(next);
    return true;
  }
  function input(event) {
    if(closed||!interactive||!event||!Number.isSafeInteger(event.id)||event.id<1||
      !['down','move','up','cancel'].includes(event.type)||!Number.isFinite(event.x)||!Number.isFinite(event.y))
      return false;
    const session=sessions.get(event.id),type=event.pointerType??'touch';
    if(!['mouse','touch','pen'].includes(type))return false;
    const sample={globalX:event.x,globalY:event.y,buttons:event.buttons??(event.type==='up'?0:1),
      timestamp:event.timestamp??clock()};
    if(event.type==='down') {
      if(session)return false;
      const admitted=pointer.begin({...sample,pointerId:event.id,pointerType:type});
      if(admitted)sessions.set(event.id,admitted);
      return Boolean(admitted);
    }
    if(!session||session.pointerType!==type)return false;
    if(event.type==='move')return pointer.move(session,sample);
    sessions.delete(event.id);
    return event.type==='up'?pointer.end(session,sample):pointer.cancel(session,'pointercancel');
  }
  function setInteractive(active) {
    check();if(typeof active!=='boolean')throw TypeError('Expected native UI interactive state');
    if(interactive===active)return;
    interactive=active;pointer.setInteractive(active);keyboard.setInteractive(active);
    if(!active)sessions.clear();
  }
  function currentPages() {
    check();
    const next=[...resident.values(),...atlas.pages].sort((a,b)=>a.slot-b.slot);
    if(!same(next,merged))merged=Object.freeze(next);
    return merged;
  }
  function dispose() {
    if(closed)return;closed=true;
    host.signal.removeEventListener('abort',dispose);
    scope.signal.removeEventListener('abort',dispose);
    stopPointer();sessions.clear();listeners.clear();
    const failures=[];
    for(const resource of [atlas,pointer,keyboard,semantics,scope])
      try{resource.dispose();}catch(error){failures.push(error);}
    references.clear();resident.clear();bySource.clear();merged=Object.freeze([]);
    if(failures.length)throw new AggregateError(failures,'Native UI disposal failed');
  }
  check();
  host.signal.addEventListener('abort',dispose,{once:true});
  scope.signal.addEventListener('abort',dispose,{once:true});
  const game=Object.freeze({engine,scope,stage:engine.stage,pointer,keyboard,semantics,
    get frame(){return frame;},get screen(){return current;},
    onScreenChange(listener) {
      check();if(typeof listener!=='function')throw TypeError('Expected native screen observer');
      listeners.add(listener);return ()=>listeners.delete(listener);
    },
    createAtlasLabel:atlas.createAtlasLabel,loadTexture
  });
  return Object.freeze({game,input,resize,setInteractive,currentPages,dispose,
    capture(clearColor=0,transparent=true) {
      check();
      return engine.captureSharedFrame({width:frame.width,height:frame.height,clearColor,
        clearAlpha:transparent?0:1,outputAlpha:transparent?'premultiplied':'opaque'});
    },
    dispatchKey(type,sample) {
      if(closed||!interactive)return false;
      if(type==='down')return keyboard.keyDown(sample);
      if(type==='up')return keyboard.keyUp(sample);
      return false;
    },
    snapshot:()=>Object.freeze({closed,revision,interactive,contacts:sessions.size,imagePages:resident.size,labels:atlas.snapshot()})
  });
}

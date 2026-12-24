// SPDX-License-Identifier: Apache-2.0
import {CancellationController} from '@egret/engine';
import {encodeProjectFrame} from './project-frame.mjs';

export const LAYER_BAKE=0x314b424c,LAYER_RELEASE=0x314c524c,LAYER_FRAME=0x3152464c,LAYER_WORLD_HUD=0x3252464c;
const HEADER=24,ROW=72,MAX_FRAME=24+4096*88,LIMIT=8388608;
export const NATIVE_LAYER_LIMITS=Object.freeze({handles:512,placements:512,edge:2048,bytes:32*1024*1024,recoveryBytes:16*1024*1024});
const bakeFormats=new Set([0x32524745,0x33524745,0x35524745,0x37524745]);
const foregroundFormats=new Set([0x32524745,0x33524745,0x34524745,0x35524745,0x36524745,0x37524745,0x38524745]);
const view=bytes=>new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
const refusal=reason=>new Error('Native static layer: '+reason);
function uint(value,empty=false){if(!Number.isInteger(value)||value<(empty?0:1)||value>0xffffffff)throw refusal('invalid identity');return value;}
function frameHeader(packet,formats){
  if(!(packet instanceof Uint8Array)||packet.byteLength<HEADER||packet.byteLength>MAX_FRAME||!formats.has(view(packet).getUint32(0,true)))
    throw refusal('ordinary 2D project frame required');
  return view(packet);
}
function rectangle(row){
  if(!row||typeof row!=='object')throw refusal('invalid placement rectangle');
  const rect=[row.x,row.y,row.width,row.height];
  if(!rect.every(n=>typeof n==='number'&&Number.isFinite(Math.fround(n))))throw refusal('invalid placement rectangle');
  const [x,y,width,height]=rect.map(Math.fround);
  if(width<=0||height<=0||[x,y,width,height,x+width,y+height].some(n=>Math.abs(n)>LIMIT))throw refusal('invalid placement bounds');
  return Object.freeze({x,y,width,height});
}
function color(input,own,max){
  if(input===undefined)return own;
  if(!Array.isArray(input)||input.length!==3||input.some(v=>typeof v!=='number'||!Number.isFinite(v)||v<0||v>max))
    throw refusal('invalid placement color');
  return Object.freeze(input.map(Math.fround));
}
function effect(input){
  if(input===undefined)return undefined;
  if(!input||typeof input!=='object')throw refusal('invalid placement effect');
  const bounds=rectangle(input.bounds),multiply=color(input.multiply,[1,1,1],4),add=color(input.add,[0,0,0],1);
  return multiply.every(v=>v===1)&&add.every(v=>v===0)?undefined:Object.freeze({bounds,multiply,add});
}

/** Bake only the same bounded transparent source-over rectangle/image profile
 * as the browser shared layer cache. Native decoding still checks real pages
 * and each draw before allocating a GPU target. */
export function encodeLayerBake(frame,id,revision,pageIds,options){
  uint(id);uint(revision);
  if(!frame||frame.clearAlpha!==0||frame.outputAlpha!=='premultiplied')throw refusal('transparent premultiplied bake required');
  if(!Number.isInteger(frame.width)||!Number.isInteger(frame.height)||frame.width<1||frame.height<1||
    frame.width>NATIVE_LAYER_LIMITS.edge||frame.height>NATIVE_LAYER_LIMITS.edge)throw refusal('invalid layer dimension');
  if(!Array.isArray(frame.commands)||frame.commands.some(command=>!command||
    (command.kind==='barrier'?command.effect!==undefined:
      !['rect','image'].includes(command.kind)||frame.materials?.[command.materialIndex]?.blend!=='normal')))
    throw refusal('bake supports rectangles and images with normal blend, without effects');
  // A layer is drawn once, so one that was baked without its shader would stay without it.
  if(frame.shadersReading===true||frame.commands.some(command=>command.shader!==undefined))throw refusal('bake supports no custom shaders');
  const body=encodeProjectFrame(frame,revision,pageIds,options);frameHeader(body,bakeFormats);
  const packet=new Uint8Array(HEADER+body.length),v=view(packet);
  [LAYER_BAKE,packet.length,id,revision,body.length,0].forEach((word,i)=>v.setUint32(i*4,word,true));
  packet.set(body,HEADER);return packet;
}
export function inspectLayerBake(packet){
  if(!(packet instanceof Uint8Array)||packet.length<2*HEADER||packet.length>HEADER+MAX_FRAME)throw refusal('invalid bake packet');
  const v=view(packet),id=uint(v.getUint32(8,true)),revision=uint(v.getUint32(12,true)),size=v.getUint32(16,true);
  if(v.getUint32(0,true)!==LAYER_BAKE||v.getUint32(4,true)!==packet.length||size!==packet.length-HEADER||v.getUint32(20,true))
    throw refusal('invalid bake packet');
  const body=frameHeader(packet.subarray(HEADER),bakeFormats),width=body.getUint32(8,true),height=body.getUint32(12,true);
  if(!width||!height||width>NATIVE_LAYER_LIMITS.edge||height>NATIVE_LAYER_LIMITS.edge||(body.getUint32(16,true)&255)||body.getUint32(4,true)!==revision)
    throw refusal('invalid transparent bake header');
  return Object.freeze({id,revision,width,height,bytes:width*height*4});
}
export function encodeLayerRelease(id,revision){
  const packet=new Uint8Array(16),v=view(packet);
  [LAYER_RELEASE,16,uint(id),uint(revision,true)].forEach((n,i)=>v.setUint32(i*4,n,true));return packet;
}

/** Envelope only the placements actually drawn. The existing 2D packet and
 * its painter order remain unchanged, and no world packet is reinterpreted. */
function encodeLayerEnvelope(foreground,placements,world){
  if(!Array.isArray(placements)||placements.length>NATIVE_LAYER_LIMITS.placements)throw refusal('placement budget');
  const body=frameHeader(foreground,foregroundFormats);
  if(!placements.length)return foreground;
  if((body.getUint32(16,true)&255)!==(world?0:255))throw refusal(world?'transparent World3D HUD required':'opaque standalone 2D foreground required');
  const packet=new Uint8Array(HEADER+ROW*placements.length+foreground.byteLength),v=view(packet);
  [world?LAYER_WORLD_HUD:LAYER_FRAME,packet.length,foreground.byteLength,placements.length,0,0].forEach((word,i)=>v.setUint32(i*4,word,true));
  for(const [index,item] of placements.entries()){
    const rect=rectangle(item),light=effect(item.effect),at=HEADER+ROW*index;
    [uint(item.id),uint(item.revision),Number(light!==undefined),0].forEach((word,i)=>v.setUint32(at+4*i,word,true));
    [rect.x,rect.y,rect.width,rect.height].forEach((n,i)=>v.setFloat32(at+16+4*i,n,true));
    if(light){
      const b=light.bounds;
      [b.x,b.y,b.width,b.height,...light.multiply,...light.add].forEach((n,i)=>v.setFloat32(at+32+4*i,n,true));
    }
  }
  packet.set(foreground,HEADER+ROW*placements.length);return packet;
}

export const encodeLayerFrame=(foreground,placements)=>encodeLayerEnvelope(foreground,placements,false);
export const encodeLayerWorldHud=(foreground,placements)=>encodeLayerEnvelope(foreground,placements,true);
/** Expose only the actual nested transparent project frame to the world encoder.
 * Placement rows are validated again against the native owner before rendering. */
export function layerWorldHudBody(packet){
  if(!(packet instanceof Uint8Array)||packet.byteLength<HEADER+ROW+HEADER||packet.byteLength>HEADER+ROW*NATIVE_LAYER_LIMITS.placements+MAX_FRAME)throw refusal('invalid layered HUD length');
  const v=view(packet),count=v.getUint32(12,true),at=HEADER+ROW*count;
  if(v.getUint32(0,true)!==LAYER_WORLD_HUD||v.getUint32(4,true)!==packet.length||count<1||count>NATIVE_LAYER_LIMITS.placements||
    v.getUint32(16,true)||v.getUint32(20,true)||packet.length-at!==v.getUint32(8,true))throw refusal('invalid layered HUD envelope');
  const body=packet.subarray(at),header=frameHeader(body,foregroundFormats);
  if(header.getUint8(16)!==0)throw refusal('transparent World3D HUD required');
  return body;
}

/** Host-neutral layer-handle lifecycle. No GPU is emulated here: the actual
 * owner must encode source pages and acknowledge each completed bake/release.
 * Its acknowledgement includes the exact native epoch, identity and revision,
 * and means any superseded GPU target has retired safely. */
export function createNativeStaticLayers({prepareBake,submitBake,releaseNative,restoreBake,waitReady,retireSource,signal}={}){
  if(![prepareBake,submitBake,releaseNative,waitReady].every(fn=>typeof fn==='function')||
    (restoreBake!==undefined&&typeof restoreBake!=='function')||(retireSource!==undefined&&typeof retireSource!=='function'))throw TypeError('Actual native layer owner callbacks required');
  const handles=new WeakMap(),rows=new Set();let nextId=0,epoch=1,revision=0,placements=[],ready=true,closed=false,recovering=false;
  const stale=()=>refusal('cancelled native epoch');
  function check(){if(closed||signal?.aborted)throw signal?.reason??refusal('host closed');}
  function active(){check();if(!ready||recovering)throw refusal('native owner not ready');}
  const rowState=row=>row.disposed?'disposed':row.committed?(row.nativeEpoch===epoch?'ready':'stale'):'empty';
  function status(){
    let residentBytes=0,readyLayers=0,pendingLayers=0,recoveryBytes=0;
    for(const row of rows){if(row.committed)recoveryBytes+=row.committed.packet.length;if(row.committed&&row.nativeEpoch===epoch){residentBytes+=row.committed.bytes;if(!row.disposed)readyLayers++;}
      if(row.pending){residentBytes+=row.pending.info.bytes;recoveryBytes+=row.pending.packet.length;pendingLayers++;}
      if(row.recovery&&row.recovery.epoch===epoch){residentBytes+=row.recovery.info.bytes;pendingLayers++;}}
    return Object.freeze({residentBytes,readyLayers,pendingLayers,handles:rows.size,recoveryBytes});
  }
  function hasPendingMutations(){
    if(recovering)return true;
    for(const row of rows)if(row.pending||row.recovery||row.release)return true;
    return false;
  }
  function context(info,jobEpoch,ownSignal=signal){return Object.freeze({id:info.id,revision:info.revision,epoch:jobEpoch,signal:ownSignal});}
  function acknowledged(value,ctx){
    if(!value||value.id!==ctx.id||value.revision!==ctx.revision||value.epoch!==ctx.epoch)
      throw refusal('missing exact native acknowledgement');
  }
  function update(row,frame){
    let fresh=false,preparing=false;
    try{
      active();if(row.disposed)throw refusal('layer disposed');if(row.pending||row.preparing)throw refusal('layer update pending');
      // A failed/retired first use or explicit rebake of a stale handle gets
      // a fresh native identity. Late packets cannot resurrect a retired ID.
      if(!row.id||(row.committed&&row.nativeEpoch!==epoch&&row.id===row.committed.id)){
        if(nextId===0xffffffff)throw refusal('identity exhausted');row.id=++nextId;fresh=true;
      }
      if(row.attempt===0xffffffff)throw refusal('revision exhausted');
      const attempt=++row.attempt,jobEpoch=epoch;
      row.preparing=preparing=true;
      const packet=prepareBake(frame,row.id,attempt),info=inspectLayerBake(packet);
      row.preparing=preparing=false;
      active();if(row.disposed||jobEpoch!==epoch)throw stale();
      if(info.id!==row.id||info.revision!==attempt)throw refusal('prepared bake identity mismatch');
      const usage=status();
      if(usage.residentBytes+info.bytes>NATIVE_LAYER_LIMITS.bytes||usage.recoveryBytes+packet.length>NATIVE_LAYER_LIMITS.recoveryBytes)
        throw refusal('layer byte budget');
      const immutable=packet.slice(),controller=new CancellationController(),ctx=context(info,epoch,controller.signal);
      let resolve,reject,done;
      const promise=new Promise((yes,no)=>{resolve=yes;reject=no;}),settled=new Promise(yes=>{done=yes;});
      const job={info,packet:immutable,ctx,resolve,reject,promise,done:settled,controller};row.pending=job;
      // The owner receives a copy and cannot modify the stored recovery packet.
      void(async()=>{
        try{
          const ack=await submitBake(immutable.slice(),ctx);
          if(row.pending!==job||ctx.epoch!==epoch)throw stale();
          acknowledged(ack,ctx);
          const superseded=row.committed?.id;
          row.committed={...info,packet:immutable};row.nativeEpoch=epoch;
          if(superseded&&superseded!==info.id)retireSource?.(superseded);
          if(row.disposed)throw refusal('layer disposed');check();resolve();
        }catch(error){
          // First-use rejection may leave an admitted empty native handle.
          // Explicitly retire that identity before retry can allocate another.
          if(fresh&&row.pending===job&&ctx.epoch===epoch&&row.nativeEpoch!==epoch&&!row.disposed){
            const empty=context({id:info.id,revision:0},epoch);
            try{
              const ack=await releaseNative(encodeLayerRelease(empty.id,0),empty);
              if(empty.epoch===epoch){acknowledged(ack,empty);row.id=0;}
            }catch{ /* An unresolved native retirement remains owned until close/reset. */ }
          }
          reject(error);
        }
        finally{if(row.pending===job)row.pending=undefined;done();}
      })();
      return promise;
    }catch(error){if(preparing)row.preparing=false;if(fresh)row.id=0;return Promise.reject(error);}
  }
  async function retire(row){
    if(row.release)return row.release;
    row.release=(async()=>{
      // A pending accepted bake is retired, not made visible after disposal.
      if(row.pending)await row.pending.done;
      if(row.recovery)try{await row.recovery.done;}catch{ /* Still retire a confirmed target, if any. */ }
      if(row.id&&ready&&(!row.committed||row.nativeEpoch===epoch||row.id!==row.committed.id)){
        const info={id:row.id,revision:row.nativeEpoch===epoch?row.committed?.revision??0:0},ctx=context(info,epoch);
        const ack=await releaseNative(encodeLayerRelease(info.id,info.revision),ctx);
        if(ctx.epoch===epoch)acknowledged(ack,ctx);
      }
      if(row.committed)retireSource?.(row.committed.id);row.committed=undefined;rows.delete(row);
    })();
    try{await row.release;}catch(error){row.release=undefined;throw error;}
  }
  function dispose(row){row.disposed=true;row.pending?.controller.abort(refusal('layer disposed'));row.recovery?.controller.abort(refusal('layer disposed'));return retire(row);}
  function createLayer(){
    active();if(rows.size>=NATIVE_LAYER_LIMITS.handles)throw refusal('layer handle budget');
    const row={id:0,attempt:0,committed:undefined,nativeEpoch:0,pending:undefined,recovery:undefined,preparing:false,disposed:false,release:undefined};
    const handle=Object.freeze({get state(){return rowState(row);},update:frame=>update(row,frame),dispose:()=>dispose(row)});
    handles.set(handle,row);rows.add(row);return handle;
  }
  function setPlacements(input){
    active();if(!Array.isArray(input)||input.length>NATIVE_LAYER_LIMITS.placements)throw refusal('placement budget');
    const own=Array.from({length:input.length},(_,index)=>{
      const item=input[index],row=handles.get(item?.layer);if(!row||rowState(row)!=='ready')throw refusal('placement layer is not ready');
      return Object.freeze({row,...rectangle(item),effect:effect(item.effect)});
    });
    active();
    if(own.some(item=>rowState(item.row)!=='ready')||revision===Number.MAX_SAFE_INTEGER)throw refusal('placement layer is not ready');
    placements=Object.freeze(own);revision++;
  }
  function encodePresentation(foreground,world=false){
    active();return encodeLayerEnvelope(foreground,placements.map(({row,...placement})=>{
      if(rowState(row)!=='ready')throw refusal('placement layer is not ready');
      return {...placement,id:row.committed.id,revision:row.committed.revision};
    }),world);
  }
  function invalidate(){
    if(epoch===Number.MAX_SAFE_INTEGER)throw refusal('epoch exhausted');
    epoch++;ready=false;recovering=false;
    for(const row of rows){
      if(row.pending){row.pending.controller.abort(stale());row.pending.reject(stale());row.pending=undefined;}
      row.recovery?.controller.abort(stale());row.recovery=undefined;row.nativeEpoch=0;
      if(!row.committed)row.id=0;else row.id=row.committed.id;
    }
  }
  async function recover(){
    check();if(ready||recovering)throw refusal('owner recovery already available or pending');
    const targetEpoch=epoch;recovering=true;
    try{
      await waitReady();if(targetEpoch!==epoch)throw stale();check();ready=true;
      for(const row of Array.from(rows).sort((a,b)=>a.id-b.id)){
        if(row.disposed||!row.committed)continue;
        if(!restoreBake)throw refusal('layer source recovery is unavailable');
        const committed=row.committed,controller=new CancellationController(),ctx=context(committed,targetEpoch,controller.signal),packet=committed.packet;
        // The existing page owner must re-establish exactly the source slots
        // for this immutable capture. No successful result is synthesized.
        let resolve,reject;const done=new Promise((yes,no)=>{resolve=yes;reject=no;});
        const recovery={info:committed,epoch:targetEpoch,done,controller};row.recovery=recovery;
        void(async()=>{
          await restoreBake(packet.slice(),ctx);
          if(targetEpoch!==epoch)throw stale();if(row.disposed)return;
          const ack=await submitBake(packet.slice(),ctx);
          if(targetEpoch!==epoch)throw stale();acknowledged(ack,ctx);
          row.nativeEpoch=epoch;
        })().then(resolve,reject);
        try{await recovery.done;}catch(error){if(!row.disposed)throw error;}finally{if(row.recovery===recovery)row.recovery=undefined;}
      }
    }finally{if(targetEpoch===epoch)recovering=false;}
  }
  // JavaScriptCore's Metal owner executes these callbacks synchronously. A
  // real synchronous fence allows restoration before the next native draw,
  // without pretending an arbitrary pending Promise is completed.
  function recoverSync(){
    check();if(ready||recovering)throw refusal('owner recovery already available or pending');
    const targetEpoch=epoch;recovering=true;
    const settled=value=>{if(value&&typeof value.then==='function')throw refusal('synchronous layer owner required');return value;};
    try{
      settled(waitReady());if(targetEpoch!==epoch)throw stale();check();ready=true;
      for(const row of Array.from(rows).sort((a,b)=>a.id-b.id)){
        if(row.disposed||!row.committed)continue;
        if(!restoreBake)throw refusal('layer source recovery is unavailable');
        const committed=row.committed,ctx=context(committed,targetEpoch),packet=committed.packet;
        settled(restoreBake(packet.slice(),ctx));if(targetEpoch!==epoch)throw stale();if(row.disposed)continue;
        const ack=settled(submitBake(packet.slice(),ctx));if(targetEpoch!==epoch)throw stale();
        acknowledged(ack,ctx);row.nativeEpoch=epoch;
        if(row.disposed)throw refusal('layer disposed during synchronous recovery');
      }
    }finally{if(targetEpoch===epoch)recovering=false;}
  }  async function close(){
    if(closed&&!rows.size)return;closed=true;placements=[];signal?.removeEventListener?.('abort',ownerAborted);
    await Promise.all(Array.from(rows,row=>dispose(row)));
  }
  function ownerAborted(){invalidate();void close().catch(()=>{});}
  if(signal?.aborted)ownerAborted();else signal?.addEventListener?.('abort',ownerAborted,{once:true});
  return Object.freeze({createLayer,setPlacements,getStatus:status,get revision(){return revision;},
    encodePresentation,invalidate,recover,recoverSync,hasPendingMutations,whenReady:()=>waitReady(),close});
}

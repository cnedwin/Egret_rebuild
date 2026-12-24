// SPDX-License-Identifier: Apache-2.0
// Browser-only reference adapters. No browser API is installed in a native host.
import {createImageData2D} from '@egret/engine';
import {RenderTarget3D,Scene3D,createScreenLayer3D,createOrthographicCamera3D} from '@egret/engine/world3d';
import {createPlayerStorage} from '../../project/player-storage.mjs';
import {createPortableImages} from '../../project/portable-images.mjs';
import {createBrowserProjectAssets} from './browser-assets.mjs';

/** The portable encoder and the reference presenter use the same logical buffer aspect. */
export function drawReferenceWorld(renderer,view,project,output) {
  // The game's live camera may change between ticks. Set aspect before each
  // render, never from CSS display size or the device pixel ratio.
  view.camera.aspect=project.width/project.height;
  if(output)return output.render(renderer,view);
  if(!renderer.render(view.scene,view.camera))return undefined;
  return {world:{...renderer.info}};
}

/** This comparison option is not a change to the engine's direct-canvas defaults. */
export function referenceWorldOutput(value,backend,worldMode) {
  if(value===null||value===undefined||value==='direct')return 'direct';
  if(value!=='linear-srgb'||backend!=='webgl2'||!worldMode)
    throw new RangeError('Reference linear-sRGB output requires a World3D WebGL2 scene');
  return value;
}

/** The standard offscreen RGBA8 World3D target is an sRGB attachment. Its
 * fragment output and blending stay linear just like native GLES, after the
 * per-material tone map. Resolve through the existing public screen layer
 * without readback, a second tone map, or a second context.
 */
export function createReferenceLinearWorldOutput(project) {
  const target=new RenderTarget3D(project.width,project.height,{name:'reference-linear-srgb',format:'rgba8',magFilter:'nearest',minFilter:'nearest'});
  const scene=new Scene3D(),camera=createOrthographicCamera3D({height:2,aspect:project.width/project.height});
  let layer;
  try{
    layer=createScreenLayer3D(target,{order:'underlay',autoUpdate:false,topRowFirst:false});
    scene.addChild(layer);
  }catch(error){layer?.dispose();target.dispose();throw error;}
  return Object.freeze({
    render(renderer,view){
      if(renderer.postProcess.enabled)throw Error('Reference linear-sRGB output requires the non-post scene path');
      if(!renderer.render(view.scene,view.camera,target))throw Error('Reference linear-sRGB scene draw unavailable');
      const world={...renderer.info};
      const {toneMapping,shadowsEnabled}=renderer;
      try{
        renderer.toneMapping='none';renderer.shadowsEnabled=false;
        if(!renderer.render(scene,camera))throw Error('Reference linear-sRGB presentation unavailable');
        return {world,resolve:{...renderer.info}};
      }finally{renderer.toneMapping=toneMapping;renderer.shadowsEnabled=shadowsEnabled;}
    },
    dispose(){try{layer.dispose();}finally{target.dispose();}}
  });
}

/** Optional reference-only atlas override; renderer defaults stay unchanged. */
export function referenceShadowAtlasSize(value) {
  if(value===null||value===undefined)return undefined;
  if(!['256','512','1024','2048','4096'].includes(value))throw new RangeError('Choose a supported reference shadow atlas size');
  return Number(value);
}

/** Fit the stage to the visible mobile viewport while preserving logical aspect. */
export function referenceStageHeight(project) {
  return 'min(100dvh, calc(100vw * '+project.height/project.width+'))';
}
async function readLarge(assets,name,signal) {
  const parts=[];let size=0;
  for await(const part of assets.readChunks(name,signal)) {
    size+=part.length;
    if(size>16*1024*1024)throw new RangeError('Reference media exceeds 16 MiB: '+name);
    parts.push(part);
  }
  const out=new Uint8Array(size);let offset=0;
  for(const part of parts){out.set(part,offset);offset+=part.length;}
  return out;
}
function canvasContext(width,height) {
  const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;
  const ctx=canvas.getContext('2d',{willReadFrequently:true});
  if(!ctx)throw Error('Browser raster unavailable');
  return ctx;
}
const font=run=>[run.italic?'italic':'normal',run.weight??400,run.size+'px',run.fontFamily??'sans-serif'].join(' ');
function pixels(ctx) {
  const {width,height}=ctx.canvas;
  return createImageData2D({width,height,pixels:new Uint8Array(ctx.getImageData(0,0,width,height).data)});
}
function createRaster(assets,signal) {
  return Object.freeze({
    measureText(runs) {
      const ctx=canvasContext(1,1);
      return runs.map(run=>{ctx.font=font(run);return ctx.measureText(run.text).width;});
    },
    measureTextInk(runs) {
      const ctx=canvasContext(1,1);ctx.textBaseline='alphabetic';
      return runs.map(run=>{ctx.font=font(run);const m=ctx.measureText(run.text);
        return {width:m.width,ascent:m.fontBoundingBoxAscent,descent:m.fontBoundingBoxDescent,
          left:-m.actualBoundingBoxLeft,top:-m.actualBoundingBoxAscent,right:m.actualBoundingBoxRight,bottom:m.actualBoundingBoxDescent};});
    },
    graphemes(text){return Array.from(new Intl.Segmenter(undefined,{granularity:'grapheme'}).segment(text),row=>row.segment);},
    drawText(width,height,runs) {
      const ctx=canvasContext(width,height);ctx.textBaseline='alphabetic';
      for(const run of runs) {
        ctx.font=font(run);ctx.fillStyle=run.color;
        // The native whole-run provider subtracts the measured font-box ascent
        // from the alphabetic baseline. Canvas's em-box top is not that metric.
        const y=run.y+ctx.measureText(run.text).fontBoundingBoxAscent;
        if(run.strokeWidth){ctx.strokeStyle=run.strokeColor??'#000000';ctx.lineWidth=2*run.strokeWidth;ctx.strokeText(run.text,run.x,y,run.maxWidth);}
        ctx.fillText(run.text,run.x,y,run.maxWidth);
      }
      return pixels(ctx);
    },
    async loadPng(name,width,height,request=signal) {
      const image=await createImageBitmap(new Blob([await readLarge(assets,name,request)]),
        {premultiplyAlpha:'none',colorSpaceConversion:'none'});
      try {
        if(request?.aborted)throw request.reason;
        if(image.width!==width||image.height!==height)throw Error('Unexpected image dimensions: '+name);
        const ctx=canvasContext(width,height);ctx.drawImage(image,0,0);
        return pixels(ctx);
      } finally {image.close();}
    }
  });
}
// Engine images for games that declare the `images` capability, such as Wing
// templates. Pages and region updates are the native hosts' own; decoding
// goes through the browser's decoder and a 2D canvas like the other images here.
function createImages(signal) {
  const portable=createPortableImages({decodeImage(){return null;}},signal,'Browser');
  return Object.freeze({...portable,
    async decode(bytes,request=signal) {
      if(signal.aborted)throw signal.reason;
      if(request?.aborted)throw request.reason;
      if(!(bytes instanceof Uint8Array)||!bytes.length||bytes.length>16*1024*1024)throw new RangeError('Invalid encoded image size');
      const image=await createImageBitmap(new Blob([bytes]),{premultiplyAlpha:'none',colorSpaceConversion:'none'});
      try {
        if(signal.aborted)throw signal.reason;
        if(request?.aborted)throw request.reason;
        if(image.width>4096||image.height>4096)throw new RangeError('Image exceeds 4096 pixels');
        const ctx=canvasContext(image.width,image.height);ctx.drawImage(image,0,0);
        return pixels(ctx);
      } finally {image.close();}
    }
  });
}
// The reference games use PCM WAVs. Convert original sample indices to seconds
// before Web Audio resampling; this is not a general platform audio codec API.
async function createAudio(assets,files,signal) {
  if(!files.length)return undefined;
  const ctx=new AudioContext(),master=ctx.createGain(),clips=new Map(),voices=new Map();
  master.connect(ctx.destination);let serial=0,closed=false,paused=false;
  // The lifecycle and frame observers the native mixer (@egret/native-audio)
  // asks of a host, as the native scenes provide them.
  const listeners=new Set(),ticks=new Set();
  const observe=(set,listener)=>{
    if(typeof listener!=='function')throw new TypeError('Expected an audio observer');
    if(closed)throw Error('Reference audio closed');
    set.add(listener);return()=>set.delete(listener);
  };
  const notify=state=>{for(const listener of [...listeners])listener(state);};
  async function close() {
    if(closed)return;
    closed=true;
    // Every observer hears of it and the sound stops even if one throws; the
    // first error is raised once all is closed.
    let failure;
    for(const listener of [...listeners])try{listener('closed');}catch(error){failure??={error};}
    listeners.clear();ticks.clear();
    for(const voice of voices.values()){try{voice.source.stop();}catch{}}
    voices.clear();clips.clear();await ctx.close();
    if(failure)throw failure.error;
  }
  try {
    await ctx.resume();
    for(const name of files) {
      const bytes=await readLarge(assets,name,signal);
      const header=new DataView(bytes.buffer);
      if(bytes.length<44||header.getUint32(0,false)!==0x52494646||header.getUint32(8,false)!==0x57415645)
        throw Error('Expected prepared PCM WAV: '+name);
      const rate=header.getUint32(24,true);
      if(!rate)throw Error('Invalid sample rate: '+name);
      clips.set(name,{buffer:await ctx.decodeAudioData(bytes.buffer),rate});
    }
    signal.throwIfAborted();
  } catch(error) {await close();throw error;}
  const audio=Object.freeze({
    get state(){return closed||signal.aborted?'closed':paused?'suspended':'running';},
    subscribe:listener=>observe(listeners,listener),
    onTick:listener=>observe(ticks,listener),
    play(name,{first=0,count=0,loop=false,gain=1,pan=0}={}) {
      const clip=clips.get(name);if(closed||!clip||voices.size>=32)return 0;
      if(!Number.isFinite(gain)||!Number.isFinite(pan)||!Number.isInteger(first)||!Number.isInteger(count)||first<0||count<0)return 0;
      const offset=first/clip.rate,duration=count?count/clip.rate:clip.buffer.duration-offset;
      if(duration<=0||offset+duration>clip.buffer.duration+1/clip.rate)return 0;
      const source=ctx.createBufferSource(),volume=ctx.createGain(),panner=ctx.createStereoPanner();
      source.buffer=clip.buffer;source.loop=loop;volume.gain.value=Math.min(1,Math.max(0,gain));panner.pan.value=Math.min(1,Math.max(-1,pan));
      source.connect(volume);volume.connect(panner);panner.connect(master);
      const id=++serial,release=()=>{voices.delete(id);source.disconnect();volume.disconnect();panner.disconnect();};
      source.onended=release;voices.set(id,{source,volume});
      try {
        if(loop){source.loopStart=offset;source.loopEnd=offset+duration;source.start(0,offset);}
        else source.start(0,offset,duration);
      } catch {release();return 0;}
      return id;
    },
    gain(id,value){const voice=voices.get(id);if(!voice||!Number.isFinite(value))return false;voice.volume.gain.value=Math.min(1,Math.max(0,value));return true;},
    stop(id){const voice=voices.get(id);if(!voice)return false;voices.delete(id);voice.source.stop();return true;},
    alive:id=>voices.has(id),
    master(value){if(closed||!Number.isFinite(value))return false;master.gain.value=Math.min(1,Math.max(0,value));return true;}
  });
  return {audio,close,
    pause(){paused=true;notify('suspended');return ctx.suspend();},
    async resume(){await ctx.resume();paused=false;notify('running');},
    // Once a frame, before the frame is captured.
    tick(){for(const listener of [...ticks])listener();}};
}

export async function createReferenceBrowserHost(project,signal,base,backend) {
  const names=[...(project.assets??[]),...(project.pages??[]).map(page=>page.src)];
  const assets=createBrowserProjectAssets(base,[...new Set(names)],signal);
  const audio=await createAudio(assets,names.filter(name=>name.endsWith('.wav')),signal);
  const images=project.nativeCapabilities?.required?.includes('images')?createImages(signal):undefined;
  const prefix='egret-shared-example:'+encodeURIComponent(base.pathname)+':'+encodeURIComponent(project.name??'game')+':';
  const storage=createPlayerStorage({
    saveRead:key=>JSON.stringify({value:localStorage.getItem(prefix+key)}),
    saveWrite:(key,value)=>{localStorage.setItem(prefix+key,value);return true;},
    saveRemove:key=>{localStorage.removeItem(prefix+key);return true;}
  },signal,'Browser');
  const capabilities=['assets','input.touch','storage','ui','ui.text','ui.views','ui.confirm','ui.dragAndDrop','ui.alphaMask','ui.affineClip','ui.spineTintScreen','ui.groupErase','world3d','world3d.skinning','world3d.instancing','world3d.mixedMaterials','world3d.composable','world3d.composableLighting','world3d.composableShadows','world3d.composablePbrMaps','world3d.composableParticles','world3d.composableReflection','world3d.composablePost','world3d.composableSamplers','world3d.composableAdvancedTransparency','world3d.composableTiledLights','world3d.composableLargeInstances','world3d.composableHdrInstances','world3d.segmentedGeometry','world3d.composableSsao','world3d.composableIbl','world3d.composableLinearFog','world3d.composableSkyCube','world3d.composableWater','world3d.composableThinTransmission',...(backend==='webgl2'?['world3d.composableGlslHooks','world3d.composableCustomPost']:[]),...(audio?['audio']:[]),...(images?['images']:[])];
  // AssetManager passes the DOM-free CancellationSignal contract, not necessarily AbortSignal.
  const checkViewImage=request=>{
    if(signal.aborted)throw signal.reason??new DOMException('Canceled','AbortError');
    if(request?.aborted)throw request.reason??new DOMException('Canceled','AbortError');
  };
  async function decodeViewImage(bytes,request=signal){
    checkViewImage(request);
    if(!(bytes instanceof Uint8Array)||bytes.length<1||bytes.length>16*1024*1024)throw RangeError('Invalid native-view encoded image');
    const image=await createImageBitmap(new Blob([bytes]),{premultiplyAlpha:'none',colorSpaceConversion:'none'});
    try{
      // The browser decoder cannot cancel its pending bitmap operation.
      // Once it settles, the finally block still owns and closes that bitmap.
      checkViewImage(request);
      if(image.width>4096||image.height>4096||image.width*image.height>4194304)throw RangeError('View image exceeds the shared bounds');
      const ctx=canvasContext(image.width,image.height);ctx.drawImage(image,0,0);
      const result=pixels(ctx);checkViewImage(request);return result;
    }finally{image.close();}
  }
  const host=Object.freeze({assets,storage,signal,raster:createRaster(assets,signal),decodeViewImage,
    capabilities:Object.freeze(capabilities),...(audio&&{audio:audio.audio}),...(images&&{images}),
    host:Object.freeze({async call(){throw Object.assign(Error('This reference browser adapter has no host provider'),{name:'NotSupportedError'});}}),
    surface:{},close:async()=>{},setTimeout(callback,delay){const id=setTimeout(callback,delay);return()=>clearTimeout(id);}
  });
  return {host,pause:()=>audio?.pause(),resume:()=>audio?.resume(),tick:()=>audio?.tick(),close:()=>audio?.close()};
}

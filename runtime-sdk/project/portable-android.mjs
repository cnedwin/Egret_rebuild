// SPDX-License-Identifier: Apache-2.0
import {SHADER_SERVICES, hasPlayerShaders} from './portable-shaders.mjs';
import { createPortableScene } from './portable-scene.mjs';
import { senseCapabilities, withSharedGameMedia } from './shared-game-capabilities.mjs';
import { createPortableRasterGlyphs } from './portable-android-text.mjs';
import { createPlayerRaster } from './player-raster.mjs';
import { createPortableImages } from './portable-images.mjs';
import { base64 } from '../scene/commands.mjs';
import {readAndroidViewport,waitAndroidViewport} from './portable-viewport.mjs';

const nativeServices = [
  'saveRead', 'saveWrite', 'saveRemove',
  'readText', 'readBytes', 'openChunks', 'openRangeChunks', 'nextChunk', 'takeTextResult', 'cancelReadText',
  'languages'
];
const audioServices = ['audioPlay', 'audioGain', 'audioStop', 'audioAlive', 'audioMaster'];
const voiceServices = ['audioVoiceVersion', 'audioVoice', 'audioVoiceBegin', 'audioVoiceGain', 'audioVoiceRate', 'audioVoicePan',
  'audioVoicePosition', 'audioStore', 'audioForget'];
const hostServices = ['hostStart', 'hostCancel', 'hostTake'];

const dimension = value => Number.isInteger(value) && value > 0 && value <= 16384;

function androidImages(native,signal) {
  if (typeof native.decodeImage !== 'function') return undefined;
  return createPortableImages({decodeImage(data) {
    if (typeof native.decodeImageBinary === 'function' && typeof native.takeDecodedImage === 'function') {
      const {error,width,height} = JSON.parse(native.decodeImageBinary(data));
      if (error) throw new Error(error);
      if (!dimension(width) || !dimension(height) || width>4096 || height>4096) throw new Error('Invalid Android image response');
      const pixels = new Uint8Array(width*height*4);
      if (native.takeDecodedImage(pixels.buffer)!==true) throw new Error('Incomplete Android image pixels');
      return {width,height,pixels};
    }
    const bytes = new Uint8Array(data);
    const result = JSON.parse(native.decodeImage(typeof bytes.toBase64 === 'function' ? bytes.toBase64() : base64(bytes)));
    if (result.error) throw new Error(result.error);
    // This older way takes the pixels as text, for players that hold pages of 16 MiB at most.
    const {width,height,pixels} = result;
    if (!dimension(width) || !dimension(height) || width>4096 || height>4096 ||
        width*height>4194304 || typeof pixels!=='string' ||
        pixels.length!==Math.ceil(width*height*4/3)*4)
      throw new Error('Invalid Android image response');
    const decoded=typeof Uint8Array.fromBase64==='function' ? Uint8Array.fromBase64(pixels)
      : Uint8Array.from(atob(pixels), character=>character.charCodeAt(0));
    if (decoded.length!==width*height*4) throw new Error('Incomplete Android image pixels');
    return {width,height,pixels:decoded};
  }},signal,'Android');
}

/** Export a portable game through the Android player bridge. Legacy archives keep EGR2. */
export function createAndroidPortableProject({width,height,openGame,dynamicViewport=false},native) {
  if (!dimension(width) || !dimension(height) || typeof openGame !== 'function' || !native)
    throw new TypeError('Invalid Android portable project');
  if(typeof dynamicViewport!=='boolean')throw TypeError('Invalid Android dynamic viewport option');
  if(dynamicViewport)readAndroidViewport(native,{allowPending:true});
  else if(native.projectViewportVersion?.()===1)throw Error('Android dynamicViewport manifest and game definition differ');
  let viewport;
  const viewportService=Object.freeze({get current(){return viewport;}});
  const resident = new Set();
  const binaryPage=native.pageBinaryVersion?.()===1;
  if(binaryPage&&typeof native.pageBinary!=='function')throw new Error('Incomplete native binary page bridge');
  const bridge = {
    // The embedded V8 host supplies monotonic time. WebView uses its page clock.
    now:()=>typeof native.now==='function' ? native.now() : globalThis.performance?.now(),
    diagnostics:native.diagnostics===true,
    ...(typeof native.worldFrameStatusV1==='function'&&{worldFrameStatusV1:()=>native.worldFrameStatusV1()}),
    upload(slot,w,h,data,isColor,isData) {
      // The Android renderer snapshots the page table and reuploads those pages
      // after an EGL generation changes; the JS game must not republish every frame.
      if(binaryPage){
        // portable-scene supplies the exact ArrayBuffer, never a subarray's
        // backing store. Android takes a detached direct staging copy before
        // admitting the page into already queued immutable snapshots.
        // A page of a picture is given once: the graphics card alone keeps it, and `restorePages` gives it again. The pages
        // of a world go with those of a frame that the player may ask for again, so it keeps them as before.
        const once=typeof native.pageOnce==='function'&&!isColor&&!isData;
        if((once?native.pageOnce(slot,w,h,data):native.pageBinary(slot,w,h,data))!==true)return false;
      }else{
        const bytes = new Uint8Array(data);
        const encoded = typeof bytes.toBase64 === 'function' ? bytes.toBase64() : base64(bytes);
        native.page(slot,w,h,encoded);
      }
      resident.add(slot);
      return true;
    },
    release(slot) {
      native.releasePage(slot);
      resident.delete(slot);
      return true;
    }
  };
  if(typeof native.textureBudget==='function'&&typeof native.textureLimit==='function'){
    bridge.textureBudget=()=>native.textureBudget();
    bridge.textureLimit=()=>native.textureLimit();
  }
  const compressedVersion=typeof native.worldCompressedEtc2Version==='function'?native.worldCompressedEtc2Version():0;
  const compressedEtc2=Number.isInteger(compressedVersion)&&compressedVersion>=1&&typeof native.pageEtc2==='function';
  if(compressedEtc2)bridge.uploadEtc2=(slot,data)=>{
    const bytes=new Uint8Array(data),encoded=typeof bytes.toBase64==='function'?bytes.toBase64():base64(bytes);
    if(native.pageEtc2(slot,encoded)!==true)return false;resident.add(slot);return true;
  };
  if (compressedEtc2 && typeof native.worldTextureResidencyVersion === 'function' && typeof native.pageEtc2Level === 'function') {
    bridge.worldTextureResidencyVersion = () => native.worldTextureResidencyVersion();
    bridge.pageEtc2Level = (slot, first) => native.pageEtc2Level(slot, first);
  }
  for (const key of nativeServices) {
    if (typeof native[key] === 'function') bridge[key] = (...args) => native[key](...args);
  }
  if (audioServices.every(key => typeof native[key] === 'function')) {
    for (const key of audioServices) bridge[key] = (...args) => native[key](...args);
    if(native.audioLimiterVersion?.()===1&&typeof native.audioLimiter==='function')bridge.audioLimiter=(...args)=>native.audioLimiter(...args);
    if(native.audioGamePauseVersion?.()===1&&typeof native.audioGamePause==='function')bridge.audioGamePause=paused=>native.audioGamePause(paused);
    if(voiceServices.every(key=>typeof native[key]==='function'))for(const key of voiceServices)bridge[key]=(...args)=>native[key](...args);
  }
  if (hostServices.every(key => typeof native[key] === 'function')) {
    for (const key of hostServices) bridge[key] = (...args) => native[key](...args);
  }
  // The same native GLES3 renderer consumes both the direct and portable player's
  // v6 frame formats. Keep older AARs on the original EGR2 contract.
  const frameVersion=typeof native.projectFrameVersion==='function' ? native.projectFrameVersion() : 0;
  const advanced = Number.isInteger(frameVersion) && frameVersion>=6;
  const maskVersion=typeof native.projectMaskVersion==='function' ? native.projectMaskVersion() : 0;
  const alphaMask=advanced && Number.isInteger(maskVersion) && maskVersion>=1;
  const srgbBlendVersion=native.projectSrgbBlendVersion?.()??0;
  const layerVersion=typeof native.projectLayerVersion==='function'?native.projectLayerVersion():0;
  const layerTransport=typeof native.projectLayerTransport==='function'?native.projectLayerTransport():0;
  const staticLayers=advanced&&Number.isInteger(layerVersion)&&layerVersion>=1&&[1,2].includes(layerTransport)&&
    ['hostStartLayer','hostCancel','hostTake','layerRecoveryReady'].every(key=>typeof native[key]==='function');
  if(staticLayers)bridge.hostStartLayer=(id,action,packet)=>native.hostStartLayer(id,action,
    layerTransport===2?packet:base64(new Uint8Array(packet)));
  const clipVersion=typeof native.projectClipVersion==='function' ? native.projectClipVersion() : 0;
  const tintVersion=typeof native.projectTintVersion==='function' ? native.projectTintVersion():0;
  const spineTintScreen=Number.isInteger(frameVersion)&&frameVersion>=8&&Number.isInteger(tintVersion)&&tintVersion>=1;
  const groupErase=spineTintScreen&&tintVersion>=2;
  const customShader2D=hasPlayerShaders(native);
  if(customShader2D)for(const key of SHADER_SERVICES)bridge[key]=(...args)=>native[key](...args);
  const affineClip=Number.isInteger(frameVersion) && frameVersion>=7 && Number.isInteger(clipVersion) && clipVersion>=1;
  // EGR6 existed before World3D lighting/HUD support; negotiate the latter separately.
  const worldVersion = advanced && typeof native.portableWorldVersion === 'function' ? native.portableWorldVersion() : 0;
  const advancedWorld = worldVersion >= 7;
  const instanceVersion=typeof native.worldInstancingVersion==='function' ? native.worldInstancingVersion() : 0;
  const instancedWorld3D=advanced && Number.isInteger(instanceVersion) && instanceVersion>=1;
  const mixedVersion=typeof native.worldMixedMaterialsVersion==='function' ? native.worldMixedMaterialsVersion() : 0;
  const mixedWorld3D=instancedWorld3D && Number.isInteger(mixedVersion) && mixedVersion>=1;
  const composableVersion=typeof native.worldComposableVersion==='function' ? native.worldComposableVersion() : 0;
  const composableWorld3D=mixedWorld3D && Number.isInteger(composableVersion) && composableVersion>=1;
  const composableLighting=composableWorld3D && composableVersion>=2;
  const composableShadows=composableLighting && composableVersion>=3;
  const composablePbrMaps=composableWorld3D && composableVersion>=4;
  const composableParticles=composableWorld3D && composableVersion>=5;
  const composableReflection=composableWorld3D && composableVersion>=6;
  const composablePost=composableWorld3D && composableVersion>=7;
  const composableSamplers=composableWorld3D && composableVersion>=8;
  const composableAdvancedTransparency=composableWorld3D && composableVersion>=9;
  const hookVersion=typeof native.worldComposableGlslHooksVersion==='function'?native.worldComposableGlslHooksVersion():0;
  const composableGlslHooks=composableWorld3D&&Number.isInteger(hookVersion)&&hookVersion>=1;
  const composableTiledLights=composableWorld3D && composableVersion>=10;
  const composableLargeInstances=composableWorld3D&&composableVersion>=12;
  const composableHdrInstances=composableLargeInstances;
  const samplerVersion=typeof native.worldAdaptiveSamplerVersion==='function' ? native.worldAdaptiveSamplerVersion() : 0;
  const adaptiveSamplers=composableWorld3D && (samplerVersion===1 || samplerVersion===2);
  const adaptiveAnisotropy=composableWorld3D && samplerVersion===2;
  const segmentVersion=typeof native.worldSegmentedGeometryVersion==='function'?native.worldSegmentedGeometryVersion():0;
  const segmentedGeometry=composableWorld3D&&Number.isInteger(segmentVersion)&&segmentVersion>=1;
  const composableSsao=composablePost && composableVersion>=11;
  const composableCustomPost=composableSsao;
  const scaleVersion=typeof native.worldSceneScaleVersion==='function'?native.worldSceneScaleVersion():0;
  const composableSceneScale=composablePost&&scaleVersion===1;
  const composableIbl=composableWorld3D&&composableVersion>=13;
  const composableAdvancedShadows=composableShadows&&composableVersion>=14;
  const composableUvTransform=composableWorld3D&&composableVersion>=15;
  const composableBillboards=composableWorld3D&&composableVersion>=16;
  const composableLinearFog=composableLighting&&composableVersion>=17;
  const composableSkyCube=composableIbl&&composableVersion>=18;
  const composableWater=composableWorld3D&&composableVersion>=19;
  const composableThinTransmission=composableWorld3D&&composableVersion>=20;
  const sharedGameCapabilities = [
    ...(worldVersion >= 5 || instancedWorld3D ? ['world3d','world3d.residentGeometry'] : []),
    ...(worldVersion >= 5 ? ['world3d.skinning'] : []),
    ...(advancedWorld || instancedWorld3D ? ['world3d.streamGeometry'] : []),
    ...(advancedWorld ? ['world3d.advanced'] : []),
    ...(worldVersion >= 8 ? ['world3d.transparent'] : []),
    ...(worldVersion >= 9 ? ['world3d.customFragment'] : []),
    ...(worldVersion >= 10 ? ['world3d.planarReflection'] : []),
    ...(hostServices.every(key => typeof bridge[key] === 'function') ? ['network','host.textEditor',
      ...(native.textEditorPasswordVersion?.()===1?['host.textEditorPassword']:[]),
      ...(native.textEditorValueVersion?.()===1?['host.textEditorValue']:[]),
      ...senseCapabilities(native.senses?.()),
      ...(composableWorld3D&&typeof native.worldProgramPrewarmVersion==='function'&&native.worldProgramPrewarmVersion()>=1?['world3d.nativeProgramPrewarm']:[]),
      ...(native.windowControlsVersion?.()===1?['host.windowControls','input.keyboard']:[])] : [])
  ];
  const scene = createPortableScene(bridge,async host => {
    if(dynamicViewport)viewport=await waitAndroidViewport(native,host.signal);
    const raster = createPlayerRaster(native,host.signal);
    const images = androidImages(native,host.signal);
    return openGame(withSharedGameMedia(host,{
      ...(raster && {raster,text:createPortableRasterGlyphs(raster,host.signal)}),
      ...(images && {images}),
      ...(dynamicViewport && {viewport:viewportService})
    }));
  },'Android',{dynamicViewport,advanced2D:advanced,alphaMask,affineClip,customShader2D,spineTintScreen,groupErase,staticLayers,staticLayersWorldHud:staticLayers&&layerVersion>=2,srgbBlend:advanced&&Number.isInteger(srgbBlendVersion)&&srgbBlendVersion>=1,atomicPageReplacement:false,advancedWorld3D:advancedWorld,
    transparentWorld3D:worldVersion>=8,portableWorldVersion:worldVersion,instancedWorld3D,mixedWorld3D,composableWorld3D,composableLighting,composableShadows,composablePbrMaps,composableParticles,composableReflection,composablePost,composableSamplers,composableAdvancedTransparency,composableGlslHooks,composableTiledLights,composableSsao,composableCustomPost,composableLargeInstances,composableHdrInstances,compressedEtc2,composableSceneScale,composableIbl,composableAdvancedShadows,composableUvTransform,composableBillboards,composableLinearFog,composableSkyCube,composableWater,composableThinTransmission,segmentedGeometry,adaptiveSamplers,adaptiveAnisotropy,sharedGameCapabilities});
  let opening, refused, retirement, stopped = false, ready = false, tick = 0, captureEpoch, deferredLayerFrame=false;

  function retire() {
    if (!retirement) {
      stopped = true;
      ready = false;
      // Publish the retirement promise before the shared lifetime abort can re-enter close.
      let resolve, reject;
      retirement = new Promise((accept,refuse) => { resolve = accept; reject = refuse; });
      (async () => {
        const failures = [];
        let result;
        // A scene that could not open closes with the error that `start` has told of already.
        try { result = await scene.close(); } catch(error) { if (error !== refused) failures.push(error); }
        const pages = [...resident];
        resident.clear();
        for (const slot of pages) {
          try { native.releasePage(slot); } catch(error) { failures.push(error); }
        }
        if (failures.length) throw new AggregateError(failures,'Android portable project retirement failed');
        return {...result,pagesReleased:pages.length};
      })().then(resolve,reject);
    }
    return retirement;
  }

  return Object.freeze({
    start() {
      if (stopped) return Promise.reject(new Error('Android portable project closed'));
      opening ??= scene.start().then(async layout => {
        if (stopped) return;
        if (!dynamicViewport && (layout.width !== width || layout.height !== height)) throw new Error('Portable game and project stage dimensions differ');
        if (!scene.publish()) throw new Error('Portable atlas publication failed');
        ready = true;
      }).catch(async error => {
        refused = error;
        try { await retire(); }
        catch (cleanup) { throw new AggregateError([error,cleanup],'Portable initialization and retirement failed'); }
        throw error;
      });
      return opening;
    },
    restoreLayers(epoch){return scene.restoreLayers(epoch);},
    frame(elapsedMs, epoch, previousFrameId) {
      if (!ready || stopped) throw new Error('Android portable project unavailable');
      deferredLayerFrame=false;
      if(scene.hasStaticLayers()||dynamicViewport) {
        if(captureEpoch!==undefined&&epoch!==captureEpoch)scene.retireFrame();
        captureEpoch=epoch;
        if(Number.isInteger(previousFrameId)&&previousFrameId>=0)scene.confirmFrame(previousFrameId);
      }
      if(!scene.captureReady()){deferredLayerFrame=true;return null;}
      if(dynamicViewport){
        // A surface may lose its size since the frame was asked for. This one keeps the former, and the player retires it.
        const candidate=readAndroidViewport(native,{allowPending:true})??viewport;
        if(candidate.revision!==viewport.revision) {
          if(candidate.revision<viewport.revision)throw Error('Android viewport revision regressed');
          const previous=viewport;viewport=candidate;
          try{scene.resize(candidate);}catch(error){viewport=previous;throw error;}
        }
      }
      const packet = scene.frame(tick,epoch,previousFrameId,elapsedMs);
      tick = (tick + 1) >>> 0;
      return packet;
    },
    takeDeferredLayerFrame(){const value=deferredLayerFrame;deferredLayerFrame=false;return value;},
    confirmFrame(frameId,epoch) {return (dynamicViewport||scene.hasStaticLayers()) && ready && !stopped &&
      (epoch===undefined||epoch===captureEpoch) && scene.confirmFrame(frameId);},
    retireViewportFrame(frameId,epoch) {
      return dynamicViewport&&ready&&!stopped&&epoch===captureEpoch&&Number.isInteger(frameId)&&
        frameId>=0&&frameId<=0xffffffff&&scene.retireFrame(frameId);
    },
    /** The system is short of memory: `moderate` for what can be made again, or `critical`. */
    memoryPressure(level) { if (ready && !stopped) scene.memoryPressure(level); },
    /** The graphics card had no memory for a page of this frame, which was not drawn. The next one does with less. */
    pageRefused(slot,frameId,epoch) {
      if (!ready || stopped) return;
      if (scene.hasStaticLayers()||dynamicViewport&&epoch===captureEpoch) scene.retireFrame(dynamicViewport?frameId:undefined);
      if (!scene.textureRefused(slot)) throw new Error('The graphics card has no memory for a page of this game');
    },
    /** A new graphics context has none of the pages whose pixels only the former one had. */
    restorePages() {
      if (!ready || stopped) return;
      // The game sends what its next frame shows, and the rest later or not at all. A page that stayed in the table of the
      // player without its pixels would keep every frame from being drawn.
      for (const slot of resident) native.releasePage(slot);
      resident.clear();
      if (!scene.publish(true)) throw new Error('Portable atlas publication failed');
    },
    /** What the game has of pictures, and how much of them is on the graphics card. */
    textureMemory: () => ready && !stopped ? scene.textureMemory() : undefined,
    recoverWorldFrame(epoch, frameId) {
      if (!ready || stopped) throw new Error('Android portable project unavailable');
      return scene.recoverWorldFrame(epoch,frameId);
    },
    worldGeometryBatch(epoch, frameId, ordinal) {
      if (!ready || stopped) throw new Error('Android portable project unavailable');
      return scene.worldGeometryBatch(epoch,frameId,ordinal);
    },
    input(event) {
      if (!ready || stopped || !event) return false;
      if(event.type==='keyDown'||event.type==='keyUp'){
        if(native.windowControlsVersion?.()!==1||typeof event.code!=='string'||!/^[A-Za-z0-9]{1,32}$/.test(event.code)||
          typeof event.key!=='string'||event.key.length>16)return false;
        const sample=Object.freeze({code:event.code,key:event.key,repeat:event.repeat===true,shiftKey:event.shiftKey===true,
          ctrlKey:event.ctrlKey===true,altKey:event.altKey===true,metaKey:event.metaKey===true});
        return scene.keyEvent(event.type==='keyDown'?'down':'up',sample);
      }
      if (event.type==='editorFocus' || event.type==='editorChange') {
        // Editor sessions already carry shared positive IDs, not MotionEvent IDs.
        if (!Number.isInteger(event.id) || event.id<1 || event.id>0x7fffffff ||
            (event.type==='editorChange' && typeof event.text!=='string')) return false;
        return scene.editorEvent(Object.freeze({type:event.type,id:event.id,
          ...(event.type==='editorChange' && {text:event.text})}));
      }
      // Android MotionEvent uses IDs starting at zero. The portable project owns
      // the common positive IDs and derives deltas from lifetime-tracked contacts.
      if (!Number.isInteger(event.id) || event.id < 0 || event.id >= 0x7fffffff)
        return false;
      let {type} = event;
      // While the layout changes, a place on the screen means nothing. A finger that leaves is let go without a click.
      if(dynamicViewport&&readAndroidViewport(native,{allowPending:true})?.revision!==viewport.revision) {
        if(type==='up')type='cancel';
        if(type!=='cancel')return false;
      }
      return scene.touch(type,event.id + 1,event.x,event.y,width,height);
    },
    textResult(id,status) {
      if (!stopped) scene.textResult?.(id,status);
    },
    hostResult(id,ok) {
      if (!stopped) scene.hostResult(id,ok);
    },
    pause() { if (!stopped) {if(dynamicViewport)scene.retireFrame();scene.pause();} },
    resume() { if (!stopped) scene.resume(); },
    close: retire
  });
}

export function installAndroidPortableProject(definition) {
  const project = createAndroidPortableProject(definition,globalThis.EgretNativePlayer);
  globalThis.EgretPlayerProject = project;
  return project;
}

/** Actual app-owned Android window services, available only on a standalone opted-in Activity. */
export async function createAndroidNativeWindow(host){
  if(!host?.sharedGameCapabilities?.includes('host.windowControls')||typeof host.host?.call!=='function')
    throw new Error('Native standalone window controls unavailable');
  const call=action=>host.host.call('egret.windowControl',{action},host.signal);
  const handlers=new Set();let current,serial=Promise.resolve(),refreshing;
  async function update(action){
    const reply=await call(action);
    if(typeof reply?.fullscreen!=='boolean'||typeof reply.matched!=='boolean')throw new Error('Invalid native window status');
    if(current!==reply.fullscreen){current=reply.fullscreen;for(const fn of handlers)fn(current);}
    return current;
  }
  function enqueue(action){const next=serial.then(()=>update(action));serial=next.catch(()=>{});return next;}
  await enqueue('status');
  if(host.signal?.aborted)throw host.signal.reason;
  host.signal?.addEventListener('abort',()=>handlers.clear(),{once:true});
  return Object.freeze({fullscreen:()=>current,toggleFullscreen:()=>enqueue('toggle'),
    refresh(){if(!refreshing)refreshing=enqueue('status').finally(()=>{refreshing=undefined;});return refreshing;},
    onFullscreenChange(fn){if(typeof fn!=='function')throw new TypeError('Expected window observer');host.signal?.throwIfAborted();handlers.add(fn);return ()=>handlers.delete(fn);},
    async focus(){const result=await call('focus');if(typeof result?.focused!=='boolean')throw new Error('Invalid native focus response');return result.focused;},
    async reload(){const result=await call('reload');if(result?.accepted!==true)throw new Error('Native reopen refused');return true;}
  });
}

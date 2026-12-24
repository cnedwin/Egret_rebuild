// SPDX-License-Identifier: Apache-2.0
import { createPortableScene } from '../project/portable-scene.mjs';
import { createHarmonyAssetReads } from './asset-reads.mjs';
import { createHarmonyNetworkMailbox } from './network-mailbox.mjs';
import { createHarmonyMedia } from './raster.mjs';
import { createHarmonyEditorMailbox } from './editor-mailbox.mjs';
import { senseCapabilities, withSharedGameMedia } from '../project/shared-game-capabilities.mjs';
import { createNativeRequestMailbox } from '../project/network-mailbox.mjs';
import { checkViewport } from '../project/portable-viewport.mjs';

function decodeProgramCatalog(encoded){
  if(typeof encoded!=='string'||encoded.length>65500||!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(encoded))
    throw new TypeError('Invalid native program catalog');
  const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/',padding=encoded.endsWith('==')?2:encoded.endsWith('=')?1:0;
  const bytes=new Uint8Array(encoded.length/4*3-padding);
  if(bytes.length>49120)throw new RangeError('Native program catalog exceeds host request limit');
  for(let i=0,o=0;i<encoded.length;i+=4){
    const a=alphabet.indexOf(encoded[i]),b=alphabet.indexOf(encoded[i+1]),c=Math.max(0,alphabet.indexOf(encoded[i+2])),d=Math.max(0,alphabet.indexOf(encoded[i+3]));
    bytes[o++]=a<<2|b>>4;if(o<bytes.length)bytes[o++]=b<<4|c>>2;if(o<bytes.length)bytes[o++]=c<<6|d;
  }
  return bytes.buffer;
}

/** The surface as the page of the host measured it last. The page may do so at any time; a game follows between two frames. */
function measuredSurface() {
  let latest, arrived;
  return {
    get latest() { return latest; },
    accept(value) {
      const next = checkViewport(value, 'HarmonyOS');
      if (latest && next.revision < latest.revision) throw Error('HarmonyOS viewport revision regressed');
      if (latest?.revision === next.revision) return false;
      latest = next;
      arrived?.();
      return true;
    },
    /** A game opens with the size of its surface, so it waits until the page has one to measure. */
    first(signal) {
      return new Promise((resolve, reject) => {
        const settle = (finish, value) => {
          clearTimeout(timer);
          signal.removeEventListener('abort', stop);
          arrived = undefined;
          finish(value);
        };
        const stop = () => settle(reject, signal.reason);
        const timer = setTimeout(() => settle(reject, Error('HarmonyOS measured viewport was not published')), 30000);
        signal.addEventListener('abort', stop, {once:true});
        arrived = () => settle(resolve, latest);
        if (signal.aborted) stop();
        else if (latest) arrived();
      });
    }
  };
}

const NOTHING = {left: 0, top: 0, right: 0, bottom: 0};
/**
 * What a game has of the surface that the page measured, and the pixels that are `free` on each side of it. As in a page, a
 * game that is not `whole` stays clear of what bars and a cutout cover. In a window of the other orientation than that of
 * `shape` a game has that shape, with bars. Any other has all of the surface.
 */
function placeOn(surface, {whole, shape}) {
  const {pixelWidth, pixelHeight, pixelRatio, insets} = surface;
  const turned = shape !== undefined && (pixelHeight > pixelWidth) !== (shape.height > shape.width);
  if (whole && !turned) return {viewport: surface, free: NOTHING};
  // Whole pixels, so that nothing is drawn between two of them.
  const free = Object.fromEntries(Object.entries(insets).map(([side, inset]) => [side, Math.round(inset * pixelRatio)]));
  let width = pixelWidth - free.left - free.right, height = pixelHeight - free.top - free.bottom;
  if (turned) {
    const beside = Math.max(0, Math.floor((width - height * shape.width / shape.height) / 2));
    const above = Math.max(0, Math.floor((height - width * shape.height / shape.width) / 2));
    width -= 2 * beside;
    height -= 2 * above;
    free.left += beside;
    free.right += beside;
    free.top += above;
    free.bottom += above;
  }
  return {free, viewport: checkViewport({revision: surface.revision, width: width / pixelRatio, height: height / pixelRatio,
    pixelWidth: width, pixelHeight: height, pixelRatio, insets: NOTHING}, 'HarmonyOS')};
}

export function createHarmonySession(openGame, manifest = {}, saves, options = false, audio) {
  const {networkEnabled = false, dynamicViewport = false, textEditorPassword = false, textEditorValue = false, senses: named = '', languages = '', textureBudget, textureLimit, alphaMask = false, projectFrameVersion = 0, projectClipVersion = 0, projectTintVersion = 0, projectLayerVersion = 0,projectSrgbBlendVersion=0, shaders, advancedWorld3D = false, instancedWorld3D = false, mixedWorld3D = false, composableWorld3D = false, composableLighting = false, composableShadows = false, composablePbrMaps = false, composableParticles = false, composableReflection = false, composablePost = false, composableSamplers = false, adaptiveAnisotropy = false, composableAdvancedTransparency = false, composableGlslHooks = false, composableTiledLights = false, composableSsao = false, composableCustomPost = false, composableLargeInstances = false, composableHdrInstances = false, compressedEtc2 = false,nativeProgramPrewarm=false,composableSceneScale=false,composableIbl=false,composableAdvancedShadows=false,composableUvTransform=false,composableBillboards=false,composableLinearFog=false,composableSkyCube=false,composableWater=false,composableThinTransmission=false,segmentedGeometry=false} = typeof options === 'boolean' ? {networkEnabled:options} : options;
  let published;
  let closing;
  let layout;
  // What the game has been told of its surface, and the EGL generation that drew its last frame.
  let viewport, captureEpoch;
  const surface = measuredSurface(), viewportService = Object.freeze({
    get current() { return viewport; },
    /** Which part of its surface a game has, from now on: see `placeOn`. `color` is around it. */
    cover(asked) {
      wanted = asked;
      viewport = place();
    }
  });
  // What the game has asked for with `cover`, what the page of the host knows of that, and what it has yet to be told.
  let wanted = {whole: true}, told = JSON.stringify({...NOTHING, color: 0}), news = '';
  /** Has the page show the game on its part of the surface that was measured last, and gives that part. */
  function place() {
    const {viewport, free} = placeOn(surface.latest, wanted), isWhole = Object.values(free).every(pixels => pixels === 0);
    const text = JSON.stringify({...free, color: isWhole ? 0 : wanted.color & 0xffffff});
    if (text !== told) told = news = text;
    return viewport;
  }
  const reads = createHarmonyAssetReads(manifest, (id, status) => scene.textResult(id, status));
  const network = networkEnabled ? createHarmonyNetworkMailbox((id, ok) => scene.hostResult(id, ok)) : undefined;
  const senseNames = senseCapabilities(named);
  const senses = createNativeRequestMailbox(senseNames.map(name => name.replace('host.', 'egret.')), (id, ok) => scene.hostResult(id, ok));
  const editor = createHarmonyEditorMailbox((id,ok)=>scene.hostResult(id,ok),event=>scene.editorEvent(event));
  // The renderer owner takes one catalog per native tick, including while opening.
  const programJobs=new Map(),layerJobs=new Map();
  const layersAdmitted=Number.isInteger(projectLayerVersion)&&projectLayerVersion>=1;
  let hasLayerOwner=false,layerRestore,knownLayerEpoch;
  const scene = createPortableScene({
    ...reads.bridge,
    ...(languages && {languages: () => languages}),
    hostStart(id,action,json) {
      if(action==='egret.prepareWorldPrograms'){
        if(!nativeProgramPrewarm||programJobs.size!==0)return false;
        programJobs.set(id,{id,data:decodeProgramCatalog(JSON.parse(json).catalog)});return true;
      }
      if (action==='egret.editText' || action==='egret.setEditorText') return editor.bridge.hostStart(id,action,json);
      if (senses.bridge.hostStart(id,action,json)) return true;
      if (network) return network.bridge.hostStart(id,action,json);
      throw Object.assign(Error('This player has no channel service'),{name:'NotSupportedError'});
    },
    ...(layersAdmitted&&{hostStartLayer(id,action,data){
      if(!['egret.layerBake','egret.layerRelease','egret.layerReady'].includes(action)||layerJobs.size>=8||!(data instanceof ArrayBuffer)||
        data.byteLength<16||data.byteLength>24+24+4096*88)return false;
      hasLayerOwner=true;
      // Borrow the exact page changes staged before this native layer job.
      // The owner uploads them in order on the same EGL thread before bake.
      const isReady=action==='egret.layerReady';const pages=isReady?[]:published??[];if(!isReady)published=undefined;
      layerJobs.set(id,{id,ownerOperation:isReady?2:Number(action==='egret.layerBake'),data,pages,epoch:knownLayerEpoch});return true;
    }}),
    hostCancel(id) { programJobs.delete(id);layerJobs.delete(id); editor.bridge.hostCancel(id); senses.bridge.hostCancel(id); network?.bridge.hostCancel(id); },
    hostTake(id) {const layer=layerJobs.get(id);if(layer?.response!==undefined){layerJobs.delete(id);return layer.response;}const job=programJobs.get(id);if(job?.response!==undefined){programJobs.delete(id);return job.response;}return editor.bridge.hostTake(id) ?? senses.bridge.hostTake(id) ?? network?.bridge.hostTake(id); },
    ...(saves && {
      saveRead: key => JSON.stringify({ value: saves.read(key) }),
      saveWrite: (key, value) => saves.write(key, value),
      saveRemove: key => saves.remove(key)
    }),
    ...(['play', 'gain', 'stop', 'alive', 'master'].every(name => typeof audio?.[name] === 'function') && {
      audioPlay(path, first, count, loop, gain, pan) {
        const asset = typeof path === 'string' && Object.hasOwn(manifest, path) && manifest[path];
        if (!asset || !Number.isInteger(asset.bytes) || asset.bytes <= 0 || asset.bytes > 16 * 1024 * 1024 ||
            !/^asset-[0-9a-f]{64}\.data$/.test(asset.resource)) return 0;
        return audio.play(asset.resource, asset.bytes, first, count, loop, gain, pan);
      },
      audioGain: (id, value) => audio.gain(id, value),
      audioStop: id => audio.stop(id),
      audioAlive: id => audio.alive(id),
      audioMaster: value => audio.master(value),
      ...(typeof audio.limiter==='function'&&{audioLimiter:(...args)=>audio.limiter(...args)})
    }),
    // Voices with a place and a speed. A sound that the game made has a name with a colon, and is no file.
    ...(typeof audio?.version==='function' && audio.version()===1 && {
      audioVoiceVersion: () => 1,
      audioVoice(path, first, count, start, loop, gain, pan, rate) {
        const made = typeof path === 'string' && path.includes(':');
        const asset = made ? {resource:path,bytes:0} : typeof path === 'string' && Object.hasOwn(manifest, path) && manifest[path];
        return asset ? audio.voice(asset.resource, asset.bytes, first, count, start, loop, gain, pan, rate) : 0;
      },
      audioVoiceBegin: () => audio.begin(),
      audioVoiceGain: (id, value, seconds) => audio.fade(id, value, seconds),
      audioVoiceRate: (id, value) => audio.rate(id, value),
      audioVoicePan: (id, value) => audio.pan(id, value),
      audioVoicePosition: id => audio.position(id),
      audioStore: (name, wav) => audio.store(name, wav),
      audioForget: name => audio.forget(name)
    }),
    // How much of pictures the phone keeps on its graphics card. An older host tells nothing.
    ...(Number.isInteger(textureBudget) && Number.isInteger(textureLimit) && {textureBudget:() => textureBudget, textureLimit:() => textureLimit}),
    ...(shaders?.version >= 1 && {
      projectShaderVersion: () => shaders.version,
      shader2dLanguage: () => 'glsl',
      shader2d: (number, description) => shaders.register(number, description),
      shader2dState: (number, blend) => shaders.state(number, blend),
      shader2dLog: number => shaders.log(number),
      releaseShader2d: number => { shaders.release(number); }
    }),
    upload(slot, width, height, data, worldColor = false, worldData = false) {
      (published ??= []).push({ slot, width, height, data, ...(worldColor && { worldColor }), ...(worldData && { worldData }) });
      return true;
    },
    ...(compressedEtc2&&{uploadEtc2(slot,data){(published??=[]).push({slot,compressedEtc2:true,data});return true;}}),
    release(slot) {
      (published ??= []).push({ slot, release: true });
      return true;
    }
  }, async host => {
    if (dynamicViewport) viewport = await surface.first(host.signal);
    return openGame(withSharedGameMedia(host,{...createHarmonyMedia(globalThis.EgretHarmonyRaster,host),
      ...(dynamicViewport && {viewport:viewportService})}));
  }, 'HarmonyOS', {
    dynamicViewport,advanced2D:true,alphaMask,staticLayers:layersAdmitted,staticLayersWorldHud:layersAdmitted&&projectLayerVersion>=2,srgbBlend:Number.isInteger(projectSrgbBlendVersion)&&projectSrgbBlendVersion>=1,spineTintScreen:Number.isInteger(projectFrameVersion)&&projectFrameVersion>=8&&Number.isInteger(projectTintVersion)&&projectTintVersion>=1,groupErase:Number.isInteger(projectTintVersion)&&projectTintVersion>=2,customShader2D:shaders?.version>=1,affineClip:Number.isInteger(projectFrameVersion)&&projectFrameVersion>=7&&Number.isInteger(projectClipVersion)&&projectClipVersion>=1,atomicPageReplacement:false,advancedWorld3D,instancedWorld3D,mixedWorld3D,composableWorld3D,composableLighting,composableShadows,composablePbrMaps,composableParticles,composableReflection,composablePost,composableSamplers,adaptiveAnisotropy,composableAdvancedTransparency,composableGlslHooks,composableTiledLights,composableSsao,composableCustomPost,composableLargeInstances,composableHdrInstances,compressedEtc2,composableSceneScale,composableIbl,composableAdvancedShadows,composableUvTransform,composableBillboards,composableLinearFog,composableSkyCube,composableWater,composableThinTransmission,segmentedGeometry,
    sharedGameCapabilities:['world3d','world3d.skinning','world3d.residentGeometry','world3d.streamGeometry','host.textEditor',
      ...(textEditorPassword ? ['host.textEditorPassword'] : []),...(textEditorValue ? ['host.textEditorValue'] : []),...senseNames,
      ...(networkEnabled ? ['network'] : []),...(advancedWorld3D ? ['world3d.advanced'] : []),...(nativeProgramPrewarm?['world3d.nativeProgramPrewarm']:[])]
  });
  const opening = scene.start().then(result => { layout = result; return result; });
  /** Before a frame: retires one that a lost EGL generation never showed, and gives the game the surface as it is now. */
  function follow(epoch) {
    if (captureEpoch !== undefined && epoch !== captureEpoch) scene.retireFrame();
    captureEpoch = epoch;
    const former = viewport;
    if (surface.latest.revision === former.revision) return;
    viewport = place();
    try { layout = scene.resize(viewport); }
    catch (error) { viewport = former; throw error; }
  }
  return Object.freeze({
    ready: opening,
    get layout() { return layout; },
    viewport(value) {
      if (!dynamicViewport || closing || !surface.accept(value)) return false;
      // The page need not wait for a frame, which a surface that is about to change may not have.
      place();
      return true;
    },
    /** The pixels that the game leaves free on each side of its page and the colour there, as text, once for each change. */
    place() {
      const text = news;
      news = '';
      return text;
    },
    programRequests(){return [...programJobs.values()].filter(job=>job.response===undefined);},
    programResult(id,count){const job=programJobs.get(id);if(!job||job.response!==undefined)return false;const ok=Number.isInteger(count)&&count>=8;job.response=ok?JSON.stringify({preparedPrograms:count}):'Native program preparation failed';scene.hostResult(id,ok);return true;},
    layerRequests(){return [...layerJobs.values()].filter(job=>job.response===undefined);},
    layerResult(id,status,epoch){
      const job=layerJobs.get(id);if(!job||job.response!==undefined)return false;
      const ok=status===0&&Number.isSafeInteger(epoch)&&epoch>=0&&(job.epoch===undefined||job.epoch===epoch);if(ok)knownLayerEpoch=epoch;
      job.response=ok?JSON.stringify({epoch}):'Native retained layer command refused';scene.hostResult(id,ok);return true;
    },
    layerRestoreState(epoch){
      if(!hasLayerOwner)return 1;
      if(knownLayerEpoch!==epoch){
        // Epoch loss retires queued old jobs, before the owner touches the new context.
        knownLayerEpoch=epoch;
        for(const job of [...layerJobs.values()])if(job.response===undefined&&job.epoch!==undefined&&job.epoch!==epoch){
          job.response='Native retained layer owner changed epoch';scene.hostResult(job.id,false);
        }
      }
      if(layerRestore?.epoch!==epoch){
        const own={epoch,state:0};layerRestore=own;
        Promise.resolve().then(()=>scene.restoreLayers(epoch)).then(()=>{if(layerRestore===own)own.state=1;},()=>{if(layerRestore===own)own.state=-1;});
      }
      return layerRestore.state===1&&!scene.captureReady()?0:layerRestore.state;
    },
    confirmLayerFrame:index=>scene.confirmFrame(index),
    readRequests: reads.pull,
    readResult: reads.deliver,
    editorRequests: editor.pull,
    editorResult: editor.deliver,
    editorEvent: editor.event,
    senseRequests: senses.pull,
    senseResult: senses.deliver,
    networkRequests: () => network?.pull() ?? [],
    networkResult: (id, ok, text) => network?.deliver(id, ok, text),
    pages(freshDevice=true) {
      if (!layout || closing) throw Error('Harmony session unavailable');
      published = [];
      try {
        if (!scene.publish(freshDevice)) throw Error('Harmony atlas publication failed');
        return published;
      } finally {
        // JSVM holds the returned array for this upload. The session keeps no
        // second copy of freshly generated page bytes while it is suspended.
        published = undefined;
      }
    },
    frame(index, epoch, previous) {
      if (!layout || closing) throw Error('Harmony session unavailable');
      if (dynamicViewport) follow(epoch);
      try {
        const packet = scene.frame(index, epoch, previous);
        // Ordinary frames cross as one ArrayBuffer. Only a changed ownership
        // snapshot carries page operations, consumed before the first draw.
        return published ? { packet, pages: published } : packet;
      } finally {
        published = undefined;
      }
    },
    worldGeometryBatch(epoch, frameId, ordinal) {
      if (!layout || closing) throw Error('Harmony session unavailable');
      return scene.worldGeometryBatch(epoch, frameId, ordinal);
    },
    recoverWorldFrame(epoch, frameId) {
      if (!layout || closing) throw Error('Harmony session unavailable');
      return scene.recoverWorldFrame(epoch, frameId);
    },
    pointer(type, id, x, y) {
      if (!layout || closing) return false;
      if (!dynamicViewport) return scene.touch(type, id, x, y, layout.width, layout.height);
      // The page gives places in units of the surface. One on a surface that the game has yet to hear of is nowhere on its stage.
      return surface.latest.revision === viewport.revision && scene.touch(type, id, x, y, viewport.width, viewport.height);
    },
    cancelPointers() { scene.cancelTouches(); },
    /** The phone is short of memory: `moderate` for what can be made again, or `critical`. */
    memoryPressure(level) { if (layout && !closing) scene.memoryPressure(level); },
    /** The graphics card had no memory for the page in `slot`. True where the pages are fewer when they are asked for again. */
    textureRefused(slot) { return layout !== undefined && !closing && scene.textureRefused(slot); },
    /** What the game has of pictures, and how much of them is on the graphics card. */
    textureMemory() { return layout && !closing ? scene.textureMemory() : undefined; },
    pause() {
      editor.pause();
      if (dynamicViewport) scene.retireFrame();
      scene.pause();
    },
    resume() { editor.resume(); scene.resume(); },
    close() {
      closing ??= scene.close().finally(() => { editor.close();senses.close();programJobs.clear();layerJobs.clear();layerRestore=undefined;layout = undefined; });
      return closing;
    }
  });
}

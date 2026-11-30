// SPDX-License-Identifier: Apache-2.0
import { createPortableScene } from '../project/portable-scene.mjs';
import { createHarmonyAssetReads } from './asset-reads.mjs';
import { createHarmonyNetworkMailbox } from './network-mailbox.mjs';
import { createHarmonyMedia } from './raster.mjs';
import { createHarmonyEditorMailbox } from './editor-mailbox.mjs';
import { withSharedGameMedia } from '../project/shared-game-capabilities.mjs';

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

export function createHarmonySession(openGame, manifest = {}, saves, options = false, audio) {
  const {networkEnabled = false, alphaMask = false, projectFrameVersion = 0, projectClipVersion = 0, projectTintVersion = 0, advancedWorld3D = false, instancedWorld3D = false, mixedWorld3D = false, composableWorld3D = false, composableLighting = false, composableShadows = false, composablePbrMaps = false, composableParticles = false, composableReflection = false, composablePost = false, composableSamplers = false, composableAdvancedTransparency = false, composableGlslHooks = false, composableTiledLights = false, composableSsao = false, composableCustomPost = false, composableLargeInstances = false, composableHdrInstances = false, compressedEtc2 = false,nativeProgramPrewarm=false,composableSceneScale=false,composableIbl=false,composableAdvancedShadows=false,composableUvTransform=false,composableBillboards=false,segmentedGeometry=false} = typeof options === 'boolean' ? {networkEnabled:options} : options;
  let published;
  let closing;
  let layout;
  const reads = createHarmonyAssetReads(manifest, (id, status) => scene.textResult(id, status));
  const network = networkEnabled ? createHarmonyNetworkMailbox((id, ok) => scene.hostResult(id, ok)) : undefined;
  const editor = createHarmonyEditorMailbox((id,ok)=>scene.hostResult(id,ok),event=>scene.editorEvent(event));
  // The renderer owner takes one catalog per native tick, including while opening.
  const programJobs=new Map();
  const scene = createPortableScene({
    ...reads.bridge,
    hostStart(id,action,json) {
      if(action==='egret.prepareWorldPrograms'){
        if(!nativeProgramPrewarm||programJobs.size!==0)return false;
        programJobs.set(id,{id,data:decodeProgramCatalog(JSON.parse(json).catalog)});return true;
      }
      if (action==='egret.editText') return editor.bridge.hostStart(id,action,json);
      if (network) return network.bridge.hostStart(id,action,json);
      throw Object.assign(Error('This player has no channel service'),{name:'NotSupportedError'});
    },
    hostCancel(id) { programJobs.delete(id); editor.bridge.hostCancel(id); network?.bridge.hostCancel(id); },
    hostTake(id) {const job=programJobs.get(id);if(job?.response!==undefined){programJobs.delete(id);return job.response;}return editor.bridge.hostTake(id) ?? network?.bridge.hostTake(id); },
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
    upload(slot, width, height, data, worldColor = false, worldData = false) {
      (published ??= []).push({ slot, width, height, data, ...(worldColor && { worldColor }), ...(worldData && { worldData }) });
      return true;
    },
    ...(compressedEtc2&&{uploadEtc2(slot,data){(published??=[]).push({slot,compressedEtc2:true,data});return true;}}),
    release(slot) {
      (published ??= []).push({ slot, release: true });
      return true;
    }
  }, host => openGame(withSharedGameMedia(host,createHarmonyMedia(globalThis.EgretHarmonyRaster,host),{
    // The whole-run contract includes graphemes, unlike the narrower glyph
    // and explicit prepared-page paths which still work without Segmenter.
    runRasterAvailable:typeof globalThis.Intl?.Segmenter === 'function'
  })), 'HarmonyOS', {
    advanced2D:true,alphaMask,spineTintScreen:Number.isInteger(projectFrameVersion)&&projectFrameVersion>=8&&Number.isInteger(projectTintVersion)&&projectTintVersion>=1,affineClip:Number.isInteger(projectFrameVersion)&&projectFrameVersion>=7&&Number.isInteger(projectClipVersion)&&projectClipVersion>=1,atomicPageReplacement:false,advancedWorld3D,instancedWorld3D,mixedWorld3D,composableWorld3D,composableLighting,composableShadows,composablePbrMaps,composableParticles,composableReflection,composablePost,composableSamplers,composableAdvancedTransparency,composableGlslHooks,composableTiledLights,composableSsao,composableCustomPost,composableLargeInstances,composableHdrInstances,compressedEtc2,composableSceneScale,composableIbl,composableAdvancedShadows,composableUvTransform,composableBillboards,segmentedGeometry,
    sharedGameCapabilities:['world3d','world3d.skinning','world3d.residentGeometry','world3d.streamGeometry','host.textEditor',
      ...(networkEnabled ? ['network'] : []),...(advancedWorld3D ? ['world3d.advanced'] : []),...(nativeProgramPrewarm?['world3d.nativeProgramPrewarm']:[])]
  });
  const opening = scene.start().then(result => { layout = result; return result; });
  return Object.freeze({
    ready: opening,
    programRequests(){return [...programJobs.values()].filter(job=>job.response===undefined);},
    programResult(id,count){const job=programJobs.get(id);if(!job||job.response!==undefined)return false;const ok=Number.isInteger(count)&&count>=8;job.response=ok?JSON.stringify({preparedPrograms:count}):'Native program preparation failed';scene.hostResult(id,ok);return true;},
    readRequests: reads.pull,
    readResult: reads.deliver,
    editorRequests: editor.pull,
    editorResult: editor.deliver,
    editorEvent: editor.event,
    networkRequests: () => network?.pull() ?? [],
    networkResult: (id, ok, text) => network?.deliver(id, ok, text),
    pages() {
      if (!layout || closing) throw Error('Harmony session unavailable');
      published = [];
      try {
        if (!scene.publish()) throw Error('Harmony atlas publication failed');
        return published;
      } finally {
        // JSVM holds the returned array for this upload. The session keeps no
        // second copy of freshly generated page bytes while it is suspended.
        published = undefined;
      }
    },
    frame(index, epoch, previous) {
      if (!layout || closing) throw Error('Harmony session unavailable');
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
      return scene.touch(type, id, x, y, layout.width, layout.height);
    },
    cancelPointers() { scene.cancelTouches(); },
    pause() { editor.pause(); scene.pause(); },
    resume() { editor.resume(); scene.resume(); },
    close() {
      closing ??= scene.close().finally(() => { editor.close();programJobs.clear();layout = undefined; });
      return closing;
    }
  });
}

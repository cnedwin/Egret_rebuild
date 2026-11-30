// SPDX-License-Identifier: Apache-2.0
import { createPortableScene } from '../project/portable-scene.mjs';
import { createHarmonyAssetReads } from './asset-reads.mjs';
import { createHarmonyNetworkMailbox } from './network-mailbox.mjs';
import { createHarmonyMedia } from './raster.mjs';
import { createHarmonyEditorMailbox } from './editor-mailbox.mjs';
import { withSharedGameMedia } from '../project/shared-game-capabilities.mjs';

export function createHarmonySession(openGame, manifest = {}, saves, options = false, audio) {
  const {networkEnabled = false, alphaMask = false, advancedWorld3D = false, instancedWorld3D = false, mixedWorld3D = false, composableWorld3D = false, composableLighting = false, composableShadows = false, composablePbrMaps = false, composableParticles = false, composableReflection = false, composablePost = false, composableSamplers = false, composableAdvancedTransparency = false, composableGlslHooks = false, composableTiledLights = false, composableSsao = false, composableCustomPost = false, composableLargeInstances = false, composableHdrInstances = false, compressedEtc2 = false} = typeof options === 'boolean' ? {networkEnabled:options} : options;
  let published;
  let closing;
  let layout;
  const reads = createHarmonyAssetReads(manifest, (id, status) => scene.textResult(id, status));
  const network = networkEnabled ? createHarmonyNetworkMailbox((id, ok) => scene.hostResult(id, ok)) : undefined;
  const editor = createHarmonyEditorMailbox((id,ok)=>scene.hostResult(id,ok),event=>scene.editorEvent(event));
  const scene = createPortableScene({
    ...reads.bridge,
    hostStart(id,action,json) {
      if (action==='egret.editText') return editor.bridge.hostStart(id,action,json);
      if (network) return network.bridge.hostStart(id,action,json);
      throw Object.assign(Error('This player has no channel service'),{name:'NotSupportedError'});
    },
    hostCancel(id) { editor.bridge.hostCancel(id); network?.bridge.hostCancel(id); },
    hostTake(id) { return editor.bridge.hostTake(id) ?? network?.bridge.hostTake(id); },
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
      audioMaster: value => audio.master(value)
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
    advanced2D:true,alphaMask,atomicPageReplacement:false,advancedWorld3D,instancedWorld3D,mixedWorld3D,composableWorld3D,composableLighting,composableShadows,composablePbrMaps,composableParticles,composableReflection,composablePost,composableSamplers,composableAdvancedTransparency,composableGlslHooks,composableTiledLights,composableSsao,composableCustomPost,composableLargeInstances,composableHdrInstances,compressedEtc2,
    sharedGameCapabilities:['world3d','world3d.skinning','world3d.residentGeometry','world3d.streamGeometry','host.textEditor',
      ...(networkEnabled ? ['network'] : []),...(advancedWorld3D ? ['world3d.advanced'] : [])]
  });
  const opening = scene.start().then(result => { layout = result; return result; });
  return Object.freeze({
    ready: opening,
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
      closing ??= scene.close().finally(() => { editor.close(); layout = undefined; });
      return closing;
    }
  });
}

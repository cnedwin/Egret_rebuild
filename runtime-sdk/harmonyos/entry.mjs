// SPDX-License-Identifier: Apache-2.0
import { advanceClock, clearClock } from './clock.mjs';
import '../android/player/v8/project-bootstrap.js';
import { createHarmonySession } from './session.mjs';
import { openGame } from 'egret-harmony:game';
import manifest from 'egret-harmony:assets';
import networkEnabled from 'egret-harmony:network';

// The console of a bare JSVM prints nowhere.
if (globalThis.EgretHarmonyLog) {
  globalThis.console ??= {};
  globalThis.EgretRuntimeErrors.openConsole();
}

// A test alone: where the script spends a frame, and whether the machine compiles it.
if (globalThis.EgretHarmonyLog) {
  const say = text => globalThis.EgretHarmonyLog('info', text), sums = {}, most = {};
  let step = 'rest', mark = Date.now(), frames = 0, since = mark, frame = {};
  const enter = next => {
    const now = Date.now(), before = step;
    frame[step] = (frame[step] ?? 0) + now - mark;
    mark = now;
    step = next;
    return before;
  };
  let seen = {};
  globalThis.EgretCost = {enter, say, holds(name, value) { seen[name] = value; },
    timed(name, call) { const before = enter(name); try { return call(); } finally { enter(before); } },
    shown() {
      enter(step);
      for (const [name, ms] of Object.entries(frame)) { sums[name] = (sums[name] ?? 0) + ms; most[name] = Math.max(most[name] ?? 0, ms); }
      frame = {};
      if (++frames < 60 || mark - since < 2000) return;
      say(`SCRIPT ${frames} frames | ` + Object.keys(sums).map(name => `${name} ${(sums[name] / frames).toFixed(1)} ${most[name]}`).join(', ') + ' | ' +
        Object.entries(seen).map(([name, value]) => `${name} ${value}`).join(', '));
      for (const name of Object.keys(sums)) sums[name] = most[name] = 0;
      frames = 0;
      since = mark;
    }};
  let from = Date.now(), value = 0;
  for (let i = 0; i < 3000000; i++) value = (value * 31 + i) | 0;
  say(`PROBE WebAssembly ${typeof WebAssembly}, three million steps of a loop ${Date.now() - from} ms (${value})`);
}

const session = createHarmonySession(openGame, manifest, globalThis.EgretHarmonySave,
  {networkEnabled,
    // The page of the host measures the surface of a package that asked for it. An older host does not, and shows the design.
    dynamicViewport:typeof EGRET_HARMONY_DYNAMIC_VIEWPORT !== 'undefined' && EGRET_HARMONY_DYNAMIC_VIEWPORT &&
      globalThis.EgretHarmonyViewportVersion === 1,
    // An older host has an editor that shows a password.
    textEditorPassword:globalThis.EgretHarmonyTextEditorPasswordVersion === 1,
    // An older host keeps what a game takes away from the words in its editor.
    textEditorValue:globalThis.EgretHarmonyTextEditorValueVersion === 1,
    // The names of what the phone has for this game. An older host has none.
    senses:globalThis.EgretHarmonySenses,
    // What the graphics card keeps of pictures. An older host keeps 64 MiB.
    textureBudget:globalThis.EgretHarmonyTextureBudget,textureLimit:globalThis.EgretHarmonyTextureLimit,
    // The languages of the system. An older host tells none.
    languages:globalThis.EgretHarmonyLanguages,
    projectFrameVersion:globalThis.EgretHarmonyProjectFrameVersion,projectClipVersion:globalThis.EgretHarmonyProjectClipVersion,projectTintVersion:globalThis.EgretHarmonyProjectTintVersion,alphaMask:Number.isInteger(globalThis.EgretHarmonyProjectMaskVersion) && globalThis.EgretHarmonyProjectMaskVersion>=1,advancedWorld3D:typeof EGRET_HARMONY_ADVANCED_WORLD3D !== 'undefined' && EGRET_HARMONY_ADVANCED_WORLD3D,
    instancedWorld3D:Number.isInteger(globalThis.EgretHarmonyWorldInstancingVersion) && globalThis.EgretHarmonyWorldInstancingVersion>=1,
    mixedWorld3D:Number.isInteger(globalThis.EgretHarmonyWorldMixedMaterialsVersion) && globalThis.EgretHarmonyWorldMixedMaterialsVersion>=1,
    composableWorld3D:Number.isInteger(globalThis.EgretHarmonyWorldComposableVersion) && globalThis.EgretHarmonyWorldComposableVersion>=1,
    composableLighting:Number.isInteger(globalThis.EgretHarmonyWorldComposableVersion) && globalThis.EgretHarmonyWorldComposableVersion>=2,
    composableShadows:Number.isInteger(globalThis.EgretHarmonyWorldComposableVersion) && globalThis.EgretHarmonyWorldComposableVersion>=3,
    composablePbrMaps:Number.isInteger(globalThis.EgretHarmonyWorldComposableVersion) && globalThis.EgretHarmonyWorldComposableVersion>=4,
    composableParticles:Number.isInteger(globalThis.EgretHarmonyWorldComposableVersion) && globalThis.EgretHarmonyWorldComposableVersion>=5,

    composableReflection:Number.isInteger(globalThis.EgretHarmonyWorldComposableVersion) && globalThis.EgretHarmonyWorldComposableVersion>=6,
    composablePost:Number.isInteger(globalThis.EgretHarmonyWorldComposableVersion) && globalThis.EgretHarmonyWorldComposableVersion>=7,
    adaptiveAnisotropy:globalThis.EgretHarmonyWorldAdaptiveSamplerVersion===2,
    composableSamplers:Number.isInteger(globalThis.EgretHarmonyWorldComposableVersion) && globalThis.EgretHarmonyWorldComposableVersion>=8,
    composableAdvancedTransparency:Number.isInteger(globalThis.EgretHarmonyWorldComposableVersion) && globalThis.EgretHarmonyWorldComposableVersion>=9,
    composableGlslHooks:Number.isInteger(globalThis.EgretHarmonyWorldComposableGlslHooksVersion)&&globalThis.EgretHarmonyWorldComposableGlslHooksVersion>=1,
    composableTiledLights:Number.isInteger(globalThis.EgretHarmonyWorldComposableVersion) && globalThis.EgretHarmonyWorldComposableVersion>=10,
    segmentedGeometry:Number.isInteger(globalThis.EgretHarmonyWorldSegmentedGeometryVersion)&&globalThis.EgretHarmonyWorldSegmentedGeometryVersion>=1,
    composableHdrInstances:Number.isInteger(globalThis.EgretHarmonyWorldComposableVersion) && globalThis.EgretHarmonyWorldComposableVersion>=12,
    composableLargeInstances:Number.isInteger(globalThis.EgretHarmonyWorldComposableVersion) && globalThis.EgretHarmonyWorldComposableVersion>=12,
    composableSsao:Number.isInteger(globalThis.EgretHarmonyWorldComposableVersion) && globalThis.EgretHarmonyWorldComposableVersion>=11,
    composableCustomPost:Number.isInteger(globalThis.EgretHarmonyWorldComposableVersion) && globalThis.EgretHarmonyWorldComposableVersion>=11,
    compressedEtc2:Number.isInteger(globalThis.EgretHarmonyWorldCompressedEtc2Version)&&globalThis.EgretHarmonyWorldCompressedEtc2Version>=1,
    projectLayerVersion:globalThis.EgretHarmonyProjectLayerVersion,
    projectSrgbBlendVersion:globalThis.EgretHarmonyProjectSrgbBlendVersion,
    // What takes the custom shaders of the game. An older host has none.
    shaders:globalThis.EgretHarmonyShaders,
    nativeProgramPrewarm:Number.isInteger(globalThis.EgretHarmonyWorldProgramPrewarmVersion)&&globalThis.EgretHarmonyWorldProgramPrewarmVersion>=1,
    composableAdvancedShadows:Number.isInteger(globalThis.EgretHarmonyWorldComposableVersion)&&globalThis.EgretHarmonyWorldComposableVersion>=14,
    composableUvTransform:Number.isInteger(globalThis.EgretHarmonyWorldComposableVersion)&&globalThis.EgretHarmonyWorldComposableVersion>=15,
    composableBillboards:Number.isInteger(globalThis.EgretHarmonyWorldComposableVersion)&&globalThis.EgretHarmonyWorldComposableVersion>=16,
    composableLinearFog:Number.isInteger(globalThis.EgretHarmonyWorldComposableVersion)&&globalThis.EgretHarmonyWorldComposableVersion>=17,
    composableSkyCube:Number.isInteger(globalThis.EgretHarmonyWorldComposableVersion)&&globalThis.EgretHarmonyWorldComposableVersion>=18,
    composableWater:Number.isInteger(globalThis.EgretHarmonyWorldComposableVersion)&&globalThis.EgretHarmonyWorldComposableVersion>=19,
    composableThinTransmission:Number.isInteger(globalThis.EgretHarmonyWorldComposableVersion)&&globalThis.EgretHarmonyWorldComposableVersion>=20,
    composableIbl:Number.isInteger(globalThis.EgretHarmonyWorldComposableVersion)&&globalThis.EgretHarmonyWorldComposableVersion>=13,
    composableSceneScale:Number.isInteger(globalThis.EgretHarmonyWorldSceneScaleVersion)&&globalThis.EgretHarmonyWorldSceneScaleVersion===1},
  globalThis.EgretHarmonyAudio);
globalThis.EgretHarmonyHasAssets = Object.keys(manifest).length > 0;
globalThis.EgretHarmonyHasNetwork = networkEnabled;
let closed = false;
const failure = error => { globalThis.EgretHarmonyStatus = { state: 'error', message: String(error) }; };
globalThis.EgretHarmonyStatus = { state: 'opening' };
session.ready.then(() => {
  // The stage takes another size with its surface, and the host reads it before every frame.
  if (!closed && globalThis.EgretHarmonyStatus.state === 'opening') globalThis.EgretHarmonyStatus =
    { state: 'ready', get width() { return session.layout.width; }, get height() { return session.layout.height; } };
}, failure);
// Each native call runs on the same owning thread, and borrows returned ArrayBuffers only
// until upload or draw has completed. The session owns all underlying game assets.
globalThis.EgretHarmonyTick = timestamp => advanceClock(timestamp);
globalThis.EgretHarmonyPages = fresh => session.pages(fresh);
globalThis.EgretHarmonyReadRequests = capacity => session.readRequests(capacity);
globalThis.EgretHarmonyReadResult = (id, data) => session.readResult(id, data);
globalThis.EgretHarmonyEditorRequests = () => JSON.stringify(session.editorRequests());
globalThis.EgretHarmonyEditorResult = (id, confirmed, text) => session.editorResult(id,confirmed,text);
globalThis.EgretHarmonyEditorEvent = (id,type,text) => session.editorEvent(id,type,text);
globalThis.EgretHarmonyNetworkRequests = () => JSON.stringify(session.networkRequests());
globalThis.EgretHarmonyNetworkResult = (id, ok, text) => session.networkResult(id, ok, text);
globalThis.EgretHarmonySenseRequests = () => JSON.stringify(session.senseRequests());
globalThis.EgretHarmonySenseResult = (id, ok, text) => session.senseResult(id, ok, text);
globalThis.EgretHarmonyProgramRequests = () => session.programRequests();
globalThis.EgretHarmonyProgramResult = (id,count) => session.programResult(id,count);
globalThis.EgretHarmonyLayerRequests = () => session.layerRequests();
globalThis.EgretHarmonyLayerResult = (id,status,epoch) => session.layerResult(id,status,epoch);
globalThis.EgretHarmonyLayerRestoreState = epoch => session.layerRestoreState(epoch);
globalThis.EgretHarmonyLayerFramePresented = index => session.confirmLayerFrame(index);
globalThis.EgretHarmonyFrame = (tick, epoch, previous) => {
  const cost = globalThis.EgretCost;
  if (!cost) return session.frame(tick, epoch, previous);
  const before = cost.enter('frame');
  try { return session.frame(tick, epoch, previous); }
  finally { cost.enter(before); cost.shown(); }
};
globalThis.EgretHarmonyWorldGeometryBatch = (epoch, frameId, ordinal) => session.worldGeometryBatch(epoch, frameId, ordinal);
globalThis.EgretHarmonyRecoverWorldFrame = (epoch, frameId) => session.recoverWorldFrame(epoch, frameId);
// In pixels of the surface, with what bars and a cutout cover at its edges.
globalThis.EgretHarmonyViewport = (revision, pixelWidth, pixelHeight, pixelRatio, left, top, right, bottom) => session.viewport({
  revision, width: pixelWidth / pixelRatio, height: pixelHeight / pixelRatio, pixelWidth, pixelHeight, pixelRatio,
  insets: { left: left / pixelRatio, top: top / pixelRatio, right: right / pixelRatio, bottom: bottom / pixelRatio }
});
// How many pixels the game leaves free on each side of its page, when that has changed.
globalThis.EgretHarmonyPlace = () => session.place();
globalThis.EgretHarmonyPointer = (phase, id, x, y) => session.pointer(phase, id, x, y);
globalThis.EgretHarmonyCancel = () => session.cancelPointers();
globalThis.EgretHarmonyMemoryPressure = level => session.memoryPressure(level);
globalThis.EgretHarmonyTextureRefused = slot => session.textureRefused(slot);
globalThis.EgretHarmonyPause = () => session.pause();
globalThis.EgretHarmonyResume = () => session.resume();
globalThis.EgretHarmonyClose = () => {
  if (closed) return;
  closed = true;
  clearClock();
  globalThis.EgretRuntimeTasks.closeScripts();
  // Native teardown observes the status; callers awaiting close can inspect the game's receipt.
  return session.close().then(result => {
    clearClock();
    globalThis.EgretHarmonyStatus = { state: 'closed' };
    return result;
  }, failure);
};

// SPDX-License-Identifier: Apache-2.0
// Shared vocabulary for packaging diagnostics and the negotiated game entry.
export const SHARED_GAME_CAPABILITIES = Object.freeze([
  'assets', 'input.touch', 'storage', 'audio','audio.nativeDynamics','audio.gamePause', 'ui', 'ui.text', 'ui.views', 'ui.confirm', 'ui.dragAndDrop', 'ui.glyphs', 'ui.alphaMask', 'ui.affineClip', 'ui.spineTintScreen','ui.groupErase','ui.customShader2D','ui.staticLayers','ui.staticLayersWorldHud','ui.srgbBlend', 'images', 'network',
  'world3d', 'world3d.skinning', 'world3d.residentGeometry', 'world3d.streamGeometry',
  'world3d.advanced', 'world3d.transparent', 'world3d.customFragment', 'world3d.planarReflection', 'world3d.instancing', 'world3d.mixedMaterials', 'world3d.composable', 'world3d.composableLighting', 'world3d.composableShadows', 'world3d.composablePbrMaps', 'world3d.composableParticles', 'world3d.composableReflection', 'world3d.composablePost', 'world3d.composableSamplers', 'world3d.composableAdvancedTransparency', 'world3d.composableGlslHooks','world3d.composableMetalHooks','world3d.composableMetalPost','world3d.composableTiledLights','world3d.composableSsao','world3d.composableCustomPost','world3d.composableLargeInstances','world3d.composableHdrInstances','world3d.compressedEtc2','world3d.composableSceneScale','world3d.segmentedGeometry','world3d.composableIbl','world3d.composableAdvancedShadows','world3d.composableUvTransform','world3d.composableBillboards','world3d.composableLinearFog','world3d.composableSkyCube','world3d.composableWater','world3d.composableThinTransmission',
  'host.textEditor','host.textEditorPassword','host.textEditorValue','host.gameCenter','host.storeKit','host.signInWithApple','world3d.nativeProgramPrewarm','host.windowControls','input.keyboard','host.canvas2d',
  'host.vibrate','host.motion','host.location','host.keepAwake'
]);
const known = new Set(SHARED_GAME_CAPABILITIES);

/** What a native host has of the senses of a phone. It names them with a space between; an older host names none. */
export const senseCapabilities = names =>
  ['vibrate','motion','location','keepAwake'].filter(name => String(names ?? '').split(' ').includes(name)).map(name => 'host.' + name);

export function validateSharedGameCapabilities(values, label = 'Shared game capabilities') {
  if (!Array.isArray(values) && !(values instanceof Set)) throw new TypeError(label + ' must be an array or Set');
  const result = [...values];
  if (result.some(value => !known.has(value))) throw new RangeError(label + ' contain an unknown capability');
  if (new Set(result).size !== result.length) throw new RangeError(label + ' contain a duplicate capability');
  return Object.freeze(result);
}

const methods = (object, names) => names.every(name => typeof object?.[name] === 'function');
export const hasRunRaster = raster => methods(raster, ['loadPng','measureText','measureTextInk','graphemes','drawText']);
const assetMethods = ['readText','readBytes','readChunks'];
const saveMethods = ['getItem','setItem','removeItem'];
const audioMethods = ['play','gain','stop','alive','master'];

/** Host-level services must actually be present; explicit capability claims alone are not enough. */
export function usableSharedGameCapabilities(host, declared, raster = host.raster) {
  return Object.freeze(validateSharedGameCapabilities(declared).filter(id => {
    switch (id) {
      case 'assets': return methods(host.assets,assetMethods);
      case 'storage': return methods(host.storage,saveMethods);
      case 'audio': return methods(host.audio,audioMethods);
      case 'audio.nativeDynamics': return methods(host.audio,[...audioMethods,'limiter','subscribe','onTick']);
      case 'audio.gamePause': return methods(host.audio,[...audioMethods,'pauseGame','subscribe','onTick']);
      case 'ui.text': return hasRunRaster(raster);
      case 'host.canvas2d': return methods(raster?.canvas,['create','append','readTile','release']);
      case 'ui.dragAndDrop':
      case 'ui.confirm':
      case 'ui.views': return hasRunRaster(raster)&&methods(host.assets,assetMethods)&&
        (typeof host.decodeViewImage==='function'||typeof host.images?.decode==='function');
      case 'ui.staticLayers': case 'ui.staticLayersWorldHud': return methods(host,['createStaticLayers']);
      case 'ui.glyphs': return methods(host.text,['rasterizeGlyphs']);
      case 'images': return methods(host.images,['decode','page','updateRegion']);
      case 'network': return methods(host.network,['capabilities','request','connect']) || methods(host.host,['call']);
      case 'host.storeKit': case 'host.signInWithApple':
      case 'host.vibrate': case 'host.motion': case 'host.location': case 'host.keepAwake':
      case 'host.gameCenter': case 'host.textEditor': case 'host.textEditorPassword': case 'host.textEditorValue': return methods(host.host,['call']);
      default: return true;
    }
  }));
}

/** Translate bridge operations and the renderer's already selected profile, not a platform-name guess. */
export function portableSharedGameCapabilities(bridge, rendererCapabilities = []) {
  const capabilities = new Set(['ui','input.touch', ...validateSharedGameCapabilities(rendererCapabilities).filter(id=>id!=='audio.nativeDynamics'&&id!=='audio.gamePause'&&id!=='host.canvas2d')]);
  if (methods(bridge,['readText','readBytes','openChunks','nextChunk','takeTextResult','cancelReadText'])) capabilities.add('assets');
  if (methods(bridge,['saveRead','saveWrite','saveRemove'])) capabilities.add('storage');
  if (methods(bridge,['audioPlay','audioGain','audioStop','audioAlive','audioMaster'])) {
    capabilities.add('audio');
    if(typeof bridge.audioLimiter==='function')capabilities.add('audio.nativeDynamics');
    if(typeof bridge.audioGamePause==='function')capabilities.add('audio.gamePause');
  }
  return Object.freeze([...capabilities]);
}

/** Media adapters are attached after portable scene creation on each platform. */
export function withSharedGameMedia(host, media = {}, {runRasterAvailable = true} = {}) {
  const capabilities = new Set(host.sharedGameCapabilities ?? []);
  if (runRasterAvailable && hasRunRaster(media.raster)) capabilities.add('ui.text');
  if (methods(media.raster?.canvas,['create','append','readTile','release'])) capabilities.add('host.canvas2d');
  if (methods(media.text,['rasterizeGlyphs'])) capabilities.add('ui.glyphs');
  if (methods(media.images,['decode','page','updateRegion'])) capabilities.add('images');
  if(capabilities.has('assets')&&capabilities.has('ui.text')&&capabilities.has('images')){capabilities.add('ui.views');capabilities.add('ui.confirm');capabilities.add('ui.dragAndDrop');}
  return Object.freeze({...host,...media,sharedGameCapabilities:Object.freeze([...capabilities])});
}

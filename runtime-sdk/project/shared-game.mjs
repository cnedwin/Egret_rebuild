// SPDX-License-Identifier: Apache-2.0
import {openEngineProject} from './portable-engine-project.mjs';
import {createNativeUiHost} from './native-ui-host.mjs';
import {createPlayerNetwork} from './network.mjs';
import {validateSharedGameCapabilities, usableSharedGameCapabilities} from './shared-game-capabilities.mjs';

export {SHARED_GAME_CAPABILITIES} from './shared-game-capabilities.mjs';
const dimension = value => Number.isInteger(value) && value > 0 && value <= 16384;

/** A game definition is reusable; each open creates its own engine, scope and game state. */
export function defineSharedGame({width,height,clearColor,blendSpace,requires = [],create}) {
  if (!dimension(width) || !dimension(height)) throw new RangeError('Invalid shared game stage dimensions');
  if (clearColor !== undefined && (!Number.isInteger(clearColor) || clearColor < 0 || clearColor > 0xffffff))
    throw new RangeError('Invalid shared game clear color');
  if (typeof create !== 'function') throw new TypeError('Expected a shared game factory');
  const admitted = validateSharedGameCapabilities(requires,'Required shared game capabilities');
  if(admitted.includes('ui.dragAndDrop')&&!admitted.includes('ui.views'))throw new RangeError('ui.dragAndDrop requires ui.views');
  if(admitted.includes('ui.confirm')&&!admitted.includes('ui.views'))throw new RangeError('ui.confirm requires ui.views');
  if(admitted.includes('ui.views')&&['ui','ui.text','assets','input.touch'].some(id=>!admitted.includes(id)))
    throw new RangeError('ui.views requires ui, ui.text, assets and input.touch');
  if(blendSpace!==undefined&&blendSpace!=='linear'&&blendSpace!=='srgb')throw new RangeError('Invalid shared game blend space');
  if(blendSpace==='srgb'&&(!admitted.includes('ui.srgbBlend')||admitted.includes('ui.staticLayers')||(admitted.includes('world3d')&&!admitted.includes('world3d.composable'))))
    throw new RangeError('sRGB-coded UI requires ui.srgbBlend without retained layers');
  if(admitted.includes('ui.staticLayersWorldHud')&&(!admitted.includes('ui.staticLayers')||!admitted.includes('world3d.composable')))
    throw new RangeError('ui.staticLayersWorldHud requires ui.staticLayers and world3d.composable');
  if(admitted.includes('ui.staticLayers')&&admitted.includes('world3d')&&!admitted.includes('ui.staticLayersWorldHud'))
    throw new RangeError('ui.staticLayers is standalone 2D without the mixed HUD extension');
  if (admitted.some(id => id.startsWith('world3d.')) && !admitted.includes('world3d'))
    throw new RangeError('A World3D feature requires the world3d capability');
  if (admitted.includes('world3d.composableLighting') && !admitted.includes('world3d.composable'))
    throw new RangeError('world3d.composableLighting requires world3d.composable');
  if (admitted.includes('world3d.composableShadows') && !admitted.includes('world3d.composableLighting'))
    throw new RangeError('world3d.composableShadows requires world3d.composableLighting');
  for(const feature of ['world3d.composableSsao','world3d.composableCustomPost','world3d.composableMetalPost','world3d.composableSceneScale'])if(admitted.includes(feature)&&!admitted.includes('world3d.composablePost'))throw new RangeError(feature+' requires world3d.composablePost');
  if (admitted.includes('world3d.composablePost') && !admitted.includes('world3d.composable'))
    throw new RangeError('world3d.composablePost requires world3d.composable');
  if (admitted.includes('world3d.composablePbrMaps') && !admitted.includes('world3d.composable'))
    throw new RangeError('world3d.composablePbrMaps requires world3d.composable');
  if (admitted.includes('world3d.composableParticles') && !admitted.includes('world3d.composable'))
    throw new RangeError('world3d.composableParticles requires world3d.composable');
  if (admitted.includes('world3d.composableReflection') && !admitted.includes('world3d.composable'))
    throw new RangeError('world3d.composableReflection requires world3d.composable');
  if (admitted.includes('world3d.composableSamplers') && !admitted.includes('world3d.composable'))
    throw new RangeError('world3d.composableSamplers requires world3d.composable');
  if (admitted.includes('world3d.composableAdvancedTransparency') && !admitted.includes('world3d.composable'))
    throw new RangeError('world3d.composableAdvancedTransparency requires world3d.composable');
  if(admitted.includes('world3d.composableMetalHooks')&&!admitted.includes('world3d.composable'))throw new RangeError('world3d.composableMetalHooks requires world3d.composable');
  if(admitted.includes('world3d.composableGlslHooks')&&!admitted.includes('world3d.composable'))throw new RangeError('world3d.composableGlslHooks requires world3d.composable');
  if(admitted.includes('world3d.composableAdvancedShadows')&&!admitted.includes('world3d.composableShadows'))throw new RangeError('world3d.composableAdvancedShadows requires world3d.composableShadows');
  for(const feature of ['world3d.composableUvTransform','world3d.composableBillboards','world3d.composableWater','world3d.composableThinTransmission'])if(admitted.includes(feature)&&!admitted.includes('world3d.composable'))throw new RangeError(feature+' requires world3d.composable');
  if(admitted.includes('world3d.composableLinearFog')&&!admitted.includes('world3d.composableLighting'))throw new RangeError('world3d.composableLinearFog requires world3d.composableLighting');
  if(admitted.includes('world3d.composableSkyCube')&&!admitted.includes('world3d.composableIbl'))throw new RangeError('world3d.composableSkyCube requires world3d.composableIbl');
  if(admitted.includes('world3d.composableIbl')&&!admitted.includes('world3d.composable'))throw new RangeError('world3d.composableIbl requires world3d.composable');
  if(admitted.includes('world3d.segmentedGeometry')&&!admitted.includes('world3d.composable'))throw new RangeError('world3d.segmentedGeometry requires world3d.composable');
  if(admitted.includes('world3d.composableHdrInstances')&&!admitted.includes('world3d.composable'))throw new RangeError('world3d.composableHdrInstances requires world3d.composable');
  if(admitted.includes('world3d.composableLargeInstances')&&!admitted.includes('world3d.composable'))throw new RangeError('world3d.composableLargeInstances requires world3d.composable');
  if (admitted.includes('world3d.composableTiledLights') && !admitted.includes('world3d.composableLighting'))
    throw new RangeError('world3d.composableTiledLights requires world3d.composableLighting');
  return Object.freeze({width,height,...(clearColor !== undefined && {clearColor}),...(blendSpace!==undefined&&{blendSpace}),requires:admitted,create});
}

function missingCapabilities(missing) {
  return Object.assign(new Error('Shared game requires unsupported capabilities: ' + missing.join(', ')),{
    name:'NotSupportedError', code:'SHARED_GAME_CAPABILITY_MISSING', missing:Object.freeze(missing)
  });
}

function validateInstance(game, world) {
  if (!game || typeof game !== 'object' ||
      ['update','input','hover','wheel','pause','resume','resize','close','closedSnapshot','world3D','worldPages'].some(key => game[key] !== undefined && typeof game[key] !== 'function'))
    throw new TypeError('Invalid shared game instance');
  if (world !== (typeof game.world3D === 'function') || (!world && game.worldPages !== undefined))
    throw new TypeError('Shared game World3D declaration and factory must agree');
}

function requireWorldView(game) {
  const view = game.world3D();
  if (!view?.scene || !view?.camera) throw new TypeError('Shared game must provide a live World3D scene and camera');
  return view;
}

/**
 * Browser and native game hosts adapt capabilities and services explicitly.
 * Browser presentation is supplied by its caller; native presentation uses
 * the existing PortableGame contract, including native page ownership.
 */
/** The most labels that an atlas takes. A page has no such limit, and a label too many is not drawn at all. */
const maxLabels = 2048;
/**
 * Label atlas options. A host that draws game text at a density other than two
 * has labels of more pixels, so the byte budgets grow with the square of the
 * density and hold as many labels as the defaults hold at two.
 */
function labelOptions(density) {
  if (typeof density !== 'number' || !Number.isFinite(density) || density < 1 || density > 4 || density === 2) return {maxLabels};
  const growth = Math.max(1, (density / 2) ** 2);
  return {maxLabels, pixelRatio:density, maxLabelBytes:Math.round(16*1024*1024*growth), maxPageBytes:Math.round(24*1024*1024*growth)};
}

export async function openSharedGame(definition, host, {
  capabilities, raster = host?.raster, clock, state, subtreeEffects = false, world3D, present
} = {}) {
  const gameDefinition = defineSharedGame(definition);
  if (!host?.signal || typeof host.signal.throwIfAborted !== 'function')
    throw new TypeError('Expected a shared game host lifetime');
  host.signal.throwIfAborted();
  // Only a host with a keyboard and a mouse, the desktop host, hands keys to the game.
  const keys = host.keyboardAndMouse === true;
  if (present !== undefined && typeof present !== 'function') throw new TypeError('Expected a presentation adapter');
  const hasWorld = gameDefinition.requires.includes('world3d');
  if (hasWorld !== (world3D !== undefined) || (hasWorld &&
      (world3D?.kind !== 'browser' && (world3D?.kind !== 'native' || typeof world3D.compose !== 'function'))))
    throw new TypeError('A declared World3D game requires the matching explicit World3D adapter');
  // An explicit caller selection can narrow, but never expand, a native host's negotiated profile.
  const reported = host.sharedGameCapabilities === undefined ? undefined
    : validateSharedGameCapabilities(host.sharedGameCapabilities,'Native shared game capabilities');
  const requested = capabilities === undefined ? reported ?? []
    : validateSharedGameCapabilities(capabilities,'Adapter shared game capabilities');
  let available = usableSharedGameCapabilities(host,
    reported ? requested.filter(id => reported.includes(id)) : requested, raster);
  const missing = gameDefinition.requires.filter(id => !available.includes(id));
  if (missing.length) throw missingCapabilities(missing);
  // Provider methods can be installed even when the particular package has no
  // network profile. Ask its local capability operation before setup, not a URL.
  let network;
  if (available.includes('network') && (gameDefinition.requires.includes('network') || capabilities !== undefined)) {
    const provided = host.network;
    const candidate = ['capabilities','request','connect'].every(key => typeof provided?.[key] === 'function')
      ? provided : createPlayerNetwork(host.host);
    try {
      const report = await candidate.capabilities(host.signal);
      if (!Array.isArray(report?.httpMethods) || !report.httpMethods.length ||
          typeof report.httpHeaders !== 'boolean' || typeof report.webSocket !== 'boolean' ||
          !['reject','platform-default','unavailable'].includes(report.webSocketRedirects))
        throw new Error('Invalid shared game network capability report');
      network = candidate;
    } catch (error) {
      host.signal.throwIfAborted();
      if (gameDefinition.requires.includes('network')) throw missingCapabilities(['network']);
    }
  }
  // Do not report an unprobed optional network provider as admitted.
  if (network === undefined) available = Object.freeze(available.filter(id => id !== 'network'));
  host.signal.throwIfAborted();
  let instance, project, nativeView, nativeFacade, nativeUi, previousHud, previousWorld, previousUi, mergedPages, closing;
  let lastTick, lastFrame, lastError, captureFailed = false;
  const currentWorld3D = () => {
    if (closing) throw new Error('Shared game closed');
    return hasWorld ? requireWorldView(instance) : undefined;
  };
  const currentPages = () => {
    if (closing) throw new Error('Shared game closed');
    const hud = project.currentPages(), world = instance.worldPages?.(), overlays=nativeUi?.currentPages();
    if (world === undefined && overlays===undefined) return hud;
    if (world!==undefined&&!Array.isArray(world)) throw new TypeError('Expected a shared World3D page snapshot');
    if (hud === previousHud && world === previousWorld && overlays===previousUi) return mergedPages;
    const pages = [...hud,...(overlays??[]),...(world??[])], slots = new Set(), sources = new Set();
    for (const page of pages) {
      if (!page || slots.has(page.slot) || sources.has(page.source))
        throw new RangeError('Shared game page ownership conflict');
      if(page.compression!==undefined&&(!gameDefinition.requires.includes('world3d.compressedEtc2')||!available.includes('world3d.compressedEtc2')))throw new RangeError('Compressed world pages require explicit world3d.compressedEtc2 admission');
      slots.add(page.slot); sources.add(page.source);
    }
    previousHud = hud; previousWorld = world;previousUi=overlays;
    return mergedPages = Object.freeze(pages);
  };
  try {
    project = await openEngineProject({
      ...gameDefinition,
      async create(services) {
        if(gameDefinition.requires.includes('ui.views')){
          const {width,height}=gameDefinition;
          nativeUi=createNativeUiHost({engine:services.engine,host:{...host,raster},
            screen:{width,height,scale:1,safe:{x:0,y:0,width,height}},allowConfirm:gameDefinition.requires.includes('ui.confirm')&&available.includes('ui.confirm'),allowDragAndDrop:gameDefinition.requires.includes('ui.dragAndDrop')&&available.includes('ui.dragAndDrop'),
            labelOptions:labelOptions(host.textDensity)});
        }
        // The frames and the native views above them always have the same stage, also where an observer of it fails.
        function resizeStage(screen){
          try{nativeUi?.resize(screen);}
          finally{services.resizeStage(nativeUi?.game.frame??screen);}
        }
        let candidate;
        try {
          candidate=await gameDefinition.create(Object.freeze({
            ...services, resizeStage, sharedGameCapabilities:available, network,...(nativeUi&&{views:nativeUi.game})
          }));
        } catch(error) {
          try{nativeUi?.dispose();}
          catch(cleanup){throw new AggregateError([error,cleanup],'Shared view initialization and closure failed');}
          throw error;
        }
        // A rejected factory's resources still belong to its Scope. If it
        // produced a game object, retire its custom resources before refusal.
        try { validateInstance(candidate,hasWorld); }
        catch (error) {
          try { try { if (typeof candidate?.close === 'function') await candidate.close(); } finally { nativeUi?.dispose(); } }
          catch (cleanup) { throw new AggregateError([error,cleanup],'Shared game initialization and closure failed'); }
          throw error;
        }
        instance = candidate;
        if(!nativeUi)return candidate;
        let lastElapsed;
        return {
          ...candidate,
          update(elapsed){candidate.update?.(elapsed);const delta=lastElapsed===undefined?0:Math.min(.1,Math.max(0,(elapsed-lastElapsed)/1000));lastElapsed=elapsed;nativeUi.updateViews(delta);},
          input(event){if(!nativeUi.routeInput(event))candidate.input?.(event);},
          pause(){nativeUi.setInteractive(false);lastElapsed=undefined;candidate.pause?.();},
          resume(){nativeUi.setInteractive(true);candidate.resume?.();},
          async close(){try{await candidate.close?.();}finally{nativeUi.dispose();}}
        };
      }
    },host,{raster,clock,state,subtreeEffects,alphaMask:available.includes('ui.alphaMask'),affineClip:available.includes('ui.affineClip'),spineTintScreen:available.includes('ui.spineTintScreen'),groupErase:available.includes('ui.groupErase'),transparentStage:hasWorld,projectPageLimit:gameDefinition.requires.includes("ui.views")?191:255,
      codedFrames:present!==undefined&&gameDefinition.blendSpace==='srgb'});
    host.signal.throwIfAborted();
    if (hasWorld) currentWorld3D();
    if (world3D?.kind === 'native') {
      nativeView = world3D.compose(currentWorld3D);
      if (typeof nativeView?.encode !== 'function') throw new TypeError('Invalid native World3D presentation adapter');
      const composable=nativeView.composableWorld3D===true;
      if(nativeView.composableSrgbHud!==undefined&&(nativeView.composableSrgbHud!==true||!composable||
        gameDefinition.blendSpace!=='srgb'||!available.includes('ui.srgbBlend')))
        throw new TypeError('Invalid native sRGB-coded HUD adapter profile');
      if(gameDefinition.blendSpace==='srgb'&&nativeView.composableSrgbHud!==true)
        throw new TypeError('Shared game requires explicit composableSrgbHud adapter');
      if(nativeView.composableLayeredHud!==undefined&&(nativeView.composableLayeredHud!==true||!composable||
        !gameDefinition.requires.includes('ui.staticLayersWorldHud')||!available.includes('ui.staticLayersWorldHud')))
        throw new TypeError('Invalid native composable layered HUD adapter profile');
      if(gameDefinition.requires.includes('ui.staticLayersWorldHud')&&nativeView.composableLayeredHud!==true)
        throw new TypeError('Shared game requires an explicit composableLayeredHud adapter');
      const composableLighting=nativeView.composableLighting===true;
      if (nativeView.composableLighting!==undefined && (!composableLighting || !composable))
        throw new TypeError('Invalid native world3d.composableLighting adapter profile');
      if (composableLighting && !gameDefinition.requires.includes('world3d.composableLighting'))
        throw new TypeError('Shared game requires an explicit world3d.composableLighting declaration');
      const composableShadows=nativeView.composableShadows===true;
      if (nativeView.composableShadows!==undefined && (!composableShadows || !composableLighting))
        throw new TypeError('Invalid native world3d.composableShadows adapter profile');
      if (composableShadows && !gameDefinition.requires.includes('world3d.composableShadows'))
        throw new TypeError('Shared game requires an explicit world3d.composableShadows declaration');
      const composablePost=nativeView.composablePost===true;
      if(nativeView.composablePost!==undefined && (!composablePost || !composable || !gameDefinition.requires.includes('world3d.composablePost')))throw new TypeError('Invalid native world3d.composablePost adapter profile');
      const composablePbrMaps=nativeView.composablePbrMaps===true;
      if (nativeView.composablePbrMaps!==undefined && (!composablePbrMaps || !composable))
        throw new TypeError('Invalid native world3d.composablePbrMaps adapter profile');
      if (composablePbrMaps && !gameDefinition.requires.includes('world3d.composablePbrMaps'))
        throw new TypeError('Shared game requires an explicit world3d.composablePbrMaps declaration');
      const composableParticles=nativeView.composableParticles===true;
      if (nativeView.composableParticles!==undefined && (!composableParticles || !composable))
        throw new TypeError('Invalid native world3d.composableParticles adapter profile');
      if (composableParticles && !gameDefinition.requires.includes('world3d.composableParticles'))
        throw new TypeError('Shared game requires an explicit world3d.composableParticles declaration');
      const composableReflection=nativeView.composableReflection===true;
      if (nativeView.composableReflection!==undefined&&(!composableReflection||!composable))
        throw new TypeError('Invalid native world3d.composableReflection adapter profile');
      if(composableReflection&&!gameDefinition.requires.includes('world3d.composableReflection'))
        throw new TypeError('Shared game requires an explicit world3d.composableReflection declaration');
      const composableAdvancedShadows=nativeView.composableAdvancedShadows===true;
      if(nativeView.composableAdvancedShadows!==undefined&&(!composableAdvancedShadows||!composableShadows))throw new TypeError('Invalid native advanced shadow atlas adapter profile');
      if(composableAdvancedShadows&&!gameDefinition.requires.includes('world3d.composableAdvancedShadows'))throw new TypeError('Shared game requires an explicit world3d.composableAdvancedShadows declaration');
      const composableUvTransform=nativeView.composableUvTransform===true,composableBillboards=nativeView.composableBillboards===true,composableWater=nativeView.composableWater===true,composableThinTransmission=nativeView.composableThinTransmission===true;
      for(const [flag,admitted] of [['composableUvTransform',composableUvTransform],['composableBillboards',composableBillboards],['composableWater',composableWater],['composableThinTransmission',composableThinTransmission]]){
        if(nativeView[flag]!==undefined&&(!admitted||!composable))throw new TypeError('Invalid native '+flag+' adapter profile');
        if(admitted&&!gameDefinition.requires.includes('world3d.'+flag))throw new TypeError('Shared game requires an explicit world3d.'+flag+' declaration');
      }
      const composableIbl=nativeView.composableIbl===true;
      if(nativeView.composableIbl!==undefined&&(!composableIbl||!composable))throw new TypeError('Invalid native IBL adapter profile');
      if(composableIbl&&!gameDefinition.requires.includes('world3d.composableIbl'))throw new TypeError('Shared game requires an explicit world3d.composableIbl declaration');
      const composableLinearFog=nativeView.composableLinearFog===true,composableSkyCube=nativeView.composableSkyCube===true;
      for(const [flag,enabled,dependency] of [['composableLinearFog',composableLinearFog,composableLighting],['composableSkyCube',composableSkyCube,composableIbl]]){
        if(nativeView[flag]!==undefined&&(!enabled||!dependency))throw new TypeError('Invalid native '+flag+' adapter profile');
        if(enabled&&!gameDefinition.requires.includes('world3d.'+flag))throw new TypeError('Shared game requires an explicit world3d.'+flag+' declaration');
      }
      const composableSsao=nativeView.composableSsao===true,composableCustomPost=nativeView.composableCustomPost===true,composableMetalPost=nativeView.composableMetalPost===true,composableSceneScale=nativeView.composableSceneScale===true;
      for(const [feature,enabled] of [['composableSsao',composableSsao],['composableCustomPost',composableCustomPost],['composableMetalPost',composableMetalPost],['composableSceneScale',composableSceneScale]]){
        if(nativeView[feature]!==undefined&&(!enabled||!composablePost))throw new TypeError('Invalid native '+feature+' adapter profile');
        if(enabled&&!gameDefinition.requires.includes('world3d.'+feature))throw new TypeError('Shared game requires an explicit world3d.'+feature+' declaration');
      }
      const composableSamplers=nativeView.composableSamplers===true;
      if (nativeView.composableSamplers!==undefined && (!composableSamplers || !composable))
        throw new TypeError('Invalid native world3d.composableSamplers adapter profile');
      if (composableSamplers && !gameDefinition.requires.includes('world3d.composableSamplers'))
        throw new TypeError('Shared game requires an explicit world3d.composableSamplers declaration');
      const composableAdvancedTransparency=nativeView.composableAdvancedTransparency===true;
      if (nativeView.composableAdvancedTransparency!==undefined && (!composableAdvancedTransparency || !composable))
        throw new TypeError('Invalid native world3d.composableAdvancedTransparency adapter profile');
      if (composableAdvancedTransparency && !gameDefinition.requires.includes('world3d.composableAdvancedTransparency'))
        throw new TypeError('Shared game requires an explicit world3d.composableAdvancedTransparency declaration');
      const composableGlslHooks=nativeView.composableGlslHooks===true,composableMetalHooks=nativeView.composableMetalHooks===true;
      if(nativeView.composableMetalHooks!==undefined&&(!composableMetalHooks||!composable||composableGlslHooks))throw new TypeError('Invalid native Metal hooks adapter profile');
      if(composableMetalHooks&&!gameDefinition.requires.includes('world3d.composableMetalHooks'))throw new TypeError('Shared game requires explicit world3d.composableMetalHooks declaration');
      if(composableMetalPost&&composableCustomPost)throw new TypeError('Select one explicit native custom post dialect');
      if(nativeView.composableGlslHooks!==undefined&&(!composableGlslHooks||!composable))throw new TypeError('Invalid native GLSL hooks adapter profile');
      if(composableGlslHooks&&!gameDefinition.requires.includes('world3d.composableGlslHooks'))throw new TypeError('Shared game requires explicit world3d.composableGlslHooks declaration');
      const segmentedGeometry=nativeView.segmentedGeometry===true;
      if(nativeView.segmentedGeometry!==undefined&&(!segmentedGeometry||!composable))throw new TypeError('Invalid native segmented geometry adapter profile');
      if(segmentedGeometry&&!gameDefinition.requires.includes('world3d.segmentedGeometry'))throw new TypeError('Shared game requires explicit world3d.segmentedGeometry declaration');
      const composableHdrInstances=nativeView.composableHdrInstances===true;
      if(nativeView.composableHdrInstances!==undefined&&(!composableHdrInstances||!composable))throw new TypeError('Invalid native HDR instances adapter profile');
      if(composableHdrInstances&&!gameDefinition.requires.includes('world3d.composableHdrInstances'))throw new TypeError('Shared game requires explicit world3d.composableHdrInstances declaration');
      const composableLargeInstances=nativeView.composableLargeInstances===true;
      if(nativeView.composableLargeInstances!==undefined&&(!composableLargeInstances||!composable))throw new TypeError('Invalid native large instances adapter profile');
      if(composableLargeInstances&&!gameDefinition.requires.includes('world3d.composableLargeInstances'))throw new TypeError('Shared game requires explicit world3d.composableLargeInstances declaration');
      const composableTiledLights=nativeView.composableTiledLights===true;
      if (nativeView.composableTiledLights!==undefined && (!composableTiledLights || !composableLighting))
        throw new TypeError('Invalid native world3d.composableTiledLights adapter profile');
      if (composableTiledLights && !gameDefinition.requires.includes('world3d.composableTiledLights'))
        throw new TypeError('Shared game requires an explicit world3d.composableTiledLights declaration');
      if (composable && (nativeView.instancing!==true || nativeView.transparentMaterials!==true || nativeView.mixedMaterials || nativeView.advancedWorld3D ||
        nativeView.customFragmentPrograms || nativeView.planarReflection || nativeView.requiredPortableWorldVersion ||
        typeof nativeView.recover!=='function' || typeof nativeView.geometryBatch!=='function'))
        throw new TypeError('Invalid native world3d.composable adapter profile');
      if (composable && !gameDefinition.requires.includes('world3d.composable'))
        throw new TypeError('Shared game requires an explicit world3d.composable declaration');
      const mixed=nativeView.mixedMaterials===true;
      if (mixed !== (!composable && nativeView.instancing===true && nativeView.transparentMaterials===true) ||
          (mixed && (nativeView.skinning || nativeView.advancedWorld3D || nativeView.customFragmentPrograms ||
            nativeView.planarReflection || nativeView.requiredPortableWorldVersion ||
            typeof nativeView.recover!=='function' || typeof nativeView.geometryBatch!=='function')))
        throw new TypeError('Invalid native world3d.mixedMaterials adapter profile');
      if (mixed && !gameDefinition.requires.includes('world3d.mixedMaterials'))
        throw new TypeError('Shared game requires an explicit world3d.mixedMaterials declaration');
      const selected = [
        ['world3d.skinning',nativeView.skinning === true],
        ['world3d.instancing',nativeView.instancing === true],
        ['world3d.mixedMaterials',mixed],
        ['world3d.composable',composable],
        ['world3d.composableLighting',composableLighting],
        ['world3d.composableShadows',composableShadows],
        ['world3d.composablePbrMaps',composablePbrMaps],
        ['world3d.composableParticles',composableParticles],
        ['world3d.composableReflection',composableReflection],
        ['world3d.composablePost',composablePost],
        ['world3d.composableSamplers',composableSamplers],
        ['world3d.composableAdvancedTransparency',composableAdvancedTransparency],
        ['world3d.composableGlslHooks',composableGlslHooks],['world3d.composableMetalHooks',composableMetalHooks],
        ['world3d.composableTiledLights',composableTiledLights],
        ['world3d.composableLargeInstances',composableLargeInstances],
        ['world3d.composableHdrInstances',composableHdrInstances],
        ['world3d.segmentedGeometry',segmentedGeometry],['world3d.composableIbl',composableIbl],['world3d.composableAdvancedShadows',composableAdvancedShadows],['world3d.composableUvTransform',composableUvTransform],['world3d.composableBillboards',composableBillboards],['world3d.composableLinearFog',composableLinearFog],['world3d.composableSkyCube',composableSkyCube],['world3d.composableWater',composableWater],['world3d.composableThinTransmission',composableThinTransmission],
        ['world3d.composableSsao',composableSsao],['world3d.composableCustomPost',composableCustomPost],['world3d.composableMetalPost',composableMetalPost],['world3d.composableSceneScale',composableSceneScale],
        ['world3d.residentGeometry',typeof nativeView.recover === 'function'],
        ['world3d.streamGeometry',typeof nativeView.geometryBatch === 'function'],
        ['world3d.advanced',nativeView.advancedWorld3D === true],
        ['world3d.transparent',nativeView.transparentMaterials === true && !mixed && !composable],
        ['world3d.customFragment',nativeView.customFragmentPrograms === true],
        ['world3d.planarReflection',nativeView.planarReflection === true]
      ];
      // A game's shared gameplay requirements need not name native packet
      // optimizations. The native adapter still cannot opt into a renderer
      // profile that its selected host has not admitted.
      const unsupported = selected.filter(([id,enabled]) => (
        gameDefinition.requires.includes(id) && !enabled || enabled && !available.includes(id)
      )).map(([id])=>id);
      if (unsupported.length) throw missingCapabilities(unsupported);
      // A previously held adapter must not keep the encoder and its resident
      // geometry alive or replay old frames after the owning session closes.
      const activeNativeView = () => {
        if (closing || !nativeView) throw new Error('Shared game closed');
        return nativeView;
      };
      const facade = {};
      for (const flag of ['skinning','advancedWorld3D','transparentMaterials','customFragmentPrograms','planarReflection','requiredPortableWorldVersion','instancing','mixedMaterials','composableWorld3D','composableLayeredHud','composableSrgbHud','composableLighting','composableShadows','composablePbrMaps','composableParticles','composableReflection','composablePost','composableSamplers','composableAdvancedTransparency','composableGlslHooks','composableMetalHooks','composableTiledLights','composableSsao','composableCustomPost','composableMetalPost','composableLargeInstances','composableHdrInstances','composableSceneScale','composableIbl','composableAdvancedShadows','composableUvTransform','composableBillboards','composableLinearFog','composableSkyCube','composableWater','composableThinTransmission','segmentedGeometry']) {
        if (nativeView[flag] !== undefined) facade[flag] = nativeView[flag];
      }
      for (const name of ['encode','recover','geometryBatch','trimResidentGeometry']) {
        if (typeof nativeView[name] === 'function') facade[name] = (...args) => activeNativeView()[name](...args);
      }
      nativeFacade = Object.freeze(facade);
    }
    currentPages();
    function capture(tick) {
      if (closing) throw new Error('Shared game closed');
      if (!Number.isInteger(tick) || tick < 0 || tick > 0xffffffff)
        throw new RangeError('Expected a shared frame ID from 0 through 2^32-1');
      // Retrying a refused upload or presentation must never advance gameplay a
      // second time. Retain just the latest tick, not every rendered frame.
      if (tick === lastTick) {
        if (captureFailed) throw lastError;
        return lastFrame;
      }
      if (lastTick !== undefined && ((tick - lastTick) >>> 0) > 0x7fffffff)
        throw new RangeError('Stale shared game frame ID');
      lastTick = tick; lastFrame = lastError = undefined; captureFailed = false;
      try { const frame=project.capture();nativeUi?.syncCapturedFrame(frame);return lastFrame = frame; }
      catch (error) { lastError = error; captureFailed = true; throw error; }
    }
    return Object.freeze({
      get width(){return project.width;},get height(){return project.height;},...(gameDefinition.blendSpace==="srgb"&&{blendSpace:"srgb"}),get pages(){return currentPages();},currentPages,currentWorld3D,
      ...(nativeFacade && {world3D:nativeFacade}),
      capture,
      ...(present && {present(tick) {return present(capture(tick),currentWorld3D(),tick);}}),
      input(event) {if (!closing) project.input(event);},
      // Keys go to the native views and keyboard targets first. On a host
      // with a keyboard, a game that takes keys has the rest, and every
      // release, so that none it saw go down stays held.
      ...((nativeUi||keys&&typeof instance?.key==='function')&&{dispatchKey(type,sample){
        if(closing)return false;
        // A field that is open types with the keyboard, as a page's does: its keys go nowhere else.
        if(instance?.typing?.(type,sample)===true)return true;
        if(!keys)return nativeUi.dispatchKey(type,sample);
        const taken=nativeUi?.dispatchKey(type,sample)===true,game=instance;
        return (typeof game?.key==='function'&&(type==='up'||!taken)&&game.key(type,sample)===true)||taken;
      }}),
      // Where the mouse is while it holds no button, and its wheel, are for such a game alone. A native view under the
      // mouse has the wheel first.
      ...(keys&&{
        hover(event) {if (!closing) instance.hover?.(event);},
        wheel(event) {
          if (closing) return false;
          return (!event.ctrlKey&&event.deltaY!==0&&nativeUi?.dispatchViewWheel(event.x,event.y,event.deltaY,0)===true)||
            instance.wheel?.(event)===true;
        }
      }),
      pause() {if (!closing) project.pause();},
      resume() {if (!closing) project.resume();},
      ...(typeof instance.resize==='function'&&{resize(viewport) {
        if (closing) throw new Error('Shared game closed');
        instance.resize(viewport);
      }}),
      close() {
        closing ??= Promise.resolve().then(()=>project.close()).finally(()=>{
          instance = nativeView = nativeFacade = nativeUi = previousHud = previousWorld = previousUi = mergedPages = lastFrame = lastError = undefined;
        });
        return closing;
      }
    });
  } catch (error) {
    if (project) {
      try { await project.close(); }
      catch (cleanup) { throw new AggregateError([error,cleanup],'Shared game initialization and closure failed'); }
    }
    throw error;
  }
}

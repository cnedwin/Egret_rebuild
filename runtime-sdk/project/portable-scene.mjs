// SPDX-License-Identifier: Apache-2.0
import {PROJECT_FRAME_MAGIC, SPINE_TINT_MAGIC, createCapturedProjectEncoder, isAdvancedProjectFrame} from '../scene/project-frame.mjs';
import {CODED_COLOR_MAGIC,encodeCodedColorFrame,codedColorBody,validateCodedColorCapture} from '../scene/coded-color-frame.mjs';
import {AFFINE_MAGIC} from '../scene/project-clips.mjs';
import {SHADER_MAGIC} from '../scene/project-shaders.mjs';
import {createNativeStaticLayers,encodeLayerBake,LAYER_WORLD_HUD,layerWorldHudBody} from '../scene/project-static-layers.mjs';
import {createPlayerStorage} from './player-storage.mjs';
import {createPlayerAssets} from './player-text-assets.mjs';
import {createHostServices} from './host-services.mjs';
import {createPlayerShaders,hasPlayerShaders} from './portable-shaders.mjs';
import {portableSharedGameCapabilities} from './shared-game-capabilities.mjs';
import {inspectEtc2Packet} from './world-etc2-packet.mjs';
import {createTextureResidency,materialColorPages} from './world-texture-residency.mjs';
import {pressureOf,textureMemoryOf} from './texture-memory.mjs';
// Wire identifiers only; 2D-only games must not load the World3D engine module.
const INSTANCE_MAGIC=0x39443345, MIXED_MAGIC=0x41443345, COMPOSABLE_MAGIC=0x42443345;

// A picture of this many pixels is large, and a game gives way so many times for one frame.
const LARGE_PICTURE = 512*512, ATTEMPTS = 16;
const dimension = value => Number.isInteger(value) && value > 0 && value <= 16384;
// The contact of a mouse, which a host has beside its fingers or alone.
const MOUSE = 1;

const voiceServices=['audioVoice','audioVoiceBegin','audioVoiceGain','audioVoiceRate','audioVoicePan','audioVoicePosition','audioStore','audioForget'];
/** Whether a player has voices of version 1: a speed, a place to start from, and sounds that the game makes itself. */
const hasAudioVoices=bridge=>bridge.audioVoiceVersion?.()===1&&voiceServices.every(key=>typeof bridge[key]==='function');

/** The languages of the system as a page tells them: the language and the country of each, the preferred one first. */
const pageLanguages=tags=>Object.freeze([...new Set(String(tags).split(',').filter(Boolean).map(tag=>tag.replace(/^([a-z]{2,3})-[A-Z][a-z]{3}(?=-)/,'$1')))]);

// Native hosts consume an entire ArrayBuffer. Do not expose other packets or
// image data from the same backing store when the game returns a subarray.
function bridgeBuffer(bytes) {
  if (!(bytes instanceof Uint8Array)) throw new TypeError('Expected native bridge bytes');
  if (bytes.buffer instanceof ArrayBuffer && bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength)
    return bytes.buffer;
  return new Uint8Array(bytes).buffer;
}

function validateGame(game,platform) {
  if (!game || !dimension(game.width) || !dimension(game.height) || !Array.isArray(game.pages)
      || typeof game.capture !== 'function' || typeof game.close !== 'function' ||
      (game.world3D !== undefined && typeof game.world3D?.encode !== 'function') ||
      ['input', 'pause', 'resume', 'currentPages'].some(key => game[key] !== undefined && typeof game[key] !== 'function')) throw Error(`Invalid ${platform} game contract`);
}

function bindPages(snapshot,platform,compressedEtc2Admitted,memory) {
  if (!Array.isArray(snapshot)) throw Error(`Invalid ${platform} atlas set`);
  const bindings = new Map();
  const worldBindings = new Map();
  const worldDataBindings = new Map();
  let mipEdges;
  const slots = new Map(),sources=new Set();
  let total = 0;
  for (const page of snapshot) {
    if (!page || !Number.isInteger(page.slot) || page.slot < 1 || page.slot > 255 || slots.has(page.slot)
        || !page.source || sources.has(page.source) || !dimension(page.width) || !dimension(page.height)
        || page.width * page.height * 4 > memory.page || typeof page.pixels !== 'function'
        || (page.worldColor !== undefined && typeof page.worldColor !== 'boolean')
        || (page.worldData !== undefined && typeof page.worldData !== 'boolean')) throw Error(`Invalid ${platform} atlas page`);
    total += page.width * page.height * 4;
    if (total > memory.limit) throw Error(`${platform} atlas set exceeds ${memory.limit/1048576} MiB`);
    const worldColor = page.worldColor === true;
    const worldData = page.worldData === true;
    if(page.compression!==undefined && (page.compression!=='etc2-rgba8'||!compressedEtc2Admitted||(!worldColor&&!worldData)))throw Error(`${platform} ETC2 world-only page is not enabled`);
    sources.add(page.source);
    slots.set(page.slot,page);
    if(page.compression===undefined && !materialColorPages.has(page))bindings.set(page.source,page.slot);
    // Only ordinary World3D pages have a guaranteed generated chain. Page dimensions,
    // not mutable properties on an opaque texture source, govern its minimum precision.
    if ((worldColor || worldData) && !page.compression && page.width>=512 && page.height>=512) {
      mipEdges ??= new Map();
      mipEdges.set(page.source,Math.min(page.width,page.height));
    }
    if (worldColor) worldBindings.set(page.source,page.slot);
    if (worldData) worldDataBindings.set(page.source,page.slot);
  }
  return {bindings,worldBindings,worldDataBindings,slots,snapshot,mipEdges};
}

// Each immutable atlas snapshot belongs to the game. Fixed layouts bind only at open.
export function createPortableScene(bridge, openGame, platform = 'Native', {dynamicViewport = false, advanced2D = false, alphaMask = false, affineClip = false, spineTintScreen=false, groupErase=false, customShader2D=false, staticLayers=false, staticLayersWorldHud=false,srgbBlend=false, atomicPageReplacement = advanced2D, advancedWorld3D = false, transparentWorld3D = false, portableWorldVersion = 0, instancedWorld3D = false, mixedWorld3D = false, composableWorld3D = false, composableLighting = false, composableShadows = false, composablePbrMaps = false, composableParticles = false, composableReflection = false, composablePost = false, composableSamplers = false, composableAdvancedTransparency = false, composableGlslHooks = false,composableMetalHooks=false, composableTiledLights = false, composableSsao = false, composableCustomPost = false,composableMetalPost=false, composableLargeInstances = false, composableHdrInstances = false, compressedEtc2 = false, composableSceneScale = false, composableIbl = false, composableAdvancedShadows = false, composableUvTransform = false, composableBillboards = false, composableLinearFog = false, composableSkyCube = false, composableWater=false, composableThinTransmission=false, waterRequiresPost=false,thinTransmissionRequiresPost=false, segmentedGeometry=false, adaptiveSamplers=false, adaptiveAnisotropy=false, sharedGameCapabilities = []} = {}) {
  const synchronousLayers=typeof bridge.layerBake==='function'&&typeof bridge.layerRelease==='function'&&typeof bridge.layerEpoch==='function'&&typeof bridge.layerEnsure==='function';
  const asyncLayers=typeof bridge.hostStartLayer==='function'&&typeof bridge.hostCancel==='function'&&typeof bridge.hostTake==='function';
  const layersAdmitted=advanced2D===true&&staticLayers===true&&(synchronousLayers||asyncLayers);
  const maskAdmitted = advanced2D === true && alphaMask === true;
  const clipAdmitted = advanced2D === true && affineClip === true;
  const tintAdmitted=advanced2D===true&&spineTintScreen===true;
  // The frames of tint version 2: they say what an eraser takes out of its effect group.
  const eraseAdmitted=tintAdmitted&&groupErase===true;
  const shadersAdmitted=tintAdmitted&&customShader2D===true&&hasPlayerShaders(bridge);
  const compressedEtc2Admitted=compressedEtc2===true&&typeof bridge.uploadEtc2==='function';
  const mixedAdmitted = instancedWorld3D === true && mixedWorld3D === true;
  const composableAdmitted = mixedAdmitted && advanced2D === true && composableWorld3D === true;
  const layeredHudAdmitted=layersAdmitted&&composableAdmitted&&staticLayersWorldHud===true;
  const codedAdmitted=advanced2D===true&&srgbBlend===true;
  const composableLightingAdmitted = composableAdmitted && composableLighting === true;
  const composableShadowsAdmitted = composableLightingAdmitted && composableShadows === true;
  const composablePbrMapsAdmitted = composableAdmitted && composablePbrMaps === true;
  const particlesAdmitted = composableAdmitted && composableParticles === true;
  const composableReflectionAdmitted = composableAdmitted && composableReflection === true;
  const composablePostAdmitted=composableAdmitted && composablePost===true;
  const ssaoAdmitted=composablePostAdmitted && composableSsao===true;
  const customPostAdmitted=composablePostAdmitted && composableCustomPost===true;
  const metalPostAdmitted=composablePostAdmitted&&composableMetalPost===true;
  const advancedShadowsAdmitted=composableShadowsAdmitted&&composableAdvancedShadows===true;
  const iblAdmitted=composableAdmitted&&composableIbl===true;
  const uvTransformAdmitted=composableAdmitted&&composableUvTransform===true;
  const billboardsAdmitted=composableAdmitted&&composableBillboards===true;
  const linearFogAdmitted=composableLightingAdmitted&&composableLinearFog===true;
  const skyCubeAdmitted=iblAdmitted&&composableSkyCube===true;
  const waterAdmitted=composableAdmitted&&composableWater===true;
  const thinTransmissionAdmitted=composableAdmitted&&composableThinTransmission===true;
  const sceneScaleAdmitted=composablePostAdmitted&&composableSceneScale===true;
  const samplersAdmitted = composableAdmitted && composableSamplers === true;
  const adaptiveSampling = samplersAdmitted && adaptiveSamplers === true;
  const fitAnisotropy = samplersAdmitted && adaptiveAnisotropy === true;
  let textureResidency;
  const advancedTransparencyAdmitted = composableAdmitted && composableAdvancedTransparency === true;
  const composableGlslHooksAdmitted=composableAdmitted&&composableGlslHooks===true;
  const metalHooksAdmitted=composableAdmitted&&composableMetalHooks===true;
  const hdrInstancesAdmitted=composableAdmitted&&composableHdrInstances===true;
  const segmentedAdmitted=composableAdmitted&&segmentedGeometry===true;
  const largeInstancesAdmitted=composableAdmitted&&composableLargeInstances===true;
  const tiledLightsAdmitted = composableLightingAdmitted && composableTiledLights === true;
  // How much of pictures the player keeps on its graphics card: 64 MiB, unless it tells.
  const memory = textureMemoryOf(bridge);
  const lifetime = new AbortController();
  const shaders=shadersAdmitted?createPlayerShaders(bridge,lifetime.signal,slot=>atlas.slots.get(slot)?.softened===true):undefined;
  const audioListeners=new Set(),audioTicks=new Set();
  let audioRetiring=false,audioFailure;
  const observeAudio=(listeners,listener)=>{
    if(typeof listener!=='function') throw TypeError('Expected a native audio observer');
    lifetime.signal.throwIfAborted();
    listeners.add(listener);return ()=>listeners.delete(listener);
  };
  const notifyAudio=state=>{
    const failures=[];
    for(const listener of [...audioListeners]) try {listener(state);} catch(error) {failures.push(error);}
    if(failures.length) throw new AggregateError(failures,'Native audio lifecycle failed');
  };
  const {assets,textResult}=createPlayerAssets(bridge,lifetime.signal);
  const {host: services, hostResult, callLayer} = createHostServices(bridge,lifetime.signal);
  const host = Object.freeze({
    assets, signal:lifetime.signal, host:services, platform,
    ...(typeof bridge.languages==='function' && {languages:pageLanguages(bridge.languages())}),
    ...(fitAnisotropy && {worldAdaptiveAnisotropy:true}),
    ...(memory.managed && {textureMemory:memory}),
    ...(platform==='iOS' && typeof bridge.uploadMaterial==='function' && {worldMaterialCache:true}),
    sharedGameCapabilities:portableSharedGameCapabilities(bridge,[
      ...Array.from(sharedGameCapabilities).filter(id=>id!=='world3d.instancing' && id!=='world3d.mixedMaterials' && id!=='world3d.composable' && id!=='world3d.composableLighting' && id!=='world3d.composableShadows' && id!=='world3d.composablePbrMaps' && id!=='world3d.composableParticles' && id!=='world3d.composableReflection' && id!=='world3d.composablePost' && id!=='world3d.composableSamplers' && id!=='world3d.composableAdvancedTransparency' && id!=='world3d.composableGlslHooks' && id!=='world3d.composableMetalHooks' && id!=='world3d.composableMetalPost' && id!=='world3d.composableTiledLights' && id!=='world3d.composableSsao' && id!=='world3d.composableCustomPost' && id!=='world3d.composableLargeInstances' && id!=='world3d.composableHdrInstances' && id!=='world3d.compressedEtc2' && id!=='world3d.composableSceneScale' && id!=='world3d.composableIbl' && id!=='world3d.composableAdvancedShadows' && id!=='world3d.composableUvTransform' && id!=='world3d.composableBillboards' && id!=='world3d.composableLinearFog' && id!=='world3d.composableSkyCube' && id!=='world3d.composableWater' && id!=='world3d.composableThinTransmission' && id!=='world3d.segmentedGeometry' && id!=='ui.alphaMask' && id!=='ui.affineClip' && id!=='ui.spineTintScreen' && id!=='ui.groupErase' && id!=='ui.staticLayers' && id!=='ui.staticLayersWorldHud' && id!=='ui.srgbBlend'),
      ...(maskAdmitted ? ['ui.alphaMask'] : []),
      ...(clipAdmitted ? ['ui.affineClip'] : []),
      ...(tintAdmitted ? ['ui.spineTintScreen'] : []),
      ...(eraseAdmitted ? ['ui.groupErase'] : []),
      ...(shadersAdmitted ? ['ui.customShader2D'] : []),
      ...(layersAdmitted ? ['ui.staticLayers'] : []),
      ...(layeredHudAdmitted?['ui.staticLayersWorldHud']:[]),
      ...(codedAdmitted?['ui.srgbBlend']:[]),
      ...(instancedWorld3D ? ['world3d.instancing'] : []),
      ...(mixedAdmitted ? ['world3d.mixedMaterials'] : []),
      ...(composableAdmitted ? ['world3d.composable'] : []),
      ...(composableLightingAdmitted ? ['world3d.composableLighting'] : []),
      ...(composableShadowsAdmitted ? ['world3d.composableShadows'] : []),
      ...(composablePbrMapsAdmitted ? ['world3d.composablePbrMaps'] : []),
      ...(particlesAdmitted ? ['world3d.composableParticles'] : []),
      ...(composableReflectionAdmitted ? ['world3d.composableReflection'] : []),
      ...(composablePostAdmitted ? ['world3d.composablePost'] : []),
      ...(samplersAdmitted ? ['world3d.composableSamplers'] : []),
      ...(advancedTransparencyAdmitted ? ['world3d.composableAdvancedTransparency'] : []),
      ...(composableGlslHooksAdmitted ? ['world3d.composableGlslHooks'] : []),
      ...(metalHooksAdmitted?['world3d.composableMetalHooks']:[]),
      ...(tiledLightsAdmitted ? ['world3d.composableTiledLights'] : []),
      ...(largeInstancesAdmitted ? ['world3d.composableLargeInstances'] : []),
      ...(hdrInstancesAdmitted ? ['world3d.composableHdrInstances'] : []),
      ...(segmentedAdmitted ? ['world3d.segmentedGeometry'] : []),
      ...(ssaoAdmitted ? ['world3d.composableSsao'] : []),
      ...(customPostAdmitted ? ['world3d.composableCustomPost'] : []),
      ...(metalPostAdmitted?['world3d.composableMetalPost']:[]),
      ...(compressedEtc2Admitted ? ['world3d.compressedEtc2'] : []),
      ...(sceneScaleAdmitted ? ['world3d.composableSceneScale'] : []),
      ...(iblAdmitted ? ['world3d.composableIbl'] : []),
      ...(advancedShadowsAdmitted ? ['world3d.composableAdvancedShadows'] : []),
      ...(uvTransformAdmitted ? ['world3d.composableUvTransform'] : []),
      ...(billboardsAdmitted ? ['world3d.composableBillboards'] : []),
      ...(linearFogAdmitted ? ['world3d.composableLinearFog'] : []),
      ...(skyCubeAdmitted ? ['world3d.composableSkyCube'] : []),
      ...(waterAdmitted ? ['world3d.composableWater'] : []),
      ...(thinTransmissionAdmitted ? ['world3d.composableThinTransmission'] : [])
    ]),
    ...(['audioPlay','audioGain','audioStop','audioAlive','audioMaster'].every(key=>typeof bridge[key]==='function') && {audio:Object.freeze({
      get state() {return audioRetiring||lifetime.signal.aborted?'closed':paused?'suspended':'running';},
      subscribe:listener=>observeAudio(audioListeners,listener),
      onTick:listener=>observeAudio(audioTicks,listener),
      play(path,{first=0,count=0,loop=false,gain=1,pan=0}={}) {
        return paused || audioRetiring || lifetime.signal.aborted ? 0 : bridge.audioPlay(path,first,count,loop,gain,pan);
      },
      gain:(id,value)=>!lifetime.signal.aborted && Boolean(bridge.audioGain(id,value)),
      alive:id=>!lifetime.signal.aborted && Boolean(bridge.audioAlive(id)),
      stop:id=>!lifetime.signal.aborted && Boolean(bridge.audioStop(id)),
      master:value=>!lifetime.signal.aborted && Boolean(bridge.audioMaster(value)),
      ...(hasAudioVoices(bridge)&&{voices:Object.freeze({
        play(path,{first=0,count=0,start=0,loop=false,gain=1,pan=0,rate=1}={}) {
          return paused || audioRetiring || lifetime.signal.aborted ? 0 : bridge.audioVoice(path,first,count,start,loop,gain,pan,rate);
        },
        begin:()=>!lifetime.signal.aborted && Boolean(bridge.audioVoiceBegin()),
        gain:(id,value,seconds=0)=>!lifetime.signal.aborted && Boolean(bridge.audioVoiceGain(id,value,seconds)),
        rate:(id,value)=>!lifetime.signal.aborted && Boolean(bridge.audioVoiceRate(id,value)),
        pan:(id,value)=>!lifetime.signal.aborted && Boolean(bridge.audioVoicePan(id,value)),
        position:id=>lifetime.signal.aborted ? -1 : bridge.audioVoicePosition(id),
        store:(name,bytes)=>!lifetime.signal.aborted && Boolean(bridge.audioStore(name,bytes)),
        forget:name=>!lifetime.signal.aborted && Boolean(bridge.audioForget(name))
      })}),
      ...(typeof bridge.audioGamePause==='function'&&{pauseGame:paused=>typeof paused==='boolean'&&!lifetime.signal.aborted&&!audioRetiring&&bridge.audioGamePause(paused)===true}),
      ...(typeof bridge.audioLimiter==='function'&&{limiter:settings=>!lifetime.signal.aborted&&Boolean(settings===null
        ?bridge.audioLimiter(false,0,0,1,0,0):bridge.audioLimiter(true,settings.threshold,settings.knee,settings.ratio,settings.attack,settings.release))})
    })}),
    ...(layersAdmitted&&{createStaticLayers}),
    ...(shaders&&{shaders2D:shaders.host}),
    storage: createPlayerStorage(bridge,lifetime.signal,platform),
    surface: {}, close: async () => {},
    setTimeout(callback, delay) {
      const id = globalThis.setTimeout(callback,delay);
      return () => globalThis.clearTimeout(id);
    }
  });
  const encoder = createCapturedProjectEncoder({alphaMask:maskAdmitted,affineClip:clipAdmitted,spineTintScreen:tintAdmitted,groupErase:eraseAdmitted,shaders:shaders?.programs});
  const contacts = new Map();
  const resident = new Map();
  // The page for which the card had no memory in the last exchange, or the device none for its pixels, and what it said.
  let refusedPage, refusal;
  let opening, game, closing, layout, atlas=bindPages([],platform,compressedEtc2Admitted,memory), pendingCapture, issuedFrame, pagesDirty = false, paused = false, retiringContacts = false, mouseOver = false;
  // A timing window belongs to this foreground native session. The controller itself
  // stays in the optional World3D adapter, outside every 2D-only dependency graph.
  let worldTiming;
  function readCostClock(){
    try {
      const now=bridge.now?.();
      if(Number.isFinite(now)&&now>=0)return now;
    } catch { /* Some older hosts only expose elapsed presentation time. */ }
  }
  // The optional host scalar carries a target in the low byte and a thermal
  // class in the high byte. Ignore the whole sample if the layout is unknown.
  function readFrameStatus(controller) {
    let value;
    try { value=bridge.worldFrameStatusV1(); } catch { /* A failed read must release stale heat. */ }
    const valid=Number.isInteger(value)&&value>=0&&value<1024;
    const rate=valid ? value&255 : 0;
    if(!valid || (rate!==0&&rate!==30&&rate!==60&&rate!==90&&rate!==120))controller.setNativeConditions(0,0);
    else controller.setNativeConditions(rate,value>>>8);
  }
  function sampleWorld(world, elapsedMs, started) {
    if (world.composableWorld3D !== true) return undefined;
    const apple = platform === 'iOS';
    if (bridge.diagnostics || (!apple && platform !== 'Android')) return undefined;
    // Android passes foreground milliseconds. Metal provides its monotonic clock on the bridge.
    let now = elapsedMs;
    if (apple) now=started??readCostClock();
    if (!Number.isFinite(now) || now < 0) return undefined;
    worldTiming ??= {profile:apple ? 'ios' : 'android',adaptiveSamplers:adaptiveSampling,
      readFrameStatus:typeof bridge.worldFrameStatusV1==='function'?readFrameStatus:undefined};
    worldTiming.mipEdges = adaptiveSampling ? atlas.mipEdges : undefined;
    worldTiming.ms = now;
    return worldTiming;
  }
  let layerOwner,layerPlanner,nativeLayerEpoch,preparedLayerSources,codedGame=false;
  // Captured placement revisions remain native readers until the actual
  // owner has acknowledged (or retired) that application frame.
  let layerFrame,layerOperations=0;
  const deferredLayerOperations=[];
  function invokeLayerOperation(work){
    layerOperations++;
    try{
      const result=work();
      if(result&&typeof result.then==='function')return result.finally(()=>{layerOperations--;});
      layerOperations--;return result;
    }catch(error){layerOperations--;throw error;}
  }
  function orderLayerOperation(work){
    if(layerFrame===undefined)return invokeLayerOperation(work);
    return new Promise((resolve,reject)=>deferredLayerOperations.push({work,resolve,reject}));
  }
  function completeLayerFrame(index,accepted){
    if(layerFrame===undefined||layerFrame!==index)return false;
    layerFrame=undefined;
    for(const job of deferredLayerOperations.splice(0)){
      if(!accepted){job.reject(Error(platform+' static layer reader retired'));continue;}
      try{job.resolve(invokeLayerOperation(job.work));}catch(error){job.reject(error);}
    }
    return true;
  }
  function captureReady(){
    return !layerPlanner || (layerFrame===undefined&&layerOperations===0&&!layerPlanner.hasPendingMutations());
  }
  const layerSources=new Map(),sourceSerials=new WeakMap();let sourceSequence=0;
  function sourceIdentity(source){
    if(!source||typeof source!=='object')throw Error(platform+' invalid layer source identity');
    if(!sourceSerials.has(source))sourceSerials.set(source,++sourceSequence);
    return sourceSerials.get(source);
  }
  function captureLayerPages(){return game?.world3D?(game.currentPages?.()??game.pages):layerOwner();}
  function createStaticLayers(currentPages){
    lifetime.signal.throwIfAborted();
    if(!layersAdmitted||layerOwner||typeof currentPages!=='function')throw Error(platform+' static layer owner unavailable');
    if(synchronousLayers&&typeof bridge.layerEnsure==='function'&&!bridge.layerEnsure())throw Error(platform+' static layer GPU owner unavailable');
    layerOwner=currentPages;
    const accepted=(outcome,ctx)=>{
      if(!outcome||!Number.isSafeInteger(outcome.epoch)||outcome.epoch<0)throw Error(platform+' static layer owner did not acknowledge an epoch');
      if(nativeLayerEpoch!==undefined&&nativeLayerEpoch!==outcome.epoch)throw Error(platform+' static layer owner changed epoch');
      nativeLayerEpoch=outcome.epoch;
      return {id:ctx.id,revision:ctx.revision,epoch:ctx.epoch};
    };
    function command(action,packet,ctx){
      if(synchronousLayers){
        const nativeEpoch=bridge.layerEpoch();
        if(!Number.isSafeInteger(nativeEpoch)||nativeEpoch<0||
          !bridge[action==='egret.layerBake'?'layerBake':'layerRelease'](bridgeBuffer(packet)))
          throw Error(platform+' static layer GPU operation refused');
        if(bridge.layerEpoch()!==nativeEpoch)throw Error(platform+' static layer owner changed epoch');
        return accepted({epoch:nativeEpoch},ctx);
      }
      return callLayer(action,bridgeBuffer(packet)).then(response=>accepted(response,ctx));
    }
    // The wait operation is a real native owner barrier, not a fabricated bake
    // receipt. It also fences the start of a new device-generation recovery.
    function waitOwner(){
      const acknowledge=outcome=>{accepted(outcome,{id:0,revision:0,epoch:0});};
      if(synchronousLayers){
        if(typeof bridge.layerEnsure!=='function'||!bridge.layerEnsure())throw Error(platform+' static layer owner unavailable');
        return acknowledge({epoch:bridge.layerEpoch()});
      }
      const packet=new Uint8Array(16);packet.set([76,82,68,49,16]); // private LRD1 readiness request
      return callLayer('egret.layerReady',packet.buffer).then(acknowledge);
    }
    function recordSources(frame,id,revision,bound){
      const references=[];
      for(const page of frame.pages)if(!page.builtin){
        const slot=bound.bindings.get(page.source),owner=bound.slots.get(slot);
        if(!owner)throw Error(platform+' missing static layer source ownership');
        references.push({slot,source:sourceIdentity(owner.source),width:owner.width,height:owner.height});
      }
      return {id,revision,references};
    }
    const submit=(packet,ctx)=>{
      const prepared=preparedLayerSources?.id===ctx.id&&preparedLayerSources.revision===ctx.revision?preparedLayerSources:undefined;
      if(prepared)preparedLayerSources=undefined;
      const source=prepared?.source??layerSources.get(ctx.id);
      if(!source||source.revision!==ctx.revision)throw Error(platform+' missing static layer source capture');
      const finish=ack=>{layerSources.set(ctx.id,source);return ack;};
      const result=orderLayerOperation(()=>{
        // Publish the immutable source ownership snapshot only when the
        // preceding frame reader is acknowledged.
        if(prepared&&!syncPages(prepared.snapshot,false))throw Error(platform+' static layer page publication refused');
        return command('egret.layerBake',packet,ctx);
      });
      return result&&typeof result.then==='function'?result.then(finish):finish(result);
    };
    const release=(packet,ctx)=>{
      const finish=ack=>{layerSources.delete(ctx.id);return ack;};
      const result=orderLayerOperation(()=>command('egret.layerRelease',packet,ctx));
      return result&&typeof result.then==='function'?result.then(finish):finish(result);
    };
    layerPlanner=createNativeStaticLayers({signal:lifetime.signal,
      prepareBake(frame,id,revision){
        const snapshot=captureLayerPages(),bound=bindPages(snapshot,platform,compressedEtc2Admitted,memory);
        const packet=encodeLayerBake(frame,id,revision,bound.bindings,{alphaMask:maskAdmitted,affineClip:clipAdmitted});
        const sources=recordSources(frame,id,revision,bound);
        preparedLayerSources={source:sources,snapshot,id,revision};return packet;
      },submitBake:submit,releaseNative:release,retireSource:id=>layerSources.delete(id),
      restoreBake(_packet,ctx){
        const source=layerSources.get(ctx.id),snapshot=captureLayerPages(),bound=bindPages(snapshot,platform,compressedEtc2Admitted,memory);
        if(!source||source.revision!==ctx.revision||source.references.some(ref=>{
          const owner=bound.slots.get(ref.slot);return !owner||sourceIdentity(owner.source)!==ref.source||owner.width!==ref.width||owner.height!==ref.height;
        }))throw Error(platform+' static layer source no longer belongs to the original page owner');
        if(!syncPages(snapshot,false))throw Error(platform+' static layer restoration page publication refused');
      },waitReady:waitOwner
    });
    return Object.freeze({createLayer:layerPlanner.createLayer,setPlacements:layerPlanner.setPlacements,getStatus:layerPlanner.getStatus,whenReady:async()=>{await layerPlanner.whenReady();},get revision(){return layerPlanner.revision;}});
  }
  function prepareLayerEpoch(epoch,sync){
    if(!Number.isSafeInteger(epoch)||epoch<0)throw Error(platform+' invalid static layer epoch');
    if(!layerPlanner||nativeLayerEpoch===undefined||nativeLayerEpoch===epoch){nativeLayerEpoch=epoch;return true;}
    layerPlanner.invalidate();completeLayerFrame(layerFrame,false);nativeLayerEpoch=epoch;
    if(sync){if(!synchronousLayers)throw Error(platform+' no synchronous layer owner');layerPlanner.recoverSync();return true;}
    return layerPlanner.recover().then(()=>true);
  }

  function emit(type, id, point, previous = point, held) {
    game?.input?.(Object.freeze({
      type, id, x:point.x, y:point.y, dx:point.x-previous.x, dy:point.y-previous.y,
      ...(point.pointerType && {pointerType:point.pointerType}), ...held
    }));
  }

  function cancelTouches() {
    // Detach all held contacts before callbacks can re-enter the scene.
    if (retiringContacts) return;
    retiringContacts = true;
    const held = [...contacts];
    contacts.clear();
    const failures = [];
    try {
      for (const [id, point] of held) {
        try { emit('cancel',id,point); } catch (error) { failures.push(error); }
      }
    } finally { retiringContacts = false; }
    if (failures.length) throw new AggregateError(failures,`${platform} contact cancellation failed`);
  }

  function touch(type, id, x, y, width, height) {
    if (!game || paused || closing || retiringContacts || !Number.isInteger(id) || id < 1 || id > 0x7fffffff ||
        !['down','move','up','cancel'].includes(type) ||
        ![x,y,width,height].every(Number.isFinite) || width <= 0 || height <= 0) return false;
    const point = {x:x/width*layout.width,y:y/height*layout.height};
    if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) return false;
    const previous = contacts.get(id);
    if (type === 'down') {
      if (previous || contacts.size >= 10 || x < 0 || y < 0 || x >= width || y >= height) return false;
      contacts.set(id,point);
      emit(type,id,point);
    } else {
      if (!previous || (type !== 'cancel' && ![point.x-previous.x,point.y-previous.y].every(Number.isFinite))) return false;
      if (type === 'move') contacts.set(id,point);
      else contacts.delete(id);
      if (type === 'cancel') emit(type,id,previous);
      else emit(type,id,point,previous);
    }
    return true;
  }

  const stagePoint = (x, y, width, height) => layout && [x,y,width,height].every(Number.isFinite) && width > 0 && height > 0
    ? {x:x/width*layout.width, y:y/height*layout.height, inside:x >= 0 && y >= 0 && x < width && y < height} : undefined;

  /**
   * What the mouse of a computer does: `button` is the one that went down or up, by its number in a page, and `buttons`
   * has a bit for each that is held. While it holds one it is a contact, for which another button is a move, as in a
   * page. When it holds none the game is told where it is, and when it has left the stage.
   */
  function pointer(type, x, y, width, height, button, buttons, keys) {
    const at = stagePoint(x,y,width,height);
    if (!game || paused || closing || retiringContacts || !at || !['down','move','up','leave','cancel'].includes(type)) return false;
    const point = {x:at.x, y:at.y, pointerType:'mouse'}, previous = contacts.get(MOUSE), held = {button, buttons, ...keys};
    if (!previous && type !== 'down') {
      const over = at.inside && type !== 'leave' && type !== 'cancel';
      if (typeof game.hover !== 'function' || (!over && !mouseOver)) return false;
      mouseOver = over;
      game.hover(Object.freeze({type:over ? 'move' : 'leave', id:MOUSE, ...point, buttons, ...keys}));
    } else if (!previous) {
      if (!at.inside || contacts.size >= 10) return false;
      contacts.set(MOUSE,point);
      emit('down',MOUSE,point,point,held);
    } else if (type === 'cancel') {
      contacts.delete(MOUSE);
      emit('cancel',MOUSE,previous);
    } else {
      if (type === 'leave') return false;
      const last = type === 'up' && !buttons;
      if (last) contacts.delete(MOUSE);
      else contacts.set(MOUSE,point);
      emit(last ? 'up' : 'move',MOUSE,point,previous,held);
      // Let go of beside the stage, it is no longer over it.
      if (last && !at.inside) pointer('leave',x,y,width,height,-1,0,keys);
    }
    return true;
  }

  /** The wheel of that mouse, or two fingers on a trackpad, in the pixels of a page. True when the game took it. */
  function wheel(x, y, width, height, deltaX, deltaY, keys) {
    const at = stagePoint(x,y,width,height);
    if (!game || paused || closing || !at?.inside || typeof game.wheel !== 'function' ||
        !Number.isFinite(deltaX) || !Number.isFinite(deltaY)) return false;
    return game.wheel(Object.freeze({x:at.x, y:at.y, deltaX, deltaY, ...keys})) === true;
  }

  function validateWorldProfile(world) {
    const composable=world?.composableWorld3D===true;
    if(world?.composableSrgbHud!==undefined&&(world.composableSrgbHud!==true||!composable||!codedAdmitted||world.composableLayeredHud===true))
      throw Error(platform+' sRGB-coded World3D HUD is not enabled');
    if(world?.composableLayeredHud!==undefined&&(world.composableLayeredHud!==true||!composable||!layeredHudAdmitted))
      throw Error(platform+' World3D retained HUD layers are not enabled');
    if (world?.composableLighting !== undefined && (world.composableLighting !== true || !composable || !composableLightingAdmitted))
      throw Error(platform+' World3D composable lighting profile is not enabled');
    if (world?.composableShadows !== undefined && (world.composableShadows !== true || world.composableLighting!==true || !composableShadowsAdmitted))
      throw Error(platform+' World3D composable shadow profile is not enabled');
    if(world?.composableSsao!==undefined && (world.composableSsao!==true||world.composablePost!==true||!ssaoAdmitted))throw Error(platform+' World3D SSAO post profile is not enabled');
    if(world?.composableAdvancedShadows!==undefined&&(world.composableAdvancedShadows!==true||world.composableShadows!==true||!advancedShadowsAdmitted))throw Error(platform+' World3D advanced shadow atlas profile is not enabled');
    if(world?.composableUvTransform!==undefined&&(world.composableUvTransform!==true||!composable||!uvTransformAdmitted))throw Error(platform+' World3D UV transform profile is not enabled');
    if(world?.composableLinearFog!==undefined&&(world.composableLinearFog!==true||world.composableLighting!==true||!linearFogAdmitted))throw Error(platform+' World3D linear fog profile is not enabled');
    if(world?.composableSkyCube!==undefined&&(world.composableSkyCube!==true||world.composableIbl!==true||!skyCubeAdmitted))throw Error(platform+' World3D sky cube profile is not enabled');
    if(world?.composableThinTransmission!==undefined&&(world.composableThinTransmission!==true||!composable||!thinTransmissionAdmitted))throw Error(platform+' World3D thin transmission profile is not enabled');
    if(world?.composableWater!==undefined&&(world.composableWater!==true||!composable||!waterAdmitted))throw Error(platform+' World3D water profile is not enabled');
    if(world?.composableBillboards!==undefined&&(world.composableBillboards!==true||!composable||!billboardsAdmitted))throw Error(platform+' World3D billboard profile is not enabled');
    if(world?.composableIbl!==undefined&&(world.composableIbl!==true||!composable||!iblAdmitted))throw Error(platform+' World3D IBL profile is not enabled');
    if(world?.composableSceneScale!==undefined && (world.composableSceneScale!==true||world.composablePost!==true||!sceneScaleAdmitted))throw Error(platform+' World3D scene scale profile is not enabled');
    if(world?.composableCustomPost!==undefined && (world.composableCustomPost!==true||world.composablePost!==true||!customPostAdmitted))throw Error(platform+' World3D custom depth post profile is not enabled');
    if (world?.composablePost !== undefined && (world.composablePost!==true || !composable || !composablePostAdmitted))
      throw Error(platform+' World3D composable post adapter is not enabled');
    if (world?.composablePbrMaps !== undefined && (world.composablePbrMaps!==true || !composable || !composablePbrMapsAdmitted))
      throw Error(platform+' World3D composable PBR maps profile is not enabled');
    if (world?.composableParticles !== undefined && (world.composableParticles !== true || !composable || !particlesAdmitted))
      throw Error(platform+' World3D composable particles profile is not enabled');
    if (world?.composableReflection!==undefined && (world.composableReflection!==true||!composable||!composableReflectionAdmitted))
      throw Error(platform+' World3D composable reflection profile is not enabled');
    if (world?.composableSamplers !== undefined && (world.composableSamplers!==true || !composable || !samplersAdmitted))
      throw Error(platform+' World3D composable samplers profile is not enabled');
    if(world?.segmentedGeometry!==undefined&&(world.segmentedGeometry!==true||!composable||!segmentedAdmitted))throw Error(platform+' World3D segmented geometry profile is not enabled');
    if(world?.composableHdrInstances!==undefined&&(world.composableHdrInstances!==true||!composable||!hdrInstancesAdmitted))throw Error(platform+' World3D composable HDR instance profile is not enabled');
    if(world?.composableLargeInstances!==undefined&&(world.composableLargeInstances!==true||!composable||!largeInstancesAdmitted))throw Error(platform+' World3D composable large instance profile is not enabled');
    if (world?.composableAdvancedTransparency !== undefined && (world.composableAdvancedTransparency !== true || !composable || !advancedTransparencyAdmitted))
      throw Error(platform+' World3D composable advanced transparency profile is not enabled');
    if(world?.composableMetalPost!==undefined&&(world.composableMetalPost!==true||world.composableCustomPost===true||world.composablePost!==true||!metalPostAdmitted))throw Error(platform+' World3D Metal custom post profile is not enabled');
    if(world?.composableMetalHooks!==undefined&&(world.composableMetalHooks!==true||world.composableGlslHooks===true||!composable||!metalHooksAdmitted))throw Error(platform+' World3D authored Metal hooks profile is not enabled');
    if(world?.composableGlslHooks!==undefined&&(world.composableGlslHooks!==true||!composable||!composableGlslHooksAdmitted))
      throw Error(platform+' World3D composable GLSL hooks profile is not enabled');
    if(world?.composableTiledLights!==undefined && (world.composableTiledLights!==true || world.composableLighting!==true || !tiledLightsAdmitted))
      throw Error(platform+' World3D composable tiled light profile is not enabled');
    if (composable && (!composableAdmitted || world.instancing!==true || world.transparentMaterials!==true || world.mixedMaterials || world.advancedWorld3D ||
      world.customFragmentPrograms || world.planarReflection || world.requiredPortableWorldVersion ||
      typeof world.recover!=='function' || typeof world.geometryBatch!=='function'))
      throw Error(platform+' World3D composable profile is not enabled');
    const combination = !composable && world?.instancing === true && world?.transparentMaterials === true;
    const mixed = world?.mixedMaterials === true;
    if (world?.instancing === true && !instancedWorld3D)
      throw Error(platform+' World3D instancing is not enabled');
    if (mixed !== combination || (mixed && (!mixedAdmitted || world.skinning || world.advancedWorld3D ||
        world.customFragmentPrograms || world.planarReflection || world.requiredPortableWorldVersion ||
        typeof world.recover!=='function' || typeof world.geometryBatch!=='function')))
      throw Error(platform+' World3D mixed materials are not enabled for this profile');
    if (world?.advancedWorld3D === true && !advancedWorld3D)
      throw Error(platform+' advanced World3D is not enabled');
    if (!composable && !mixed && world?.transparentMaterials === true && !transparentWorld3D)
      throw Error(platform+' transparent World3D is not enabled');
    if ((world?.requiredPortableWorldVersion ?? 0)>portableWorldVersion)
      throw Error(platform+' portable World3D effect profile is not enabled');
  }
  // Group and draw markers independently identify v5 particles or v9 transparency.
  // Check the bounded stream before allowing a producer to bypass its profile flag.
  function packetTransparencyModes(packet) {
    if (packet.byteLength<180) throw Error(platform+' invalid World3D composable instance packet');
    const view=new DataView(packet.buffer,packet.byteOffset,packet.byteLength);
    const end=176+view.getUint32(172,true),tag=view.getUint32(176,true),large=(tag>>>31)!==0,hdr=(tag&0x40000000)!==0,groups=tag&0x3fffffff;
    const invalid=()=>{throw Error(platform+' invalid World3D composable instance packet');};
    if(end<180 || end>packet.byteLength || groups>64) invalid();
    let at=180,modes=(large?8:0)|(hdr?16:0),total=0,full=4;
    for(let i=0;i<groups;i++){
      if(at+32>end)invalid();
      const flags=view.getUint32(at+12,true),rows=view.getUint32(at+8,true);
      total+=rows;full+=32+rows*(flags&1?80:64);
      if(rows<1||rows>(large?16384:4096)||total>(large?24576:8192))invalid();
      if(flags>5 || (flags&6)===6)invalid();
      modes |= flags&6;
      at+=32+64*view.getUint32(at+20,true)+16*view.getUint32(at+28,true);
      if(at>end)invalid();
    }
    if(at!==end || (large&&packet.byteLength-(end-176)+full>2*1024*1024))invalid();
    const count=view.getUint32(16,true)&0xffff;
    const drawEnd=packet.byteLength-view.getUint32(8,true)-(view.getUint32(16,true)>>>16);
    const drawStart=drawEnd-count*132;
    if(count>4096 || drawEnd>packet.byteLength || drawStart<end+4)invalid();
    for(let at=drawStart;at<drawEnd;at+=132){
      const flags=view.getUint32(at+92,true);
      if((flags&128) && !(flags&64) || (flags&64) && !(flags&4))invalid();
      if(flags&64)modes|=4;
    }
    return modes;
  }
  function guardedWorldPacket(world,packet) {
    validateWorldProfile(world);
    const magic=packet instanceof Uint8Array && packet.byteLength>=4
      ? new DataView(packet.buffer,packet.byteOffset,4).getUint32(0,true) : undefined;
    // Probe and adapter flags alone cannot turn a forged packet into a negotiated profile.
    if ((magic===COMPOSABLE_MAGIC)!==(world.composableWorld3D===true) || (magic===COMPOSABLE_MAGIC && !composableAdmitted))
      throw Error(platform+' World3D composable packet is not enabled');
    // A caller-supplied/recovery packet cannot smuggle a new HUD into an
    // older renderer. Check the bounded suffix before handing bytes to it.
    if (packet instanceof Uint8Array && packet.byteLength>=24) {
      const hudView=new DataView(packet.buffer,packet.byteOffset,packet.byteLength),n=hudView.getUint32(8,true);
      if(n>=24&&n<=packet.byteLength-24){
        const at=packet.byteLength-n;let stageAt=at,kind=hudView.getUint32(at,true);
        if(kind===LAYER_WORLD_HUD){
          if(magic!==COMPOSABLE_MAGIC||!layeredHudAdmitted||world.composableLayeredHud!==true||!layerPlanner)
            throw Error(platform+' layered HUD requires the negotiated actual layer owner');
          const body=layerWorldHudBody(packet.subarray(at));
          const header=new DataView(body.buffer,body.byteOffset,body.byteLength);kind=header.getUint32(0,true);stageAt=packet.byteLength-body.byteLength;
          if(header.getUint32(4,true)!==hudView.getUint32(4,true))throw Error(platform+' layered HUD frame identity mismatch');
        }
        if(kind===CODED_COLOR_MAGIC){
          if(magic!==COMPOSABLE_MAGIC||!codedAdmitted||!codedGame||world.composableSrgbHud!==true)
            throw Error(platform+' sRGB-coded World3D HUD is not enabled');
          const body=codedColorBody(packet.subarray(at),0);
          const header=new DataView(body.buffer,body.byteOffset,body.byteLength);kind=header.getUint32(0,true);
          if(header.getUint32(4,true)!==hudView.getUint32(4,true))throw Error(platform+' coded HUD frame identity mismatch');
        }
        if(kind===AFFINE_MAGIC&&(magic!==COMPOSABLE_MAGIC||!clipAdmitted))throw Error(platform+' affine HUD packet requires the negotiated project clip profile');
        if(kind===SPINE_TINT_MAGIC&&(magic!==COMPOSABLE_MAGIC||!tintAdmitted||packet.byteLength-stageAt<32||
           (hudView.getUint32(stageAt+24,true)!==0&&!clipAdmitted)))throw Error(platform+' Spine tint HUD packet requires the negotiated project tint/clip profile');
        if(kind===SHADER_MAGIC&&(magic!==COMPOSABLE_MAGIC||!shadersAdmitted))throw Error(platform+' custom shader HUD packet requires the negotiated shader profile');
      }
    }
    if (magic===COMPOSABLE_MAGIC) {
      const modes=packetTransparencyModes(packet);
      const stream=new DataView(packet.buffer,packet.byteOffset,packet.byteLength),flags=stream.getUint32(160,true),count=stream.getUint32(168,true);
      const segmented=Boolean(flags&4);
      if(flags>7||count>(segmented?128:64)||segmented!==(world.segmentedGeometry===true)||(segmented&&!segmentedAdmitted))
        throw Error(platform+' World3D segmented geometry packet is not enabled');
      if((modes&16)&&(!hdrInstancesAdmitted||world.composableHdrInstances!==true))throw Error(platform+' World3D composable HDR instance packet is not enabled');
      if((modes&8)&&(!largeInstancesAdmitted||world.composableLargeInstances!==true))throw Error(platform+' World3D composable large instance packet is not enabled');
      if ((modes&2) && (!particlesAdmitted || world.composableParticles!==true))
        throw Error(platform+' World3D composable particle packet is not enabled');
      if ((modes&4) && (!advancedTransparencyAdmitted || world.composableAdvancedTransparency!==true))
        throw Error(platform+' World3D composable advanced transparency packet is not enabled');
      if(packet.byteLength<20) throw Error(platform+' invalid World3D composable packet');
      const view=new DataView(packet.buffer,packet.byteOffset,packet.byteLength),auxBytes=view.getUint32(16,true)>>>16;
      if(auxBytes) {
        const start=packet.byteLength-view.getUint32(8,true)-auxBytes,end=start+auxBytes;
        const invalid=()=>{throw Error(platform+' invalid World3D composable auxiliary packet');};
        const light=(at,n)=>{
          if (!composableLightingAdmitted || world.composableLighting!==true) throw Error(platform+' World3D composable lighting packet is not enabled');
          if(n<128)invalid();
          if(view.getUint32(at+8,true)!==0 && (!composableShadowsAdmitted || world.composableShadows!==true))
            throw Error(platform+' World3D composable shadow packet is not enabled');
        };
        if(start<160 || auxBytes<4 || (auxBytes&3)!==0 || end>packet.byteLength)invalid();
        if(view.getUint32(start,true)===0x3154494c)light(start,auxBytes);
        else {
          if(view.getUint32(start,true)!==0x31584657 || auxBytes<16 || view.getUint32(start+4,true)!==auxBytes || view.getUint32(start+12,true)!==0)invalid();
          const count=view.getUint32(start+8,true);if(count<1 || count>20)invalid();
          let cursor=start+16,last=0,hookCatalogSeen=false,hookDrawsSeen=false,postSeen=false,reflected=false,litDensity,iblSeen=false,mainVisible=view.getUint32(16,true)&0xffff;
          for(let i=0;i<count;i++) {
            if(end-cursor<8)invalid();
            const kind=view.getUint32(cursor,true),n=view.getUint32(cursor+4,true),order=kind===0x3154494c?1:kind===0x31464552?4:kind===0x3154414d?5:kind===0x31545350?6:kind===0x31504d53?7:kind===0x31534b48?8:kind===0x31444b48?9:kind===0x314c4954?10:kind===0x31545044?11:kind===0x314c5352?12:kind===0x314c4249?13:kind===0x32444853?14:kind===0x31545655?15:kind===0x314c4942?16:kind===0x32474f46?17:kind===0x31594b53?18:kind===0x31544157?19:kind===0x314e5254?20:0;
            cursor+=8;if(order<=last || n<4 || (n&3)!==0 || n>end-cursor || view.getUint32(cursor,true)!==kind)invalid();
            if(order===1){light(cursor,n);litDensity=view.getFloat32(cursor+12,true);}
            else if(order===4){
              if(!composableReflectionAdmitted||world.composableReflection!==true)throw Error(platform+' World3D composable reflection packet is not enabled');
              if(n<128)invalid();
              reflected=true;mainVisible=view.getUint32(cursor+32,true);
              if((view.getUint32(cursor+28,true)&2)!==0 && (!composableShadowsAdmitted||world.composableShadows!==true))
                throw Error(platform+' World3D composable reflection shadow packet is not enabled');
            }else if(order===5 && (!composablePbrMapsAdmitted || world.composablePbrMaps!==true))throw Error(platform+' World3D composable PBR maps packet is not enabled');
            else if(order===6){if(!composablePostAdmitted||world.composablePost!==true||n!==48)throw Error(platform+' World3D composable post packet is not enabled');postSeen=true;}
            else if(order===7) {
              const custom=world.composableSamplers===true;
              if(!samplersAdmitted || (!custom && !adaptiveSampling))throw Error(platform+' World3D composable sampler packet is not enabled');
              // A default-only game may carry a host-selected mip floor, never custom addressing or filters.
              if(n<20 || n!==8+12*view.getUint32(cursor+4,true) || n>8+12*1024)invalid();
              for(let r=cursor+16;r<cursor+n;r+=12) {
                const code=view.getUint32(r,true),mip=(code&~0x2000)>>>11;
                if((code&0x2000) && (!fitAnisotropy || !custom || !(code&0x780) || (code&0x70)))invalid();
                if(mip && (!adaptiveSampling || mip>2 || (code&0x7f0)!==0))invalid();
                if(!custom && (!mip || (code&0x7ff)!==0))invalid();
              }
            }
            else if(order===8||order===9){
              const metal=world.composableMetalHooks===true;
              if(metal? !metalHooksAdmitted : !composableGlslHooksAdmitted||world.composableGlslHooks!==true)throw Error(platform+' World3D composable '+(metal?'Metal':'GLSL')+' hooks packet is not enabled');
              if(order===8&&(n<16||view.getUint32(cursor+12,true)!==Number(metal)))invalid();
            }
            else if(order===10 && (!tiledLightsAdmitted || world.composableTiledLights!==true || world.composableLighting!==true))throw Error(platform+' World3D composable tiled light packet is not enabled');
            else if(order===11){
              if(!postSeen||n<160||view.getUint32(cursor+4,true)!==n)invalid();
              const flags=view.getUint32(cursor+8,true),sourceLength=view.getUint32(cursor+12,true);
              if(flags===0||flags>7||((flags&4)&&!(flags&2))||sourceLength>8192||n!==160+((sourceLength+3)&~3)||Boolean(flags&2)!==Boolean(sourceLength))invalid();
              if((flags&1)&&(!ssaoAdmitted||world.composableSsao!==true))throw Error(platform+' World3D SSAO post packet is not enabled');
              if((flags&2)&&((flags&4)?!metalPostAdmitted||world.composableMetalPost!==true:!customPostAdmitted||world.composableCustomPost!==true))throw Error(platform+' World3D '+((flags&4)?'Metal ':'')+'custom depth post packet is not enabled');
            }else if(order===12){
              if(!postSeen||n!==24||view.getUint32(cursor+20,true)!==0)invalid();
              if(!sceneScaleAdmitted||world.composableSceneScale!==true)throw Error(platform+' World3D scene scale packet is not enabled');
              const w=view.getUint32(cursor+4,true),h=view.getUint32(cursor+8,true),pw=view.getUint32(cursor+12,true),ph=view.getUint32(cursor+16,true);
              if(![w,h,pw,ph].every(x=>x>0&&x<=4096)||w>pw||h>ph||Math.abs(w*ph-h*pw)>pw+ph)invalid();
            }else if(order===13){
              iblSeen=true;if(!iblAdmitted||world.composableIbl!==true)throw Error(platform+' World3D IBL packet is not enabled');
              if(n<60||view.getUint32(cursor+4,true)!==n||view.getUint32(cursor+56,true)!==0||view.getUint32(cursor+52,true)!==(view.getUint32(16,true)&0xffff)||n!==60+8*view.getUint32(cursor+52,true))invalid();
            }else if(order===14){
              if(!advancedShadowsAdmitted||world.composableAdvancedShadows!==true||world.composableShadows!==true)throw Error(platform+' World3D advanced shadow atlas packet is not enabled');
              if(n<80||view.getUint32(cursor+4,true)!==n||view.getUint32(cursor+28,true)!==0||view.getUint32(cursor+76,true)!==0)invalid();
              const tiles=view.getUint32(cursor+12,true),draws=view.getUint32(cursor+32,true),kind=view.getUint32(cursor+16,true);
              if(draws!==(view.getUint32(16,true)&0xffff)||n!==80+80*tiles+4*draws||!(kind===1&&tiles>=2&&tiles<=4||kind===2&&tiles===4))invalid();
            }else if(order===15||order===16){
              const uv=order===15;
              if(uv?(!uvTransformAdmitted||world.composableUvTransform!==true):(!billboardsAdmitted||world.composableBillboards!==true))throw Error(platform+' World3D '+(uv?'UV transform':'billboard')+' packet is not enabled');
              const header=uv?12:88,stride=uv?28:12;
              if(n<header+stride||view.getUint32(cursor+4,true)!==n)invalid();
              const rows=view.getUint32(cursor+8,true),draws=view.getUint32(16,true)&0xffff;
              if(rows<1||rows>Math.min(draws,uv?1024:2048)||n!==header+stride*rows)invalid();
              if(!uv&&view.getUint32(cursor+12,true)!==Number(reflected))invalid();
              // Native decoding validates the finite coefficients, basis and draw relationships.
              let previous=-1;for(let k=0;k<rows;k++){const draw=view.getUint32(cursor+header+k*stride,true);if(draw<=previous||draw>=draws)invalid();previous=draw;}
            }else if(order===19){
              if(!waterAdmitted||world.composableWater!==true)throw Error(platform+' World3D water packet is not enabled');
              const draws=view.getUint32(16,true)&0xffff;
              if(n<160||view.getUint32(cursor+4,true)!==n||view.getUint32(cursor+20,true)||view.getUint32(cursor+28,true))invalid();
              const prefix=view.getUint32(cursor+8,true),rows=view.getUint32(cursor+12,true),tone=view.getUint32(cursor+16,true);
              if(prefix>draws||rows>8||tone>2||(!rows&&!tone)||tone&&!reflected||n!==160+104*rows)invalid();
              if(waterRequiresPost===true&&rows>0&&!postSeen)throw Error(platform+" World3D water requires a post target");
              let previous=prefix-1;for(let k=0;k<rows;k++){const row=cursor+160+k*104,draw=view.getUint32(row,true);if(draw<=previous||draw>=draws||view.getUint32(row+100,true))invalid();previous=draw;}
            }
            else if(order===17){
              if(!linearFogAdmitted||world.composableLinearFog!==true||world.composableLighting!==true)throw Error(platform+' World3D linear fog packet is not enabled');
              if(n!==20||view.getUint32(cursor+4,true)!==20||view.getUint32(cursor+16,true)!==0||litDensity!==0)invalid();
              const near=view.getFloat32(cursor+8,true),far=view.getFloat32(cursor+12,true);if(!Number.isFinite(near)||!Number.isFinite(far)||near<0||far<=near)invalid();
            }else if(order===18){
              if(!skyCubeAdmitted||world.composableSkyCube!==true||world.composableIbl!==true)throw Error(platform+' World3D sky cube packet is not enabled');
              if(!iblSeen||n!==16||view.getUint32(cursor+4,true)!==16||view.getUint32(cursor+12,true)!==0||(view.getUint32(20,true)&255)!==255)invalid();
              const intensity=view.getFloat32(cursor+8,true);if(!Number.isFinite(intensity)||intensity<0||intensity>16)invalid();
            }
            if(order===20){
              if(!thinTransmissionAdmitted||world.composableThinTransmission!==true)throw Error(platform+' World3D thin transmission packet is not enabled');
              const draws=view.getUint32(16,true)&0xffff;
              if(n<40||view.getUint32(cursor+4,true)!==n||view.getUint32(cursor+20,true)!==0)invalid();
              const main=view.getUint32(cursor+8,true),mirror=view.getUint32(cursor+12,true),rows=view.getUint32(cursor+16,true);
              if(main>draws||mirror>draws||(!reflected&&mirror!==0)||rows<1||rows>Math.min(draws,256)||n!==24+16*rows)invalid();
              let preceding=-1;for(let k=0;k<rows;k++){const at=cursor+24+16*k,draw=view.getUint32(at,true),value=view.getFloat32(at+8,true),ior=view.getFloat32(at+12,true);
                if(draw<=preceding||draw>=draws||view.getUint32(at+4,true)!==0||!Number.isFinite(value)||value<Math.fround(0.0001)||value>1||!Number.isFinite(ior)||ior<1||ior>3)invalid();if(thinTransmissionRequiresPost===true&&draw<mainVisible&&!postSeen)throw Error(platform+" World3D main thin transmission requires a post target");preceding=draw;}
            }
            hookCatalogSeen ||= order===8;hookDrawsSeen ||= order===9;
            cursor+=n;last=order;
          }
          if(last<4 || (hookCatalogSeen&&!hookDrawsSeen) || cursor!==end)invalid();
        }
      }
    }
    if ((magic===MIXED_MAGIC)!==(world.mixedMaterials===true) ||
        (magic===MIXED_MAGIC && !mixedAdmitted)) throw Error(platform+' World3D mixed material packet is not enabled');
    if (magic===INSTANCE_MAGIC && (!instancedWorld3D || world.instancing!==true))
      throw Error(platform+' World3D instancing is not enabled');
    return bridgeBuffer(packet);
  }

  async function start() {
    if (closing) throw new Error(`${platform} scene closed`);
    opening ??= Promise.resolve().then(() => openGame(host)).then(async created => {
      try {
        validateGame(created,platform);
        if(created.blendSpace!==undefined&&created.blendSpace!=='linear'&&created.blendSpace!=='srgb')throw Error(platform+' invalid blend space');
        codedGame=created.blendSpace==='srgb';
        if(codedGame&&(!codedAdmitted||layerPlanner||
          (created.world3D&&created.world3D.composableSrgbHud!==true)))throw Error(platform+' sRGB-coded UI unavailable');
        if(dynamicViewport&&(typeof created.resize!=='function'||created.width>4096||created.height>4096))
          throw Error(platform+' dynamic viewport requires a bounded resize owner');
        if(dynamicViewport&&(['confirmFrame','retireFrame'].some(key=>created[key]!==undefined&&typeof created[key]!=='function')||
          (typeof created.confirmFrame==='function')!==(typeof created.retireFrame==='function')))
          throw Error(platform+' dynamic frame confirmation requires a retirement owner');
        validateWorldProfile(created.world3D);
        if (adaptiveSampling && compressedEtc2Admitted && created.world3D?.composableWorld3D === true)
          textureResidency = createTextureResidency(bridge, platform);
        if(created.world3D&&layerPlanner&&(!layeredHudAdmitted||created.world3D.composableLayeredHud!==true))throw Error(platform+' retained layers require standalone or composable layered HUD');
        if(layerPlanner&&nativeLayerEpoch===undefined)await layerPlanner.whenReady();
        layout = {width:created.width,height:created.height};
        atlas = bindPages(created.currentPages ? created.currentPages() : created.pages,platform,compressedEtc2Admitted,memory);
        pagesDirty = Boolean(created.currentPages||layerPlanner);
        if (paused && !closing) created.pause?.();
      } catch (error) { await created?.close?.(); throw error; }
      game = created;
      return {width:layout.width,height:layout.height};
    });
    return opening;
  }
  function syncPages(snapshot,freshDevice) {
    const next = snapshot === atlas.snapshot ? atlas : bindPages(snapshot,platform,compressedEtc2Admitted,memory);
    if (!freshDevice && next === atlas && !pagesDirty) return true;
    const uploads = [];
    // The pixels of a page as the bridge takes them. Those of a large picture are asked for when its turn comes, so that
    // no two of them are here at once where the player says how much it keeps.
    function pixelsOf(page) {
      let data;
      try { data = page.pixels(); }
      catch (error) {
        // A picture that was given up is decoded again here, for which a device may be too short of memory.
        if (!memory.managed || lifetime.signal.aborted) throw error;
        pagesDirty = true;
        refusedPage = page;
        refusal = error;
        return undefined;
      }
      if(page.compression==='etc2-rgba8'){
        const info=inspectEtc2Packet(data),roles=Number(page.worldColor===true)|Number(page.worldData===true)<<1;
        if(info.width!==page.width||info.height!==page.height||info.roles!==roles)throw Error(`Invalid ${platform} ETC2 page identity`);
      } else if (!(data instanceof Uint8Array) || data.byteLength !== page.width*page.height*4) throw Error(`Invalid ${platform} atlas pixels`);
      return bridgeBuffer(data);
    }
    for (const page of next.slots.values()) {
      if (!freshDevice && resident.get(page.slot) === page) continue;
      const isLater = memory.managed && page.width*page.height>=LARGE_PICTURE, data = isLater ? undefined : pixelsOf(page);
      if (!isLater && data === undefined) return false;
      uploads.push([page,data]);
    }
    // Validate every candidate before changing ownership. Record each accepted
    // operation so a transient refusal can retry without releasing a slot twice.
    pagesDirty = true;
    if (freshDevice) {
      resident.clear();
      textureResidency?.clear();
    }
    for (const [slot,page] of resident) {
      const replacement = next.slots.get(slot);
      // Standalone Metal uploads retain the old slot until the replacement is admitted.
      // A refused upload can then retry the very same captured game state.
      if (replacement === page || (replacement && (page.compression||replacement.compression)) || (atomicPageReplacement && !game?.world3D && replacement)) continue;
      if (!bridge.release?.(slot)) return false;
      resident.delete(slot);
      textureResidency?.remove(slot);
    }
    for (const [page,ready] of uploads) {
      const data = ready ?? pixelsOf(page);
      if (data === undefined) return false;
      let materialCharge;
      if(page.compression==='etc2-rgba8') {if(!bridge.uploadEtc2(page.slot,data))return false;}
      else if (platform==='iOS' && typeof bridge.uploadMaterial==='function' && materialColorPages.has(page)) {
        materialCharge=bridge.uploadMaterial(page.slot,page.width,page.height,data);
        if (!Number.isSafeInteger(materialCharge)||materialCharge<=0||materialCharge>64*1024*1024) return false;
      }
      else if (!bridge.upload(page.slot,page.width,page.height,data,page.worldColor === true,page.worldData === true)) {
        refusedPage = page;
        return false;
      }
      resident.set(page.slot,page);
      page.uploaded?.();
      textureResidency?.publish(page,materialCharge);
    }
    atlas = next;
    pagesDirty = false;
    return true;
  }
  function publish(freshDevice=true) {
    if (!game || closing) throw new Error(`${platform} scene unavailable`);
    // The host calls this after installing a fresh device with an empty page table.
    if (freshDevice) {
      resident.clear();
      textureResidency?.clear();
      game.pagesLost?.();
    }
    return sharePages(() => game.currentPages ? game.currentPages() : atlas.snapshot,freshDevice);
  }
  /**
   * Gives the player the pages that `current` tells. Where its card has no memory for one, the game is asked to do with
   * less, and `retry` hears of it. The pages are told anew then, a few times at most.
   */
  function sharePages(current,freshDevice,retry) {
    for (let attempt = 0;; attempt++) {
      refusedPage = refusal = undefined;
      if (syncPages(current(),freshDevice && attempt === 0)) return true;
      if (attempt >= ATTEMPTS || refusedPage === undefined || game.pageRefused?.(refusedPage) !== true) {
        if (refusal !== undefined) throw refusal;
        return false;
      }
      retry?.();
    }
  }
  function confirmFrame(index) {
    if(!game||closing)return false;
    const viewport=dynamicViewport&&issuedFrame===index;
    let layers=false;
    try{if(viewport){issuedFrame=undefined;game.confirmFrame?.(index);}}
    finally{layers=completeLayerFrame(index,true);}
    return layers||viewport;
  }
  function retireFrame(expected) {
    const index=pendingCapture?.index??issuedFrame;
    if(expected!==undefined&&(!dynamicViewport||!game||index!==expected))return false;
    const layers=completeLayerFrame(layerFrame,false);
    if(!dynamicViewport||!game)return layers;
    pendingCapture=undefined;issuedFrame=undefined;
    if(index!==undefined)game.retireFrame?.(index);
    return index!==undefined||layers;
  }
  function resize(viewport) {
    if(!dynamicViewport||!game||paused||closing)throw Error(platform+' viewport resize unavailable');
    if(issuedFrame!==undefined||pendingCapture!==undefined)throw Error(platform+' cannot resize an unretired frame');
    // Cancel logical contacts in the old layout before changing projection.
    cancelTouches();
    worldTiming = undefined;
    game.resize(viewport);
    if(!dimension(game.width)||!dimension(game.height)||game.width>4096||game.height>4096)
      throw Error(platform+' invalid resized stage');
    layout={width:game.width,height:game.height};
    return layout;
  }
  return Object.freeze({
    start, publish, touch, pointer, wheel, cancelTouches, textResult, hostResult, confirmFrame, retireFrame, resize, captureReady,hasStaticLayers:()=>Boolean(layerPlanner),
    restoreLayers:epoch=>prepareLayerEpoch(epoch,false),restoreLayersSync:epoch=>prepareLayerEpoch(epoch,true),
    keyEvent(type,sample){if(!game||paused||closing||typeof game.dispatchKey!=='function')return false;return game.dispatchKey(type,sample)===true;},
    editorEvent(event) {
      if (!game || paused || closing) return false;
      game.input?.(event);
      return true;
    },
    pause() {
      if (paused || closing) return;
      worldTiming = undefined;
      paused = true;completeLayerFrame(layerFrame,false);
      const failures = [];
      try { notifyAudio('suspended'); } catch (error) { failures.push(error); }
      try { cancelTouches(); } catch (error) { failures.push(error); }
      try { game?.pause?.(); } catch (error) { failures.push(error); }
      if (failures.length) throw new AggregateError(failures,`${platform} scene pause failed`);
    },
    resume() {
      if (!paused || closing) return;
      game?.resume?.();
      paused = false;
      notifyAudio('running');
    },
    /** The system is short of memory, as the host heard from it: `level` is `moderate` or `critical`. */
    memoryPressure(level) {
      if (game && !closing) game.memoryPressure?.(pressureOf(level));
    },
    /**
     * A host whose graphics thread takes the pages later had no memory for the one in `slot`. True where the next frame
     * does with less, and false where the player cannot go on.
     */
    textureRefused(slot) {
      const page = resident.get(slot);
      if (!game || closing || page === undefined || game.pageRefused?.(page) !== true) return false;
      return true;
    },
    /** What the game has of pictures, and how much of them is on the graphics card. Nothing with a player from before. */
    textureMemory: () => closing ? undefined : game?.textureMemory?.(),
    frame(index, epoch, previousFrameId, elapsedMs) {
      if (!game || paused || closing) throw new Error(`${platform} scene unavailable`);
      if(layerPlanner&&nativeLayerEpoch!==undefined&&epoch!==nativeLayerEpoch)throw Error(platform+' static layer epoch has not been restored');
      if(!captureReady())throw Error(platform+' static layer frame reader or mutation pending');
      if(layerPlanner)layerFrame=index;
      let issued=false;
      try {
        if(dynamicViewport&&issuedFrame!==undefined)throw Error(platform+' previous frame not acknowledged');
      // A retained rejected capture must not replay audio work for that same tick.
      if(pendingCapture?.index!==index) for(const listener of [...audioTicks]) listener();
      const started=worldTiming && pendingCapture?.index!==index ? readCostClock():undefined;
      const cost = globalThis.EgretCost ?? {timed:(name, call) => call()};
      let captured = pendingCapture?.index === index ? pendingCapture.frame : cost.timed('capture', () => game.capture(index));
      const afterCapture=started===undefined?undefined:readCostClock();
      // A game may expose a different world as it enters a new scene.
      const world = game.world3D;
      validateWorldProfile(world);
      if (captured.width !== layout.width || captured.height !== layout.height) throw Error(`${platform} frame and stage dimensions differ`);
      if (game.currentPages) {
        try {
          if (!cost.timed('pages', () => sharePages(() => game.currentPages(),false,() => { captured = game.capture(index); })))
            throw Error(`${platform} atlas publication refused`);
        } catch (error) {
          // Polling the table, validating pixels and native upload may all
          // fail after capture has already advanced the simulation.
          pendingCapture = {index,frame:captured};
          throw error;
        }
      }
      pendingCapture = undefined;
      const coded=codedGame;
      if(coded){
        if(!codedAdmitted||layerPlanner||(world&&world.composableSrgbHud!==true))throw Error(platform+' sRGB-coded UI unavailable');
        validateCodedColorCapture(captured);
      }else if(world?.composableSrgbHud===true)throw Error(platform+' coded HUD requires explicit sRGB UI');
      // Neither a frame of codes nor one with layers that were baked has room for them.
      shaders?.begin(coded||layerPlanner!==undefined);
      let bytes = cost.timed('encode', () => encoder.encode(captured,index,atlas.bindings));
      const transparent = world !== undefined;
      const expectedAlpha = transparent ? 0 : 255;
      const magic = new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength).getUint32(0,true);
      const worldEffects = transparent && ((advancedWorld3D && world.advancedWorld3D === true) || (composableAdmitted && world.composableWorld3D === true));
      const accepted = magic === PROJECT_FRAME_MAGIC || ((advanced2D && !transparent || worldEffects) && isAdvancedProjectFrame(magic) &&
        (magic!==AFFINE_MAGIC || clipAdmitted && (!transparent || world.composableWorld3D===true)) &&
        (magic!==SPINE_TINT_MAGIC || tintAdmitted && bytes.byteLength>=32 &&
          (new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength).getUint32(24,true)===0||clipAdmitted) && (!transparent||world.composableWorld3D===true)) &&
        (magic!==SHADER_MAGIC || shadersAdmitted && (!transparent||world.composableWorld3D===true)));
      if (!accepted || bytes[16] !== expectedAlpha)
        throw Error(`${platform} requires ${transparent ? 'transparent' : 'opaque'} normal EGR2 quads`);
      if(coded)bytes=encodeCodedColorFrame(bytes,expectedAlpha);
      if (transparent) {
        const hud=layerPlanner?layerPlanner.encodePresentation(bytes,true):bytes;
        const timing = sampleWorld(world,elapsedMs,started);
        const beforeEncode=timing && afterCapture!==undefined ? readCostClock():undefined;
        const requests = timing && textureResidency?.begin();
        if (timing && textureResidency) timing.textureDemand = requests;
        const packet=timing
          ? world.encode(hud,atlas.worldBindings,epoch,previousFrameId,atlas.worldDataBindings,timing)
          : world.encode(hud,atlas.worldBindings,epoch,previousFrameId,atlas.worldDataBindings);
        if(timing){
          const end=beforeEncode===undefined ? undefined:readCostClock();
          // Record costs after encoding. They can only be consumed alongside
          // the next acknowledgement of this exact frame, never on a retry.
          timing.captureMs=afterCapture>=started ? afterCapture-started:undefined;
          timing.encodeMs=end>=beforeEncode ? end-beforeEncode:undefined;
        }
        const result=guardedWorldPacket(world,packet);
        textureResidency?.apply(requests);
        if(dynamicViewport)issuedFrame=index;issued=true;return result;
      }
      const result=bridgeBuffer(layerPlanner?layerPlanner.encodePresentation(bytes):bytes);if(dynamicViewport)issuedFrame=index;issued=true;return result;
      }finally{
        if(!issued) {
          worldTiming = undefined;
          completeLayerFrame(index,false);
        }
      }
    },
    recoverWorldFrame(epoch, frameId) {
      if (!game || paused || closing || typeof game.world3D?.recover !== 'function')
        throw new Error(`${platform} recovery frame unavailable`);
      // The encoder retains immutable definitions and draws for the rejected
      // tick. Retrying must not advance animation or dispatch input again.
      const world=game.world3D;
      validateWorldProfile(world);
      return guardedWorldPacket(world,world.recover(epoch, frameId));
    },
    worldGeometryBatch(epoch, frameId, ordinal) {
      if (!game || paused || closing || typeof game.world3D?.geometryBatch !== 'function')
        throw new Error(`${platform} geometry batch unavailable`);
      const world=game.world3D;
      validateWorldProfile(world);
      const packet=world.geometryBatch(epoch,frameId,ordinal);
      if(!(packet instanceof Uint8Array)||packet.length<24||packet.length>2*1024*1024)
        throw Error(platform+' invalid World3D geometry batch');
      const kind=new DataView(packet.buffer,packet.byteOffset,4).getUint32(0,true);
      if(kind!==(world.segmentedGeometry===true?0x32473345:0x31473345))throw Error(platform+' unexpected segmented geometry batch');
      return bridgeBuffer(packet);
    },
    close() {
      if (!closing && !audioRetiring) {
        audioRetiring=true;
        // Let the audio owner stop native voices before invalidating the bridge.
        try {notifyAudio('closed');} catch(error) {audioFailure=error;}
        finally {lifetime.abort();}
      }
      closing ??= Promise.resolve().then(async () => {
        try {
          if (opening) await opening;
          const failures = [];
          let result;
          try { retireFrame(); } catch (error) { failures.push(error); }
          try { cancelTouches(); } catch (error) { failures.push(error); }
          try { result = game ? await game.close() : {releases:0}; }
          catch (error) { failures.push(error); }
          if (failures.length) throw new AggregateError(failures,`${platform} scene retirement failed`);
          return result;
        } finally {
          shaders?.clear();encoder.clear(); resident.clear();audioListeners.clear();audioTicks.clear();layerSources.clear();preparedLayerSources=undefined;
          textureResidency?.clear();
          layout = atlas = pendingCapture = game = undefined;
        }
      });
      return closing;
    }
  });
}

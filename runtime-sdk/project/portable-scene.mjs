// SPDX-License-Identifier: Apache-2.0
import {PROJECT_FRAME_MAGIC, SPINE_TINT_MAGIC, createCapturedProjectEncoder, isAdvancedProjectFrame} from '../scene/project-frame.mjs';
import {AFFINE_MAGIC} from '../scene/project-clips.mjs';
import {createPlayerStorage} from './player-storage.mjs';
import {createPlayerAssets} from './player-text-assets.mjs';
import {createHostServices} from './host-services.mjs';
import {portableSharedGameCapabilities} from './shared-game-capabilities.mjs';
import {inspectEtc2Packet} from './world-etc2-packet.mjs';
// Wire identifiers only; 2D-only games must not load the World3D engine module.
const INSTANCE_MAGIC=0x39443345, MIXED_MAGIC=0x41443345, COMPOSABLE_MAGIC=0x42443345;

const dimension = value => Number.isInteger(value) && value > 0 && value <= 16384;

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

function bindPages(snapshot,platform,compressedEtc2Admitted) {
  if (!Array.isArray(snapshot)) throw Error(`Invalid ${platform} atlas set`);
  const bindings = new Map();
  const worldBindings = new Map();
  const worldDataBindings = new Map();
  const slots = new Map(),sources=new Set();
  let total = 0;
  for (const page of snapshot) {
    if (!page || !Number.isInteger(page.slot) || page.slot < 1 || page.slot > 255 || slots.has(page.slot)
        || !page.source || sources.has(page.source) || !dimension(page.width) || !dimension(page.height)
        || page.width * page.height * 4 > 16*1024*1024 || typeof page.pixels !== 'function'
        || (page.worldColor !== undefined && typeof page.worldColor !== 'boolean')
        || (page.worldData !== undefined && typeof page.worldData !== 'boolean')) throw Error(`Invalid ${platform} atlas page`);
    total += page.width * page.height * 4;
    if (total > 64*1024*1024) throw Error(`${platform} atlas set exceeds 64 MiB`);
    const worldColor = page.worldColor === true;
    const worldData = page.worldData === true;
    if(page.compression!==undefined && (page.compression!=='etc2-rgba8'||!compressedEtc2Admitted||(!worldColor&&!worldData)))throw Error(`${platform} ETC2 world-only page is not enabled`);
    sources.add(page.source);
    slots.set(page.slot,page);
    if(page.compression===undefined)bindings.set(page.source,page.slot);
    if (worldColor) worldBindings.set(page.source,page.slot);
    if (worldData) worldDataBindings.set(page.source,page.slot);
  }
  return {bindings,worldBindings,worldDataBindings,slots,snapshot};
}

// Each immutable atlas snapshot belongs to the game. Fixed layouts bind only at open.
export function createPortableScene(bridge, openGame, platform = 'Native', {dynamicViewport = false, advanced2D = false, alphaMask = false, affineClip = false, spineTintScreen=false, atomicPageReplacement = advanced2D, advancedWorld3D = false, transparentWorld3D = false, portableWorldVersion = 0, instancedWorld3D = false, mixedWorld3D = false, composableWorld3D = false, composableLighting = false, composableShadows = false, composablePbrMaps = false, composableParticles = false, composableReflection = false, composablePost = false, composableSamplers = false, composableAdvancedTransparency = false, composableGlslHooks = false, composableTiledLights = false, composableSsao = false, composableCustomPost = false, composableLargeInstances = false, composableHdrInstances = false, compressedEtc2 = false, composableSceneScale = false, composableIbl = false, composableAdvancedShadows = false, composableUvTransform = false, composableBillboards = false, segmentedGeometry=false, sharedGameCapabilities = []} = {}) {
  const maskAdmitted = advanced2D === true && alphaMask === true;
  const clipAdmitted = advanced2D === true && affineClip === true;
  const tintAdmitted=advanced2D===true&&spineTintScreen===true;
  const compressedEtc2Admitted=compressedEtc2===true&&typeof bridge.uploadEtc2==='function';
  const mixedAdmitted = instancedWorld3D === true && mixedWorld3D === true;
  const composableAdmitted = mixedAdmitted && advanced2D === true && composableWorld3D === true;
  const composableLightingAdmitted = composableAdmitted && composableLighting === true;
  const composableShadowsAdmitted = composableLightingAdmitted && composableShadows === true;
  const composablePbrMapsAdmitted = composableAdmitted && composablePbrMaps === true;
  const particlesAdmitted = composableAdmitted && composableParticles === true;
  const composableReflectionAdmitted = composableAdmitted && composableReflection === true;
  const composablePostAdmitted=composableAdmitted && composablePost===true;
  const ssaoAdmitted=composablePostAdmitted && composableSsao===true;
  const customPostAdmitted=composablePostAdmitted && composableCustomPost===true;
  const advancedShadowsAdmitted=composableShadowsAdmitted&&composableAdvancedShadows===true;
  const iblAdmitted=composableAdmitted&&composableIbl===true;
  const uvTransformAdmitted=composableAdmitted&&composableUvTransform===true;
  const billboardsAdmitted=composableAdmitted&&composableBillboards===true;
  const sceneScaleAdmitted=composablePostAdmitted&&composableSceneScale===true;
  const samplersAdmitted = composableAdmitted && composableSamplers === true;
  const advancedTransparencyAdmitted = composableAdmitted && composableAdvancedTransparency === true;
  const composableGlslHooksAdmitted=composableAdmitted&&composableGlslHooks===true;
  const hdrInstancesAdmitted=composableAdmitted&&composableHdrInstances===true;
  const segmentedAdmitted=composableAdmitted&&segmentedGeometry===true;
  const largeInstancesAdmitted=composableAdmitted&&composableLargeInstances===true;
  const tiledLightsAdmitted = composableLightingAdmitted && composableTiledLights === true;
  const lifetime = new AbortController();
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
  const {host: services, hostResult} = createHostServices(bridge,lifetime.signal);
  const host = Object.freeze({
    assets, signal:lifetime.signal, host:services,
    sharedGameCapabilities:portableSharedGameCapabilities(bridge,[
      ...Array.from(sharedGameCapabilities).filter(id=>id!=='world3d.instancing' && id!=='world3d.mixedMaterials' && id!=='world3d.composable' && id!=='world3d.composableLighting' && id!=='world3d.composableShadows' && id!=='world3d.composablePbrMaps' && id!=='world3d.composableParticles' && id!=='world3d.composableReflection' && id!=='world3d.composablePost' && id!=='world3d.composableSamplers' && id!=='world3d.composableAdvancedTransparency' && id!=='world3d.composableGlslHooks' && id!=='world3d.composableTiledLights' && id!=='world3d.composableSsao' && id!=='world3d.composableCustomPost' && id!=='world3d.composableLargeInstances' && id!=='world3d.composableHdrInstances' && id!=='world3d.compressedEtc2' && id!=='world3d.composableSceneScale' && id!=='world3d.composableIbl' && id!=='world3d.composableAdvancedShadows' && id!=='world3d.composableUvTransform' && id!=='world3d.composableBillboards' && id!=='world3d.segmentedGeometry' && id!=='ui.alphaMask' && id!=='ui.affineClip' && id!=='ui.spineTintScreen'),
      ...(maskAdmitted ? ['ui.alphaMask'] : []),
      ...(clipAdmitted ? ['ui.affineClip'] : []),
      ...(tintAdmitted ? ['ui.spineTintScreen'] : []),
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
      ...(tiledLightsAdmitted ? ['world3d.composableTiledLights'] : []),
      ...(largeInstancesAdmitted ? ['world3d.composableLargeInstances'] : []),
      ...(hdrInstancesAdmitted ? ['world3d.composableHdrInstances'] : []),
      ...(segmentedAdmitted ? ['world3d.segmentedGeometry'] : []),
      ...(ssaoAdmitted ? ['world3d.composableSsao'] : []),
      ...(customPostAdmitted ? ['world3d.composableCustomPost'] : []),
      ...(compressedEtc2Admitted ? ['world3d.compressedEtc2'] : []),
      ...(sceneScaleAdmitted ? ['world3d.composableSceneScale'] : []),
      ...(iblAdmitted ? ['world3d.composableIbl'] : []),
      ...(advancedShadowsAdmitted ? ['world3d.composableAdvancedShadows'] : []),
      ...(uvTransformAdmitted ? ['world3d.composableUvTransform'] : []),
      ...(billboardsAdmitted ? ['world3d.composableBillboards'] : [])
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
      ...(typeof bridge.audioLimiter==='function'&&{limiter:settings=>!lifetime.signal.aborted&&Boolean(settings===null
        ?bridge.audioLimiter(false,0,0,1,0,0):bridge.audioLimiter(true,settings.threshold,settings.knee,settings.ratio,settings.attack,settings.release))})
    })}),
    storage: createPlayerStorage(bridge,lifetime.signal,platform),
    surface: {}, close: async () => {},
    setTimeout(callback, delay) {
      const id = globalThis.setTimeout(callback,delay);
      return () => globalThis.clearTimeout(id);
    }
  });
  const encoder = createCapturedProjectEncoder({alphaMask:maskAdmitted,affineClip:clipAdmitted,spineTintScreen:tintAdmitted});
  const contacts = new Map();
  const resident = new Map();
  let opening, game, closing, layout, atlas, pendingCapture, issuedFrame, pagesDirty = false, paused = false, retiringContacts = false;

  function emit(type, id, point, previous = point) {
    game?.input?.(Object.freeze({
      type, id, x:point.x, y:point.y, dx:point.x-previous.x, dy:point.y-previous.y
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

  function validateWorldProfile(world) {
    const composable=world?.composableWorld3D===true;
    if (world?.composableLighting !== undefined && (world.composableLighting !== true || !composable || !composableLightingAdmitted))
      throw Error(platform+' World3D composable lighting profile is not enabled');
    if (world?.composableShadows !== undefined && (world.composableShadows !== true || world.composableLighting!==true || !composableShadowsAdmitted))
      throw Error(platform+' World3D composable shadow profile is not enabled');
    if(world?.composableSsao!==undefined && (world.composableSsao!==true||world.composablePost!==true||!ssaoAdmitted))throw Error(platform+' World3D SSAO post profile is not enabled');
    if(world?.composableAdvancedShadows!==undefined&&(world.composableAdvancedShadows!==true||world.composableShadows!==true||!advancedShadowsAdmitted))throw Error(platform+' World3D advanced shadow atlas profile is not enabled');
    if(world?.composableUvTransform!==undefined&&(world.composableUvTransform!==true||!composable||!uvTransformAdmitted))throw Error(platform+' World3D UV transform profile is not enabled');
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
        const at=packet.byteLength-n,format=hudView.getUint32(at,true);
        if(format===AFFINE_MAGIC&&(magic!==COMPOSABLE_MAGIC||!clipAdmitted))throw Error(platform+' affine HUD packet requires the negotiated project clip profile');
        if(format===SPINE_TINT_MAGIC&&(magic!==COMPOSABLE_MAGIC||!tintAdmitted||n<32||
           (hudView.getUint32(at+24,true)!==0&&!clipAdmitted)))throw Error(platform+' Spine tint HUD packet requires the negotiated project tint/clip profile');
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
          const count=view.getUint32(start+8,true);if(count<1 || count>14)invalid();
          let cursor=start+16,last=0,hookCatalogSeen=false,hookDrawsSeen=false,postSeen=false,reflected=false;
          for(let i=0;i<count;i++) {
            if(end-cursor<8)invalid();
            const kind=view.getUint32(cursor,true),n=view.getUint32(cursor+4,true),order=kind===0x3154494c?1:kind===0x31464552?4:kind===0x3154414d?5:kind===0x31545350?6:kind===0x31504d53?7:kind===0x31534b48?8:kind===0x31444b48?9:kind===0x314c4954?10:kind===0x31545044?11:kind===0x314c5352?12:kind===0x314c4249?13:kind===0x32444853?14:kind===0x31545655?15:kind===0x314c4942?16:0;
            cursor+=8;if(order<=last || n<4 || (n&3)!==0 || n>end-cursor || view.getUint32(cursor,true)!==kind)invalid();
            if(order===1)light(cursor,n);
            else if(order===4){
              if(!composableReflectionAdmitted||world.composableReflection!==true)throw Error(platform+' World3D composable reflection packet is not enabled');
              if(n<128)invalid();
              reflected=true;
              if((view.getUint32(cursor+28,true)&2)!==0 && (!composableShadowsAdmitted||world.composableShadows!==true))
                throw Error(platform+' World3D composable reflection shadow packet is not enabled');
            }else if(order===5 && (!composablePbrMapsAdmitted || world.composablePbrMaps!==true))throw Error(platform+' World3D composable PBR maps packet is not enabled');
            else if(order===6){if(!composablePostAdmitted||world.composablePost!==true||n!==48)throw Error(platform+' World3D composable post packet is not enabled');postSeen=true;}
            else if(order===7 && (!samplersAdmitted || world.composableSamplers!==true))throw Error(platform+' World3D composable sampler packet is not enabled');
            else if((order===8||order===9)&&(!composableGlslHooksAdmitted||world.composableGlslHooks!==true))throw Error(platform+' World3D composable GLSL hooks packet is not enabled');
            else if(order===10 && (!tiledLightsAdmitted || world.composableTiledLights!==true || world.composableLighting!==true))throw Error(platform+' World3D composable tiled light packet is not enabled');
            else if(order===11){
              if(!postSeen||n<160||view.getUint32(cursor+4,true)!==n)invalid();
              const flags=view.getUint32(cursor+8,true),sourceLength=view.getUint32(cursor+12,true);
              if(flags===0||flags>3||sourceLength>8192||n!==160+((sourceLength+3)&~3)||Boolean(flags&2)!==Boolean(sourceLength))invalid();
              if((flags&1)&&(!ssaoAdmitted||world.composableSsao!==true))throw Error(platform+' World3D SSAO post packet is not enabled');
              if((flags&2)&&(!customPostAdmitted||world.composableCustomPost!==true))throw Error(platform+' World3D custom depth post packet is not enabled');
            }else if(order===12){
              if(!postSeen||n!==24||view.getUint32(cursor+20,true)!==0)invalid();
              if(!sceneScaleAdmitted||world.composableSceneScale!==true)throw Error(platform+' World3D scene scale packet is not enabled');
              const w=view.getUint32(cursor+4,true),h=view.getUint32(cursor+8,true),pw=view.getUint32(cursor+12,true),ph=view.getUint32(cursor+16,true);
              if(![w,h,pw,ph].every(x=>x>0&&x<=4096)||w>pw||h>ph||Math.abs(w*ph-h*pw)>pw+ph)invalid();
            }else if(order===13){
              if(!iblAdmitted||world.composableIbl!==true)throw Error(platform+' World3D IBL packet is not enabled');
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
        if(dynamicViewport&&(typeof created.resize!=='function'||created.width>4096||created.height>4096))
          throw Error(platform+' dynamic viewport requires a bounded resize owner');
        if(dynamicViewport&&(['confirmFrame','retireFrame'].some(key=>created[key]!==undefined&&typeof created[key]!=='function')||
          (typeof created.confirmFrame==='function')!==(typeof created.retireFrame==='function')))
          throw Error(platform+' dynamic frame confirmation requires a retirement owner');
        validateWorldProfile(created.world3D);
        layout = {width:created.width,height:created.height};
        atlas = bindPages(created.currentPages ? created.currentPages() : created.pages,platform,compressedEtc2Admitted);
        pagesDirty = Boolean(created.currentPages);
        if (paused && !closing) created.pause?.();
      } catch (error) { await created?.close?.(); throw error; }
      game = created;
      return {width:layout.width,height:layout.height};
    });
    return opening;
  }
  function syncPages(snapshot,freshDevice) {
    const next = snapshot === atlas.snapshot ? atlas : bindPages(snapshot,platform,compressedEtc2Admitted);
    if (!freshDevice && next === atlas && !pagesDirty) return true;
    const uploads = [];
    for (const page of next.slots.values()) {
      if (!freshDevice && resident.get(page.slot) === page) continue;
      const data = page.pixels();
      if(page.compression==='etc2-rgba8'){
        const info=inspectEtc2Packet(data),roles=Number(page.worldColor===true)|Number(page.worldData===true)<<1;
        if(info.width!==page.width||info.height!==page.height||info.roles!==roles)throw Error(`Invalid ${platform} ETC2 page identity`);
      } else if (!(data instanceof Uint8Array) || data.byteLength !== page.width*page.height*4) throw Error(`Invalid ${platform} atlas pixels`);
      uploads.push([page,bridgeBuffer(data)]);
    }
    // Validate every candidate before changing ownership. Record each accepted
    // operation so a transient refusal can retry without releasing a slot twice.
    pagesDirty = true;
    if (freshDevice) resident.clear();
    for (const [slot,page] of resident) {
      const replacement = next.slots.get(slot);
      // Standalone Metal uploads retain the old slot until the replacement is admitted.
      // A refused upload can then retry the very same captured game state.
      if (replacement === page || (replacement && (page.compression||replacement.compression)) || (atomicPageReplacement && !game.world3D && replacement)) continue;
      if (!bridge.release?.(slot)) return false;
      resident.delete(slot);
    }
    for (const [page,data] of uploads) {
      if(page.compression==='etc2-rgba8') {if(!bridge.uploadEtc2(page.slot,data))return false;}
      else if (!bridge.upload(page.slot,page.width,page.height,data,page.worldColor === true,page.worldData === true)) return false;
      resident.set(page.slot,page);
    }
    atlas = next;
    pagesDirty = false;
    return true;
  }
  function publish() {
    if (!game || closing) throw new Error(`${platform} scene unavailable`);
    // The host calls this after installing a fresh device with an empty page table.
    return syncPages(game.currentPages ? game.currentPages() : atlas.snapshot,true);
  }
  function confirmFrame(index) {
    if(!dynamicViewport||issuedFrame!==index||!game||closing)return false;
    issuedFrame=undefined;
    game.confirmFrame?.(index);
    return true;
  }
  function retireFrame() {
    if(!dynamicViewport||!game)return;
    const index=pendingCapture?.index??issuedFrame;
    pendingCapture=undefined;issuedFrame=undefined;
    if(index!==undefined)game.retireFrame?.(index);
  }
  function resize(viewport) {
    if(!dynamicViewport||!game||paused||closing)throw Error(platform+' viewport resize unavailable');
    if(issuedFrame!==undefined||pendingCapture!==undefined)throw Error(platform+' cannot resize an unretired frame');
    // Cancel logical contacts in the old layout before changing projection.
    cancelTouches();
    game.resize(viewport);
    if(!dimension(game.width)||!dimension(game.height)||game.width>4096||game.height>4096)
      throw Error(platform+' invalid resized stage');
    layout={width:game.width,height:game.height};
    return layout;
  }
  return Object.freeze({
    start, publish, touch, cancelTouches, textResult, hostResult, confirmFrame, retireFrame, resize,
    keyEvent(type,sample){if(!game||paused||closing||typeof game.dispatchKey!=='function')return false;return game.dispatchKey(type,sample)===true;},
    editorEvent(event) {
      if (!game || paused || closing) return false;
      game.input?.(event);
      return true;
    },
    pause() {
      if (paused || closing) return;
      paused = true;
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
    frame(index, epoch, previousFrameId) {
      if (!game || paused || closing) throw new Error(`${platform} scene unavailable`);
      if(dynamicViewport&&issuedFrame!==undefined)throw Error(platform+' previous frame not acknowledged');
      // A retained rejected capture must not replay audio work for that same tick.
      if(pendingCapture?.index!==index) for(const listener of [...audioTicks]) listener();
      const captured = pendingCapture?.index === index ? pendingCapture.frame : game.capture(index);
      // A game may expose a different world as it enters a new scene.
      const world = game.world3D;
      validateWorldProfile(world);
      if (captured.width !== layout.width || captured.height !== layout.height) throw Error(`${platform} frame and stage dimensions differ`);
      if (game.currentPages) {
        try {
          if (!syncPages(game.currentPages(),false)) throw Error(`${platform} atlas publication refused`);
        } catch (error) {
          // Polling the table, validating pixels and native upload may all
          // fail after capture has already advanced the simulation.
          pendingCapture = {index,frame:captured};
          throw error;
        }
      }
      pendingCapture = undefined;
      const bytes = encoder.encode(captured,index,atlas.bindings);
      const transparent = world !== undefined;
      const expectedAlpha = transparent ? 0 : 255;
      const magic = new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength).getUint32(0,true);
      const worldEffects = transparent && ((advancedWorld3D && world.advancedWorld3D === true) || (composableAdmitted && world.composableWorld3D === true));
      const accepted = magic === PROJECT_FRAME_MAGIC || ((advanced2D && !transparent || worldEffects) && isAdvancedProjectFrame(magic) &&
        (magic!==AFFINE_MAGIC || clipAdmitted && (!transparent || world.composableWorld3D===true)) &&
        (magic!==SPINE_TINT_MAGIC || tintAdmitted && bytes.byteLength>=32 &&
          (new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength).getUint32(24,true)===0||clipAdmitted) && (!transparent||world.composableWorld3D===true)));
      if (!accepted || bytes[16] !== expectedAlpha)
        throw Error(`${platform} requires ${transparent ? 'transparent' : 'opaque'} normal EGR2 quads`);
      if (transparent) {
        const packet=world.encode(bytes,atlas.worldBindings,epoch,previousFrameId,atlas.worldDataBindings);
        const result=guardedWorldPacket(world,packet);if(dynamicViewport)issuedFrame=index;return result;
      }
      const result=bridgeBuffer(bytes);if(dynamicViewport)issuedFrame=index;return result;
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
          encoder.clear(); resident.clear();audioListeners.clear();audioTicks.clear();
          layout = atlas = pendingCapture = game = undefined;
        }
      });
      return closing;
    }
  });
}

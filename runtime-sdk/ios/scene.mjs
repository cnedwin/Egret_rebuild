// SPDX-License-Identifier: Apache-2.0
import {createPortableScene} from '../project/portable-scene.mjs';
import {hasPlayerShaders} from '../project/portable-shaders.mjs';
import {createGlyphRasterizer} from './glyphs.mjs';
import {createIosImages} from './images.mjs';
import {createIosRunRaster} from './raster.mjs';
import {createNativeEditorMailbox} from '../project/editor-mailbox.mjs';
import {createNativeNetworkMailbox,createNativeRequestMailbox} from '../project/network-mailbox.mjs';
import {senseCapabilities,withSharedGameMedia} from '../project/shared-game-capabilities.mjs';
import {readNativeViewport,waitNativeViewport} from '../project/portable-viewport.mjs';

// Preserve the original iOS entry name and diagnostics while sharing one native scene contract.
export function createIosScene(bridge,openGame,{dynamicViewport=false}={}) {
  // A host that measures nothing shows the design, with bars.
  const fills=dynamicViewport===true && typeof bridge.projectViewportVersion==='function' && bridge.projectViewportVersion()===1 &&
    typeof bridge.projectViewport==='function' && typeof bridge.fillView==='function';
  let viewport;
  const viewportService=Object.freeze({
    get current(){return viewport;},
    // Without `whole` the surface stays clear of a notch and of the bar at the bottom. In a window of the other
    // orientation than that of `shape` it has that shape, with bars. `color` is around it.
    cover({whole,color,shape}){
      bridge.fillView(!whole,color,shape ? shape.width/shape.height : 0);
      viewport=readNativeViewport(bridge,'iOS');
    }
  });
  if(fills)bridge.fillView(false,0,0);
  const instanceVersion=typeof bridge.worldInstancingVersion==='function' ? bridge.worldInstancingVersion() : 0;
  const instancedWorld3D=Number.isInteger(instanceVersion) && instanceVersion>=1;
  const mixedVersion=typeof bridge.worldMixedMaterialsVersion==='function' ? bridge.worldMixedMaterialsVersion() : 0;
  const mixedWorld3D=instancedWorld3D && Number.isInteger(mixedVersion) && mixedVersion>=1;
  const composableVersion=typeof bridge.worldComposableVersion==='function' ? bridge.worldComposableVersion() : 0;
  const metalHooksVersion=typeof bridge.worldComposableMetalHooksVersion==='function'?bridge.worldComposableMetalHooksVersion():0;
  const metalPostVersion=typeof bridge.worldComposableMetalPostVersion==='function'?bridge.worldComposableMetalPostVersion():0;
  const composableWorld3D=mixedWorld3D && Number.isInteger(composableVersion) && composableVersion>=1;
  const compressedVersion=typeof bridge.worldCompressedEtc2Version==='function'?bridge.worldCompressedEtc2Version():0;
  const compressedEtc2=Number.isInteger(compressedVersion)&&compressedVersion>=1&&typeof bridge.uploadEtc2==='function';
  const adaptiveSamplers=composableWorld3D && typeof bridge.worldAdaptiveSamplerVersion==='function' &&
    bridge.worldAdaptiveSamplerVersion()===1;
  const segmentVersion=typeof bridge.worldSegmentedGeometryVersion==='function'?bridge.worldSegmentedGeometryVersion():0;
  const segmentedGeometry=composableWorld3D&&Number.isInteger(segmentVersion)&&segmentVersion>=1;
  const maskVersion=typeof bridge.projectMaskVersion==='function' ? bridge.projectMaskVersion() : 0;
  const alphaMask=Number.isInteger(maskVersion) && maskVersion>=1;
  const frameVersion=typeof bridge.projectFrameVersion==='function' ? bridge.projectFrameVersion() : 0;
  const clipVersion=typeof bridge.projectClipVersion==='function' ? bridge.projectClipVersion() : 0;
  const tintVersion=typeof bridge.projectTintVersion==='function' ? bridge.projectTintVersion():0;
  const spineTintScreen=Number.isInteger(frameVersion)&&frameVersion>=8&&Number.isInteger(tintVersion)&&tintVersion>=1;
  const groupErase=spineTintScreen&&tintVersion>=2;
  const customShader2D=hasPlayerShaders(bridge);
  const affineClip=Number.isInteger(frameVersion) && frameVersion>=7 && Number.isInteger(clipVersion) && clipVersion>=1;
  const srgbBlendVersion=bridge.projectSrgbBlendVersion?.()??0;
  const layerVersion=typeof bridge.projectLayerVersion==='function'?bridge.projectLayerVersion():0;
  const staticLayers=Number.isInteger(layerVersion)&&layerVersion>=1&&['layerEnsure','layerEpoch','layerBake','layerRelease'].every(key=>typeof bridge[key]==='function');
  const editorVersion=typeof bridge.textEditorVersion==='function' ? bridge.textEditorVersion() : 0;
  const editorAdmitted=Number.isInteger(editorVersion) && editorVersion>=1 && typeof bridge.editorWake==='function';
  const networkVersion=typeof bridge.networkVersion==='function' ? bridge.networkVersion() : 0;
  const networkAdmitted=Number.isInteger(networkVersion) && networkVersion>=1 && typeof bridge.networkWake==='function' && typeof bridge.networkClose==='function';
  const gameCenterAdmitted=typeof bridge.gameCenterVersion==='function' && bridge.gameCenterVersion()===1 &&
    typeof bridge.gameCenterWake==='function' && typeof bridge.gameCenterClose==='function';
  const applePlugins=typeof bridge.appleServicesWake==='function' && typeof bridge.appleServicesClose==='function'
    ? ['signInWithApple','storeKit'].filter(name=>typeof bridge[name+'Version']==='function' && bridge[name+'Version']()===1) : [];
  const senseNames=typeof bridge.sensesWake==='function' && typeof bridge.sensesClose==='function' ? senseCapabilities(bridge.senses?.()) : [];
  let scene;
  const mailbox=editorAdmitted ? createNativeEditorMailbox(
    (id,ok)=>scene.hostResult(id,ok),event=>scene.editorEvent(event)) : undefined;
  const network=networkAdmitted ? createNativeNetworkMailbox((id,ok)=>scene.hostResult(id,ok)) : undefined;
  const gameCenter=gameCenterAdmitted ? createNativeRequestMailbox('egret.gameCenter',(id,ok)=>scene.hostResult(id,ok)) : undefined;
  const apple=applePlugins.length ? createNativeRequestMailbox(applePlugins.map(id=>'egret.'+id),
    (id,ok)=>scene.hostResult(id,ok)) : undefined;
  const senses=senseNames.length ? createNativeRequestMailbox(senseNames.map(id=>id.replace('host.','egret.')),
    (id,ok)=>scene.hostResult(id,ok)) : undefined;
  const native=mailbox || network || gameCenter || apple || senses ? Object.assign(Object.create(bridge),{
    hostStart(id,action,json){
      if((action==='egret.editText' || action==='egret.setEditorText') && mailbox){
        const accepted=mailbox.bridge.hostStart(id,action,json);
        if(accepted)bridge.editorWake();
        return accepted;
      }
      if(action==='egret.gameCenter' && gameCenter){
        const accepted=gameCenter.bridge.hostStart(id,action,json);
        if(accepted)bridge.gameCenterWake();
        return accepted;
      }
      if(apple && apple.bridge.hostStart(id,action,json)){
        bridge.appleServicesWake();
        return true;
      }
      if(senses?.bridge.hostStart(id,action,json)){
        bridge.sensesWake();
        return true;
      }
      if(network){
        const accepted=network.bridge.hostStart(id,action,json);
        if(accepted)bridge.networkWake();
        return accepted;
      }
      return false;
    },
    hostCancel(id){
      if(mailbox){mailbox.bridge.hostCancel(id);bridge.editorWake();}
      if(gameCenter){gameCenter.bridge.hostCancel(id);bridge.gameCenterWake();}
      if(apple){apple.bridge.hostCancel(id);bridge.appleServicesWake();}
      if(senses){senses.bridge.hostCancel(id);bridge.sensesWake();}
      if(network){network.bridge.hostCancel(id);bridge.networkWake();}
    },
    hostTake(id){return mailbox?.bridge.hostTake(id) ?? network?.bridge.hostTake(id) ?? gameCenter?.bridge.hostTake(id) ?? apple?.bridge.hostTake(id) ?? senses?.bridge.hostTake(id);}
  }) : bridge;
  scene=createPortableScene(native,async host => {
    if(fills)viewport=await waitNativeViewport(bridge,host.signal,'iOS');
    const text = createGlyphRasterizer(bridge,host.signal);
    const images = createIosImages(bridge,host.signal);
    const raster = createIosRunRaster(bridge,host,images);
    return openGame(withSharedGameMedia(host,{...(text && {text}),...(images && {images}),...(raster && {raster}),
      ...(fills && {viewport:viewportService})}));
  // A new scene of a game may take all of the room for pages, so the old page of a slot goes before the new one comes.
  },'iOS',{dynamicViewport:fills,advanced2D:true,customShader2D,atomicPageReplacement:false,alphaMask,affineClip,spineTintScreen,groupErase,staticLayers,staticLayersWorldHud:staticLayers&&layerVersion>=2,srgbBlend:Number.isInteger(srgbBlendVersion)&&srgbBlendVersion>=1,instancedWorld3D,mixedWorld3D,composableWorld3D,composableLighting:composableWorld3D && composableVersion>=2,composableShadows:composableWorld3D && composableVersion>=3,composablePbrMaps:composableWorld3D && composableVersion>=4,composableParticles:composableWorld3D && composableVersion>=5,composableReflection:composableWorld3D && composableVersion>=6,composablePost:composableWorld3D && composableVersion>=7,composableSamplers:composableWorld3D && composableVersion>=8,composableAdvancedTransparency:composableWorld3D && composableVersion>=9,composableTiledLights:composableWorld3D && composableVersion>=10,composableSsao:composableWorld3D && composableVersion>=11,composableLargeInstances:composableWorld3D && composableVersion>=12,composableHdrInstances:composableWorld3D && composableVersion>=12,composableIbl:composableWorld3D && composableVersion>=13,composableAdvancedShadows:composableWorld3D && composableVersion>=14,composableUvTransform:composableWorld3D && composableVersion>=15,composableBillboards:composableWorld3D && composableVersion>=16,composableLinearFog:composableWorld3D && composableVersion>=17,composableSkyCube:composableWorld3D && composableVersion>=18,composableMetalHooks:Number.isInteger(metalHooksVersion)&&metalHooksVersion>=1,composableMetalPost:Number.isInteger(metalPostVersion)&&metalPostVersion>=1,composableWater:composableWorld3D && composableVersion>=19,waterRequiresPost:true,composableThinTransmission:composableWorld3D && composableVersion>=20,thinTransmissionRequiresPost:true,compressedEtc2,segmentedGeometry,adaptiveSamplers,sharedGameCapabilities:[
    'world3d','world3d.skinning','world3d.residentGeometry','world3d.streamGeometry',
    ...(editorAdmitted ? ['host.textEditor'] : []),
    ...(editorAdmitted && bridge.textEditorPasswordVersion?.()===1 ? ['host.textEditorPassword'] : []),
    ...(editorAdmitted && bridge.textEditorValueVersion?.()===1 ? ['host.textEditorValue'] : []),
    ...(gameCenterAdmitted ? ['host.gameCenter'] : []),
    ...applePlugins.map(name=>'host.'+name),
    ...senseNames,
    ...(networkAdmitted ? ['network'] : [])
  ]});
  if(!mailbox && !network && !gameCenter && !apple && !senses && !fills)return scene;
  let closing;
  return Object.freeze({...scene,
    ...(fills && {
      frame(...args){
        const next=readNativeViewport(bridge,'iOS'),previous=viewport;
        if(next.revision!==previous.revision){
          viewport=next;
          try{scene.resize(next);}catch(error){viewport=previous;throw error;}
        }
        return scene.frame(...args);
      },
      // The stage takes its new size with the next frame. Until then a place on the screen is one of no stage.
      touch(...args){return readNativeViewport(bridge,'iOS',{allowPending:true})?.revision===viewport?.revision && scene.touch(...args);}
    }),
    ...(mailbox && {editorRequests:mailbox.pull,editorResult:mailbox.deliver,editorNativeEvent:mailbox.event}),
    ...(gameCenter && {gameCenterRequests:gameCenter.pull,gameCenterResult:gameCenter.deliver}),
    ...(apple && {appleServicesRequests:apple.pull,appleServicesResult:apple.deliver}),
    ...(senses && {senseRequests:senses.pull,senseResult:senses.deliver}),
    ...(network && {networkRequests:network.pull,networkResult:network.deliver}),
    pause(){
      try{mailbox?.pause();}
      finally{
        if(mailbox)bridge.editorWake();
        if(fills)scene.retireFrame();
        scene.pause();
      }
    },
    resume(){mailbox?.resume();scene.resume();if(mailbox)bridge.editorWake();},
    close(){
      if(!closing) {
        closing=scene.close().finally(()=>mailbox?.close());
        // Native sockets belong to the scene, not the UIViewController. Detach
        // as soon as lifetime aborts, without waiting for slow game cleanup.
        if(gameCenter){gameCenter.close();bridge.gameCenterClose();}
        if(apple){apple.close();bridge.appleServicesClose();}
        if(senses){senses.close();bridge.sensesClose();}
        if(network){network.close();bridge.networkClose();}
      }
      return closing;
    }
  });
}

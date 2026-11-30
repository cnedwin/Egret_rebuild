// SPDX-License-Identifier: Apache-2.0
import {createPortableScene} from '../project/portable-scene.mjs';
import {createGlyphRasterizer} from './glyphs.mjs';
import {createIosImages} from './images.mjs';
import {createIosRunRaster} from './raster.mjs';
import {createNativeEditorMailbox} from '../project/editor-mailbox.mjs';
import {withSharedGameMedia} from '../project/shared-game-capabilities.mjs';

// Preserve the original iOS entry name and diagnostics while sharing one native scene contract.
export function createIosScene(bridge,openGame) {
  const instanceVersion=typeof bridge.worldInstancingVersion==='function' ? bridge.worldInstancingVersion() : 0;
  const instancedWorld3D=Number.isInteger(instanceVersion) && instanceVersion>=1;
  const mixedVersion=typeof bridge.worldMixedMaterialsVersion==='function' ? bridge.worldMixedMaterialsVersion() : 0;
  const mixedWorld3D=instancedWorld3D && Number.isInteger(mixedVersion) && mixedVersion>=1;
  const composableVersion=typeof bridge.worldComposableVersion==='function' ? bridge.worldComposableVersion() : 0;
  const composableWorld3D=mixedWorld3D && Number.isInteger(composableVersion) && composableVersion>=1;
  const maskVersion=typeof bridge.projectMaskVersion==='function' ? bridge.projectMaskVersion() : 0;
  const alphaMask=Number.isInteger(maskVersion) && maskVersion>=1;
  const editorVersion=typeof bridge.textEditorVersion==='function' ? bridge.textEditorVersion() : 0;
  const editorAdmitted=Number.isInteger(editorVersion) && editorVersion>=1 && typeof bridge.editorWake==='function';
  let scene;
  const mailbox=editorAdmitted ? createNativeEditorMailbox(
    (id,ok)=>scene.hostResult(id,ok),event=>scene.editorEvent(event)) : undefined;
  const native=editorAdmitted ? Object.assign(Object.create(bridge),{
    hostStart(id,action,json){
      const accepted=mailbox.bridge.hostStart(id,action,json);
      if(accepted)bridge.editorWake();
      return accepted;
    },
    hostCancel(id){mailbox.bridge.hostCancel(id);bridge.editorWake();},
    hostTake:mailbox.bridge.hostTake
  }) : bridge;
  scene=createPortableScene(native,host => {
    const text = createGlyphRasterizer(bridge,host.signal);
    const images = createIosImages(bridge,host.signal);
    const raster = createIosRunRaster(bridge,host,images);
    return openGame(withSharedGameMedia(host,{...(text && {text}),...(images && {images}),...(raster && {raster})}));
  },'iOS',{advanced2D:true,alphaMask,instancedWorld3D,mixedWorld3D,composableWorld3D,composableLighting:composableWorld3D && composableVersion>=2,composableShadows:composableWorld3D && composableVersion>=3,composablePbrMaps:composableWorld3D && composableVersion>=4,composableParticles:composableWorld3D && composableVersion>=5,composableReflection:composableWorld3D && composableVersion>=6,composablePost:composableWorld3D && composableVersion>=7,composableSamplers:composableWorld3D && composableVersion>=8,sharedGameCapabilities:[
    'world3d','world3d.skinning','world3d.residentGeometry','world3d.streamGeometry',
    ...(editorAdmitted ? ['host.textEditor'] : [])
  ]});
  if(!editorAdmitted)return scene;
  let closing;
  return Object.freeze({...scene,
    editorRequests:mailbox.pull, editorResult:mailbox.deliver, editorNativeEvent:mailbox.event,
    pause(){try{mailbox.pause();}finally{bridge.editorWake();scene.pause();}},
    resume(){mailbox.resume();scene.resume();bridge.editorWake();},
    close(){
      closing ??= scene.close().finally(()=>mailbox.close());
      return closing;
    }
  });
}

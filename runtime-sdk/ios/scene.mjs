// SPDX-License-Identifier: Apache-2.0
import {createPortableScene} from '../project/portable-scene.mjs';
import {createGlyphRasterizer} from './glyphs.mjs';
import {createIosImages} from './images.mjs';
import {withSharedGameMedia} from '../project/shared-game-capabilities.mjs';

// Preserve the original iOS entry name and diagnostics while sharing one native scene contract.
export function createIosScene(bridge,openGame) {
  const instanceVersion=typeof bridge.worldInstancingVersion==='function' ? bridge.worldInstancingVersion() : 0;
  const instancedWorld3D=Number.isInteger(instanceVersion) && instanceVersion>=1;
  const mixedVersion=typeof bridge.worldMixedMaterialsVersion==='function' ? bridge.worldMixedMaterialsVersion() : 0;
  const mixedWorld3D=instancedWorld3D && Number.isInteger(mixedVersion) && mixedVersion>=1;
  const composableVersion=typeof bridge.worldComposableVersion==='function' ? bridge.worldComposableVersion() : 0;
  const composableWorld3D=mixedWorld3D && Number.isInteger(composableVersion) && composableVersion>=1;
  return createPortableScene(bridge,host => {
    const text = createGlyphRasterizer(bridge,host.signal);
    const images = createIosImages(bridge,host.signal);
    return openGame(withSharedGameMedia(host,{...(text && {text}),...(images && {images})}));
  },'iOS',{advanced2D:true,instancedWorld3D,mixedWorld3D,composableWorld3D,composableLighting:composableWorld3D && composableVersion>=2,composableShadows:composableWorld3D && composableVersion>=3,composablePbrMaps:composableWorld3D && composableVersion>=4,composableReflection:composableWorld3D && composableVersion>=6,sharedGameCapabilities:[
    'world3d','world3d.skinning','world3d.residentGeometry','world3d.streamGeometry'
  ]});
}

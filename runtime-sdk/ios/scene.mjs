// SPDX-License-Identifier: Apache-2.0
import {createPortableScene} from '../project/portable-scene.mjs';
import {createGlyphRasterizer} from './glyphs.mjs';
import {createIosImages} from './images.mjs';
import {withSharedGameMedia} from '../project/shared-game-capabilities.mjs';

// Preserve the original iOS entry name and diagnostics while sharing one native scene contract.
export function createIosScene(bridge,openGame) {
  return createPortableScene(bridge,host => {
    const text = createGlyphRasterizer(bridge,host.signal);
    const images = createIosImages(bridge,host.signal);
    return openGame(withSharedGameMedia(host,{...(text && {text}),...(images && {images})}));
  },'iOS',{advanced2D:true,sharedGameCapabilities:[
    'world3d','world3d.skinning','world3d.residentGeometry','world3d.streamGeometry'
  ]});
}

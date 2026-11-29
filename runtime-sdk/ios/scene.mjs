// SPDX-License-Identifier: Apache-2.0
import {createPortableScene} from '../project/portable-scene.mjs';
import {createGlyphRasterizer} from './glyphs.mjs';
import {createIosImages} from './images.mjs';

// Preserve the original iOS entry name and diagnostics while sharing one native scene contract.
export function createIosScene(bridge,openGame) {
  return createPortableScene(bridge,host => {
    const text = createGlyphRasterizer(bridge,host.signal);
    const images = createIosImages(bridge,host.signal);
    return openGame(Object.freeze({...host,...(text && {text}),...(images && {images})}));
  },'iOS',{advanced2D:true});
}

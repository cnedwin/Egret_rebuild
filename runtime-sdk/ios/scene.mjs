// SPDX-License-Identifier: Apache-2.0
import { createPortableScene } from '../project/portable-scene.mjs';

import {createGlyphRasterizer} from './glyphs.mjs';

// Preserve the original iOS entry name and diagnostics while sharing one native scene contract.
export function createIosScene(bridge,openGame) {
  return createPortableScene(bridge,host => {
    const text = createGlyphRasterizer(bridge,host.signal);
    return openGame(text ? Object.freeze({...host,text}) : host);
  },'iOS');
}

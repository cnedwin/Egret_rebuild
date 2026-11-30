// SPDX-License-Identifier: Apache-2.0
import {createPortableRunRaster} from '../project/portable-run-raster.mjs';

/** All four operations must be implemented by the installed Apple host.
 * Existing glyph-only bundles retain their original capability and can still
 * decode images without advertising the whole-run service. */
export function createIosRunRaster(bridge,host,images) {
  if(!['measureTextRuns','measureTextInkRuns','drawTextRuns','textGraphemeEnds',
    'openChunks','nextChunk','takeTextResult','cancelReadText']
    .every(method=>typeof bridge[method]==='function'))return undefined;
  // The bounded JSON descriptor prevents JavaScriptCore from recursively
  // coercing a game-supplied object graph to Foundation objects.
  return createPortableRunRaster({
    measureText:runs=>bridge.measureTextRuns(JSON.stringify(runs)),
    measureTextInk:runs=>bridge.measureTextInkRuns(JSON.stringify(runs)),
    drawText:(width,height,runs)=>bridge.drawTextRuns(width,height,JSON.stringify(runs))
  },host,images,'iOS',text=>bridge.textGraphemeEnds(text));
}

// SPDX-License-Identifier: Apache-2.0
// The native side fills a caller-owned buffer, coverage first and then advances.
export function createGlyphRasterizer(bridge, signal) {
  if (typeof bridge.rasterizeGlyphs !== 'function') return undefined;
  return Object.freeze({rasterizeGlyphs(characters, cellSize, fontSize) {
    if (signal.aborted) throw signal.reason;
    if (typeof characters !== 'string' || !characters.length || characters.length > 2048 ||
        !Number.isInteger(cellSize) || cellSize < 8 || cellSize > 64 ||
        !Number.isInteger(fontSize) || fontSize < 1 || fontSize > cellSize-2) {
      throw new RangeError('Invalid glyph atlas parameters');
    }
    let count = 0;
    for (const scalar of characters) {
      const code = scalar.codePointAt(0);
      if (++count > 1024 || (code >= 0xd800 && code <= 0xdfff)) throw new RangeError('Invalid glyph atlas characters');
    }
    const columns = Math.min(count,32), width = columns * cellSize, height = Math.ceil(count/columns) * cellSize;
    const buffer = new ArrayBuffer(width * height + count);
    if (bridge.rasterizeGlyphs(characters,cellSize,fontSize,buffer) !== true) throw new Error('Native font rasterization failed');
    return {width,height,columns,alpha:new Uint8Array(buffer,0,width*height),advances:new Uint8Array(buffer,width*height)};
  }});
}

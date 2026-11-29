// SPDX-License-Identifier: Apache-2.0
import { copyImageData2DPixels } from '@egret/engine';
import { createPlayerRaster } from './player-raster.mjs';

const columnsPerAtlas = 32;
const cellsPerRaster = 128;

export function createAndroidPortableText(native, signal) {
  const raster = createPlayerRaster(native, signal);
  return raster ? createPortableRasterGlyphs(raster,signal) : undefined;
}

// The same measured glyph cells are consumed by portable hosts with a compatible raster service.
export function createPortableRasterGlyphs(raster, signal) {
  return Object.freeze({ rasterizeGlyphs(characters, cellSize, fontSize) {
    if (signal.aborted) throw signal.reason;
    if (typeof characters !== 'string' || !characters.length || characters.length > 2048 ||
        !Number.isInteger(cellSize) || cellSize < 8 || cellSize > 64 ||
        !Number.isInteger(fontSize) || fontSize < 1 || fontSize > cellSize - 2)
      throw new RangeError('Invalid glyph atlas parameters');

    const glyphs = [...characters];
    if (glyphs.length > 1024 || glyphs.some(scalar => {
      const code = scalar.codePointAt(0);
      return code >= 0xd800 && code <= 0xdfff;
    })) throw new RangeError('Invalid glyph atlas characters');

    const columns = Math.min(glyphs.length, columnsPerAtlas);
    const width = columns * cellSize;
    const height = Math.ceil(glyphs.length / columns) * cellSize;
    const alpha = new Uint8Array(width * height);
    const advances = new Uint8Array(glyphs.length);
    const cellsPerStrip = Math.floor(cellsPerRaster / columns) * columns;
    for (let first = 0; first < glyphs.length; first += cellsPerStrip) {
      const runs = glyphs.slice(first, first + cellsPerStrip).map(text => ({ text, size: fontSize }));
      const stripHeight = Math.ceil(runs.length / columns) * cellSize;
      const widths = raster.measureText(runs);
      const image = raster.drawText(width, stripHeight, runs.map((run, index) => ({
        ...run, x: (index % columns) * cellSize + 2, y: Math.floor(index / columns) * cellSize,
        maxWidth: cellSize - 2, color: '#ffffff'
      })));
      const pixels = copyImageData2DPixels(image);
      const offset = (first / columns) * cellSize * width;
      for (let index = 0; index < width * stripHeight; index++)
        alpha[offset + index] = pixels[index * 4 + 3];
      for (const [index, advance] of widths.entries())
        advances[first + index] = Math.min(cellSize - 2, Math.round(advance));
    }
    return { width, height, columns, alpha, advances };
  } });
}

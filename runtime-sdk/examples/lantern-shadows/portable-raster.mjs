// SPDX-License-Identifier: Apache-2.0
import {createImageData2D} from '@egret/engine';

async function readImage(assets,file,width,height,signal) {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 || width*height > 1048576)
    throw new RangeError('Invalid prepared raster dimensions');
  const pixels = new Uint8Array(width*height*4);
  let offset = 0;
  for await (const chunk of assets.readChunks(file, signal)) {
    if (offset + chunk.length > pixels.length) throw Error('Oversized prepared raster ' + file);
    pixels.set(chunk,offset);
    offset += chunk.length;
  }
  if (offset !== pixels.length) throw Error('Incomplete prepared raster ' + file);
  if (signal?.aborted) throw signal.reason;
  return createImageData2D({width,height,pixels});
}

// The game's pre-rendered pages carry actual glyph metrics and RGBA, including
// the original artwork. A request outside that fixed catalog fails explicitly;
// this is not a replacement for a general font or image service.
export async function openPreparedRaster(assets,signal) {
  const metadata = JSON.parse(await assets.readText('assets/portable-raster.json',signal));
  const text = new Map();
  for (const page of metadata.text) {
    const key = JSON.stringify(page.rows);
    if (text.has(key) || page.widths.length !== page.rows.length || !page.widths.every(value => Number.isFinite(value) && value >= 0))
      throw Error('Invalid prepared lettering');
    text.set(key,{...page,image:await readImage(assets,page.file,page.width,page.height,signal)});
  }
  function preparedText(rows) {
    const page = text.get(JSON.stringify(rows));
    if (!page) throw Error('No prepared glyph page for this request');
    return page;
  }
  return Object.freeze({
    async loadPng(path,width,height,requestSignal=signal) {
      const entry = Object.hasOwn(metadata.images,path) && metadata.images[path];
      if (!entry || entry.width !== width || entry.height !== height)
        throw Error('Missing prepared image: '+path);
      return readImage(assets,entry.file,width,height,requestSignal);
    },
    measureText(rows) { return [...preparedText(rows).widths]; },
    drawText(width,height,rows) {
      const page = preparedText(rows);
      if (page.width !== width || page.height !== height) throw Error('Prepared lettering dimensions changed');
      // Only the engine's immutable ImageData2D is shared.
      return page.image;
    }
  });
}

// SPDX-License-Identifier: Apache-2.0
// The parts as an OpenRaster document, so painting tools open them as layers at their places.
import { encodePng } from './png.mjs';
import { thumbnail } from './raster.mjs';
import { writeZip } from './zip.mjs';

const escape = text =>
  String(text).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/**
 * @param {object} source - the rest pose, straight RGBA.
 * @param {object} manifest - the part manifest.
 * @param {(file: string) => object} readImage - a part image by file name.
 * @param {string} title - the document name.
 * @returns {Uint8Array} the .ora bytes.
 */
export function exportLayered(source, manifest, readImage, title) {
  const layers = [],
    entries = [];
  // OpenRaster lists the top layer first; variants sit hidden above their part.
  for (const part of [...manifest.parts].reverse()) {
    const rows = [
      ...Object.entries(part.variants ?? {}).map(([name, variant]) => [
        part.name + ' (' + name + ')',
        { ...part, ...variant },
        'hidden'
      ]),
      [part.name, part, 'visible']
    ];
    for (const [name, image, visibility] of rows) {
      const src = 'data/' + image.file;
      layers.push(
        `  <layer name="${escape(name)}" src="${escape(src)}" x="${image.left}" y="${image.top}" opacity="1.0" visibility="${visibility}" composite-op="svg:src-over"/>`
      );
      entries.push({ name: src, data: encodePng(readImage(image.file)), store: true });
    }
  }
  const stack = `<?xml version='1.0' encoding='utf-8'?>\n<image version="0.0.3" w="${manifest.width}" h="${manifest.height}" name="${escape(title)}">\n <stack>\n${layers.join('\n')}\n </stack>\n</image>\n`;
  return writeZip([
    { name: 'mimetype', data: 'image/openraster', store: true },
    { name: 'stack.xml', data: stack },
    ...entries,
    { name: 'mergedimage.png', data: encodePng(source), store: true },
    { name: 'Thumbnails/thumbnail.png', data: encodePng(thumbnail(source, 256)), store: true }
  ]);
}

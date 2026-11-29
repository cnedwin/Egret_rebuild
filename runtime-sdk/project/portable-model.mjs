// SPDX-License-Identifier: Apache-2.0
import { loadGltf3D } from '@egret/engine/world3d';
import { readGlbContainer } from './glb-container.mjs';
import { supportsWorldTexture } from './world3d-frame.mjs';
import { IMAGE_HEADER, IMAGE_MAGIC, PORTABLE_IMAGE } from './portable-model-format.mjs';

function unpackImage({ bytes, mimeType, uri }) {
  if (mimeType !== PORTABLE_IMAGE || uri !== undefined || !bytes || bytes.length < IMAGE_HEADER)
    throw new Error('Expected an embedded texture from prepare-portable-glb');
  const header = new DataView(bytes.buffer, bytes.byteOffset, IMAGE_HEADER);
  const width = header.getUint32(4, true), height = header.getUint32(8, true);
  if (header.getUint32(0, true) !== IMAGE_MAGIC || !width || !height || width > 4096 || height > 4096 ||
      bytes.length - IMAGE_HEADER !== width * height * 4) throw new Error('Invalid prepared RGBA texture');
  // A small persistent atlas must not retain the entire transient model input.
  return { width, height, data: bytes.slice(IMAGE_HEADER) };
}

/** Load an offline-prepared model through the host's cancelable, bounded stream. */
export async function loadPortableGlb(assets, path, { firstPage = 1, signal, onProgress } = {}) {
  if (!Number.isInteger(firstPage) || firstPage < 1 || firstPage > 255)
    throw new RangeError('Invalid first portable model page');
  if (onProgress !== undefined && typeof onProgress !== 'function') throw new TypeError('Invalid progress callback');
  if (signal?.aborted) throw signal.reason;
  const bytes = await readGlbContainer(assets, path, signal, onProgress);
  if (signal?.aborted) throw signal.reason;
  const decoded = new Map();
  const model = await loadGltf3D(bytes, { strictFourInfluences:true, async decodeImage(request) {
    if (signal?.aborted) throw signal.reason;
    if (request.bytes?.buffer !== bytes.buffer) throw new Error('Expected a model-local image view');
    const key = request.bytes.byteOffset + ':' + request.bytes.length;
    if (!decoded.has(key)) {
      if (decoded.size >= 256 - firstPage) throw new RangeError('Portable model exceeds available page slots');
      decoded.set(key, unpackImage(request));
    }
    return decoded.get(key);
  } });
  try {
    if (signal?.aborted) throw signal.reason;
    return bindModelPages(model, new Set(decoded.values()), firstPage);
  } catch (cause) { model.dispose(); throw cause; }
}

// Page accessors outlive loading. Keep the input, decoder and abort signal out
// of their closure so a live model retains only its resources and page table.
function bindModelPages(model, admitted, firstPage) {
  const unique = new Set();
  let disposed = false;
  for (const texture of model.textures) {
    if (!supportsWorldTexture(texture, 'srgb') || !admitted.has(texture.source))
      throw new Error('Portable model requires straight sRGB base-color pages with the native texture sampler');
    unique.add(texture.source);
  }
  if (unique.size > 256 - firstPage) throw new RangeError('Portable model exceeds available page slots');
  const pages = [...unique].map((source, index) => Object.freeze({
    slot: firstPage + index, source, width: source.width, height: source.height, worldColor: true,
    pixels() {
      if (disposed) throw new Error('Portable model disposed');
      return source.data;
    }
  }));
  return Object.freeze({ ...model, pages: Object.freeze(pages), dispose() {
    if (!disposed) { disposed = true; model.dispose(); }
  } });
}

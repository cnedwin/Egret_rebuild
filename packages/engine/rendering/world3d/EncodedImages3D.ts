// SPDX-License-Identifier: Apache-2.0
// The encoded bytes of pictures a loader was asked to keep (keepImageBytes), by the picture decoded from them, so that
// a model saved again carries the same files. Nothing is kept unless asked, and what is kept goes with the picture.
import { crc32Of3D } from './Png3D.js';
import { isTexturePixels3D } from './Texture3D.js';

const kept = new WeakMap<object, { readonly bytes: Uint8Array; readonly sum: number | undefined }>();
const sumOf = (source: object): number | undefined => (isTexturePixels3D(source) ? crc32Of3D(source.data) : undefined);

/** Remembers the file `source` was decoded from. The bytes are copied, so the file they stood in can be let go. */
export function keepEncodedImage3D(source: object, bytes: Uint8Array): void {
  kept.set(source, { bytes: bytes.slice(), sum: sumOf(source) });
}
/** The file a picture was decoded from, unless none was kept or its pixels were written to since. */
export function encodedImage3D(source: object): Uint8Array | undefined {
  const found = kept.get(source);
  return found === undefined || found.sum !== sumOf(source) ? undefined : found.bytes;
}

// SPDX-License-Identifier: Apache-2.0
import {copyImageData2DPixels, createImageData2D, isImageData2D} from '@egret/engine';

const maxEncodedBytes = 16*1024*1024;
const typed = Object.getPrototypeOf(Uint8Array.prototype);
const byteLength = Object.getOwnPropertyDescriptor(typed,'byteLength').get;
const tag = Object.getOwnPropertyDescriptor(typed,Symbol.toStringTag).get;

export function createPortableImages(bridge,lifetime,platform='Native') {
  if (typeof bridge.decodeImage !== 'function') return undefined;
  const pages = new WeakSet();

  function check(signal) {
    if (lifetime.aborted) throw lifetime.reason;
    if (signal?.aborted) throw signal.reason;
  }

  function page(slot,source) {
    check();
    if (!Number.isInteger(slot) || slot<1 || slot>255) throw new RangeError('Invalid image page slot');
    if (!isImageData2D(source)) throw new TypeError('Expected an engine image');
    const descriptor=Object.freeze({slot,source,width:source.width,height:source.height,
      pixels() { check(); return copyImageData2DPixels(source); }});
    pages.add(descriptor);
    return descriptor;
  }

  return Object.freeze({
    decode(bytes,signal) {
      check(signal);
      if (tag.call(bytes)!=='Uint8Array') throw new TypeError('Expected encoded image bytes');
      const length=byteLength.call(bytes);
      if (!length || length>maxEncodedBytes) throw new RangeError('Invalid encoded image size');
      // Only the selected view crosses the bridge. The native decoder receives no path or URL.
      const result=bridge.decodeImage(new Uint8Array(bytes).buffer);
      check(signal);
      if (!result) throw new Error('Invalid or unsupported '+platform+' image');
      return createImageData2D(result);
    },
    page,
    updateRegion(previous,x,y,patch) {
      check();
      if (!pages.has(previous) || !isImageData2D(patch)) throw new TypeError('Expected an owned page and engine image');
      const {width,height}=previous;
      if (!Number.isInteger(x) || !Number.isInteger(y) || x<0 || y<0 ||
          x>width-patch.width || y>height-patch.height) throw new RangeError('Patch outside image page');
      const pixels=copyImageData2DPixels(previous.source);
      const changed=copyImageData2DPixels(patch);
      for (let row=0;row<patch.height;row++) {
        const offset=row*patch.bytesPerRow;
        pixels.set(changed.subarray(offset,offset+patch.bytesPerRow),((y+row)*width+x)*4);
      }
      return page(previous.slot,createImageData2D({width,height,pixels}));
    }
  });
}

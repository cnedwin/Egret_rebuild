// SPDX-License-Identifier: Apache-2.0
import {copyImageData2DPixels, createImageData2D, isImageData2D} from '@egret/engine';

const maxEncodedBytes = 16*1024*1024;
const typed = Object.getPrototypeOf(Uint8Array.prototype);
const byteLength = Object.getOwnPropertyDescriptor(typed,'byteLength').get;
const tag = Object.getOwnPropertyDescriptor(typed,Symbol.toStringTag).get;

// An engine that has this makes an image whose pixels are asked for whenever they are needed. One from before keeps them.
const reloadable = createImageData2D[Symbol.for('egret.contracts.imageData2D.reloadable')];
// How much of decoded pixels waits to be shown, and how large a picture is that is worth decoding again.
const WAITING = 48*1024*1024, LARGE = 1024*1024;
const kept = new WeakMap();

/** The player has the pixels of a picture on its graphics card now. One that is still there encoded gives up its own. */
export function releaseDecoded(image) { kept.get(image)?.forget(); }

export function createPortableImages(bridge,lifetime,platform='Native') {
  if (typeof bridge.decodeImage !== 'function') return undefined;
  const pages = new WeakSet();
  // The pictures with pixels that no card has yet, the oldest first.
  const waiting = new Set();
  let waitingBytes = 0;

  function decoded(encoded) {
    const result=bridge.decodeImage(encoded.buffer);
    if (!result) throw new Error('Invalid or unsupported '+platform+' image');
    return result;
  }
  // The native decoder gives the same pixels for the same bytes, so a large picture is as good encoded. Its pixels go once
  // the graphics card has them, or when too many wait for that, and come back for a card that needs them again.
  function openEncoded(encoded) {
    const {width,height,pixels} = decoded(encoded), size = 4*width*height;
    if (reloadable===undefined || size<LARGE || 2*encoded.length>size) return createImageData2D({width,height,pixels});
    const state = {pixels,size};
    function forget() {
      if (!waiting.delete(state)) return;
      state.pixels = undefined;
      waitingBytes -= size;
    }
    state.forget = forget;
    const image = reloadable(width,height,()=>{
      if (state.pixels!==undefined) return new Uint8Array(state.pixels);
      const again = decoded(encoded);
      if (again.width!==width || again.height!==height) throw new Error('Changed '+platform+' image');
      return again.pixels;
    });
    waiting.add(state);
    waitingBytes += size;
    kept.set(image,{forget,bytes:encoded.length,isReady:()=>state.pixels!==undefined});
    for (const oldest of waiting) {
      if (waitingBytes<=WAITING || oldest===state) break;
      oldest.forget();
    }
    return image;
  }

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
      const image=openEncoded(new Uint8Array(bytes));
      check(signal);
      return image;
    },
    /** How many bytes a picture takes here: as many as its pixels, unless it is kept as it was packed. */
    residentBytes(image) { return kept.get(image)?.bytes ?? 4*image.width*image.height; },
    /** Whether a picture gives its pixels without being decoded again. */
    isReady:image => kept.get(image)?.isReady() ?? true,
    /** Nobody waits for the pixels of a picture any more. It gives them again where somebody asks after all. */
    release:releaseDecoded,
    /** Gives up the decoded pixels that can be made again. */
    trim() { for (const state of waiting) state.forget(); },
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

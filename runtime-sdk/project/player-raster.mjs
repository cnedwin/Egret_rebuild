// SPDX-License-Identifier: Apache-2.0
import { createImageData2D } from '@egret/engine';

// All pixel inputs are straight, top-to-bottom sRGB RGBA. This path runs only
// when the game prepares an image or changes text, never for a retained draw.
export function createPlayerRaster(native, lifetime) {
  if (typeof native.raster !== 'function') return undefined;
  function request(job) {
    if (lifetime.aborted) throw lifetime.reason;
    const response = JSON.parse(native.raster(JSON.stringify(job)));
    if (response.error) throw new Error(response.error);
    return response;
  }
  function image(job) {
    // Legacy operations know the expected size. An embedded image is sized by
    // Android's bounded header probe before allocating or decoding its bitmap.
    const embedded = job.op === 'glbJpeg' || job.op === 'glbPng' || job.op === 'bitmapPng' || job.op === 'canvasRead';
    const decoded = embedded ? request(job) : undefined;
    const {width, height} = decoded ?? job;
    if(job.op==='canvasRead'&&(width!==job.width||height!==job.height))throw new Error('Native canvas tile dimensions changed');
    if (![width, height].every(n => Number.isInteger(n) && n > 0 && n <= 4096) || width * height > 1048576)
      throw new RangeError('Invalid raster dimensions');
    const {pixels} = decoded ?? request(job);
    const length = width * height * 4;
    if (typeof pixels !== 'string' || pixels.length !== Math.ceil(length / 3) * 4)
      throw new Error('Incomplete Android raster response');
    const bytes = typeof Uint8Array.fromBase64 === 'function' ? Uint8Array.fromBase64(pixels)
      : Uint8Array.from(atob(pixels), char => char.charCodeAt(0));
    if (bytes.length !== length) throw new Error('Incomplete Android raster pixels');
    return createImageData2D({width, height, pixels: bytes});
  }
  function embeddedImage(op, path, offset, length) {
    if (!Number.isSafeInteger(offset) || !Number.isSafeInteger(length) || offset < 0 || length < 1 || offset + length > 8 * 1024 * 1024)
      throw new RangeError('Invalid embedded image range');
    return image({op, path, offset, length});
  }
  // This is an explicitly negotiated offscreen asset producer, not a DOM
  // Canvas implementation or a second frame renderer. Keep the native bitmap
  // owner and the JavaScript handle set scoped to this script session.
  let canvas;
  if (typeof native.canvasRasterVersion === 'function' && native.canvasRasterVersion() === 1) {
    const binaryRead=native.canvasReadBinaryVersion?.()===1;
    if(binaryRead&&typeof native.canvasReadBinary!=='function')throw new Error('Incomplete native binary Canvas read bridge');
    const surfaces = new Map();
    const requireSurface = id => {
      lifetime.throwIfAborted();
      const surface = surfaces.get(id);
      if (!surface) throw new RangeError('Unknown native canvas surface');
      return surface;
    };
    const positive = n => Number.isSafeInteger(n) && n > 0;
    const retire = id => {
      if (!surfaces.delete(id)) return false;
      if (request({op:'canvasRelease',id}).ok !== true) throw new Error('Native canvas release refused');
      return true;
    };
    canvas=Object.freeze({
      create(width,height) {
        if (![width,height].every(n=>positive(n)&&n<=4096)||width*height>8*1048576)
          throw new RangeError('Native canvas exceeds surface budget');
        const {id}=request({op:'canvasCreate',width,height});
        if(!positive(id)||id>0x7fffffff||surfaces.has(id))throw new Error('Invalid native canvas handle');
        surfaces.set(id,{width,height});return id;
      },
      append(id,commands) {
        requireSurface(id);
        try {
          if(!Array.isArray(commands))throw new TypeError('Expected canvas command list');
          // The native raster bridge limits each JSON request to 131072 UTF-16
          // code units. Split without reordering state or path commands.
          let batch=[],length=64;
          const flush=()=>{
            if(!batch.length)return;
            if(request({op:'canvasAppend',id,commands:batch}).ok!==true)
              throw new Error('Native canvas draw refused');
            batch=[];length=64;
          };
          for(const command of commands){
            if(!Array.isArray(command)||typeof command[0]!=='string')throw new TypeError('Invalid canvas command');
            const count=JSON.stringify(command).length+1;
            if(count>119936)throw new RangeError('Canvas command exceeds bridge budget');
            if(batch.length===4096||length+count>120000)flush();
            batch.push(command);length+=count;
          }
          flush();return true;
        } catch(error) {
          // Never publish a partially applied append after a native refusal.
          // The native implementation also retires the failed surface.
          try{retire(id);}catch{/* preserve the originating error */}
          throw error;
        }
      },
      readTile(id,x,y,width,height) {
        const surface=requireSurface(id);
        if(![x,y].every(n=>Number.isSafeInteger(n)&&n>=0)||![width,height].every(positive)||
          x+width>surface.width||y+height>surface.height||width*height>1048576)
          throw new RangeError('Native canvas tile bounds');
        if(binaryRead){
          // The embedded V8 callback writes synchronously into a JS-owned
          // backing store. The ordinary ImageData constructor still owns a
          // defensive immutable copy; no borrowed native pixel lifetime.
          const buffer=new ArrayBuffer(width*height*4);
          if(native.canvasReadBinary(id,x,y,width,height,buffer)!==true)
            throw new Error('Native binary Canvas read refused');
          lifetime.throwIfAborted();
          return createImageData2D({width,height,pixels:new Uint8Array(buffer)});
        }
        return image({op:'canvasRead',id,x,y,width,height});
      },
      release(id) { return retire(id); }
    });
    lifetime.addEventListener('abort',()=>surfaces.clear(),{once:true});
  }
  return Object.freeze({
    ...(canvas&&{canvas}),
    async loadPng(path, width, height, signal) {
      // Yield once so an already-queued cancellation wins before synchronous local decoding.
      await Promise.resolve();
      if (signal?.aborted) throw signal.reason;
      return image({op: 'png', path, width, height});
    },
    decodeBitmapPng(data) {
      if (typeof data !== 'string' || data.length > 87384) throw new RangeError('BitmapData PNG exceeds 64 KiB');
      return image({op:'bitmapPng',data});
    },
    decodeEmbeddedJpeg(path, offset, length) {
      return embeddedImage('glbJpeg', path, offset, length);
    },
    decodeEmbeddedPng(path, offset, length) {
      return embeddedImage('glbPng', path, offset, length);
    },
    measureText(runs) {
      if (runs.some(run => run.italic === true || (run.fontFamily !== undefined && run.fontFamily !== 'sans-serif'))) {
        const { metrics } = request({ op: 'textMetrics', runs });
        if (!Array.isArray(metrics) || metrics.length !== runs.length || !metrics.every(m => Number.isFinite(m?.width) && m.width >= 0))
          throw new Error('Invalid Android text widths');
        return metrics.map(m => m.width);
      }
      const {widths} = request({op: 'measure', runs});
      if (!Array.isArray(widths) || widths.length !== runs.length || !widths.every(n => Number.isFinite(n) && n >= 0))
        throw new Error('Invalid Android text widths');
      return widths;
    },
    measureTextInk(runs) {
      const { metrics } = request({ op: 'textMetrics', runs });
      if (!Array.isArray(metrics) || metrics.length !== runs.length || !metrics.every(row =>
        row && ['width','ascent','descent','left','top','right','bottom'].every(key => Number.isFinite(row[key])) &&
        row.width >= 0 && row.left <= row.right && row.top <= row.bottom))
        throw new Error('Invalid Android text metrics');
      return metrics;
    },
    graphemes(text) {
      const { ends } = request({ op: 'graphemes', text });
      if (!Array.isArray(ends) || (ends.at(-1) ?? 0) !== text.length ||
          !ends.every((end, i) => Number.isInteger(end) && end > (i ? ends[i - 1] : 0)))
        throw new Error('Invalid Android grapheme boundaries');
      return ends.map((end, i) => text.slice(i ? ends[i - 1] : 0, end));
    },
    drawText(width, height, runs) {
      // A distinct operation lets older AARs reject outlined text instead of silently painting just the fill.
      const styled = runs.some(run => (run.strokeWidth !== undefined && run.strokeWidth !== 0) ||
        run.italic === true || (run.fontFamily !== undefined && run.fontFamily !== 'sans-serif'));
      const op = styled ? 'textOutline' : 'text';
      return image({op, width, height, runs});
    }
  });
}

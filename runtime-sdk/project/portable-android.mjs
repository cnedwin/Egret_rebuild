// SPDX-License-Identifier: Apache-2.0
import { createPortableScene } from './portable-scene.mjs';
import { createAndroidPortableText } from './portable-android-text.mjs';
import { base64 } from '../scene/commands.mjs';

const nativeServices = [
  'saveRead', 'saveWrite', 'saveRemove',
  'readText', 'readBytes', 'openChunks', 'nextChunk', 'takeTextResult', 'cancelReadText'
];
const audioServices = ['audioPlay', 'audioGain', 'audioStop', 'audioAlive', 'audioMaster'];

const dimension = value => Number.isInteger(value) && value > 0 && value <= 16384;

/** Export a portable EGR2 game through the Android player bridge. */
export function createAndroidPortableProject({width,height,openGame},native) {
  if (!dimension(width) || !dimension(height) || typeof openGame !== 'function' || !native)
    throw new TypeError('Invalid Android portable project');
  const resident = new Set();
  const bridge = {
    upload(slot,w,h,data) {
      const bytes = new Uint8Array(data);
      const encoded = typeof bytes.toBase64 === 'function' ? bytes.toBase64() : base64(bytes);
      // The Android renderer snapshots the page table and reuploads those pages
      // after an EGL generation changes; the JS game must not republish every frame.
      native.page(slot,w,h,encoded);
      resident.add(slot);
      return true;
    },
    release(slot) {
      native.releasePage(slot);
      resident.delete(slot);
      return true;
    }
  };
  for (const key of nativeServices) {
    if (typeof native[key] === 'function') bridge[key] = (...args) => native[key](...args);
  }
  if (audioServices.every(key => typeof native[key] === 'function')) {
    for (const key of audioServices) bridge[key] = (...args) => native[key](...args);
  }
  const scene = createPortableScene(bridge,host => {
    const text = createAndroidPortableText(native,host.signal);
    return openGame(text ? Object.freeze({...host,text}) : host);
  },'Android');
  let opening, retirement, stopped = false, ready = false, tick = 0;

  function retire() {
    if (!retirement) {
      stopped = true;
      ready = false;
      // Publish the retirement promise before the shared lifetime abort can re-enter close.
      let resolve, reject;
      retirement = new Promise((accept,refuse) => { resolve = accept; reject = refuse; });
      (async () => {
        const failures = [];
        let result;
        try { result = await scene.close(); } catch(error) { failures.push(error); }
        const pages = [...resident];
        resident.clear();
        for (const slot of pages) {
          try { native.releasePage(slot); } catch(error) { failures.push(error); }
        }
        if (failures.length) throw new AggregateError(failures,'Android portable project retirement failed');
        return {...result,pagesReleased:pages.length};
      })().then(resolve,reject);
    }
    return retirement;
  }

  return Object.freeze({
    start() {
      if (stopped) return Promise.reject(new Error('Android portable project closed'));
      opening ??= scene.start().then(async layout => {
        if (stopped) return;
        if (layout.width !== width || layout.height !== height) throw new Error('Portable game and project stage dimensions differ');
        if (!scene.publish()) throw new Error('Portable atlas publication failed');
        ready = true;
      }).catch(async error => {
        try { await retire(); }
        catch (cleanup) { throw new AggregateError([error,cleanup],'Portable initialization and retirement failed'); }
        throw error;
      });
      return opening;
    },
    frame(_elapsedMs, epoch, previousFrameId) {
      if (!ready || stopped) throw new Error('Android portable project unavailable');
      const packet = scene.frame(tick,epoch,previousFrameId);
      tick = (tick + 1) >>> 0;
      return packet;
    },
    recoverWorldFrame(epoch, frameId) {
      if (!ready || stopped) throw new Error('Android portable project unavailable');
      return scene.recoverWorldFrame(epoch,frameId);
    },
    worldGeometryBatch(epoch, frameId, ordinal) {
      if (!ready || stopped) throw new Error('Android portable project unavailable');
      return scene.worldGeometryBatch(epoch,frameId,ordinal);
    },
    input(event) {
      // Android MotionEvent uses IDs starting at zero. The portable project owns
      // the common positive IDs and derives deltas from lifetime-tracked contacts.
      if (!ready || stopped || !event || !Number.isInteger(event.id) || event.id < 0 || event.id >= 0x7fffffff)
        return false;
      return scene.touch(event.type,event.id + 1,event.x,event.y,width,height);
    },
    textResult(id,status) {
      if (!stopped) scene.textResult?.(id,status);
    },
    pause() { if (!stopped) scene.pause(); },
    resume() { if (!stopped) scene.resume(); },
    close: retire
  });
}

export function installAndroidPortableProject(definition) {
  const project = createAndroidPortableProject(definition,globalThis.EgretNativePlayer);
  globalThis.EgretPlayerProject = project;
  return project;
}

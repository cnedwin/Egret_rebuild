// SPDX-License-Identifier: Apache-2.0
import {PROJECT_FRAME_MAGIC, createCapturedProjectEncoder} from '../scene/project-frame.mjs';
import {createPlayerStorage} from './player-storage.mjs';
import {createPlayerAssets} from './player-text-assets.mjs';

const dimension = value => Number.isInteger(value) && value > 0 && value <= 16384;

// Native hosts consume an entire ArrayBuffer. Do not expose other packets or
// image data from the same backing store when the game returns a subarray.
function bridgeBuffer(bytes) {
  if (!(bytes instanceof Uint8Array)) throw new TypeError('Expected native bridge bytes');
  if (bytes.buffer instanceof ArrayBuffer && bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength)
    return bytes.buffer;
  return new Uint8Array(bytes).buffer;
}

function bindGame(game,platform) {
  if (!game || !dimension(game.width) || !dimension(game.height) || !Array.isArray(game.pages)
      || typeof game.capture !== 'function' || typeof game.close !== 'function' ||
      (game.world3D !== undefined && typeof game.world3D?.encode !== 'function') ||
      ['input', 'pause', 'resume'].some(key => game[key] !== undefined && typeof game[key] !== 'function')) throw Error(`Invalid ${platform} game contract`);
  const bindings = new Map();
  const worldBindings = new Map();
  const worldDataBindings = new Map();
  const slots = new Set();
  const pages = [];
  let total = 0;
  for (const page of game.pages) {
    if (!page || !Number.isInteger(page.slot) || page.slot < 1 || page.slot > 255 || slots.has(page.slot)
        || !page.source || bindings.has(page.source) || !dimension(page.width) || !dimension(page.height)
        || page.width * page.height * 4 > 16*1024*1024 || typeof page.pixels !== 'function'
        || (page.worldColor !== undefined && typeof page.worldColor !== 'boolean')
        || (page.worldData !== undefined && typeof page.worldData !== 'boolean')) throw Error(`Invalid ${platform} atlas page`);
    total += page.width * page.height * 4;
    if (total > 64*1024*1024) throw Error(`${platform} atlas set exceeds 64 MiB`);
    const worldColor = page.worldColor === true;
    const worldData = page.worldData === true;
    pages.push({slot:page.slot,width:page.width,height:page.height,pixels:() => page.pixels(),worldColor,worldData});
    slots.add(page.slot);
    bindings.set(page.source,page.slot);
    if (worldColor) worldBindings.set(page.source,page.slot);
    if (worldData) worldDataBindings.set(page.source,page.slot);
  }
  return {bindings,worldBindings,worldDataBindings,pages,width:game.width,height:game.height};
}

// The game owns the immutable atlas set for this open. Recoveries fetch its bytes again after GPU loss.
export function createPortableScene(bridge, openGame, platform = 'Native') {
  const lifetime = new AbortController();
  const {assets,textResult}=createPlayerAssets(bridge,lifetime.signal);
  const host = Object.freeze({
    assets,
    storage: createPlayerStorage(bridge,lifetime.signal,platform),
    surface: {}, close: async () => {},
    setTimeout(callback, delay) {
      const id = globalThis.setTimeout(callback,delay);
      return () => globalThis.clearTimeout(id);
    }
  });
  const encoder = createCapturedProjectEncoder();
  const contacts = new Map();
  let opening, game, closing, layout, paused = false, retiringContacts = false;

  function emit(type, id, point, previous = point) {
    game?.input?.(Object.freeze({
      type, id, x:point.x, y:point.y, dx:point.x-previous.x, dy:point.y-previous.y
    }));
  }

  function cancelTouches() {
    // Detach all held contacts before callbacks can re-enter the scene.
    if (retiringContacts) return;
    retiringContacts = true;
    const held = [...contacts];
    contacts.clear();
    const failures = [];
    try {
      for (const [id, point] of held) {
        try { emit('cancel',id,point); } catch (error) { failures.push(error); }
      }
    } finally { retiringContacts = false; }
    if (failures.length) throw new AggregateError(failures,`${platform} contact cancellation failed`);
  }

  function touch(type, id, x, y, width, height) {
    if (!game || paused || closing || retiringContacts || !Number.isInteger(id) || id < 1 || id > 0x7fffffff ||
        !['down','move','up','cancel'].includes(type) ||
        ![x,y,width,height].every(Number.isFinite) || width <= 0 || height <= 0) return false;
    const point = {x:x/width*layout.width,y:y/height*layout.height};
    if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) return false;
    const previous = contacts.get(id);
    if (type === 'down') {
      if (previous || contacts.size >= 10 || x < 0 || y < 0 || x >= width || y >= height) return false;
      contacts.set(id,point);
      emit(type,id,point);
    } else {
      if (!previous || (type !== 'cancel' && ![point.x-previous.x,point.y-previous.y].every(Number.isFinite))) return false;
      if (type === 'move') contacts.set(id,point);
      else contacts.delete(id);
      if (type === 'cancel') emit(type,id,previous);
      else emit(type,id,point,previous);
    }
    return true;
  }

  async function start() {
    if (closing) throw new Error(`${platform} scene closed`);
    opening ??= Promise.resolve().then(() => openGame(host)).then(async created => {
      try {
        layout = bindGame(created,platform);
        if (paused && !closing) created.pause?.();
      } catch (error) { await created?.close?.(); throw error; }
      game = created;
      return {width:layout.width,height:layout.height};
    });
    return opening;
  }
  function publish() {
    if (!game || closing) throw new Error(`${platform} scene unavailable`);
    for (const page of layout.pages) {
      const data = page.pixels();
      if (!(data instanceof Uint8Array) || data.byteLength !== page.width*page.height*4) throw Error(`Invalid ${platform} atlas pixels`);
      if (!bridge.upload(page.slot,page.width,page.height,bridgeBuffer(data),page.worldColor,page.worldData)) return false;
    }
    return true;
  }
  return Object.freeze({
    start, publish, touch, cancelTouches, textResult,
    pause() {
      if (paused || closing) return;
      paused = true;
      const failures = [];
      try { cancelTouches(); } catch (error) { failures.push(error); }
      try { game?.pause?.(); } catch (error) { failures.push(error); }
      if (failures.length) throw new AggregateError(failures,`${platform} scene pause failed`);
    },
    resume() {
      if (!paused || closing) return;
      game?.resume?.();
      paused = false;
    },
    frame(index, epoch, previousFrameId) {
      if (!game || paused || closing) throw new Error(`${platform} scene unavailable`);
      const captured = game.capture(index);
      if (captured.width !== layout.width || captured.height !== layout.height) throw Error(`${platform} frame and stage dimensions differ`);
      const bytes = encoder.encode(captured,index,layout.bindings);
      const transparent = game.world3D !== undefined;
      const expectedAlpha = transparent ? 0 : 255;
      if (new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength).getUint32(0,true) !== PROJECT_FRAME_MAGIC || bytes[16] !== expectedAlpha)
        throw Error(`${platform} requires ${transparent ? 'transparent' : 'opaque'} normal EGR2 quads`);
      if (transparent) return bridgeBuffer(game.world3D.encode(bytes,layout.worldBindings,epoch,previousFrameId,layout.worldDataBindings));
      return bridgeBuffer(bytes);
    },
    recoverWorldFrame(epoch, frameId) {
      if (!game || paused || closing || typeof game.world3D?.recover !== 'function')
        throw new Error(`${platform} recovery frame unavailable`);
      // The encoder retains immutable definitions and draws for the rejected
      // tick. Retrying must not advance animation or dispatch input again.
      return bridgeBuffer(game.world3D.recover(epoch, frameId));
    },
    worldGeometryBatch(epoch, frameId, ordinal) {
      if (!game || paused || closing || typeof game.world3D?.geometryBatch !== 'function')
        throw new Error(`${platform} geometry batch unavailable`);
      return bridgeBuffer(game.world3D.geometryBatch(epoch,frameId,ordinal));
    },
    close() {
      if (!closing) lifetime.abort();
      closing ??= Promise.resolve().then(async () => {
        try {
          if (opening) await opening;
          const failures = [];
          let result;
          try { cancelTouches(); } catch (error) { failures.push(error); }
          try { result = game ? await game.close() : {releases:0}; }
          catch (error) { failures.push(error); }
          if (failures.length) throw new AggregateError(failures,`${platform} scene retirement failed`);
          return result;
        } finally { encoder.clear(); layout = undefined; game = undefined; }
      });
      return closing;
    }
  });
}

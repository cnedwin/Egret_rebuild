// SPDX-License-Identifier: Apache-2.0
import { makeIdentity, writeIdentity } from './identity.mjs';
import { createActorStream } from './stream.mjs';
import { portraitPriority } from './pool.mjs';
import { assembleActor, createDistantActor } from './actor.mjs';

// Distances in metres. Apply hysteresis to the *request*, even during a slow load.
export function actorLod(distance, previous = 'far') {
  if (!Number.isFinite(distance) || distance < 0) throw RangeError('Actor distance');
  if (!['hero', 'play', 'far'].includes(previous)) throw RangeError('Actor quality');
  if (distance <= 4 || (previous === 'hero' && distance < 5)) return 'hero';
  if (distance <= 16 || (previous !== 'far' && distance < 20)) return 'play';
  return 'far';
}

const detail = { far: 0, play: 1, hero: 2 };

// One live stream and at most one replacement per key. An unpublished stream
// owns its resources even while the game is fitting equipment asynchronously.
// Call update once before rendering. Limits count operations, not milliseconds.
export function createActorRoster(
  W,
  {
    worker,
    strictWorker = true,
    prepareBody = false,
    prepareOutfit = false,
    splitAssembly = false,
    powerOfTwo = false,
    demoteDelay = 0,
    maxActive = 1,
    perFrame = 1,
    stage,
    commit,
    onError
  } = {}
) {
  if (!Number.isFinite(demoteDelay) || demoteDelay < 0) throw RangeError('Actor demotion delay');
  for (const n of [maxActive, perFrame]) if (!Number.isSafeInteger(n) || n < 1) throw RangeError('Actor roster budget');
  for (const flag of [strictWorker, prepareBody, prepareOutfit, powerOfTwo, splitAssembly])
    if (typeof flag !== 'boolean') throw TypeError('Actor roster flag');
  for (const fn of [worker, stage, commit, onError])
    if (fn !== undefined && typeof fn !== 'function') throw TypeError('Actor roster callback');

  const slots = new Map();
  let closed = false,
    lastReleaseError;

  function release(stream) {
    stream?.dispose();
    if (stream?.lastReleaseError) lastReleaseError = stream.lastReleaseError;
  }

  function cancel(slot) {
    const job = slot.job;
    slot.job = undefined;
    release(job?.stream);
    if (job?.resume) {
      job.resume(false);
      job.resume = undefined;
    }
  }

  function request(slot) {
    cancel(slot);
    slot.error = undefined;
    slot.report = false;
    const { live, identity, quality } = slot;
    if (live?.identity === identity && live.quality === quality) return;
    const demoting = slot.mode === 'auto' && live?.identity === identity && detail[live.quality] > detail[quality];
    slot.job = { identity, quality, demoting, delay: demoting ? demoteDelay : 0 };
  }

  function configure(
    slot,
    input,
    { quality = slot.mode, focus = slot.focus, visible = slot.visible, distance = slot.distance } = {}
  ) {
    if (typeof focus !== 'boolean' || typeof visible !== 'boolean') throw TypeError('Actor visibility');
    // A delayed downgrade has not started. Retain the live thresholds if
    // the camera crosses back before the grace period has elapsed.
    const lod = actorLod(distance, slot.job?.delay ? slot.live.quality : slot.quality);
    const target = quality === 'auto' ? lod : quality;
    if (!['hero', 'play', 'far'].includes(target)) throw RangeError('Actor quality');
    const recipe = input === slot.recipe ? slot.recipe : makeIdentity(input);
    const identity = recipe === slot.recipe ? slot.identity : writeIdentity(recipe);
    const changed = slot.identity !== identity || slot.quality !== target;
    Object.assign(slot, { focus, visible, distance, mode: quality, quality: target, recipe, identity });
    if (changed) request(slot);
    else if (quality !== 'auto' && slot.job) {
      slot.job.delay = 0;
      slot.job.demoting = false;
    }
  }

  function set(key, input = {}, options) {
    if (closed) throw Error('Closed actor roster');
    if (!Number.isSafeInteger(key) && (typeof key !== 'string' || !key)) throw TypeError('Actor key');
    const slot = slots.get(key) ?? {
      key,
      mode: 'play',
      focus: false,
      visible: true,
      distance: 0,
      elapsed: 0,
      ticks: 0
    };
    configure(slot, input, options);
    slots.set(key, slot);
  }

  function fail(slot, job, error) {
    if (slot.job !== job) return;
    cancel(slot);
    slot.error = error ?? Error('Actor load failed');
    slot.report = true;
  }

  async function start(slot, job) {
    const cancelled = () => slot.job !== job;
    // Each continuation uses the same per-update budget and fresh priority
    // as the first build. A superseded job must never park another waiter.
    function grant() {
      if (cancelled()) return false;
      if (job.resume) {
        const error = Error('Actor grant already waiting');
        fail(slot, job, error);
        throw error;
      }
      return new Promise(resolve => {
        job.resume = resolve;
      });
    }
    function discard(dispose) {
      // A partially assembled rig has not reached stream.current yet.
      try {
        dispose();
      } catch (error) {
        lastReleaseError = error;
      }
    }
    const schedule = splitAssembly ? { grant, cancelled, discard } : undefined;
    try {
      const stream = (job.stream = createActorStream({
        worker,
        view: slot,
        grantCopy: grant,
        strictWorker,
        prepareBody,
        prepareOutfit,
        powerOfTwo,
        // Never flash a new proxy over an existing actor during a promotion.
        preview: job.quality === 'far' ? recipe => createDistantActor(W, recipe) : undefined,
        async assemble(data) {
          // Several workers may reply together. Only update can grant a rig build.
          if ((await grant()) && !cancelled()) return assembleActor(W, data, { schedule });
        }
      }));
      if (!(await stream.load(slot.recipe, job.quality)) || cancelled()) return;
      if (schedule && stage && job.quality !== 'far' && (!(await grant()) || cancelled())) return;
      if (stage) {
        const result = schedule
          ? await stage(slot.key, stream.current, cancelled, grant)
          : await stage(slot.key, stream.current, cancelled);
        if (result === false) throw Error('Actor staging failed');
      }
      if (!cancelled()) job.ready = true;
    } catch (error) {
      fail(slot, job, error);
    }
  }

  function publish(slot, job) {
    const previous = slot.live;
    try {
      // Games read the current animation clock here, not when preparation began.
      const result = commit?.(slot.key, job.stream.current, previous?.stream.current);
      if (result === false) throw Error('Actor placement failed');
      if (typeof result?.then === 'function') {
        Promise.resolve(result).catch(() => {});
        throw TypeError('Actor commit must be synchronous');
      }
    } catch (error) {
      fail(slot, job, error);
      return;
    }
    if (slot.job !== job) return;
    slot.live = job;
    slot.job = undefined;
    slot.elapsed = slot.ticks = 0;
    release(previous?.stream);
  }

  function update(dt) {
    if (!Number.isFinite(dt) || dt < 0) throw RangeError('Actor time step');
    const queue = [];
    let active = 0,
      waitingVisible = 0,
      waitingUpgrade = 0,
      budget = perFrame;
    for (const slot of slots.values()) {
      if (slot.report) {
        slot.report = false;
        onError?.(slot.key, slot.error);
      }
      const actor = slot.live?.stream.current;
      if (actor && slot.visible) {
        const stride = slot.focus || actor.quality === 'hero' ? 1 : actor.quality === 'play' ? 2 : 4;
        slot.elapsed += dt;
        if (++slot.ticks >= stride || slot.job?.ready) {
          actor.update(slot.elapsed);
          slot.elapsed = slot.ticks = 0;
        }
      }
      if (slot.job) {
        if (slot.job.delay > 0) {
          slot.job.delay = Math.max(0, slot.job.delay - dt);
          if (slot.job.delay) continue;
        }
        queue.push(slot);
        if (slot.job.stream) active++;
        else if (slot.visible) {
          waitingVisible++;
          if (!slot.job.demoting) waitingUpgrade++;
        }
      }
    }
    queue.sort(portraitPriority);
    // Requeue hidden prefetches and automatic downgrades before allowing
    // their worker, outfit or pipeline waits to block a visible promotion.
    for (let i = queue.length - 1; i >= 0 && waitingVisible > maxActive - active; i--) {
      const slot = queue[i];
      if (slot.visible && (!slot.job?.demoting || waitingUpgrade <= maxActive - active)) break;
      if (slot.job?.stream) {
        request(slot);
        active--;
      }
    }
    for (const slot of queue) {
      if (!slot.visible && waitingVisible) break;
      const job = slot.job;
      if (!job) continue;
      if (job.ready && budget) {
        budget--;
        publish(slot, job);
        active--;
      } else if (job.resume && budget) {
        budget--;
        job.resume(true);
        job.resume = undefined;
      }
    }
    for (const slot of queue) {
      if (active >= maxActive) break;
      const job = slot.job;
      if (!job || job.stream || job.delay) continue;
      // A proxy and inline preparation need a grant now. A worker lease
      // requests its own grant if it can copy a cached portrait instead.
      if (job.quality === 'far' || !worker) {
        if (!budget) continue;
        budget--;
      }
      active++;
      start(slot, job);
    }
  }

  function remove(key) {
    const slot = slots.get(key);
    if (!slot) return;
    slots.delete(key);
    cancel(slot);
    release(slot.live?.stream);
  }

  return {
    set,
    view(key, options) {
      const slot = slots.get(key);
      if (!slot) throw Error('Unknown actor key');
      configure(slot, slot.recipe, options);
    },
    update,
    get: key => slots.get(key)?.live?.stream.current,
    error: key => slots.get(key)?.error,
    retry(key) {
      const slot = slots.get(key);
      if (slot?.error !== undefined) request(slot);
    },
    get pending() {
      let n = 0;
      for (const slot of slots.values()) if (slot.job) n++;
      return n;
    },
    get lastReleaseError() {
      return lastReleaseError;
    },
    remove,
    dispose() {
      closed = true;
      for (const key of slots.keys()) remove(key);
    }
  };
}

// A detached or hidden actor can still be staged. Only the clothing slot and
// its own ancestors below the actor decide which part will be worn.
function clothingMaps(actor, clothing) {
  const maps = [];
  for (const slot of ['atelierRobe', 'overcoat']) {
    if (clothing !== 'visible' && clothing !== 'both' && clothing !== slot) continue;
    const layer = actor.dress.get(slot);
    if (!layer?.material?.map) continue;
    if (clothing === 'visible') {
      let node = layer;
      while (node && node !== actor.object && node.visible !== false) node = node.parent;
      if (node && node !== actor.object) continue;
    }
    maps.push(layer.material.map);
  }
  return maps;
}

// Optional warm-up for a detached detailed actor. Draw only to a private
// target so the old actor and the game's current frame stay untouched.
// This consumes extra passes and memory. The game's normal draw follows.
export async function prepareActorTextures(W, renderer, actor, cancelled, grant, batchSize = 3, clothing = 'visible') {
  if (typeof cancelled !== 'function' || typeof grant !== 'function')
    throw TypeError('Expected a split assembly stage');
  if (!Number.isSafeInteger(batchSize) || batchSize < 1) throw RangeError('Actor texture batch size');
  if (!['visible', 'both', 'overcoat', 'atelierRobe'].includes(clothing)) throw RangeError('Actor clothing');
  if (cancelled()) return false;
  if (!actor.head) return clothing === 'visible';
  const maps = new Set(Object.values(actor.head.images));
  const fabrics = clothingMaps(actor, clothing);
  if (clothing !== 'visible' && fabrics.length !== (clothing === 'both' ? 2 : 1)) return false;
  for (const fabric of fabrics) maps.add(fabric);
  // A split grant can span a change of outfit. Don't submit retired maps or
  // report the replacement as ready if only the old outfit was prepared.
  const current = () => {
    if (cancelled()) return false;
    const now = clothingMaps(actor, clothing);
    return now.length === fabrics.length && now.every((map, i) => map === fabrics[i]);
  };
  if (!maps.size) return true;
  let plane, material, target, mesh;
  try {
    const scene = new W.Scene3D();
    const eye = scene.addChild(W.createPerspectiveCamera3D({ aspect: 1, fov: 40, near: 0.1, far: 10 }));
    eye.setPosition(0, 0, 2).lookAt(0, 0, 0);
    target = new W.RenderTarget3D(8, 8);
    plane = W.createPlaneGeometry3D({ width: 1, height: 1 });
    material = W.createUnlitMaterial3D({ map: maps.values().next().value });
    mesh = scene.addChild(new W.Mesh3D(plane, material));
    if (renderer.preparePipelines) await renderer.preparePipelines(scene, eye, target);
    let count = 0;
    for (const map of maps) {
      if (cancelled()) return false;
      if (count++ % batchSize === 0 && (!current() || !(await grant()) || !current())) return false;
      if (map.isDisposed) throw Error('Retired actor texture');
      material.map = map;
      renderer.render(scene, eye, target);
    }
    return current();
  } finally {
    // Only the plane, material and render target belong to this helper.
    try {
      mesh?.removeFromParent();
    } finally {
      try {
        material?.dispose();
      } finally {
        try {
          plane?.dispose();
        } finally {
          target?.dispose();
        }
      }
    }
  }
}

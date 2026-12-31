// SPDX-License-Identifier: Apache-2.0
import { makeIdentity, writeIdentity } from './identity.mjs';
import { createActorStream } from './stream.mjs';
import { assembleActor, createDistantActor } from './actor.mjs';

// Distances in metres. Apply hysteresis to the *request*, even during a slow load.
export function actorLod(distance, previous = 'far') {
  if (!Number.isFinite(distance) || distance < 0) throw RangeError('Actor distance');
  if (!['hero', 'play', 'far'].includes(previous)) throw RangeError('Actor quality');
  if (distance <= 4 || (previous === 'hero' && distance < 5)) return 'hero';
  if (distance <= 16 || (previous !== 'far' && distance < 20)) return 'play';
  return 'far';
}

function priority(a, b) {
  return b.visible - a.visible || b.focus - a.focus || a.distance - b.distance;
}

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
    powerOfTwo = false,
    maxActive = 1,
    perFrame = 1,
    stage,
    commit,
    onError
  } = {}
) {
  for (const n of [maxActive, perFrame]) if (!Number.isSafeInteger(n) || n < 1) throw RangeError('Actor roster budget');
  for (const flag of [strictWorker, prepareBody, prepareOutfit, powerOfTwo])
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
    job?.resume?.(false);
  }

  function request(slot) {
    cancel(slot);
    slot.error = undefined;
    slot.report = false;
    if (slot.live?.identity !== slot.identity || slot.live?.quality !== slot.quality)
      slot.job = { identity: slot.identity, quality: slot.quality };
  }

  function configure(
    slot,
    input,
    { quality = slot.mode, focus = slot.focus, visible = slot.visible, distance = slot.distance } = {}
  ) {
    if (typeof focus !== 'boolean' || typeof visible !== 'boolean') throw TypeError('Actor visibility');
    const lod = actorLod(distance, slot.quality);
    const target = quality === 'auto' ? lod : quality;
    if (!['hero', 'play', 'far'].includes(target)) throw RangeError('Actor quality');
    const recipe = input === slot.recipe ? slot.recipe : makeIdentity(input);
    const identity = recipe === slot.recipe ? slot.identity : writeIdentity(recipe);
    const changed = slot.identity !== identity || slot.quality !== target;
    Object.assign(slot, { focus, visible, distance, mode: quality, quality: target, recipe, identity });
    if (changed) request(slot);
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
    try {
      const stream = (job.stream = createActorStream({
        worker,
        strictWorker,
        prepareBody,
        prepareOutfit,
        powerOfTwo,
        // Never flash a new proxy over an existing actor during a promotion.
        preview: job.quality === 'far' ? (recipe) => createDistantActor(W, recipe) : undefined,
        async assemble(data) {
          // Several workers may reply together. Only update can grant a rig build.
          const granted = await new Promise((resolve) => {
            job.resume = resolve;
          });
          if (granted && !cancelled()) return assembleActor(W, data);
        }
      }));
      if (!(await stream.load(slot.recipe, job.quality)) || cancelled()) return;
      if ((await stage?.(slot.key, stream.current, cancelled)) === false) throw Error('Actor staging failed');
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
        queue.push(slot);
        if (slot.job.stream) active++;
        else if (slot.visible) waitingVisible++;
      }
    }
    queue.sort(priority);
    // A hidden prefetch may be waiting on an external pipeline or outfit.
    // Requeue it before allowing such a wait to block a newly visible actor.
    for (let i = queue.length - 1; i >= 0 && waitingVisible > maxActive - active; i--) {
      const slot = queue[i];
      if (slot.visible) break;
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
      if (!job || job.stream) continue;
      // Creating a proxy and inline preparation also spend main-thread time.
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
    get: (key) => slots.get(key)?.live?.stream.current,
    error: (key) => slots.get(key)?.error,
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

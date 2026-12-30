// SPDX-License-Identifier: Apache-2.0
import { makeIdentity, writeIdentity } from './identity.mjs';
import { preparePortrait } from './prepare.mjs';

// Stage off-scene while the current actor keeps playing. A stale or failed job
// cannot publish a partial outfit. One worker per active request, no orphan jobs.
export function createActorStream({
  produce = preparePortrait,
  assemble,
  worker,
  prepareBody = false,
  powerOfTwo = false,
  preview
}) {
  if (typeof powerOfTwo !== 'boolean' || typeof prepareBody !== 'boolean')
    throw new TypeError('Expected boolean powerOfTwo and prepareBody options');
  let serial = 0,
    active,
    lastReleaseError,
    disposed = false,
    stop,
    current;
  function cancel() {
    serial++;
    const old = stop;
    stop = undefined;
    old?.();
  }
  function run(recipe, quality) {
    if (!worker) {
      const ticket = serial;
      return Promise.resolve().then(() => {
        if (ticket !== serial) return null;
        return powerOfTwo ? produce(recipe, quality, { powerOfTwo }) : produce(recipe, quality);
      });
    }
    return new Promise((resolve, reject) => {
      const w = worker();
      let done = false;
      function finish(value, error) {
        if (done) return;
        done = true;
        stop = undefined;
        w.onmessage = w.onerror = w.onmessageerror = null;
        try {
          w.terminate();
        } catch (failure) {
          lastReleaseError = failure;
        }
        if (error) reject(error);
        else resolve(value);
      }
      stop = () => finish(null);
      w.onmessage = ({ data }) => (data?.job ? finish(data.job) : finish(null, Error(data?.failure ?? 'Empty actor')));
      w.onerror = e => finish(null, Error(e.message || 'Portrait worker failed'));
      w.onmessageerror = () => finish(null, Error('Portrait transfer failed'));
      try {
        w.postMessage({
          recipe,
          quality,
          ...(prepareBody ? { prepareBody } : {}),
          ...(powerOfTwo ? { powerOfTwo } : {})
        });
      } catch (error) {
        finish(null, error);
      }
    });
  }
  function retire(old) {
    try {
      old?.dispose();
    } catch (error) {
      lastReleaseError = error;
    }
  }
  function swap(next) {
    const previous = current;
    current = next;
    retire(previous);
  }
  async function load(input, quality = 'hero') {
    if (disposed) throw Error('Closed actor stream');
    const recipe = makeIdentity(input);
    if (!['hero', 'play', 'far'].includes(quality)) throw RangeError('Unknown quality');
    if (quality === 'far' && !preview) throw Error('No distant model');
    cancel();
    const ticket = serial;
    active = ticket;
    try {
      if (preview && (!current || quality === 'far')) {
        const distant = preview(recipe);
        if (ticket !== serial) {
          retire(distant);
          return false;
        }
        swap(distant);
      }
      if (quality === 'far') return true;
      const job = await run(recipe, quality);
      if (ticket !== serial) return false;
      if (
        !job?.recipe ||
        job.quality !== quality ||
        (job.powerOfTwo ?? false) !== powerOfTwo ||
        writeIdentity(job.recipe) !== writeIdentity(recipe)
      )
        throw Error('Mismatched portrait job');
      const next = await assemble(job);
      if (ticket !== serial) {
        retire(next);
        return false;
      }
      swap(next);
      return true;
    } catch (error) {
      if (ticket !== serial) return false;
      throw error;
    } finally {
      if (active === ticket) active = undefined;
    }
  }
  return {
    load,
    get lastReleaseError() {
      return lastReleaseError;
    },
    get current() {
      return current;
    },
    get pending() {
      return active === serial;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      cancel();
      swap(undefined);
    }
  };
}

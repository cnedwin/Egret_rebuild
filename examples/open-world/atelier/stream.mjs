// SPDX-License-Identifier: Apache-2.0
import { atelierRevision, makeIdentity, writeIdentity } from './identity.mjs';
import { preparePortrait } from './prepare.mjs';
import { portraitLease } from './pool.mjs';
export { createPortraitPool } from './pool.mjs';

// Older workers reject unknown face keys, even when their value is zero.
// Preserve every authored control when the original schema cannot express it.
function compatibleRecipe(recipe) {
  const { width, jaw, nose, spacing, mouth, cheek, eyes, ...extra } = recipe.face;
  if (recipe.shape.lumbar !== undefined || Object.values(extra).some(v => v !== 0)) return recipe;
  const face = Object.freeze({ width, jaw, nose, spacing, mouth, cheek, eyes });
  return Object.freeze({ ...recipe, face });
}

// Stage off-scene while the current actor keeps playing. A stale or failed job
// cannot publish a partial outfit. A worker or pool lease belongs to one request.
export function createActorStream({
  produce = preparePortrait,
  assemble,
  worker,
  view,
  grantCopy,
  strictWorker = false,
  prepareBody = false,
  prepareOutfit = false,
  splitAssembly = false,
  powerOfTwo = false,
  preview
}) {
  if (grantCopy !== undefined && typeof grantCopy !== 'function') throw TypeError('Expected a copy grant');
  if (typeof splitAssembly !== 'boolean') throw new TypeError('Expected boolean splitAssembly option');
  if (typeof strictWorker !== 'boolean') throw new TypeError('Expected boolean strictWorker');
  if (typeof prepareOutfit !== 'boolean') throw new TypeError('Expected boolean prepareOutfit option');
  if (typeof powerOfTwo !== 'boolean' || typeof prepareBody !== 'boolean')
    throw new TypeError('Expected boolean powerOfTwo and prepareBody options');
  let serial = 0,
    active,
    lastReleaseError,
    disposed = false,
    stop,
    resume,
    current;
  // Never bank a grant. Even two calls in one stack can wake only the
  // continuation that was waiting at the start of that stack.
  function wake(granted) {
    const waiting = resume;
    resume = undefined;
    waiting?.(granted);
    return !!waiting;
  }
  function scheduleFor(ticket) {
    const cancelled = () => serial !== ticket || active !== ticket;
    return {
      cancelled,
      grant() {
        if (cancelled()) return false;
        if (resume) throw Error('Actor assembly already waiting');
        return new Promise(resolve => {
          resume = resolve;
        });
      },
      discard(dispose) {
        retire({ dispose });
      }
    };
  }
  function cancel() {
    serial++;
    wake(false);
    const old = stop;
    stop = undefined;
    old?.();
  }
  function run(recipe, quality, attempt) {
    if (!worker) {
      const ticket = serial;
      return Promise.resolve().then(() => {
        if (ticket !== serial) return null;
        if (prepareOutfit) return produce(recipe, quality, { prepareOutfit, powerOfTwo });
        return powerOfTwo ? produce(recipe, quality, { powerOfTwo }) : produce(recipe, quality);
      });
    }
    return new Promise((resolve, reject) => {
      const w = worker();
      const lease = w[portraitLease];
      if (lease) {
        if (view) lease.view = view;
        lease.deferCopy = !!grantCopy;
        attempt.lease = lease;
      }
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
      w.onmessage = ({ data }) => {
        if (lease?.read) return finish(null);
        if (!data?.job) return finish(null, Error(data?.failure ?? 'Empty actor'));
        if ((strictWorker || Object.hasOwn(data, 'atelierRevision')) && data.atelierRevision !== atelierRevision)
          return finish(null, Error('Incompatible portrait worker revision'));
        if (strictWorker && prepareOutfit && !data.job.outfitMap)
          return finish(null, Error('Portrait worker omitted prepared outfit'));
        if (strictWorker && prepareBody && !data.job.body)
          return finish(null, Error('Portrait worker omitted prepared body'));
        finish(data.job);
      };
      w.onerror = e => finish(null, Error(e.message || 'Portrait worker failed'));
      w.onmessageerror = () => finish(null, Error('Portrait transfer failed'));
      try {
        w.postMessage({
          recipe: strictWorker ? recipe : compatibleRecipe(recipe),
          quality,
          ...(strictWorker ? { atelierRevision } : {}),
          ...(prepareOutfit ? { prepareOutfit } : {}),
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
    const attempt = {};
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
      let job = await run(recipe, quality, attempt);
      if (ticket !== serial) return false;
      if (attempt.lease?.read) {
        if (!(await grantCopy()) || ticket !== serial) return false;
        job = attempt.lease.read();
        attempt.lease.read = undefined;
      }
      if (
        !job?.recipe ||
        job.quality !== quality ||
        (job.powerOfTwo ?? false) !== powerOfTwo ||
        writeIdentity(job.recipe) !== writeIdentity(recipe)
      )
        throw Error('Mismatched portrait job');
      let next;
      if (splitAssembly) {
        const schedule = scheduleFor(ticket);
        if (!(await schedule.grant()) || schedule.cancelled()) return false;
        next = await assemble(job, schedule);
      } else next = await assemble(job);
      if (ticket !== serial) {
        retire(next);
        return false;
      }
      swap(next);
      return true;
    } catch (error) {
      if (ticket !== serial) return false;
      attempt.lease?.invalidate();
      throw error;
    } finally {
      if (active === ticket) {
        active = undefined;
        wake(false);
      }
    }
  }
  return {
    load,
    // True grants one waiting step. Its continuation runs as a microtask.
    // Keep calling once per frame while load is pending, including during a worker job.
    advance() {
      return wake(true);
    },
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

// SPDX-License-Identifier: Apache-2.0
// What games.mjs runs inside the page of a finished game. Each function is sent as text, so it uses nothing outside
// itself but what counters.mjs left on `window.__counters`.

/**
 * Runs before the game's scripts, and after the clock of tools/egret-migrate/compare-page.mjs when there is one. It
 * counts on every WebGL2 context and WebGPU device the game asks for, and notes when something was first drawn.
 */
export function watchGame() {
  const clock = window.__compare?.real.performance ?? { now: performance.now.bind(performance) },
    now = () => clock.now(),
    { createTally, countContext, countGpu } = window.__counters,
    tally = createTally(now),
    known = new WeakSet(),
    state = { tally, now, firstDrawMs: undefined, renderer: undefined, asked: false };
  // A modular game can already fill the default resource timing buffer before the first draw.
  performance.setResourceTimingBufferSize(10000);
  performance.addEventListener('resourcetimingbufferfull', () => {
    state.overflow = true;
  });
  // The held clock does not move until a game has asked for its first frame. The WebGL2 Host can be
  // waiting for a real link before making that request. WebGL2Host polls a parallel link after 8 ms,
  // or yields for 0 ms between sequential links. Never release game timers by advancing a whole game frame.
  const real = window.__compare?.real;
  let linkDelay,
    started = false;
  if (real) {
    const { setTimeout, clearTimeout } = window;
    const polls = new Map();
    let next = 0;
    window.setTimeout = (callback, delay, ...args) => {
      if (started || linkDelay === undefined || delay !== linkDelay || typeof callback !== 'function')
        return setTimeout(callback, delay, ...args);
      linkDelay = undefined;
      const id = --next;
      polls.set(
        id,
        real.setTimeout(() => {
          polls.delete(id);
          callback(...args);
        }, delay)
      );
      return id;
    };
    window.clearTimeout = id => {
      if (!polls.has(id)) return clearTimeout(id);
      real.clearTimeout(polls.get(id));
      polls.delete(id);
    };
  }
  // Shader warm-up draws into a private framebuffer. Keep the cost but do not mistake it for a game picture.
  const drawn = backend => {
    state.firstDrawMs ??= now();
    state.backend = state.backend && state.backend !== backend ? 'mixed' : backend;
  };
  const forBackend = backend => ({
    ...tally,
    linkTimer(delay) {
      if (!real || started) return;
      if (delay === 8) {
        linkDelay = delay;
        queueMicrotask(() => {
          linkDelay = undefined;
        });
      } else {
        // The sequential Host awaits the linked program before yielding to the next one.
        queueMicrotask(() => {
          linkDelay = delay;
          queueMicrotask(() => {
            linkDelay = undefined;
          });
        });
      }
    },
    canvasDraw: () => drawn('webgl2'),
    add(key, amount) {
      if (key === 'draws' && backend === 'webgpu') drawn(backend);
      tally.add(key, amount);
    }
  });
  let gpu;
  // Frames may go by from when the game has asked for its graphics and waits for a frame, in either order.
  const { requestAnimationFrame } = window;
  let isWaiting = false;
  window.requestAnimationFrame = function (run) {
    if (state.asked) started = true;
    isWaiting = true;
    return requestAnimationFrame.call(window, function (...given) {
      isWaiting = false;
      return run.apply(this, given);
    });
  };
  Object.defineProperty(state, 'waits', { get: () => state.asked && isWaiting });
  for (const Canvas of [window.HTMLCanvasElement, window.OffscreenCanvas]) {
    const original = Canvas?.prototype.getContext;
    if (original === undefined) continue;
    Canvas.prototype.getContext = function (kind, ...more) {
      const context = original.call(this, kind, ...more);
      if (kind === 'webgl2' && context !== null && !known.has(context)) {
        known.add(context);
        state.asked = true;
        this.addEventListener('webglcontextlost', () => tally.clear());
        const info = context.getExtension('WEBGL_debug_renderer_info');
        if (info) state.renderer = String(context.getParameter(info.UNMASKED_RENDERER_WEBGL));
        countContext(context, forBackend('webgl2'));
      }
      return context;
    };
  }
  if (navigator.gpu) {
    gpu = countGpu(navigator.gpu, forBackend('webgpu'));
    const { requestAdapter } = navigator.gpu;
    Object.defineProperty(navigator.gpu, 'requestAdapter', {
      configurable: true,
      value(...args) {
        state.asked = true;
        return requestAdapter.apply(this, args);
      }
    });
  }
  state.describe = () => (state.backend === 'webgpu' ? gpu?.describe() : state.renderer);
  window.__measure = state;
}

/**
 * Runs after `watchGame` and the page's held clock. `__measure.step` lets one frame of the game go by on each frame of
 * the screen and keeps a row of it: the time between frames, the time the game's own callbacks took, and the counts.
 */
export function paceGame() {
  const state = window.__measure,
    { real } = window.__compare,
    askFrame = window.requestAnimationFrame,
    rows = [];
  let busy = 0;
  window.requestAnimationFrame = callback =>
    askFrame(time => {
      const from = state.now();
      try {
        return callback(time);
      } finally {
        busy += state.now() - from;
      }
    });
  const usage = () => {
    const game = window.__wingController?.runtime?.rawGame?.browser ?? window.__pressureGame?.();
    try {
      return game?.getFrameUsage?.();
    } catch {
      return undefined;
    }
  };
  // A step boundary may include a screenshot or a trip to the test driver. Inside a step the whole gap counts:
  // the time outside animation callbacks includes the game's timers and promise handlers as well as file loads.
  let measuring = false;
  state.step = async count => {
    if (!measuring) {
      state.tally.take();
      measuring = true;
    }
    for (let left = count; left > 0; left--) {
      const at = await new Promise(resolve => real.requestAnimationFrame(resolve)),
        from = state.now();
      busy = 0;
      const leaves = await window.__compare.step(1),
        outside = Math.max(0, state.now() - from - busy),
        counts = state.tally.take();
      if (state.keep !== false)
        rows.push({
          at,
          cpu: busy,
          fresh: left === count,
          outside,
          outcome: 'submitted',
          pages: usage()?.pages,
          ...counts
        });
      if (leaves) return { to: leaves.to, left: left - 1 + leaves.left };
    }
    return undefined;
  };
  state.takeRows = () => rows.splice(0);
}

/** What the page and the engine say of themselves now. */
export function tellGame() {
  const state = window.__measure,
    game = window.__wingController?.runtime?.rawGame?.browser ?? window.__pressureGame?.(),
    ask = read => {
      try {
        return read();
      } catch {
        return undefined;
      }
    },
    resources = performance.getEntriesByType('resource');
  return {
    renderer: state.describe(),
    firstDrawMs: state.firstDrawMs,
    loadedMs: Math.max(0, ...resources.map(one => one.responseEnd)),
    fetchedFiles: resources.length,
    fetchedBytes: resources.reduce((total, one) => total + one.encodedBodySize, 0),
    textures: state.tally.textures(),
    totals: state.tally.totals(),
    programs: state.tally.programs(),
    backend: state.backend,
    overflow: state.overflow,
    engineTextures: ask(() => game?.host.getTextureStatus?.()),
    engineShaders: ask(() => game?.host.getSharedStatus?.().resources?.shaders),
    errors: ask(() => window.__wingController?.runtime?.errors?.map(String)) ?? []
  };
}

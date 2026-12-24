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
  let gpu;
  // Frames may go by from when the game has asked for its graphics and waits for a frame, in either order.
  const { requestAnimationFrame } = window;
  let isWaiting = false;
  window.requestAnimationFrame = function (run) {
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
        state.context = context;
        this.addEventListener('webglcontextlost', () => tally.clear());
        const info = context.getExtension('WEBGL_debug_renderer_info');
        if (info) state.renderer = String(context.getParameter(info.UNMASKED_RENDERER_WEBGL));
        countContext(context, tally);
      }
      return context;
    };
  }
  if (navigator.gpu) {
    gpu = countGpu(navigator.gpu, tally);
    const { requestAdapter } = navigator.gpu;
    Object.defineProperty(navigator.gpu, 'requestAdapter', {
      configurable: true,
      value(...args) {
        state.asked = true;
        return requestAdapter.apply(this, args);
      }
    });
  }
  const { add } = tally;
  tally.add = function (key, amount) {
    if (key === 'draws') state.firstDrawMs ??= now();
    return add.call(this, key, amount);
  };
  state.describe = () => state.renderer ?? gpu?.describe();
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
  let busy = 0,
    began,
    ended;
  window.requestAnimationFrame = callback =>
    askFrame(time => {
      const from = state.now();
      began ??= from;
      try {
        return callback(time);
      } finally {
        ended = state.now();
        busy += ended - from;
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
  /** Pictures that came during a frame are waited for before the next. Such a wait is told apart from a slow frame. */
  const WAIT = 6;
  let resumed = true;
  state.step = async count => {
    resumed = true;
    for (let left = count; left > 0; left--) {
      const at = await new Promise(resolve => real.requestAnimationFrame(resolve)),
        from = state.now();
      busy = 0;
      began = ended = undefined;
      const leaves = await window.__compare.step(1),
        done = state.now(),
        waited = began === undefined ? done - from : began - from + (done - ended),
        counts = state.tally.take();
      if (state.keep !== false)
        rows.push({ at, cpu: busy, fresh: resumed, waited, outcome: 'submitted', pages: usage()?.pages, ...counts });
      resumed = waited > WAIT;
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
    backend: state.context === undefined ? 'webgpu' : 'webgl2',
    engineTextures: ask(() => game?.host.getTextureStatus?.()),
    engineShaders: ask(() => game?.host.getSharedStatus?.().resources?.shaders),
    errors: ask(() => window.__wingController?.runtime?.errors?.map(String)) ?? []
  };
}

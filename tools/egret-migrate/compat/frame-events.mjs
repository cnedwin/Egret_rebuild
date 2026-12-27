// SPDX-License-Identifier: Apache-2.0
/** Each game owns its frame listeners, including those on displays temporarily off stage. */
export function createFrameEvents(game, stageOfGame, report, observeDisplay) {
  const displays = new Set();
  const renderers = new Set();
  let invalidated = false;
  // A frame listener survives removal from the stage. A scope or an ancestor can also
  // dispose a node without calling the classic wrapper's own dispose method.
  const observers = new Map();
  function forget(display) {
    observers.get(display)?.();
    observers.delete(display);
  }
  function watch(display) {
    if (!observeDisplay || observers.has(display)) return;
    try {
      observers.set(
        display,
        observeDisplay(display, {
          disposed() {
            displays.delete(display);
            renderers.delete(display);
            forget(display);
            syncClock();
          }
        })
      );
    } catch (error) {
      // At the observer limit keep the classic check in broadcast.
      if (error?.code !== 'DISPLAY_OBSERVER_LIMIT') throw error;
    }
  }
  const receivers = type => (type === 'render' ? renderers : displays);
  const updates = new Map();
  let clock;
  let active = true;
  const signal = game.scope.signal;
  function broadcast(targets, type) {
    // New listeners cannot grow the broadcast in progress.
    for (const display of [...targets]) {
      if (signal.aborted) return;
      if (display.isDisposed) {
        displays.delete(display);
        renderers.delete(display);
        forget(display);
      } else if (targets.has(display)) display.dispatchEventWith(type);
    }
  }
  function syncClock() {
    if (!displays.size && !updates.size && !invalidated) {
      clock?.dispose();
      clock = undefined;
    } else if (!clock && !signal.aborted) {
      clock = game.engine.clock.onTick(game.scope, () => {
        for (const [context, callback] of [...updates]) {
          if (signal.aborted) return;
          if (updates.get(context) === callback) {
            try {
              callback.call(context);
            } catch (error) {
              report(error);
            }
          }
        }
        try {
          // Invalidations made from RENDER itself are coalesced into this frame.
          if (invalidated) {
            try {
              broadcast(renderers, 'render');
            } finally {
              invalidated = false;
            }
          }
          broadcast(displays, 'enterFrame');
        } finally {
          syncClock();
        }
      });
    }
  }
  function setActive(value) {
    if (active === value || signal.aborted) return;
    active = value;
    stageOfGame().dispatchEventWith(value ? 'activate' : 'deactivate');
    // A stage listener can close the game or reverse the transition synchronously.
    if (signal.aborted || active !== value) return;
    if (value) lifecycle.onResume?.();
    else lifecycle.onPause?.();
  }
  const lifecycle = {
    onPause: undefined,
    onResume: undefined,
    addLifecycleListener(plugin) {
      if (signal.aborted) throw new Error('Game scope has closed.');
      if (typeof plugin !== 'function') throw new TypeError('Expected a lifecycle listener.');
      const context = {
        pause() {
          setActive(false);
        },
        resume() {
          setActive(true);
        },
        get onUpdate() {
          return updates.get(context);
        },
        set onUpdate(callback) {
          if (signal.aborted) return;
          if (callback == null) updates.delete(context);
          else if (typeof callback === 'function') updates.set(context, callback);
          else throw new TypeError('Expected an update callback.');
          syncClock();
        }
      };
      plugin(context);
    }
  };
  signal.addEventListener(
    'abort',
    () => {
      invalidated = false;
      for (const stop of observers.values()) stop();
      observers.clear();
      displays.clear();
      renderers.clear();
      updates.clear();
      syncClock();
    },
    { once: true }
  );
  return {
    lifecycle,
    setActive,
    invalidate() {
      if (signal.aborted || invalidated) return;
      invalidated = true;
      syncClock();
    },
    track(display, type) {
      if (!signal.aborted && !display.isDisposed) {
        watch(display);
        receivers(type).add(display);
        syncClock();
      }
    },
    untrack(display, type) {
      receivers(type).delete(display);
      if (!displays.has(display) && !renderers.has(display)) forget(display);
      syncClock();
    }
  };
}

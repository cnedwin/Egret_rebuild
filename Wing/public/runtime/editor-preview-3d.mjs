// SPDX-License-Identifier: Apache-2.0
// The World3D view has its own clock beneath the transparent Play canvas. Let the
// latter keep recording input and handling commands. Never change a game's quality,
// time scale, controls, app loop or explicit pause. No work runs per frame in play.
export function createEditorPreview3D(runtime, page) {
  // The replay sample omits custom bindings and can trail a physical press.
  const down = new Set();
  let held, pending, timer;
  let covered = false,
    writing = false,
    editing = false,
    readers = 0;
  const current = () => runtime.rawGame?.app?.view;
  const parked = () => covered || runtime.previewPaused;

  function show() {
    if (pending !== undefined) page.cancelAnimationFrame(pending);
    pending = undefined;
    if (held && held === current() && !held.isDisposed) held.paused = false;
    held = undefined;
  }

  function hold() {
    if (readers || runtime.replaying || pending !== undefined || held) return;
    const view = current();
    if (!view || view.isDisposed || view.paused !== false || view.deferRender) return;
    held = view;
    view.paused = true;
  }

  // Replaying a clip restores the live scene inside the Play tick. Its 3D pixels
  // arrive on the next World3D tick. Never retain the clip's last pose instead.
  function refresh() {
    show();
    if (!parked() || readers || runtime.replaying) return;
    const app = runtime.rawGame?.app;
    if (!app?.view) return;
    const before = app.renderer.info.frame;
    let attempts = 0;
    function settle() {
      pending = undefined;
      if (!parked() || readers || runtime.replaying || app !== runtime.rawGame?.app) return;
      if (app.renderer.info.frame > before) hold();
      else if (++attempts < 4) pending = page.requestAnimationFrame(settle);
    }
    // A toolbar change can resize the iframe on the next layout pass.
    pending = page.requestAnimationFrame(() => {
      pending = page.requestAnimationFrame(settle);
    });
  }

  function endEdit() {
    page.clearTimeout(timer);
    writing = editing = false;
    if (!parked()) show();
  }

  // Only an actual editor action, never focus loss by itself, can yield an
  // uncovered view. A slow input burst or file write has a bounded lifetime.
  function edit(write = false, approaching = false) {
    const game = runtime.rawGame;
    if (
      parked() ||
      readers ||
      runtime.replaying ||
      writing ||
      down.size ||
      game?.pointer?.down ||
      (!approaching && page.document.hasFocus()) ||
      page.document.pointerLockElement ||
      game?.keys?.gamepad?.()
    )
      return;
    const frameMs = game?.app?.qualityStats?.frameMs;
    if (!held && !(frameMs > 1000 / 15 || (runtime.fps > 0 && runtime.fps < 15))) return;
    hold();
    if (!held) return;
    writing = write;
    editing = true;
    page.clearTimeout(timer);
    timer = page.setTimeout(endEdit, write ? 20000 : approaching ? 900 : 350);
  }

  return {
    refresh,
    edit,
    key(event) {
      if (!event.isTrusted) return;
      if (event.type === 'keydown') {
        down.add(event.code);
        if (editing) endEdit();
      } else down.delete(event.code);
    },
    blur() {
      down.clear();
    },
    approach() {
      // The OS transfers focus on click. Until then protect keyboard, drag,
      // pointer-lock and gamepad play even when the cursor crosses a button.
      const sample = runtime.currentRunInputs?.at(-1);
      if (sample?.held?.length || sample?.pDown) return;
      edit(false, true);
    },
    get retained() {
      return held !== undefined && held === current() && held.paused;
    },
    cover(value) {
      if (covered === value) return;
      covered = value;
      endEdit();
      if (covered) hold();
      else refresh();
    },
    write(active) {
      if (active) edit(true);
      else if (writing) endEdit();
    },
    interact() {
      if (editing) endEdit();
    },
    // Commands can overlap each other, an incoming overlay and asynchronous
    // readbacks. Only the last completion may put the scene back to rest.
    begin() {
      readers++;
      endEdit();
      show();
      return () => {
        if (--readers === 0) refresh();
      };
    },
    close() {
      down.clear();
      endEdit();
      show();
    }
  };
}

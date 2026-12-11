// SPDX-License-Identifier: Apache-2.0
/** Serialized into the selected mini-game target. The argument is the native wx or tt API. Use the game's existing events and controller.
 * A foreground transition must never resume a pause owned by the game or a modal. */
export function connectWechatPlatform(wx, host, title) {
  const view = host.window;
  const doc = host.document;
  const canvas = host.__WING_WEAPP_MAIN_CANVAS__;
  const active = new Map();
  let held = null;
  const event = (target, name) => target.dispatchEvent(new host.Event(name));
  const controller = () => view.__wingController || host.__wingController;
  Object.defineProperty(doc, 'visibilityState', { configurable: true, get: () => (doc.hidden ? 'hidden' : 'visible') });
  canvas?.addEventListener('pointerdown', e =>
    active.set(e.pointerId, {
      pointerId: e.pointerId,
      pointerType: e.pointerType,
      clientX: e.clientX,
      clientY: e.clientY
    })
  );
  for (const type of ['pointercancel', 'pointerup']) canvas?.addEventListener(type, e => active.delete(e.pointerId));
  function hold() {
    const app = controller();
    if (
      !doc.hidden ||
      !app?.setPaused ||
      held ||
      app.runtime?.pausedByStudio ||
      app.runtime?.rawGame?.paused ||
      app.runtime?.modalPaused ||
      app.runtime?.shellPaused
    )
      return;
    held = app;
    app.setPaused(true);
  }
  wx.onHide?.(() => {
    if (doc.hidden) return;
    doc.hidden = true;
    for (const init of active.values()) {
      const cancel = new host.PointerEvent('pointercancel', { ...init, buttons: 0, target: canvas });
      view.dispatchEvent(cancel);
      canvas.dispatchEvent(cancel);
    }
    active.clear();
    event(view, 'blur');
    event(doc, 'visibilitychange');
    hold();
  });
  wx.onShow?.(() => {
    if (!doc.hidden) return;
    doc.hidden = false;
    const app = held;
    held = null;
    if (app && controller() === app && app.runtime?.pausedByStudio) {
      if (app.runtime.modalPaused || app.runtime.shellPaused || app.runtime.rawGame?.paused)
        app.runtime.pausedByStudio = false;
      else app.setPaused(false);
    }
    event(doc, 'visibilitychange');
    event(view, 'focus');
  });
  // An app can be backgrounded while loading its first subpackage.
  host.__WING_WECHAT_READY__ = hold;
  if (typeof wx.onShareAppMessage === 'function' && title) wx.onShareAppMessage(() => ({ title }));
  const navigator = host.navigator ?? view.navigator;
  if (navigator && Object.isExtensible(navigator) && !navigator.vibrate && typeof wx.vibrateShort === 'function') {
    navigator.vibrate = pattern => {
      const duration = Number(Array.isArray(pattern) ? pattern[0] : pattern);
      if (!(duration > 0)) return false;
      wx.vibrateShort({ type: duration < 25 ? 'light' : duration < 65 ? 'medium' : 'heavy' });
      return true;
    };
  }
}

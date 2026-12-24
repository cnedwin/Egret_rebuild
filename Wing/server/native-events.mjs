// SPDX-License-Identifier: Apache-2.0
// Events as a page has them, for the window, the pictures, the sounds and the sockets of a native game.

export class Event {
  target = null;
  currentTarget = null;
  defaultPrevented = false;
  /** 'here' where only what heard it already hears of the event, and 'now' where nothing does from now on. */
  stopped = undefined;
  constructor(type, { bubbles = false, cancelable = false } = {}) {
    Object.assign(this, { type: String(type), bubbles, cancelable, timeStamp: performance.now() });
  }
  preventDefault() {
    if (this.cancelable) this.defaultPrevented = true;
  }
  stopPropagation() {
    this.stopped ??= 'here';
  }
  stopImmediatePropagation() {
    this.stopped = 'now';
  }
}
export class CustomEvent extends Event {
  constructor(type, { detail = null, ...options } = {}) {
    super(type, options);
    this.detail = detail;
  }
}

/** An error of a game in one of these stops nothing else, as in a page. The log of the player has it. */
function run(target, listener, event) {
  try {
    if (typeof listener === 'function') listener.call(target, event);
    else listener.handleEvent(event);
  } catch (error) {
    if (typeof globalThis.reportError !== 'function') throw error;
    globalThis.reportError(error);
  }
}

const LISTENS = Symbol('listens');
const TELL = Symbol('tell');

/** The calls of an `EventTarget`, for an object that is made as a plain one. */
export function events() {
  const groups = new Map();
  const removeEventListener = (type, listener) => groups.get(type)?.delete(listener);
  return {
    addEventListener(type, listener, options) {
      if (!listener || options?.signal?.aborted) return;
      if (!groups.has(type)) groups.set(type, new Map());
      const group = groups.get(type);
      if (group.has(listener)) return;
      group.set(listener, { once: Boolean(options?.once), isEarly: options === true || Boolean(options?.capture) });
      options?.signal?.addEventListener('abort', () => removeEventListener(type, listener), { once: true });
    },
    removeEventListener,
    dispatchEvent(event) {
      event.target ??= this;
      this[TELL](event);
      return !event.defaultPrevented;
    },
    [LISTENS]: type => groups.get(type)?.size > 0,
    [TELL](event, isEarly) {
      const group = groups.get(event.type) ?? [],
        own = this['on' + event.type];
      // What the game has put there under `onload` and the like comes first. `window.onerror` takes the parts of an error,
      // and answers with `true` where it has dealt with it.
      if (!isEarly && typeof own === 'function')
        run(this, event.parts ? () => own.apply(this, event.parts) === true && event.preventDefault() : own, event);
      for (const [listener, record] of [...group]) {
        if (event.stopped === 'now') return;
        if (!group.has(listener) || (isEarly !== undefined && record.isEarly !== isEarly)) continue;
        if (record.once) group.delete(listener);
        run(this, listener, event);
      }
    }
  };
}
export class EventTarget {
  constructor() {
    Object.assign(this, events());
  }
}

/** Whether a game waits for an event of a thing: with the function that it puts there for it, or with a listener. */
export const awaits = (target, type) => typeof target['on' + type] === 'function' || target[LISTENS](type);

/** Tells the window of what happens to the canvas: listeners with `capture` before the canvas hears it, others after. */
export const tell = (target, event, isEarly) => target[TELL](event, isEarly);

/** Tells a thing of an event of its own. */
export const fire = (target, type, detail) =>
  target.dispatchEvent(Object.assign(new Event(type), { target, currentTarget: target }, detail));

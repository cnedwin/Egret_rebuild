// SPDX-License-Identifier: Apache-2.0
// The parts of a page that a World3D scene and its input need, for a window
// that is one canvas: events, the canvas, frames, the files that the scene
// packs, and pictures. There is no HTML around the canvas and no network.
// See mod.rs; webgpu.js runs after this and adds navigator.gpu.
(() => {
  'use strict';
  const native = globalThis.EgretWebGPUHost, desktop = globalThis.EgretDesktop;
  const missing = what => { throw new DOMException(`${what} is not available in this host`, 'NotSupportedError'); };
  const words = error => globalThis.EgretRuntimeErrors?.text(error) ?? String(error?.stack ?? error);
  const define = (name, value) => Object.defineProperty(globalThis, name, {value, writable: true, configurable: true});

  // ---- Events ------------------------------------------------------------------

  let begin, deliver;
  class Event {
    #type;
    #flags;
    #target = null;
    #current = null;
    #phase = 0;
    #prevented = false;
    #stopped = 0;
    #passive = false;
    #path = [];
    #time = performance.now();
    constructor(type, {bubbles = false, cancelable = false, composed = false} = {}) {
      this.#type = String(type);
      this.#flags = {bubbles: Boolean(bubbles), cancelable: Boolean(cancelable), composed: Boolean(composed)};
    }
    get type() { return this.#type; }
    get target() { return this.#target; }
    get currentTarget() { return this.#current; }
    get eventPhase() { return this.#phase; }
    get bubbles() { return this.#flags.bubbles; }
    get cancelable() { return this.#flags.cancelable; }
    get composed() { return this.#flags.composed; }
    get defaultPrevented() { return this.#prevented; }
    get timeStamp() { return this.#time; }
    get isTrusted() { return false; }
    preventDefault() { if (this.#flags.cancelable && !this.#passive) this.#prevented = true; }
    stopPropagation() { this.#stopped = Math.max(this.#stopped, 1); }
    stopImmediatePropagation() { this.#stopped = 2; }
    composedPath() { return this.#phase ? [...this.#path] : []; }
    static {
      begin = (event, target, path) => {
        if (event.#phase) throw new DOMException('The event is being dispatched', 'InvalidStateError');
        event.#target = target;
        event.#path = path;
        event.#stopped = 0;
      };
      // Runs the listeners of one target and counts them.
      deliver = (event, current, phase, listeners) => {
        if (event.#stopped > 0) return 0;
        let count = 0;
        event.#current = current;
        event.#phase = phase;
        for (const entry of [...listeners]) {
          if (event.#stopped === 2) break;
          if (entry.type !== event.#type || entry.removed || (phase === 1 && !entry.capture) || (phase === 3 && entry.capture)) continue;
          if (entry.once) removeListener(current, entry);
          event.#passive = entry.passive;
          count++;
          try {
            if (typeof entry.listener === 'function') entry.listener.call(current, event);
            else entry.listener.handleEvent(event);
          } catch (error) { report(error); }
          event.#passive = false;
        }
        const handler = phase !== 1 && event.#stopped < 2 ? current[`on${event.#type}`] : undefined;
        if (typeof handler === 'function') {
          count++;
          try {
            // `window.onerror` has parameters of its own, and says with true what others say with false.
            const answer = event instanceof ErrorEvent && current === window
              ? handler.call(current, event.message, '', 0, 0, event.error) === true : handler.call(current, event) === false;
            if (answer) event.preventDefault();
          } catch (error) { report(error); }
        }
        event.#current = null;
        event.#phase = 0;
        return count;
      };
    }
  }
  const listeners = new WeakMap();
  const listenersOf = target => {
    let list = listeners.get(target);
    if (!list) listeners.set(target, list = []);
    return list;
  };
  function removeListener(target, entry) {
    const list = listenersOf(target), at = list.indexOf(entry);
    if (at >= 0) list.splice(at, 1);
    entry.removed = true;
  }
  /** What an event goes through above a target, the nearest first. */
  const above = target => target === window ? [] : target === document ? [window]
    : target instanceof Node && target.isConnected ? [...(target === document.body ? [] : [document.body]), document, window] : [];
  /** Dispatches an event and counts the listeners that heard it. */
  function send(target, event, local = false) {
    const path = local ? [target] : [target, ...above(target)];
    begin(event, target, path);
    let heard = 0;
    for (let at = path.length - 1; at > 0; at--) heard += deliver(event, path[at], 1, listenersOf(path[at]));
    heard += deliver(event, target, 2, listenersOf(target));
    if (event.bubbles) for (let at = 1; at < path.length; at++) heard += deliver(event, path[at], 3, listenersOf(path[at]));
    return heard;
  }
  class EventTarget {
    addEventListener(type, listener, options = false) {
      if (listener === null || listener === undefined) return;
      if (typeof listener !== 'function' && typeof listener !== 'object') throw TypeError('A listener is a function or an object');
      const {capture = false, once = false, passive = false, signal} = typeof options === 'object' && options ? options : {capture: Boolean(options)};
      if (signal?.aborted) return;
      const target = this ?? globalThis, list = listenersOf(target);
      if (list.some(entry => entry.type === String(type) && entry.listener === listener && entry.capture === Boolean(capture))) return;
      const entry = {type: String(type), listener, capture: Boolean(capture), once: Boolean(once), passive: Boolean(passive), removed: false};
      list.push(entry);
      signal?.addEventListener('abort', () => removeListener(target, entry));
    }
    removeEventListener(type, listener, options = false) {
      const capture = Boolean(typeof options === 'object' && options ? options.capture : options), target = this ?? globalThis;
      const entry = listenersOf(target).find(entry => entry.type === String(type) && entry.listener === listener && entry.capture === capture);
      if (entry) removeListener(target, entry);
    }
    dispatchEvent(event) {
      if (!(event instanceof Event)) throw TypeError('Expected an Event');
      send(this ?? globalThis, event);
      return !event.defaultPrevented;
    }
  }

  /** An event class with the given members, read from what it is made with. */
  function eventClass(name, base, members) {
    const type = {[name]: class extends base {
      #values = {};
      constructor(type, init = {}) {
        super(type, init);
        for (const member in members) this.#values[member] = init[member] === undefined ? members[member] : init[member];
      }
      static {
        for (const member in members)
          Object.defineProperty(this.prototype, member, {configurable: true, enumerable: true, get() { return this.#values[member]; }});
      }
    }}[name];
    return type;
  }
  const modifiers = {altKey: false, ctrlKey: false, metaKey: false, shiftKey: false};
  const CustomEvent = eventClass('CustomEvent', Event, {detail: null});
  const ErrorEvent = eventClass('ErrorEvent', Event, {message: '', error: null});
  const UIEvent = eventClass('UIEvent', Event, {view: null, detail: 0});
  const FocusEvent = eventClass('FocusEvent', UIEvent, {relatedTarget: null});
  const MouseEvent = eventClass('MouseEvent', UIEvent, {...modifiers, clientX: 0, clientY: 0, pageX: 0, pageY: 0, x: 0, y: 0, offsetX: 0, offsetY: 0,
    screenX: 0, screenY: 0, movementX: 0, movementY: 0, button: 0, buttons: 0, relatedTarget: null});
  const PointerEvent = eventClass('PointerEvent', MouseEvent, {pointerId: 0, pointerType: '', isPrimary: false, width: 1, height: 1, pressure: 0,
    tangentialPressure: 0, tiltX: 0, tiltY: 0, twist: 0});
  PointerEvent.prototype.getCoalescedEvents = function getCoalescedEvents() { return []; };
  const WheelEvent = eventClass('WheelEvent', MouseEvent, {deltaX: 0, deltaY: 0, deltaZ: 0, deltaMode: 0});
  const KeyboardEvent = eventClass('KeyboardEvent', UIEvent, {...modifiers, code: '', key: '', location: 0, repeat: false, isComposing: false});
  const CompositionEvent = eventClass('CompositionEvent', UIEvent, {data: '', selectionStart: 0, selectionEnd: 0});
  const InputEvent = eventClass('InputEvent', UIEvent, {data: null, inputType: '', isComposing: false});
  const MediaQueryListEvent = eventClass('MediaQueryListEvent', Event, {matches: false, media: ''});

  /** An error that no one caught ends the run, unless the page takes it. */
  function report(error) {
    const event = new ErrorEvent('error', {error, message: String(error?.message ?? error), cancelable: true});
    let taken = false;
    try { taken = send(window, event) > 0 && event.defaultPrevented; } catch { /* The first error is the one to tell. */ }
    if (!taken) desktop.fail(words(error));
  }

  // ---- The document -----------------------------------------------------------------

  let size = {width: 960, height: 540, density: 1}, document;
  // The only siblings on this page are the game and one transparent UI.
  let overlay;
  const overlays = new WeakSet();
  const onPage = node => node === canvas || (overlay !== undefined && node === overlay.canvas);
  function openEgretOverlay() {
    if (overlay) throw new DOMException('An overlay is already open', 'InvalidStateError');
    const device = native.canvasDevice?.(canvas);
    if (!device) throw new DOMException('Configure the main WebGPU canvas first', 'InvalidStateError');
    const surface = new HTMLCanvasElement('canvas');
    overlays.add(surface);
    surface.width = canvas.width;
    surface.height = canvas.height;
    surface.tabIndex = 0;
    let pick = () => false, closing = false;
    const owner = Object.freeze({
      canvas: surface, device,
      get hitTest() { return pick; },
      set hitTest(test) {
        if (typeof test !== 'function') throw TypeError('Overlay hitTest must be a function');
        if (overlay === owner && !closing) pick = test;
      },
      dispose() {
        if (overlay !== owner || closing) return;
        closing = true;
        pick = () => false;
        try {
          releaseOverlay(surface);
        } finally {
          overlay = undefined;
          native.releaseOverlayContext(surface);
        }
      }
    });
    Object.defineProperty(surface, 'egretOverlayDevice', {get: () => overlay?.canvas === surface ? overlay.device : undefined});
    return overlay = owner;
  }
  class DOMRectReadOnly {
    #width;
    #height;
    constructor(width, height) { this.#width = width; this.#height = height; }
    get x() { return 0; }
    get y() { return 0; }
    get left() { return 0; }
    get top() { return 0; }
    get width() { return this.#width; }
    get height() { return this.#height; }
    get right() { return this.#width; }
    get bottom() { return this.#height; }
    toJSON() { return {x: 0, y: 0, left: 0, top: 0, width: this.width, height: this.height, right: this.width, bottom: this.height}; }
  }
  class Window extends EventTarget {}
  class Node extends EventTarget {
    get ownerDocument() { return this === document ? null : document; }
    get isConnected() { return this === document || this === document.body || onPage(this); }
    get parentNode() { return onPage(this) ? document.body : this === document.body ? document : null; }
    get parentElement() { return onPage(this) ? document.body : null; }
    get nodeType() { return this === document ? 9 : 1; }
    contains(other) { return other === this || (this === document && other?.isConnected) || (this === document.body && onPage(other)); }
    getRootNode() { return this.isConnected ? document : this; }
  }
  // Inline values are empty until set. A computed value also describes the
  // untransformed, borderless rectangle used by the browser input adapter.
  const properties = Symbol('properties'), computedFor = Symbol('element');
  const defaults = {transform: 'none', rotate: 'none', perspective: 'none', scale: 'none', zoom: '1', 'object-fit': 'fill'};
  class CSSStyleDeclaration {
    [properties] = new Map();
    constructor(element) { this[computedFor] = element; }
    getPropertyValue(name) {
      const key = String(name), element = this[computedFor];
      if (!element) return this[properties].get(key)?.[0] ?? '';
      const given = element.style.getPropertyValue(key);
      if (given) return given;
      if (key === 'width' || key === 'height') return element.getBoundingClientRect()[key] + 'px';
      if (/^(padding-(top|right|bottom|left)|border-(top|right|bottom|left)-width)$/.test(key)) return '0px';
      return Object.hasOwn(defaults, key) ? defaults[key] : '';
    }
    getPropertyPriority(name) { return this[properties].get(String(name))?.[1] ?? ''; }
    setProperty(name, value, priority = '') {
      if (value === '' || value === null) this[properties].delete(String(name));
      else this[properties].set(String(name), [String(value), String(priority)]);
      if (name === 'cursor') desktop.setCursor(this.getPropertyValue('cursor') || 'auto');
    }
    removeProperty(name) {
      const before = this.getPropertyValue(name);
      this.setProperty(name, '');
      return before;
    }
  }
  // `style.touchAction = 'none'` is `setProperty('touch-action', 'none')`.
  const styleOf = element => new Proxy(new CSSStyleDeclaration(element), {
    get(style, name) {
      if (typeof name === 'symbol' || name in style) {
        const value = style[name];
        return typeof value === 'function' ? value.bind(style) : value;
      }
      return style.getPropertyValue(name.replace(/[A-Z]/g, letter => `-${letter.toLowerCase()}`));
    },
    set(style, name, value) {
      style.setProperty(String(name).replace(/[A-Z]/g, letter => `-${letter.toLowerCase()}`), value);
      return true;
    }
  });
  class Element extends Node {
    #attributes = new Map();
    #name;
    constructor(name) {
      super();
      this.#name = name;
    }
    get tagName() { return this.#name.toUpperCase(); }
    get localName() { return this.#name; }
    get id() { return this.getAttribute('id') ?? ''; }
    set id(value) { this.setAttribute('id', value); }
    getAttribute(name) { return this.#attributes.get(String(name).toLowerCase()) ?? null; }
    hasAttribute(name) { return this.#attributes.has(String(name).toLowerCase()); }
    setAttribute(name, value) { this.#attributes.set(String(name).toLowerCase(), String(value)); }
    removeAttribute(name) { this.#attributes.delete(String(name).toLowerCase()); }
    get clientWidth() { return this.isConnected ? Math.round(size.width) : 0; }
    get clientHeight() { return this.isConnected ? Math.round(size.height) : 0; }
    get clientLeft() { return 0; }
    get clientTop() { return 0; }
    getBoundingClientRect() {
      const [width, height] = this.isConnected ? [size.width, size.height] : [0, 0];
      return new DOMRectReadOnly(width, height);
    }
    setPointerCapture(id) {
      if (!pressed.has(id) || !this.isConnected || (overlay && pressed.get(id) !== this))
        throw new DOMException('No such pointer is down on this canvas', 'NotFoundError');
      const before = captures.get(id);
      if (before === this) return;
      captures.set(id, this);
      if (before) send(before, new PointerEvent('lostpointercapture', {pointerId: id, bubbles: true}));
      send(this, new PointerEvent('gotpointercapture', {pointerId: id, bubbles: true}));
    }
    hasPointerCapture(id) { return captures.get(id) === this; }
    releasePointerCapture(id) {
      if (captures.get(id) !== this) return;
      captures.delete(id);
      send(this, new PointerEvent('lostpointercapture', {pointerId: id, bubbles: true}));
    }
  }
  class HTMLElement extends Element {
    #style = styleOf();
    get style() { return this.#style; }
    dataset = {};
    hidden = false;
    get tabIndex() { return Number(this.getAttribute('tabindex') ?? -1); }
    set tabIndex(value) { this.setAttribute('tabindex', Math.trunc(Number(value)) || 0); }
    get offsetWidth() { return this.clientWidth; }
    get offsetHeight() { return this.clientHeight; }
    focus() { if (this === document.body || (this.isConnected && this.hasAttribute('tabindex'))) focus(this); }
    blur() { if (document.activeElement === this) focus(document.body); }
    remove() { if (this.isConnected) missing('Taking the canvas out of the page'); }
  }
  class HTMLCanvasElement extends HTMLElement {
    #width = 300;
    #height = 150;
    #context = null;
    get width() { return this.#width; }
    set width(value) {
      const width = side(value, 300);
      if (this !== canvas && !overlays.has(this)) native.canvas2d?.resize(this, width, this.#height);
      this.#width = width;
      this.#context?.expire();
    }
    get height() { return this.#height; }
    set height(value) {
      const height = side(value, 150);
      if (this !== canvas && !overlays.has(this)) native.canvas2d?.resize(this, this.#width, height);
      this.#height = height;
      this.#context?.expire();
    }
    /** Keep the main canvas on WebGPU. A detached surface can hold a text label. */
    getContext(kind, options) {
      if (overlays.has(this)) {
        if (this !== overlay?.canvas || kind !== 'webgpu') return null;
        return this.#context ??= native.overlayContextFor(this, overlay.device);
      }
      if (kind === '2d' && this !== canvas) return native.canvas2d?.context(this, options) ?? null;
      if (kind !== 'webgpu' || (this !== canvas && native.canvas2d?.pixels(this))) return null;
      if (this !== canvas) missing('WebGPU on a canvas other than that of the page');
      return this.#context ??= native.contextFor(this);
    }
    requestFullscreen() { return changeFullscreen(this, true); }
    /** Place the caret in CSS pixels, or pass null to end this field. */
    setTextInput(caret) {
      if (!onPage(this) || typeof desktop.textInput !== 'function') missing('Text input on a detached canvas');
      if (caret === null) {
        if (fieldTarget === this) endInput();
        return;
      }
      if (active !== this || !focused || hidden) throw new DOMException('Text input needs focus', 'InvalidStateError');
      const {x, y, width, height} = caret;
      if (![x, y, width, height].every(Number.isFinite) || width <= 0 || height <= 0)
        throw TypeError('Text input needs a finite caret with positive width and height');
      if (!field) field = nextField = nextField === 0x7fffffff ? 1 : nextField + 1;
      fieldTarget = this;
      desktop.textInput(field, x, y, width, height);
    }
    async requestPointerLock() {
      if (this === canvas && locked) return;
      const allowed = this === canvas && focused && !hidden && !escaped;
      const grabbed = allowed && native.pointerLock?.(true);
      if (!grabbed) {
        send(document, new Event('pointerlockerror'));
        if (grabbed === undefined) throw new DOMException('Pointer lock needs a window', 'NotSupportedError');
        throw new DOMException('The window did not grant pointer lock', 'NotAllowedError');
      }
      locked = true;
      if (overlay && pressed.get(MOUSE) === overlay.canvas) cancelPress(MOUSE, overlay.canvas);
      if (overlay && active === overlay.canvas) focus(canvas);
      send(document, new Event('pointerlockchange'));
    }
  }
  const side = (value, fallback) => {
    const number = Math.trunc(Number(value));
    return number >= 0 && number <= 0x7fffffff ? number : fallback;
  };
  // A game draws its own fields. Moving the same caret keeps the same
  // session, whereas a late commit after closing one must never reach another.
  let field = 0, nextField = 0, composing = false, fieldTarget;
  const typingEvent = {bubbles: true, composed: true};
  function composition(type, data, selectionStart = 0, selectionEnd = 0, target = fieldTarget) {
    return send(target, new CompositionEvent(type, {...typingEvent, data, selectionStart, selectionEnd, view: window}), target !== canvas);
  }
  function endInput() {
    if (!field) return;
    const target = fieldTarget;
    fieldTarget = undefined;
    field = 0;
    desktop.textInput(0, 0, 0, 0, 0);
    if (composing) {
      composing = false;
      composition('compositionend', '', 0, 0, target);
    }
  }
  function compose(id, kind, text, start, end) {
    if (!field || id !== field || active !== fieldTarget || !focused || hidden) return false;
    let heard = 0;
    if (kind === 'held' && text) {
      if (!composing) {
        composing = true;
        heard += composition('compositionstart', '');
      }
      if (field === id) heard += composition('compositionupdate', text, start, end);
    } else if (kind === 'typed' || kind === 'held') {
      if (composing) {
        composing = false;
        heard += composition('compositionend', text);
      }
      // Preedit, including cancellation, never inserts text. A listener
      // may also have ended the field during compositionend or beforeinput.
      if (kind === 'typed' && text && id === field) {
        const init = {...typingEvent, data: text, inputType: 'insertText', view: window};
        const before = new InputEvent('beforeinput', {...init, cancelable: true});
        heard += send(fieldTarget, before, fieldTarget !== canvas);
        if (!before.defaultPrevented && id === field) heard += send(fieldTarget, new InputEvent('input', init), fieldTarget !== canvas);
      }
    }
    return heard > 0;
  }

  let active;
  function focus(element) {
    const before = active;
    if (before === element) return;
    active = element;
    if (before === fieldTarget) endInput();
    if (before && before !== document.body) {
      send(before, new FocusEvent('blur', {relatedTarget: element}));
      send(before, new FocusEvent('focusout', {relatedTarget: element, bubbles: true}));
    }
    if (element === document.body) return;
    send(element, new FocusEvent('focus', {relatedTarget: before}));
    send(element, new FocusEvent('focusin', {relatedTarget: before, bubbles: true}));
  }
  let hidden = false, focused = native.initialFocus ?? true, locked = false, escaped = false;
  // The main window is the one canvas. Report the mode the window manager
  // actually chose, including a change made outside the game.
  let fullscreen = false, switching = null, escaping = false;
  function readFullscreen() {
    const now = native.fullscreen?.() === true;
    if (now !== fullscreen) {
      fullscreen = now;
      send(canvas, new Event('fullscreenchange', {bubbles: true}));
    }
    return now;
  }
  async function changeFullscreen(target, enter) {
    const deny = (message, name) => {
      send(target === canvas ? canvas : document, new Event('fullscreenerror', {bubbles: true}));
      throw new DOMException(message, name);
    };
    if (enter && (target !== canvas || hidden || !focused || escaping))
      deny('Only the focused window can enter fullscreen', 'NotAllowedError');
    if (switching?.enter === enter) return switching.done;
    if (!switching && fullscreen === enter) return;
    const accepted = native.fullscreen?.(enter);
    if (accepted === undefined) deny('Fullscreen needs a window', 'NotSupportedError');
    if (!accepted) deny('The window refused fullscreen', 'NotAllowedError');
    const request = {enter};
    switching = request;
    // Wayland, for example, reports the new mode only after a configure.
    // Poll just during the transition, not once per animation frame.
    request.done = (async () => {
      try {
        for (let attempt = 0; switching === request; attempt++) {
          if (readFullscreen() === enter) return;
          if (attempt >= 100) deny('The window did not change its mode', 'TimeoutError');
          await new Promise(resolve => setTimeout(resolve, 20));
        }
        throw new DOMException('Fullscreen request superseded', 'AbortError');
      } finally {
        if (switching === request) switching = null;
      }
    })();
    return request.done;
  }
  class Document extends Node {
    body = new HTMLElement('body');
    title = '';
    readyState = 'complete';
    get pointerLockElement() { return locked ? canvas : null; }
    get fullscreenElement() { return fullscreen ? canvas : null; }
    get fullscreenEnabled() { return native.fullscreen?.() !== undefined; }
    exitFullscreen() { return changeFullscreen(canvas, false); }
    get fonts() { return native.canvas2d?.fonts; }
    openEgretOverlay() { return openEgretOverlay(); }
    get documentElement() { return this.body; }
    get defaultView() { return window; }
    get activeElement() { return active; }
    get hidden() { return hidden; }
    get visibilityState() { return hidden ? 'hidden' : 'visible'; }
    get baseURI() { return location.href; }
    hasFocus() { return focused && !hidden; }
    exitPointerLock() {
      if (!locked) return;
      native.pointerLock(false);
      locked = false;
      resetMovement = true;
      send(document, new Event('pointerlockchange'));
    }
    createElement(name) {
      const tag = String(name).toLowerCase();
      if (tag === 'canvas') return new HTMLCanvasElement(tag);
      return missing(`document.createElement('${tag}'): the window is one canvas, and HTML`);
    }
    querySelector(selector) { return ['canvas', `#${canvas.id}`].includes(selector) ? canvas : selector === 'body' ? this.body : null; }
    querySelectorAll(selector) { return [this.querySelector(selector)].filter(Boolean); }
    getElementById(id) { return id !== '' && canvas.id === id ? canvas : null; }
  }

  const window = Object.setPrototypeOf(globalThis, Window.prototype);
  let canvas = null;
  document = new Document();
  active = document.body;
  canvas = new HTMLCanvasElement('canvas');
  canvas.id = 'game';
  canvas.tabIndex = 0;
  // Nothing else in the window could have the keys.
  active = canvas;

  // ---- The window --------------------------------------------------------------------------

  const queries = [];
  /** The few questions that a renderer or a game asks of a computer with a mouse. */
  function answers(query) {
    const [, name, value] = /^\(\s*([a-z-]+)\s*(?::\s*([^)]+?)\s*)?\)$/.exec(query) ?? [];
    if (name === 'resolution') return Math.abs(parseFloat(value) - size.density) < 0.001;
    if (name === 'pointer' || name === 'any-pointer') return value === undefined || value === 'fine';
    if (name === 'hover' || name === 'any-hover') return value === undefined || value === 'hover';
    if (name === 'orientation') return value === (size.width >= size.height ? 'landscape' : 'portrait');
    if (name === 'prefers-reduced-motion' || name === 'prefers-contrast') return value === 'no-preference';
    return name === 'prefers-color-scheme' && value === 'light';
  }
  class MediaQueryList extends EventTarget {
    onchange = null;
    #matches;
    constructor(media) {
      super();
      this.media = String(media);
      this.#matches = answers(this.media);
      queries.push(new WeakRef(this));
    }
    get matches() { return this.#matches; }
    addListener(listener) { this.addEventListener('change', listener); }
    removeListener(listener) { this.removeEventListener('change', listener); }
    /** @internal */
    review() {
      const matches = answers(this.media);
      if (matches === this.#matches) return;
      this.#matches = matches;
      send(this, new MediaQueryListEvent('change', {matches, media: this.media}));
    }
  }
  const observers = new Set();
  class ResizeObserver {
    #callback;
    #targets = new Set();
    constructor(callback) { this.#callback = callback; }
    observe(target) {
      this.#targets.add(target);
      observers.add(this);
      queueMicrotask(() => this.notify([target]));
    }
    unobserve(target) { this.#targets.delete(target); }
    disconnect() {
      this.#targets.clear();
      observers.delete(this);
    }
    /** @internal */
    notify(targets = [...this.#targets]) {
      const entries = targets.filter(target => this.#targets.has(target)).map(target => {
        const contentRect = target.getBoundingClientRect(), box = [{inlineSize: contentRect.width, blockSize: contentRect.height}];
        return {target, contentRect, contentBoxSize: box, borderBoxSize: box,
          devicePixelContentBoxSize: [{inlineSize: Math.round(contentRect.width * size.density), blockSize: Math.round(contentRect.height * size.density)}]};
      });
      if (entries.length) this.#callback(entries, this);
    }
  }

  // The callbacks of the next frame, and those of the one that runs now.
  let frames = new Map(), running = null, sequence = 0;
  const requestAnimationFrame = callback => {
    if (typeof callback !== 'function') throw TypeError('A frame needs a callback');
    frames.set(++sequence, callback);
    return sequence;
  };
  const cancelAnimationFrame = id => {
    frames.delete(id);
    running?.delete(id);
  };
  const intervals = new Map(), clearHostTimeout = clearTimeout;
  const setInterval = (callback, delay = 0, ...values) => {
    // Below zero, where no timeout has its number.
    const id = -++sequence;
    const again = () => {
      intervals.set(id, setTimeout(again, delay));
      callback(...values);
    };
    intervals.set(id, setTimeout(again, delay));
    return id;
  };
  /** Clears a timer of either kind, by either name, as a page does. */
  const clearTimer = id => {
    clearHostTimeout(intervals.get(id) ?? id);
    intervals.delete(id);
  };

  // ---- Addresses and files --------------------------------------------------------------------

  const encoded = value => value.replace(/[^\x21\x23-\x3b\x3d\x3f-\x5f\x61-\x7a\x7c\x7e]/gu, part => encodeURIComponent(part));
  /** Text without its percent signs, except where they stand for nothing. */
  const decoded = text => text.replace(/(?:%[0-9a-f]{2})+/gi, part => {
    try { return decodeURIComponent(part); } catch { return part; }
  });
  class URLSearchParams {
    #pairs = [];
    #changed;
    constructor(init = '', changed = () => {}) {
      if (typeof init === 'string') {
        for (const part of init.replace(/^\?/, '').split('&')) {
          if (part === '') continue;
          const at = part.indexOf('='), plain = text => decoded(text.replaceAll('+', ' '));
          this.#pairs.push(at < 0 ? [plain(part), ''] : [plain(part.slice(0, at)), plain(part.slice(at + 1))]);
        }
      } else for (const [name, value] of typeof init[Symbol.iterator] === 'function' ? init : Object.entries(init)) this.#pairs.push([String(name), String(value)]);
      this.#changed = changed;
    }
    get(name) { return this.#pairs.find(pair => pair[0] === String(name))?.[1] ?? null; }
    getAll(name) { return this.#pairs.filter(pair => pair[0] === String(name)).map(pair => pair[1]); }
    has(name) { return this.#pairs.some(pair => pair[0] === String(name)); }
    append(name, value) { this.#pairs.push([String(name), String(value)]); this.#changed(this.toString()); }
    delete(name) { this.#pairs = this.#pairs.filter(pair => pair[0] !== String(name)); this.#changed(this.toString()); }
    set(name, value) {
      const at = this.#pairs.findIndex(pair => pair[0] === String(name));
      if (at < 0) this.#pairs.push([String(name), String(value)]);
      else {
        this.#pairs[at][1] = String(value);
        this.#pairs = this.#pairs.filter((pair, place) => place <= at || pair[0] !== String(name));
      }
      this.#changed(this.toString());
    }
    forEach(callback) { for (const [name, value] of this.#pairs) callback(value, name, this); }
    [Symbol.iterator]() { return this.#pairs.map(pair => [...pair])[Symbol.iterator](); }
    entries() { return this[Symbol.iterator](); }
    toString() { return this.#pairs.map(pair => pair.map(part => encodeURIComponent(part).replaceAll('%20', '+')).join('=')).join('&'); }
  }
  const objects = new Map();
  /** An address, as far as the names of files need one. */
  class URL {
    #parts;
    constructor(address, base) {
      const text = String(address).trim(), whole = /^([a-z][a-z0-9+.-]*):(?:\/\/([^/?#]*))?([^?#]*)(\?[^#]*)?(#.*)?$/i.exec(text);
      if (whole) this.#parts = {protocol: `${whole[1].toLowerCase()}:`, host: whole[2], path: whole[3], search: whole[4] ?? '', hash: whole[5] ?? ''};
      else {
        if (base === undefined) throw TypeError(`Invalid URL: ${text}`);
        const {protocol, host, path, search} = new URL(base).#parts;
        const [, authority, name, query, hash] = /^(?:\/\/([^/?#]*))?([^?#]*)(\?[^#]*)?(#.*)?$/.exec(text);
        if (host === undefined) throw TypeError(`Invalid URL: ${text} against ${base}`);
        this.#parts = {protocol, host: authority ?? host, hash: hash ?? '', search: query ?? (name === '' && authority === undefined ? search : ''),
          path: authority !== undefined || name.startsWith('/') ? name : name === '' ? path : path.slice(0, path.lastIndexOf('/') + 1) + name};
      }
      const parts = this.#parts;
      if (parts.host === undefined) return;
      const kept = [], names = parts.path.split('/').slice(1);
      names.forEach((name, at) => {
        const step = name.replace(/%2e/gi, '.');
        if (step === '..') kept.pop();
        else if (step !== '.') kept.push(name);
        if ((step === '..' || step === '.') && at === names.length - 1) kept.push('');
      });
      parts.path = encoded(`/${kept.join('/')}`);
      [parts.search, parts.hash, parts.host] = [encoded(parts.search), encoded(parts.hash), parts.host.toLowerCase()];
    }
    get href() {
      const {protocol, host, path, search, hash} = this.#parts;
      return `${protocol}${host === undefined ? '' : `//${host}`}${path}${search}${hash}`;
    }
    get protocol() { return this.#parts.protocol; }
    get host() { return this.#parts.host ?? ''; }
    get hostname() { return this.host.replace(/:\d+$/, ''); }
    get port() { return /:(\d+)$/.exec(this.host)?.[1] ?? ''; }
    get origin() { return this.#parts.host === undefined ? 'null' : `${this.protocol}//${this.host}`; }
    get pathname() { return this.#parts.path; }
    set pathname(value) { this.#parts.path = encoded(value.startsWith('/') ? value : `/${value}`); }
    get search() { return this.#parts.search === '?' ? '' : this.#parts.search; }
    set search(value) { this.#parts.search = value === '' ? '' : encoded(value.startsWith('?') ? value : `?${value}`); }
    get hash() { return this.#parts.hash === '#' ? '' : this.#parts.hash; }
    set hash(value) { this.#parts.hash = value === '' ? '' : encoded(value.startsWith('#') ? value : `#${value}`); }
    get username() { return ''; }
    get password() { return ''; }
    get searchParams() { return new URLSearchParams(this.search, value => { this.search = value; }); }
    toString() { return this.href; }
    toJSON() { return this.href; }
    static canParse(address, base) {
      try { return Boolean(new URL(address, base)); } catch { return false; }
    }
    static createObjectURL(blob) {
      const address = `blob:egret/${++sequence}`;
      objects.set(address, blob);
      return address;
    }
    static revokeObjectURL(address) { objects.delete(address); }
  }

  const bytesOf = part => typeof part === 'string' ? new Uint8Array(native.utf8Encode(part)) : part instanceof Blob ? part.bytes()
    : ArrayBuffer.isView(part) ? new Uint8Array(part.buffer, part.byteOffset, part.byteLength)
    : part instanceof ArrayBuffer ? new Uint8Array(part) : bytesOf(String(part));
  class Blob {
    #bytes;
    #type;
    constructor(parts = [], {type = ''} = {}) {
      const all = [...parts].map(bytesOf);
      this.#bytes = new Uint8Array(all.reduce((sum, bytes) => sum + bytes.length, 0));
      let at = 0;
      for (const bytes of all) {
        this.#bytes.set(bytes, at);
        at += bytes.length;
      }
      this.#type = String(type).toLowerCase();
    }
    get size() { return this.#bytes.length; }
    get type() { return this.#type; }
    /** @internal */
    bytes() { return this.#bytes; }
    async arrayBuffer() { return this.#bytes.slice().buffer; }
    async text() { return native.utf8Decode(this.#bytes, false); }
    slice(start = 0, end = this.size, type = '') { return new Blob([this.#bytes.slice(start, end)], {type}); }
  }
  // Only self-contained, classic Blob scripts run on the desktop worker.
  // Read the source now, so revoking the URL after construction is safe.
  const workers = new Map();
  const MessageEvent = eventClass('MessageEvent', Event, {data: null});
  class Worker extends EventTarget {
    #id;
    onmessage = null;
    onerror = null;
    constructor(url, {type = 'classic'} = {}) {
      super();
      const blob = objects.get(String(url));
      if (!(blob instanceof Blob) || type !== 'classic') missing('Worker without a classic Blob script');
      const source = native.utf8Decode(blob.bytes(), false);
      this.#id = ++sequence;
      native.startWorker(this.#id, source);
      workers.set(this.#id, this);
    }
    postMessage(data, options = []) {
      if (!this.#id) return;
      const transfers = Array.isArray(options) ? options : options.transfer ?? [];
      native.postWorker(this.#id, data, transfers);
    }
    terminate() {
      if (!this.#id) return;
      workers.delete(this.#id);
      native.stopWorker(this.#id);
      this.#id = 0;
    }
  }
  native.workerEvent = (id, ok, value) => {
    const worker = workers.get(id);
    if (!worker) return;
    if (ok) send(worker, new MessageEvent('message', {data: value}));
    else {
      worker.terminate();
      send(worker, new ErrorEvent('error', {message: value, error: Error(value), cancelable: true}));
    }
  };
  // The desktop bootstrap provides AbortController. The streamed texture loader also checks instanceof AbortSignal.
  if (typeof AbortSignal === 'undefined') define('AbortSignal', new AbortController().signal.constructor);
  class Headers {
    #values = new Map();
    constructor(init = {}) { for (const [name, value] of typeof init[Symbol.iterator] === 'function' ? init : Object.entries(init)) this.append(name, value); }
    set(name, value) { this.#values.set(String(name).toLowerCase(), String(value)); }
    append(name, value) { this.set(name, this.has(name) ? this.get(name) + ', ' + value : value); }
    delete(name) { this.#values.delete(String(name).toLowerCase()); }
    get(name) { return this.#values.get(String(name).toLowerCase()) ?? null; }
    has(name) { return this.#values.has(String(name).toLowerCase()); }
    [Symbol.iterator]() { return this.#values[Symbol.iterator](); }
    entries() { return this.#values.entries(); }
    forEach(callback) { this.#values.forEach((value, name) => callback(value, name, this)); }
  }
  let answerWith;
  class Response {
    #bytes;
    #used = false;
    static {
      // An answer that has the bytes to itself, so that it can hand them out as they are.
      answerWith = (bytes, init) => {
        const answer = new Response(null, init);
        answer.#bytes = new Uint8Array(bytes);
        return answer;
      };
    }
    constructor(bytes = null, {status = 200, statusText = '', headers = {}, url = ''} = {}) {
      this.#bytes = bytes === null ? new Uint8Array() : bytesOf(bytes).slice();
      this.status = status;
      this.statusText = statusText;
      this.url = url;
      this.headers = new Headers(headers);
      this.body = null;
      this.type = 'basic';
      this.redirected = false;
    }
    get ok() { return this.status >= 200 && this.status < 300; }
    get bodyUsed() { return this.#used; }
    #take() {
      if (this.#used) throw TypeError('The body was read already');
      this.#used = true;
      return this.#bytes;
    }
    async arrayBuffer() {
      const bytes = this.#take();
      return bytes.byteLength === bytes.buffer.byteLength ? bytes.buffer : bytes.slice().buffer;
    }
    async bytes() { return new Uint8Array(await this.arrayBuffer()); }
    async text() { return native.utf8Decode(this.#take(), false).replace(/^\ufeff/, ''); }
    async json() { return JSON.parse(await this.text()); }
    async blob() { return new Blob([this.#take()], {type: this.headers.get('content-type') ?? ''}); }
    clone() {
      if (this.#used) throw TypeError('The body was read already');
      return new Response(this.#bytes, {status: this.status, statusText: this.statusText, headers: [...this.headers], url: this.url});
    }
  }
  const TYPES = {png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', json: 'application/json', gltf: 'model/gltf+json',
    glb: 'model/gltf-binary', bin: 'application/octet-stream', txt: 'text/plain', ktx2: 'image/ktx2', wasm: 'application/wasm', hdr: 'image/vnd.radiance'};
  /** Reads a file that the scene packs, a `data:` address or a Blob. There is no network here. */
  async function fetch(input, {method = input?.method ?? 'GET', signal = input?.signal, headers = input?.headers} = {}) {
    signal?.throwIfAborted();
    const address = new URL(input?.url ?? input, location.href), {href, protocol} = address;
    if (String(method).toUpperCase() !== 'GET') throw TypeError(`fetch only reads here, not ${method}`);
    if (protocol === 'data:') {
      const comma = href.indexOf(','), type = href.slice(5, comma), data = href.slice(comma + 1);
      const bytes = /;base64$/i.test(type) ? Uint8Array.fromBase64(decodeURIComponent(data)) : bytesOf(decodeURIComponent(data));
      return new Response(bytes, {url: href, headers: {'content-type': type.replace(/;base64$/i, '') || 'text/plain', 'content-length': bytes.length}});
    }
    if (protocol === 'blob:') {
      const blob = objects.get(href);
      if (!blob) throw TypeError(`No such Blob: ${href}`);
      return new Response(blob, {url: href, headers: {'content-type': blob.type, 'content-length': blob.size}});
    }
    if (address.origin !== location.origin) throw TypeError(`Failed to fetch ${href}: this host reads only the files that the scene packs`);
    const name = decoded(address.pathname.slice(1));
    const range = headers === undefined ? null : new Headers(headers).get('range');
    const read = native.wait(ticket => range === null ? native.readAsset(name, ticket) : native.readAsset(name, ticket, range),
      {refuse: message => message === 'NotFoundError' ? null : TypeError(message)});
    let abort;
    const stopped = signal && new Promise((_, reject) => {
      abort = () => reject(signal.reason);
      signal.addEventListener('abort', abort, {once: true});
    });
    try {
      const result = await (stopped ? Promise.race([read, stopped]) : read);
      signal?.throwIfAborted();
      const type = TYPES[name.slice(name.lastIndexOf('.') + 1).toLowerCase()] ?? 'application/octet-stream';
      if (range === null) return answerWith(result, {url: href, headers: {'content-type': type, 'content-length': result.byteLength}});
      // Only the requested bytes crossed from the host. A single satisfiable range is never empty.
      const [size, start, bytes] = result, count = bytes.byteLength;
      return answerWith(bytes, {url: href, status: count ? 206 : 416, statusText: count ? 'Partial Content' : 'Range Not Satisfiable',
        headers: {'accept-ranges': 'bytes', 'content-type': type, 'content-length': count,
          'content-range': count ? `bytes ${start}-${start + count - 1}/${size}` : `bytes */${size}`}});
    } catch (error) {
      signal?.throwIfAborted();
      if (error !== null) throw error;
      return new Response(null, {url: href, status: 404, statusText: 'Not Found'});
    } finally {
      if (abort) signal.removeEventListener('abort', abort);
    }
  }

  // ---- Text and pictures ----------------------------------------------------------------------------

  class TextDecoder {
    #fatal;
    #keepsMark;
    constructor(label = 'utf-8', {fatal = false, ignoreBOM = false} = {}) {
      if (!['utf-8', 'utf8'].includes(String(label).toLowerCase())) missing(`TextDecoder for '${label}'`);
      this.#fatal = Boolean(fatal);
      this.#keepsMark = Boolean(ignoreBOM);
    }
    get encoding() { return 'utf-8'; }
    get fatal() { return this.#fatal; }
    decode(data = new Uint8Array(), {stream = false} = {}) {
      if (stream) missing('TextDecoder.decode by parts');
      const text = native.utf8Decode(data, this.#fatal);
      return this.#keepsMark ? text : text.replace(/^\ufeff/, '');
    }
  }
  class TextEncoder {
    get encoding() { return 'utf-8'; }
    encode(text = '') { return new Uint8Array(native.utf8Encode(String(text))); }
  }
  let pixelsOf;
  class ImageBitmap {
    #pixels;
    #size;
    constructor(key, width, height, pixels) {
      if (key !== native) throw TypeError('Illegal constructor');
      this.#size = [width, height];
      this.#pixels = pixels;
    }
    static { pixelsOf = value => typeof value === 'object' && value !== null && #pixels in value ? value.#pixels ?? closed() : undefined; }
    get width() { return this.#pixels ? this.#size[0] : 0; }
    get height() { return this.#pixels ? this.#size[1] : 0; }
    close() { this.#pixels = null; }
  }
  const closed = () => { throw new DOMException('The ImageBitmap was closed', 'InvalidStateError'); };
  native.pixelsOf = source => pixelsOf(source) ?? native.canvas2d?.pixels(source);
  native.canvasBitmap = (width, height, data) => new ImageBitmap(native, width, height, data);
  /** Decodes a PNG or JPEG picture. Its colours stay as they are in the file, and are not multiplied by the alpha. */
  async function createImageBitmap(source, ...rest) {
    const options = typeof rest[0] === 'object' && rest[0] !== null ? rest[0] : {};
    if (rest.length > 1 || options.resizeWidth !== undefined || options.resizeHeight !== undefined) missing('createImageBitmap with a part or another size');
    const {imageOrientation = 'from-image', premultiplyAlpha = 'default'} = options;
    if (premultiplyAlpha === 'premultiply') missing("createImageBitmap with premultiplyAlpha 'premultiply'");
    const data = native.canvas2d?.pixels(source);
    if (data) {
      if (!data.length) throw new DOMException('Empty canvas', 'InvalidStateError');
      if (imageOrientation === 'flipY') missing('ImageBitmap flipY on a text canvas');
      return native.canvasBitmap(source.width, source.height, data.slice());
    }
    if (!(source instanceof Blob)) missing(`createImageBitmap from ${source?.constructor?.name ?? String(source)}`);
    const [width, height, pixels] = await native.wait(ticket => native.decodePicture(source.bytes(), ticket, imageOrientation === 'flipY'),
      {refuse: message => new DOMException(message, 'InvalidStateError')});
    return new ImageBitmap(native, width, height, new Uint8Array(pixels));
  }

  // ---- Input --------------------------------------------------------------------------------------------

  // A press belongs to one canvas for its whole life, including its final
  // release. A click additionally requires the same canvas under both ends.
  const pressed = new Map(), captures = new Map(), editingKeys = new Map(), gameKeys = new Map();
  const MOUSE = 1;
  let last = null, lastTarget = null, clicked = false, mouseButtons = 0, resetMovement = false;
  const held = bits => ({shiftKey: (bits & 1) !== 0, ctrlKey: (bits & 2) !== 0, altKey: (bits & 4) !== 0, metaKey: (bits & 8) !== 0});
  /** A place in the window, as a page gives one: in points. */
  function placeOf(x, y, width, height) {
    const at = [x / width * size.width, y / height * size.height];
    return {clientX: at[0], clientY: at[1], pageX: at[0], pageY: at[1], x: at[0], y: at[1], offsetX: at[0], offsetY: at[1], screenX: at[0], screenY: at[1]};
  }
  function pick(init) {
    const layer = overlay;
    if (!layer || (locked && init.pointerType !== 'touch')) return canvas;
    try {
      return layer.hitTest(init.clientX, init.clientY) ? layer.canvas : canvas;
    } catch (error) {
      report(error);
      return layer.canvas;
    }
  }
  function pointer(type, init, target) {
    const id = init.pointerId, down = type === 'pointerdown', over = type === 'pointerup' || type === 'pointercancel';
    if (down) pressed.set(id, target);
    if (over) pressed.delete(id);
    const event = new PointerEvent(type, {bubbles: type !== 'pointerleave' && type !== 'pointerenter', cancelable: type !== 'pointercancel', composed: true, view: window, ...init});
    const local = target !== canvas && (type === 'click' || type === 'contextmenu');
    const heard = onPage(target) ? send(target, event, local) : 0;
    if (over) captures.get(id)?.releasePointerCapture(id);
    return [heard, event];
  }
  function cancelPress(id, target) {
    if (id === MOUSE) clicked = false;
    pointer('pointercancel', {pointerId: id, pointerType: id === MOUSE ? 'mouse' : 'touch'}, target);
  }
  function releaseOverlay(surface) {
    for (const [id, target] of [...pressed]) {
      if (target === surface) cancelPress(id, target);
    }
    if (lastTarget === surface) lastTarget = last = null;
    for (const [key, target] of editingKeys) if (target === surface) editingKeys.set(key, null);
    for (const [key, target] of gameKeys) if (target === surface) gameKeys.set(key, canvas);
    if (active === surface) focus(canvas);
  }
  const mouse = (type, init, target) => onPage(target)
    ? send(target, new MouseEvent(type, {bubbles: true, cancelable: true, composed: true, view: window, ...init}))
    : 0;
  function crossed(types, init, target) {
    let heard = 0;
    for (const type of types) heard += pointer('pointer' + type, init, target)[0] + mouse('mouse' + type, init, target);
    return heard;
  }

  const scene = {
    compose,
    /** The mouse. A button beside one that is down already is a move with that button, as in a page. */
    pointer(kind, x, y, width, height, button, buttons, bits, relative) {
      if (locked && !relative && (kind === 'move' || kind === 'leave')) return false;
      if (kind === 'down') escaped = escaping = false;
      mouseButtons = buttons;
      const place = locked ? last ?? placeOf(1, 1, 2, 2) : placeOf(x, y, width, height), pressure = buttons ? 0.5 : 0;
      const movement = relative ?? (last && !locked && !resetMovement ? {movementX: place.clientX - last.clientX, movementY: place.clientY - last.clientY} : {});
      if (kind === 'move') resetMovement = false;
      const init = {...place, ...movement, ...held(bits), pointerId: MOUSE, pointerType: 'mouse', isPrimary: true, button, buttons, pressure};
      const owner = captures.get(MOUSE) ?? pressed.get(MOUSE);
      if (kind === 'leave' || kind === 'cancel') {
        const target = owner ?? lastTarget ?? canvas;
        last = lastTarget = null;
        if (kind === 'cancel') clicked = false;
        const heard = kind === 'cancel' ? pointer('pointercancel', init, target)[0] : 0;
        return heard + crossed(['out', 'leave'], init, target) > 0;
      }
      if (kind === 'up' && !owner) return false;
      const target = owner ?? pick(init);
      let heard = 0;
      if (target !== lastTarget && !relative) {
        if (lastTarget) heard += crossed(['out', 'leave'], init, lastTarget);
        heard += crossed(['over', 'enter'], init, target);
      }
      last = place;
      lastTarget = target;
      const first = kind === 'down' && !owner, ends = kind === 'up' && buttons === 0;
      const click = kind === 'up' && (button === 2 || (button === 0 && clicked)) && pick(init) === target;
      if (kind === 'down') clicked = button === 0;
      if (ends) clicked = false;
      const [count, event] = pointer(first ? 'pointerdown' : ends ? 'pointerup' : 'pointermove', init, target);
      heard += count;
      if (first && !event.defaultPrevented) target.focus();
      if (!event.defaultPrevented) heard += mouse(kind === 'move' ? 'mousemove' : 'mouse' + kind, kind === 'move' ? {...init, button: 0} : init, target);
      if (click) heard += button === 2 ? pointer('contextmenu', init, target)[0] : pointer('click', {...init, detail: 1}, target)[0];
      return heard > 0;
    },
    /** Raw motion is relative already. Keep the cursor still and do not scale a camera turn by the display density. */
    motion(movementX, movementY, bits) {
      return locked && scene.pointer('move', 0, 0, 1, 1, -1, mouseButtons, bits, {movementX, movementY});
    },
    wheel(x, y, width, height, deltaX, deltaY, bits) {
      const scale = size.width / width, at = placeOf(x, y, width, height), target = pick(at);
      return send(target, new WheelEvent('wheel', {...at, ...held(bits), deltaX: deltaX * scale, deltaY: deltaY * scale,
        buttons: 0, bubbles: true, cancelable: true, composed: true, view: window}), target !== canvas) > 0;
    },
    /** A finger, which has a number after that of the mouse. */
    touch(kind, id, x, y, width, height) {
      const pointerId = MOUSE + id, down = kind === 'down';
      const init = {...placeOf(x, y, width, height), pointerId, pointerType: 'touch', isPrimary: id === 1, button: kind === 'move' ? -1 : 0,
        buttons: kind === 'up' || kind === 'cancel' ? 0 : 1, pressure: kind === 'up' ? 0 : 0.5};
      const target = down ? pick(init) : captures.get(pointerId) ?? pressed.get(pointerId);
      if (!target) return false;
      const click = kind === 'up' && pick(init) === target;
      const [heard, event] = pointer('pointer' + kind, init, target);
      if (down && !event.defaultPrevented) target.focus();
      return heard + (click ? pointer('click', {...init, detail: 1}, target)[0] : 0) > 0;
    },
    cancelTouches() { for (const [id, target] of [...pressed]) cancelPress(id, target); },
    // Only explicit, synchronous acknowledgement counts. preventDefault
    // and an editor retaining the key still set only the existing taken bit.
    controlKey(phase, sample) {
      let consumed = false;
      const taken = scene.keyEvent(phase, sample, () => { consumed = true; });
      return (taken ? 1 : 0) | (consumed ? 2 : 0);
    },
    keyEvent(phase, sample, acknowledge) {
      if (phase === 'down') escaping = sample.code === 'Escape';
      if (phase === 'down' && escaping && (fullscreen || switching)) document.exitFullscreen().catch(() => {});
      if (phase === 'down' && escaping && locked) {
        // The game cannot immediately take the pointer back. Wait for a fresh click.
        escaped = true;
        document.exitPointerLock();
      }
      const event = new KeyboardEvent(`key${phase}`, {...sample, isComposing: composing, location: /^(Shift|Control|Alt|Meta)(Left|Right)$/.exec(sample.code)?.[2] === 'Right' ? 2 : /^(Shift|Control|Alt|Meta)Left$/.test(sample.code) ? 1 : /^Numpad/.test(sample.code) ? 3 : 0,
        bubbles: true, cancelable: true, composed: true, view: window});
      if (acknowledge) Object.defineProperty(event, 'egretConsume', {
        value() { if (event.eventPhase) acknowledge(); }
      });
      // An editor's key must not also trigger an existing window shortcut.
      // Keep its release private if keydown closed the editor.
      const editing = overlay && fieldTarget === overlay.canvas;
      // A movement key held before editing still owes its release to the
      // game. Its repeats must not type into the newly focused field.
      const heldByGame = gameKeys.get(sample.code);
      if (phase === 'up') gameKeys.delete(sample.code);
      if (editing && heldByGame) {
        if (phase === 'up') send(heldByGame === fieldTarget ? canvas : heldByGame, event);
        return true;
      }
      if (phase === 'down' && editing) editingKeys.set(sample.code, fieldTarget);
      if (editing || editingKeys.has(sample.code)) {
        const target = editingKeys.has(sample.code) ? editingKeys.get(sample.code) : fieldTarget, id = field;
        if (phase === 'up') editingKeys.delete(sample.code);
        if (target && onPage(target)) send(target, event, true);
        // Ordinary keys carry the character. A marked-text commit and Mac
        // 'Process' keys instead insert only through the input method.
        if (phase === 'down' && editing && !event.defaultPrevented && !event.isComposing && !composing &&
            !event.ctrlKey && !event.altKey && !event.metaKey && /^[^\p{Cc}\p{Cs}]$/u.test(event.key))
          compose(id, 'typed', event.key, 0, 0);
        return true;
      }
      if (phase === 'down' && !heldByGame) gameKeys.set(sample.code, active);
      send(active, event);
      return event.defaultPrevented;
    },
    pause() { show(true); },
    resume() { show(false); },
    async close() {
      send(window, new Event('beforeunload', {cancelable: true}));
      show(true);
      if (fullscreen || switching) await document.exitFullscreen().catch(() => {});
      send(window, new Event('pagehide'));
      frames.clear();
      try {
        await page.running?.dispose?.();
      } finally {
        native.liveClose?.();
      }
      return null;
    }
  };
  // A minimized window with no size cannot report the position of the final cancellation.
  function releaseInput() {
    endInput();
    document.exitPointerLock();
    scene.cancelTouches();
    mouseButtons = 0;
    clicked = false;
    editingKeys.clear();
    gameKeys.clear();
    last = lastTarget = null;
  }
  let reportedHidden = hidden;
  function show(away) {
    hidden = away;
    if (reportedHidden === away) return;
    reportedHidden = away;
    if (away) releaseInput();
    send(document, new Event('visibilitychange', {bubbles: true}));
  }

  // ---- What the host calls ----------------------------------------------------------------------------------

  let reportedFocus = focused;
  const page = {
    /** What the scene's `start` gave, with its `dispose`. */
    running: null,
    resize(width, height, density) {
      readFullscreen();
      if (width === size.width && height === size.height && density === size.density) return;
      size = {width, height, density};
      for (const query of queries) query.deref()?.review();
      for (const observer of [...observers]) observer.notify();
      send(window, new Event('resize'));
    },
    // Releases still belong to the canvas or editor that saw the press.
    // Expose focus loss immediately, then retire those owners and emit blur.
    beginBlur() { focused = false; },
    beginHide() { hidden = true; },
    focused(has) {
      focused = has;
      if (reportedFocus === has) return;
      reportedFocus = has;
      if (!has) releaseInput();
      readFullscreen();
      send(window, new FocusEvent(has ? 'focus' : 'blur'));
    },
    turn: () => native.settle(),
    waiting: () => native.isWaiting(),
    /** Runs the callbacks of a frame, then the canvas has its picture. Tells whether there were any. */
    frame(now) {
      running = frames;
      frames = new Map();
      const drew = running.size > 0;
      for (const callback of running.values()) {
        try { callback(now); } catch (error) { report(error); }
      }
      running = null;
      native.endFrame();
      return drew;
    }
  };

  const languages = Object.freeze((desktop.languages() || 'en').split(','));
  // Commits are optional. Callers must await "saved" before treating a
  // snapshot as durable. No storage operation runs on the event thread.
  if (typeof native.queueCommit === 'function') {
    const pending = new Map();
    const text = (v, limit) => typeof v === 'string' && v.length <= limit && v.isWellFormed();
    desktop.saveCommitAsync = async (key, value, expected) => {
      if (!text(key, 256) || !key || !text(value, 1048576) ||
          !Array.isArray(expected) || !expected.length || expected.length > 8) return 'invalid';
      if (pending.size >= 8) return 'busy';
      let remaining = 8388608 - key.length - value.length - 2;
      const rows = [], seen = new Set();
      for (const row of expected) {
        if (!Array.isArray(row) || row.length !== 2) return 'invalid';
        const [name, prior] = row;
        if (!text(name, 256) || !name || seen.has(name) || (prior !== null && !text(prior, 1048576))) return 'invalid';
        seen.add(name);
        const part = JSON.stringify([name, prior]);
        remaining -= part.length + (rows.length ? 1 : 0);
        if (remaining < 0) return 'invalid';
        rows.push(part);
      }
      if (!seen.has(key)) return 'invalid';
      const id = native.queueCommit(key, value, '[' + rows.join(',') + ']');
      if (typeof id === 'string') return id;
      return new Promise(resolve => pending.set(id, resolve));
    };
    page.saveResult = (id, status) => {
      const resolve = pending.get(id);
      pending.delete(id);
      if (resolve) resolve(status);
    };
  }

  const location = Object.freeze({href: `egret://game/index.html${native.search}`, protocol: 'egret:', host: 'game', hostname: 'game', port: '',
    origin: 'egret://game', pathname: '/index.html', search: native.search, hash: '', toString() { return this.href; }});
  const navigator = {userAgent: `Egret Desktop (${native.platform})`, platform: native.platform, language: languages[0], languages, hardwareConcurrency: native.processors,
    maxTouchPoints: 0, onLine: false};
  for (const [name, value] of Object.entries({Event, EventTarget, CustomEvent, ErrorEvent, UIEvent, FocusEvent, MouseEvent, PointerEvent, WheelEvent,
    KeyboardEvent, CompositionEvent, InputEvent, MediaQueryListEvent, MediaQueryList, ResizeObserver, Window, Node, Element, HTMLElement, HTMLCanvasElement, Document,
    CSSStyleDeclaration, DOMRectReadOnly, URL, URLSearchParams, Blob, Headers, Response, TextDecoder, TextEncoder, ImageBitmap, Worker, MessageEvent,
    fetch, createImageBitmap, requestAnimationFrame, cancelAnimationFrame, setInterval, clearInterval: clearTimer, clearTimeout: clearTimer, reportError: report,
    matchMedia: query => new MediaQueryList(query), getComputedStyle: element => styleOf(element),
    window, self: window, document, navigator, location, EgretDesktopScene: scene, EgretPage: page})) define(name, value);
  for (const [name, read] of Object.entries({innerWidth: () => Math.round(size.width), innerHeight: () => Math.round(size.height), devicePixelRatio: () => size.density}))
    Object.defineProperty(globalThis, name, {get: read, configurable: true, enumerable: true});
})();

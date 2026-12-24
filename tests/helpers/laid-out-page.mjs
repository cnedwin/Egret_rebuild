// SPDX-License-Identifier: Apache-2.0
// The page of a game that may be shown turned: a window, an element in it and the canvas in that, laid out from the
// styles that were written to them. Where a point of the stage is on the page then follows from the CSS alone, and a
// test holds the engine's own arithmetic against it. The page knows the CSS the engine writes and no more. Every
// object is the page's own and it replaces no global: a test puts `globals` under their names. It makes no claim about
// a browser, which examples/play/verify-orientation.mjs checks.

const px = value => {
  const number = Number.parseFloat(value);
  return Number.isFinite(number) ? number : 0;
};
const kebab = name => name.replace(/[A-Z]/g, letter => '-' + letter.toLowerCase());
/** A length of a style, which may be a share of what the element is in. */
const along = (value, whole) => (value.endsWith('%') ? (whole * px(value)) / 100 : px(value));
/** The CSS matrix that first does `inner` and then `outer`: x' = a x + c y + e, y' = b x + d y + f. */
const times = ([a, b, c, d, e, f], [g, h, i, j, k, l]) => [
  a * g + c * h,
  b * g + d * h,
  a * i + c * j,
  b * i + d * j,
  a * k + c * l + e,
  b * k + d * l + f
];
const moved = (x, y) => [1, 0, 0, 1, x, y];
const through = ([a, b, c, d, e, f], x, y) => ({ x: a * x + c * y + e, y: b * x + d * y + f });
/** The matrix of a `transform`; nothing for `none`, and a failure for one the page does not read. */
function matrixOf(transform) {
  if (transform === '' || transform === 'none') return undefined;
  const [, kind, list = ''] = /^(matrix|scale)\((.*)\)$/.exec(transform) ?? [],
    values = list.split(',').map(Number);
  if (values.every(Number.isFinite)) {
    if (kind === 'matrix' && values.length === 6) return values;
    if (kind === 'scale' && values.length === 2) return [values[0], 0, 0, values[1], 0, 0];
  }
  throw new Error('the page does not read the transform ' + transform);
}

/**
 * A page of `width` by `height` CSS pixels, held in the hand or with a mouse beside it. `ports` are the GL ports the
 * canvas draws with. `element` is where the game's element is in the window, which it fills unless given; it may have a
 * `border`, centre what it holds, and lie in an element the page shows `scale` times as large. With `grows` it is no
 * smaller than what it holds, as an item of a flex container and a cell of a grid are; with `beside` it is as high as
 * what it holds, which is that much text above the canvas. With `joined` nothing is between its top and that of the
 * canvas, whose margin there moves the element too. Lines are `written` from the left, or from the `right`, or `down`,
 * the first at the right. `shrinks` is a page's `max-width: 100%` for its canvases, `forces` its `width` and `height`
 * of 100% for them, both `!important`, `begins` its `left` and `top` for them as shares of the element, and `eased` its
 * `transition` for all it shows, whose time does not pass here. `insets` are its safe-area insets, and `ratio` the
 * pixels of the screen in one of its own. With `turns` false it stands in for a page, as a mini-game does, whose
 * computed styles know no transform; with `media` false it has no `matchMedia`, and with a function that one. An
 * `empty` page has no canvas in it: the first one the engine makes is the page's. A canvas with `display: none`, or out
 * of the page, has no place there and no size. The `clientWidth` and `offsetWidth` of an element and its like are whole
 * numbers, as in a browser; the parts of a pixel are in its computed size and in its rectangle.
 */
export function laidOutPage({
  ports,
  width,
  height,
  hand = 'finger',
  element,
  border = 0,
  centred = false,
  scale = 1,
  grows = false,
  beside,
  joined = false,
  written: lines = 'left',
  shrinks = false,
  forces = false,
  begins = [0, 0],
  eased = false,
  insets = { top: 0, right: 0, bottom: 0, left: 0 },
  ratio,
  turns = true,
  media = true,
  empty = false
}) {
  // What the engine wrote to a style, and what it asked of the page, in order.
  const written = [],
    asked = [];
  // How far a canvas with a transform ever reached to the right and down in the window when the page was laid out. A
  // phone's browser shows all of a page smaller that reaches out of its window.
  const reached = { right: 0, bottom: 0 };
  const stores = new WeakMap(),
    queries = new Set(),
    observers = new Set(),
    timers = new Map();
  let ordinal = 0;

  class CSSStyleDeclaration {
    getPropertyValue(name) {
      return stores.get(this).get(name)?.value ?? '';
    }
    getPropertyPriority(name) {
      return stores.get(this).get(name)?.priority ?? '';
    }
    setProperty(name, value, priority = '') {
      stores.get(this).set(name, { value: String(value), priority });
      stores.get(this).told?.(name, String(value));
    }
    removeProperty(name) {
      const value = this.getPropertyValue(name);
      stores.get(this).delete(name);
      return value;
    }
    get cssText() {
      return stores.get(this).text ?? '';
    }
    set cssText(text) {
      const store = stores.get(this);
      store.clear();
      store.text = text;
      for (const part of text.split(';')) {
        const at = part.indexOf(':');
        if (at > 0) store.set(part.slice(0, at).trim(), { value: part.slice(at + 1).trim(), priority: '' });
      }
      store.told?.('css-text', text);
    }
  }
  /** A style that is read and written as `style.marginLeft` too. */
  function styleOf(values, told) {
    const declaration = new CSSStyleDeclaration(),
      store = Object.assign(new Map(values.map(([name, value]) => [name, { value, priority: '' }])), { told });
    const style = new Proxy(declaration, {
      get: (target, key) =>
        typeof key !== 'string' || key in target
          ? Reflect.get(target, key, target)
          : target.getPropertyValue(kebab(key)),
      set(target, key, value) {
        if (key === 'cssText') target.cssText = value;
        else target.setProperty(kebab(key), value);
        return true;
      }
    });
    stores.set(declaration, store);
    stores.set(style, store);
    return style;
  }
  class DOMRectReadOnly {
    #box;
    constructor(box) {
      this.#box = box;
    }
    get left() {
      return this.#box.left;
    }
    get top() {
      return this.#box.top;
    }
    get width() {
      return this.#box.width;
    }
    get height() {
      return this.#box.height;
    }
    get right() {
      return this.#box.left + this.#box.width;
    }
    get bottom() {
      return this.#box.top + this.#box.height;
    }
  }
  class Node extends EventTarget {
    #type;
    #page;
    #parent = null;
    #children = [];
    constructor(type, page) {
      super();
      this.#type = type;
      this.#page = page;
    }
    get nodeType() {
      return this.#type;
    }
    get ownerDocument() {
      return this.#page;
    }
    get parentNode() {
      return this.#parent;
    }
    get parentElement() {
      return this.#parent instanceof Element ? this.#parent : null;
    }
    get children() {
      return this.#children;
    }
    get isConnected() {
      let at = this;
      while (at !== null && at !== document) at = at.parentNode;
      return at === document;
    }
    insertBefore(child, before) {
      child.remove();
      this.#children.splice(before === null ? this.#children.length : this.#children.indexOf(before), 0, child);
      child.#parent = this;
      return child;
    }
    appendChild(child) {
      return this.insertBefore(child, null);
    }
    after(node) {
      const { children } = this.#parent;
      this.#parent.insertBefore(node, children[children.indexOf(this) + 1] ?? null);
    }
    remove() {
      if (this.#parent === null) return;
      // The page gives the focus of an element that leaves it to the body, and sends no event of it.
      for (let at = document.activeElement; at !== null; at = at.parentNode)
        if (at === this) document.activeElement = document.body;
      this.#parent.children.splice(this.#parent.children.indexOf(this), 1);
      this.#parent = null;
    }
  }
  class Element extends Node {
    #attributes = new Map();
    #held = new Set();
    constructor(tag) {
      super(1, document);
      this.tagName = tag.toUpperCase();
      this.textContent = '';
    }
    get id() {
      return this.#attributes.get('id') ?? '';
    }
    set id(value) {
      this.#attributes.set('id', value);
    }
    getAttribute(name) {
      return this.#attributes.get(name) ?? null;
    }
    hasAttribute(name) {
      return this.#attributes.has(name);
    }
    setAttribute(name, value) {
      // A `style` attribute is the element's style.
      if (name === 'style') this.style.cssText = value;
      this.#attributes.set(name, String(value));
    }
    removeAttribute(name) {
      this.#attributes.delete(name);
    }
    getBoundingClientRect() {
      asked.push('rectangle of ' + this.tagName);
      layOut();
      return new DOMRectReadOnly(boxOf(this));
    }
    setPointerCapture(id) {
      this.#held.add(id);
    }
    hasPointerCapture(id) {
      return this.#held.has(id);
    }
    releasePointerCapture(id) {
      this.#held.delete(id);
    }
  }
  class HTMLElement extends Element {
    #style;
    value = '';
    selectionStart = 0;
    selectionEnd = 0;
    constructor(tag) {
      super(tag);
      this.#style = styleOf([], (name, value) => written.push([this.tagName, name, value]));
    }
    get style() {
      return this.#style;
    }
    set style(value) {
      this.#style.cssText = value;
    }
    get clientWidth() {
      return Math.round(sizeOf(this).width);
    }
    get clientHeight() {
      return Math.round(sizeOf(this).height);
    }
    // One without a border is as large with it.
    get offsetWidth() {
      return this.clientWidth;
    }
    get offsetHeight() {
      return this.clientHeight;
    }
    setSelectionRange(start, end) {
      this.selectionStart = start;
      this.selectionEnd = end;
    }
    focus() {
      document.activeElement = this;
    }
  }
  class HTMLCanvasElement extends HTMLElement {
    #ports;
    constructor(native) {
      super('canvas');
      this.#ports = native;
      native.gl.canvas = this;
    }
    get width() {
      return this.#ports.canvas.width;
    }
    set width(value) {
      this.#ports.canvas.width = value;
    }
    get height() {
      return this.#ports.canvas.height;
    }
    set height(value) {
      this.#ports.canvas.height = value;
    }
    getContext(kind, attributes) {
      return this.#ports.canvas.getContext(kind, attributes);
    }
  }
  class Document extends Node {
    activeElement = null;
    constructor() {
      super(9, null);
    }
    get defaultView() {
      return window;
    }
    get documentElement() {
      return html;
    }
    get visibilityState() {
      return 'visible';
    }
    createElement(tag) {
      asked.push('new ' + tag);
      return tag === 'canvas' && canvas.parentNode === null ? canvas : new HTMLElement(tag);
    }
    getElementById(id) {
      const found = node => {
        for (const child of node.children) {
          const hit = child.id === id ? child : found(child);
          if (hit !== undefined) return hit;
        }
        return undefined;
      };
      return found(document) ?? null;
    }
  }
  class MouseEvent extends Event {
    #fields;
    constructor(type, fields) {
      super(type, { cancelable: true });
      this.#fields = { clientX: 0, clientY: 0, movementX: 0, movementY: 0, button: 0, buttons: 0, ...fields };
    }
    get clientX() {
      return this.#fields.clientX;
    }
    get clientY() {
      return this.#fields.clientY;
    }
    get movementX() {
      return this.#fields.movementX;
    }
    get movementY() {
      return this.#fields.movementY;
    }
    get button() {
      return this.#fields.button;
    }
    get buttons() {
      return this.#fields.buttons;
    }
  }
  class PointerEvent extends MouseEvent {
    #fields;
    constructor(type, fields) {
      super(type, fields);
      this.#fields = {
        pointerId: 1,
        pointerType: 'touch',
        isPrimary: true,
        pressure: 0.5,
        width: 1,
        height: 1,
        ...fields
      };
    }
    get pointerId() {
      return this.#fields.pointerId;
    }
    get pointerType() {
      return this.#fields.pointerType;
    }
    get isPrimary() {
      return this.#fields.isPrimary;
    }
    get pressure() {
      return this.#fields.pressure;
    }
    get width() {
      return this.#fields.width;
    }
    get height() {
      return this.#fields.height;
    }
  }
  class ResizeObserver {
    #targets = new Map();
    constructor(callback) {
      this.callback = callback;
      observers.add(this);
    }
    observe(target) {
      // A target that has a size is told of at the first look.
      this.#targets.set(target, { width: 0, height: 0 });
    }
    disconnect() {
      this.#targets.clear();
      observers.delete(this);
    }
    /** Tells of targets of another size than they had. */
    look() {
      let changed = false;
      for (const [target, before] of this.#targets) {
        const now = sizeOf(target);
        // A browser lays out in parts of a pixel, of which a side has a whole number.
        if (Math.abs(now.width - before.width) < 1 / 64 && Math.abs(now.height - before.height) < 1 / 64) continue;
        this.#targets.set(target, now);
        changed = true;
      }
      if (changed) this.callback([]);
      return changed;
    }
  }

  const document = new Document();
  const window = Object.assign(new EventTarget(), {
    document,
    innerWidth: width,
    innerHeight: height,
    devicePixelRatio: ratio,
    navigator: { maxTouchPoints: hand === 'finger' ? 5 : 0 },
    performance: { now: () => performance.now() },
    ResizeObserver,
    createImageBitmap() {},
    getComputedStyle(node) {
      asked.push('style of ' + node.tagName);
      layOut();
      // Of an element that is not laid out a browser tells no transform.
      const matrix = turns && (node !== canvas || present()) ? shownAs(node) : undefined,
        safe = /env\(safe-area-inset-top/.test(node.style.cssText);
      return styleOf(
        Object.entries({
          position: node.style.position || 'static',
          transform: matrix === undefined ? 'none' : `matrix(${matrix.join(', ')})`,
          perspective: 'none',
          translate: 'none',
          rotate: 'none',
          scale: 'none',
          zoom: '1',
          'object-fit': 'fill',
          // Laid out in parts of a pixel, and told to a few digits.
          ...(node !== canvas && {
            'box-sizing': 'content-box',
            width: Number(sizeOf(node).width.toPrecision(6)) + 'px',
            height: Number(sizeOf(node).height.toPrecision(6)) + 'px'
          }),
          ...Object.fromEntries(
            ['top', 'right', 'bottom', 'left'].flatMap(side => [
              ['padding-' + side, (safe ? insets[side] : 0) + 'px'],
              ['border-' + side + '-width', '0px']
            ])
          )
        })
      );
    },
    setTimeout(callback) {
      timers.set(++ordinal, callback);
      return ordinal;
    },
    clearTimeout: id => timers.delete(id)
  });
  if (typeof media === 'function') window.matchMedia = media;
  else if (media)
    window.matchMedia = query => {
      asked.push('media ' + query);
      const list = Object.defineProperty(new EventTarget(), 'matches', {
        get: () => query === '(pointer: coarse)' && hand === 'finger'
      });
      queries.add(list);
      return list;
    };
  const html = new HTMLElement('html'),
    body = (document.body = new HTMLElement('body')),
    around = new HTMLElement('section'),
    holder = new HTMLElement('main'),
    canvas = new HTMLCanvasElement(ports);
  document.appendChild(html);
  html.appendChild(body);
  body.appendChild(around);
  around.appendChild(holder);
  if (!empty) holder.appendChild(canvas);
  document.activeElement = body;
  if (scale !== 1) around.style.transform = `matrix(${scale}, 0, 0, ${scale}, 0, 0)`;
  Object.defineProperties(html, {
    clientWidth: { get: () => window.innerWidth },
    clientHeight: { get: () => window.innerHeight }
  });
  /** Whether the canvas is laid out at all. */
  const present = () => canvas.isConnected && canvas.style.display !== 'none';
  Object.defineProperty(canvas, 'offsetWidth', { get: () => laidOut(canvas).width });
  /** The place and size of the element that holds the game, its border around the size. */
  let place = element ?? { left: 0, top: 0, width, height };
  /** That size, or the one that what is in it holds it open to. */
  function open() {
    const { width: wide, height: high } = canvasSize(),
      within = canvas.parentNode === holder && canvas.style.position !== 'absolute' && present(),
      across = within ? margin('Left') + wide + margin('Right') : 0,
      down = within ? margin('Top') + high + margin('Bottom') : 0,
      // The margin on the side where a page begins is one with the element's own there, and moves it.
      left = place.left - (lines === 'down' && within ? margin('Right') : 0),
      top = place.top + (joined && within ? margin('Top') : 0);
    if (beside !== undefined) return { ...place, left, top, height: beside + down };
    if (!grows) return { ...place, left, top };
    const wider = Math.max(place.width, across);
    return {
      // It grows away from the side where lines begin.
      left: lines === 'left' ? left : left + place.width - wider,
      top,
      width: wider,
      height: Math.max(place.height, down)
    };
  }
  Object.defineProperties(holder, {
    clientWidth: { get: () => Math.round(open().width) },
    clientHeight: { get: () => Math.round(open().height) },
    offsetWidth: { get: () => Math.round(open().width + 2 * border) },
    offsetHeight: { get: () => Math.round(open().height + 2 * border) },
    clientLeft: { value: border },
    clientTop: { value: border }
  });

  // What the canvas is shown with: under a page's transition it is not yet what was written last.
  const eases = new Map();
  const shown = name => (eased && canvas.style.transition !== 'none' ? (eases.get(name) ?? '') : canvas.style[name]);
  const shownAs = node => matrixOf(node === canvas ? shown('transform') : node.style.transform);
  const margin = side => px(shown('margin' + side));
  /** What asking for a layout does: the styles written since the last one are taken. */
  function layOut() {
    if (canvas.style.transition === 'none' || eases.size === 0)
      for (const name of ['transform', 'marginLeft', 'marginTop', 'marginRight', 'marginBottom'])
        eases.set(name, canvas.style[name]);
    const { left, top, width: wide, height: high } = boxOf(canvas);
    if (shownAs(canvas) === undefined || wide === 0 || high === 0) return;
    reached.right = Math.max(reached.right, left + wide);
    reached.bottom = Math.max(reached.bottom, top + high);
  }
  /** The size the canvas is laid out at. */
  function canvasSize() {
    const { style } = canvas;
    const along = (side, own, whole) => {
      const most = style['max' + side],
        length = forces ? whole : style[side.toLowerCase()] === '' ? own : px(style[side.toLowerCase()]);
      return Math.max(
        Math.min(length, most !== '' ? px(most) : shrinks && side === 'Width' ? whole : Infinity),
        px(style['min' + side])
      );
    };
    return {
      width: along('Width', canvas.width, place.width),
      height: along('Height', canvas.height, place.height)
    };
  }
  /** Where an element lies in what contains it, before its transform. */
  function laidOut(node) {
    const around = open();
    if (node === holder)
      return { x: around.left, y: around.top, width: around.width + 2 * border, height: around.height + 2 * border };
    const { style } = node;
    if (node !== canvas)
      return {
        x: px(style.left),
        y: px(style.top),
        width: along(style.width, around.width),
        height: along(style.height, around.height)
      };
    if (!present()) return { x: 0, y: 0, width: 0, height: 0 };
    const { width: wide, height: high } = canvasSize(),
      left = margin('Left'),
      right = margin('Right'),
      top = joined ? 0 : margin('Top'),
      free = centred ? around.width - left - wide - right : 0,
      // Moved from its place in the page, which moves nothing else.
      [dx, dy] = style.position === 'relative' ? [px(style.left), px(style.top)] : [0, 0];
    return {
      // Lines from the right have it at the right whatever its margin at the left is.
      x:
        border +
        begins[0] * around.width +
        dx +
        (lines === 'left' ? left + free / 2 : around.width - wide - (lines === 'down' ? 0 : right)),
      y:
        border +
        (beside ?? 0) +
        begins[1] * around.height +
        dy +
        top +
        (centred ? (around.height - top - high - margin('Bottom')) / 2 : 0),
      width: wide,
      height: high
    };
  }
  /** What an element is placed against: a fixed one, the window or an element around it that has a transform. */
  function containing(node) {
    let at = node.parentElement;
    if (node.style.position === 'fixed')
      while (at !== null && matrixOf(at.style.transform) === undefined) at = at.parentElement;
    return at;
  }
  /** The matrix from an element's own pixels to the page's. */
  function toPage(node) {
    const { x, y, width: wide, height: high } = laidOut(node),
      outer = containing(node),
      own = shownAs(node),
      at = times(outer === null ? moved(0, 0) : toPage(outer), moved(x, y));
    if (own === undefined) return at;
    const [cx, cy] = /^0(?:px)? 0(?:px)?$/.test(node.style.transformOrigin) ? [0, 0] : [wide / 2, high / 2];
    return times(times(at, moved(cx, cy)), times(own, moved(-cx, -cy)));
  }
  function sizeOf(node) {
    if (node !== holder) return laidOut(node);
    const { width, height } = open();
    return { width, height };
  }
  /** The rectangle of an element on the page, as `getBoundingClientRect` gives it. */
  function boxOf(node) {
    if (node === canvas && !present()) return { left: 0, top: 0, width: 0, height: 0 };
    const { width: wide, height: high } = laidOut(node),
      matrix = toPage(node);
    const corners = [
      [0, 0],
      [wide, 0],
      [0, high],
      [wide, high]
    ].map(([x, y]) => through(matrix, x, y));
    const left = Math.min(...corners.map(at => at.x)),
      top = Math.min(...corners.map(at => at.y));
    return {
      left,
      top,
      width: Math.max(...corners.map(at => at.x)) - left,
      height: Math.max(...corners.map(at => at.y)) - top
    };
  }
  /** What a browser does after a layout: tells observers of sizes until none has changed. */
  function settle() {
    for (let round = 0; round < 100; round++)
      if (![...observers].map(observer => observer.look()).includes(true)) return;
    throw new Error('the sizes of the page do not settle');
  }

  return {
    window,
    document,
    holder,
    canvas,
    written,
    asked,
    reached,
    boxOf,
    globals: {
      window,
      document,
      Node,
      Element,
      HTMLElement,
      HTMLCanvasElement,
      Document,
      CSSStyleDeclaration,
      DOMRectReadOnly,
      MouseEvent,
      PointerEvent,
      ResizeObserver,
      ImageBitmap: class {
        close() {}
      }
    },
    /** Where a point of a stage of this size, drawn over all of the canvas, is on the page. */
    pointOf(stage, x, y) {
      const { width: wide, height: high } = laidOut(canvas);
      return through(toPage(canvas), (x * wide) / stage.width, (y * high) / stage.height);
    },
    /** Another size of the window, which the game's element follows when it fills it. */
    resize(wide, high) {
      window.innerWidth = wide;
      window.innerHeight = high;
      if (element === undefined) place = { left: 0, top: 0, width: wide, height: high };
      window.dispatchEvent(new Event('resize'));
      settle();
    },
    /** Another main pointer, as a tablet that gets a mouse has. */
    take(next) {
      hand = next;
      for (const list of queries) list.dispatchEvent(new Event('change'));
      settle();
    },
    /** An element text is typed in, or another, that is in the page and has the focus. */
    focus(tag, fields = {}) {
      const node = Object.assign(new HTMLElement(tag), fields);
      body.appendChild(node);
      node.focus();
      return node;
    },
    /** Runs the timers that wait, and says how many there were. */
    pass() {
      const due = [...timers.values()];
      timers.clear();
      for (const callback of due) callback();
      settle();
      return due.length;
    },
    /** A pointer event at a point of the page: the window's capturing listeners hear it before the canvas's own. */
    pointer(type, x, y, fields = {}) {
      const buttons = type === 'pointerup' ? 0 : 1,
        event = new PointerEvent(type, { clientX: x, clientY: y, buttons, ...fields });
      for (const target of [window, document, canvas]) target.dispatchEvent(event);
      return event;
    }
  };
}

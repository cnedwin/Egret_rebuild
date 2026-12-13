// SPDX-License-Identifier: Apache-2.0
import { bitmapLabelClass } from './compat/bitmap-label.mjs';
import { Direction, progressClass, tabWidths } from './compat/skin-controls.mjs';
import { createEuiControls } from './compat/eui-controls.mjs';
import {
  BasicLayout,
  HorizontalLayout,
  VerticalLayout,
  TileLayout,
  RowAlign,
  ColumnAlign,
  TileOrientation,
  ScrollPolicy,
  checkScrollPolicy,
  layoutFromDescriptor,
  bindLayout,
  releaseLayout
} from './compat/layout.mjs';
// Complete EUI skin, constraint layout, virtualization and standard control behavior on the public Egret 7 display API.
export function createLegacyEui({
  sdk,
  Container,
  Bitmap,
  TextField,
  RES,
  bitmapFonts,
  theme,
  stageOf,
  observe,
  events,
  EventDispatcher,
  LegacyEvent,
  game,
  getTweenServices,
  measureLine,
  measureBaselineShift,
  callLater,
  graphemes,
  stageSize,
  padHitArea = 0
}) {
  const states = new WeakMap();
  const skins = new Map();
  const compiledSkins = new Map(),
    compiledDefaults = new Map(),
    compiledTypes = new Map();
  const customTypes = new Map();
  const customNames = new Map();
  const activeSkins = new Set();
  const liveNodes = new Set();
  const clippedText = new WeakSet();
  const viewportLabels = new Set();
  let viewportScope;
  function detachObservers(node) {
    const data = state(node);
    data?.stopCompiledBindings?.();
    for (const record of data?.applied?.values() ?? []) {
      record.off?.();
      record.off = undefined;
    }
    if (node instanceof Group) node.detachWheel();
    if (node instanceof DataGroup) node.detachProvider();
    if (node instanceof Scroller) node.detachScroll();
    if (node instanceof Button) node.endPress();
    liveNodes.delete(node);
  }
  game.scope.use({
    dispose() {
      for (const node of liveNodes) detachObservers(node);
      viewportLabels.clear();
      viewportScope?.dispose();
    }
  });
  for (const skin of theme?.exmls ?? []) {
    if (skin.className) skins.set(skin.className, skin.root);
    skins.set(skin.literal ?? skin.sourcePath, skin.root);
  }
  let themeLoaded = false;

  function refused(message) {
    throw Object.assign(new Error(message), { code: 'LEGACY_EUI_UNSUPPORTED' });
  }

  function dimension(value, parent) {
    if (typeof value === 'string' && /^(?:\d+(?:\.\d+)?|\.\d+)%$/.test(value))
      return Math.round((parent * Math.min(Number.parseFloat(value), 100)) / 100);
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) refused('Invalid EUI layout dimension.');
    return value;
  }

  const state = node => states.get(node);
  const observed = new WeakMap();
  function watchField(source, key, notify) {
    let fields = observed.get(source);
    if (!fields) observed.set(source, (fields = new Map()));
    let entry = fields.get(key);
    if (!entry) {
      const callbacks = new Set();
      const signal = () => {
        for (const callback of [...callbacks]) callback();
      };
      const own = Object.getOwnPropertyDescriptor(source, key);
      let proto = Object.getPrototypeOf(source);
      let inherited;
      while (!own && proto && !inherited) {
        inherited = Object.getOwnPropertyDescriptor(proto, key);
        proto = Object.getPrototypeOf(proto);
      }
      const descriptor = own ?? inherited;
      const accessor = descriptor && !Object.hasOwn(descriptor, 'value');
      let value = source[key];
      let written = false;
      let unwrap;
      if (
        (own ? own.configurable : Object.isExtensible(source)) &&
        (accessor ? descriptor.get && descriptor.set : descriptor?.writable !== false)
      ) {
        const get = accessor
          ? function () {
              return descriptor.get.call(this);
            }
          : () => value;
        const set = function (next) {
          const previous = get.call(this);
          if (accessor) descriptor.set.call(this, next);
          else {
            written = true;
            value = next;
          }
          if (!Object.is(previous, get.call(this))) signal();
        };
        Object.defineProperty(source, key, {
          configurable: true,
          enumerable: descriptor?.enumerable ?? true,
          get,
          set
        });
        unwrap = () => {
          if (Object.getOwnPropertyDescriptor(source, key)?.get !== get) return;
          if (own) Object.defineProperty(source, key, accessor ? own : { ...own, value });
          else if (!accessor && written)
            Object.defineProperty(source, key, { value, configurable: true, writable: true, enumerable: true });
          else delete source[key];
        };
      }
      const change = event => {
        if (event.property === key) signal();
      };
      const acceptsEvents =
        typeof source.addEventListener === 'function' && typeof source.removeEventListener === 'function';
      if (acceptsEvents) source.addEventListener('propertyChange', change, source);
      fields.set(
        key,
        (entry = {
          callbacks,
          close() {
            unwrap?.();
            if (acceptsEvents) source.removeEventListener('propertyChange', change, source);
          }
        })
      );
    }
    entry.callbacks.add(notify);
    return () => {
      entry.callbacks.delete(notify);
      if (entry.callbacks.size === 0 && fields.get(key) === entry) {
        entry.close();
        fields.delete(key);
      }
    };
  }

  function bind(chain, owner, write, restore, combine) {
    let subscriptions = [];
    let previous = Symbol();
    let reading = false;
    function release() {
      for (const off of subscriptions) off();
      subscriptions = [];
    }
    function read() {
      if (reading) return;
      reading = true;
      try {
        release();
        const values = chain.map(term => {
          if ('literal' in term) return term.literal;
          let value = owner;
          for (const key of term.path[0] === 'hostComponent' ? term.path.slice(1) : term.path) {
            if (value === null || value === undefined) return undefined;
            if (typeof value === 'object' || typeof value === 'function')
              subscriptions.push(watchField(value, key, read));
            value = value[key];
          }
          return value;
        });
        const value = combine
          ? combine(values)
          : values.length === 1
            ? values[0]
            : values.map(part => part ?? '').join('');
        if (!Object.is(value, previous)) {
          previous = value;
          write(restore ? restore.value : value);
          restore = undefined;
        }
      } finally {
        reading = false;
      }
    }
    try {
      read();
    } catch (error) {
      release();
      throw error;
    }
    return release;
  }

  function compiledObservers(owner, plans) {
    const active = [];
    function stop() {
      for (const off of active.splice(0)) off();
    }
    function start() {
      if (active.length) return;
      try {
        for (const { chain, target, property } of plans) {
          active.push(
            bind(
              chain,
              owner,
              value => {
                target[property] = value;
              },
              undefined,
              values => values.map(value => value ?? null).reduce((result, part) => result + part)
            )
          );
        }
      } catch (error) {
        stop();
        throw error;
      }
    }
    return { start, stop };
  }

  function childrenOf(node) {
    const data = state(node);
    return (
      data.pendingChildren ??
      Array.from({ length: node.numChildren }, (_, index) => node.getChildAt(index)).filter(child => states.has(child))
    );
  }

  function clamp(node, axis, value) {
    const data = state(node);
    const key = axis === 'width' ? 'Width' : 'Height';
    const minimum = data['min' + key] ?? data.properties['min' + key] ?? data.skinProperties['min' + key] ?? 0;
    const maximum = data['max' + key] ?? data.properties['max' + key] ?? data.skinProperties['max' + key] ?? Infinity;
    if (minimum > maximum) refused('Conflicting EUI minimum and maximum dimensions.');
    return Math.min(maximum, Math.max(minimum, value));
  }

  function tileGrid(children, availableWidth, properties, availableHeight, totalCount = children.length) {
    let cellW =
      Number.isFinite(properties.columnWidth) && properties.columnWidth > 0
        ? properties.columnWidth
        : Math.max(0, ...children.map(child => child.width));
    let cellH =
      Number.isFinite(properties.rowHeight) && properties.rowHeight > 0
        ? properties.rowHeight
        : Math.max(0, ...children.map(child => child.height));
    let gapX = properties.horizontalGap ?? 6;
    let gapY = properties.verticalGap ?? 6;
    const stepX = cellW + gapX || 1;
    const stepY = cellH + gapY || 1;
    let preferred;
    if (properties.requestedColumnCount > 0) preferred = properties.requestedColumnCount;
    else if (availableWidth !== undefined) preferred = Math.floor((availableWidth + gapX) / stepX);
    else if (availableHeight !== undefined) {
      const rows = Math.max(1, Math.floor((availableHeight + gapY) / stepY));
      preferred = Math.ceil(totalCount / rows);
    } else preferred = Math.round(Math.sqrt((totalCount * stepY) / stepX));
    const columns = Math.max(1, Math.min(Math.max(1, totalCount), preferred));
    const rows = Math.max(1, Math.ceil(totalCount / columns));
    const spareX = availableWidth - cellW * columns;
    const spareY = availableHeight - cellH * rows;
    if (spareX > 0) {
      if (properties.columnAlign === ColumnAlign.JUSTIFY_USING_GAP) gapX = spareX / Math.max(1, columns - 1);
      if (properties.columnAlign === ColumnAlign.JUSTIFY_USING_WIDTH)
        cellW = Math.max(0, (availableWidth - gapX * (columns - 1)) / columns);
    }
    if (spareY > 0) {
      if (properties.rowAlign === RowAlign.JUSTIFY_USING_GAP) gapY = spareY / Math.max(1, rows - 1);
      if (properties.rowAlign === RowAlign.JUSTIFY_USING_HEIGHT)
        cellH = Math.max(0, (availableHeight - gapY * (rows - 1)) / rows);
    }
    return {
      columns,
      rows,
      cellWidth: cellW,
      cellHeight: cellH,
      stepX: cellW + gapX,
      stepY: cellH + gapY,
      width: totalCount ? columns * (cellW + gapX) - gapX : 0,
      height: totalCount ? rows * (cellH + gapY) - gapY : 0
    };
  }

  function innerSize(node) {
    const data = state(node);
    const children = childrenOf(node).filter(child => state(child).properties.includeInLayout !== false);
    if (children.length === 0 && !data.virtualRows) return undefined;
    const layout = data.layout?.type;
    const p = data.layout?.properties ?? {};
    const gap = p.gap ?? (layout === 'VerticalLayout' || layout === 'HorizontalLayout' ? 6 : 0);
    if (layout === 'TileLayout') {
      const padX = (p.paddingLeft ?? 0) + (p.paddingRight ?? 0);
      const padY = (p.paddingTop ?? 0) + (p.paddingBottom ?? 0);
      if (data.virtualRows?.kind === 'tile') {
        return { width: data.virtualRows.width + padX, height: data.virtualRows.extent + padY };
      }
      function available(axis, padding) {
        const size =
          data['arranged' + axis] ?? data['explicit' + axis] ?? data.properties[axis] ?? data.skinProperties[axis];
        return typeof size === 'number' ? Math.max(0, size - padding) : undefined;
      }
      const grid = tileGrid(children, available('width', padX), p, available('height', padY));
      return { width: grid.width + padX, height: grid.height + padY };
    }
    if (layout === 'HorizontalLayout' || layout === 'VerticalLayout') {
      const width =
        layout === 'HorizontalLayout'
          ? data.virtualRows?.kind === 'horizontal'
            ? data.virtualRows.extent
            : children.reduce((sum, child) => sum + child.width, 0) + gap * (children.length - 1)
          : Math.max(0, ...children.map(child => child.width));
      const height =
        layout === 'VerticalLayout'
          ? data.virtualRows && data.virtualRows.kind !== 'horizontal'
            ? data.virtualRows.extent
            : children.reduce((sum, child) => sum + child.height, 0) + gap * (children.length - 1)
          : Math.max(0, ...children.map(child => child.height));
      return {
        width: Math.max(0, width + (p.paddingLeft ?? 0) + (p.paddingRight ?? 0)),
        height: Math.max(0, height + (p.paddingTop ?? 0) + (p.paddingBottom ?? 0))
      };
    }
    function measured(child, axis) {
      const props = state(child).properties;
      if (
        child instanceof Image &&
        (typeof props[axis] === 'string' || props[axis === 'width' ? 'percentWidth' : 'percentHeight'] !== undefined)
      )
        return (axis === 'width' ? child.texture?.textureWidth : child.texture?.textureHeight) ?? 0;
      return child[axis];
    }
    return {
      width: Math.max(0, ...children.map(child => child.x - child.anchorOffsetX + measured(child, 'width'))),
      height: Math.max(0, ...children.map(child => child.y - child.anchorOffsetY + measured(child, 'height')))
    };
  }

  function layoutSize(node, axis, fallback) {
    const data = state(node);
    const declared = data.properties[axis] ?? data.skinProperties[axis];
    return clamp(
      node,
      axis,
      data['arranged' + axis] ??
        data['explicit' + axis] ??
        (typeof declared === 'number' ? declared : undefined) ??
        innerSize(node)?.[axis] ??
        fallback()
    );
  }

  let mounting = 0;
  const dirtyRoots = new Set();
  function flushLayout() {
    for (const root of dirtyRoots) {
      dirtyRoots.delete(root);
      if (!root.isDisposed) {
        resolveSize(root, stageSize.width, stageSize.height);
        arrange(root);
      }
    }
  }

  function callGame(callback, receiver, ...args) {
    if (!mounting) return callback.apply(receiver, args);
    const depth = mounting;
    mounting = 0;
    try {
      flushLayout();
      return callback.apply(receiver, args);
    } finally {
      mounting = depth;
    }
  }

  function requestLayout(node) {
    if (node.isDisposed) return;
    let root = node;
    while (states.has(root.parent)) root = root.parent;
    const data = state(root);
    if (!data.initialized || data.arranging || data.rowUpdates) return;
    dirtyRoots.add(root);
    if (!mounting) flushLayout();
  }

  function setConstraint(node, key, value, nonnegative = false) {
    const props = state(node).properties;
    if (value === undefined || value === null || Number.isNaN(value)) {
      delete props[key];
      requestLayout(node);
      return;
    }
    if (typeof value !== 'number' || !Number.isFinite(value) || (nonnegative && value < 0))
      refused('Invalid EUI constraint ' + key + '.');
    props[key] = value;
    requestLayout(node);
  }

  const sized = Base => {
    class SizedNode extends Base {
      constructor(...args) {
        super(...args);
        this.touchEnabled = true;
        states.set(this, {
          initialized: false,
          properties: {},
          skinProperties: {},
          arrangedwidth: undefined,
          arrangedheight: undefined
        });
      }
      get width() {
        return layoutSize(this, 'width', () => this.getBounds().width);
      }
      set width(value) {
        if (Number.isNaN(value)) {
          state(this).explicitwidth = undefined;
          state(this).arrangedwidth = undefined;
          requestLayout(this);
          return;
        }
        if (typeof value !== 'number') refused('EUI width must be numeric when set by code.');
        state(this).explicitwidth = dimension(value, 0);
        state(this).arrangedwidth = state(this).explicitwidth;
        if (this.type === 'input') this.updateLegacyInputArea?.();
        requestLayout(this);
      }
      get height() {
        return layoutSize(this, 'height', () => this.getBounds().height);
      }
      set height(value) {
        if (Number.isNaN(value)) {
          state(this).explicitheight = undefined;
          state(this).arrangedheight = undefined;
          requestLayout(this);
          return;
        }
        if (typeof value !== 'number') refused('EUI height must be numeric when set by code.');
        state(this).explicitheight = dimension(value, 0);
        state(this).arrangedheight = state(this).explicitheight;
        if (this.type === 'input') this.updateLegacyInputArea?.();
        requestLayout(this);
      }
      get minWidth() {
        return state(this).minWidth ?? state(this).properties.minWidth ?? state(this).skinProperties.minWidth ?? 0;
      }
      set minWidth(value) {
        state(this).minWidth = dimension(value, 0);
        requestLayout(this);
      }
      get minHeight() {
        return state(this).minHeight ?? state(this).properties.minHeight ?? state(this).skinProperties.minHeight ?? 0;
      }
      set minHeight(value) {
        state(this).minHeight = dimension(value, 0);
        requestLayout(this);
      }
      get maxWidth() {
        return (
          state(this).maxWidth ?? state(this).properties.maxWidth ?? state(this).skinProperties.maxWidth ?? Infinity
        );
      }
      set maxWidth(value) {
        state(this).maxWidth = dimension(value, 0);
        requestLayout(this);
      }
      get maxHeight() {
        return (
          state(this).maxHeight ?? state(this).properties.maxHeight ?? state(this).skinProperties.maxHeight ?? Infinity
        );
      }
      set maxHeight(value) {
        state(this).maxHeight = dimension(value, 0);
        requestLayout(this);
      }
      get percentWidth() {
        return state(this).properties.percentWidth ?? NaN;
      }
      set percentWidth(value) {
        setConstraint(this, 'percentWidth', value, true);
      }
      get percentHeight() {
        return state(this).properties.percentHeight ?? NaN;
      }
      set percentHeight(value) {
        setConstraint(this, 'percentHeight', value, true);
      }
      get includeInLayout() {
        return state(this).properties.includeInLayout !== false;
      }
      set includeInLayout(value) {
        state(this).properties.includeInLayout = Boolean(value);
        requestLayout(this);
      }
      get skinName() {
        return state(this).skin;
      }
      set skinName(value) {
        const data = state(this);
        if (typeof value !== 'string' || !value) refused('Expected an admitted skin class or path.');
        if (data.skin === value && data.skinApplied) return;
        const previous = data.skin;
        const hadSkin = data.skinApplied;
        if (hadSkin) detachSkin(this);
        data.skin = value;
        try {
          attachSkin(this, value);
          if (data.initialized) requestLayout(this);
        } catch (error) {
          data.skin = previous;
          if (hadSkin && previous) {
            try {
              attachSkin(this, previous);
            } catch {
              /* Preserve primary failure. */
            }
          }
          throw error;
        }
      }
      addChild(child) {
        const node = super.addChild(child);
        if (states.has(child)) requestLayout(this);
        return node;
      }
      addChildAt(child, index) {
        const node = super.addChildAt(child, index);
        if (states.has(child)) requestLayout(this);
        return node;
      }
      removeChild(child) {
        const node = super.removeChild(child);
        if (states.has(child)) requestLayout(this);
        return node;
      }
      removeChildren() {
        super.removeChildren();
        requestLayout(this);
      }
      setLayoutBoundsSize(width, height) {
        this.width = width;
        this.height = height;
      }
      #pendingMove;
      #queueMove(x, y) {
        if (this.#pendingMove || !stageOf(this) || !this.hasEventListener('move')) return;
        const origin = (this.#pendingMove = { x, y });
        callLater(() => {
          if (this.#pendingMove !== origin) return;
          this.#pendingMove = undefined;
          if (!this.isDisposed && stageOf(this) && (this.x !== x || this.y !== y))
            UIEvent.dispatchUIEvent(this, UIEvent.MOVE);
        });
      }
      get x() {
        return super.x;
      }
      set x(value) {
        const old = super.x;
        super.x = value;
        if (old !== value) this.#queueMove(old, super.y);
      }
      get y() {
        return super.y;
      }
      set y(value) {
        const old = super.y;
        super.y = value;
        if (old !== value) this.#queueMove(super.x, old);
      }
      setLayoutBoundsPosition(x, y) {
        const changed = x !== this.x || y !== this.y;
        super.x = x;
        super.y = y;
        this.#pendingMove = undefined;
        if (changed && this.hasEventListener('move')) UIEvent.dispatchUIEvent(this, UIEvent.MOVE);
      }
      dispose() {
        detachObservers(this);
        for (const child of state(this)?.skinParts ?? []) if (!child.parent && !child.isDisposed) child.dispose();
        super.dispose();
      }
      invalidateDisplayList() {
        requestLayout(this);
      }
    }
    for (const edge of ['left', 'right', 'top', 'bottom', 'horizontalCenter', 'verticalCenter']) {
      Object.defineProperty(SizedNode.prototype, edge, {
        configurable: true,
        enumerable: true,
        get() {
          return state(this).properties[edge] ?? NaN;
        },
        set(value) {
          setConstraint(this, edge, value, false);
        }
      });
    }
    return SizedNode;
  };

  class Component extends sized(Container) {
    #enabled = true;
    get elementsContent() {
      return Array.from({ length: this.numChildren }, (_, i) => this.getChildAt(i));
    }
    set elementsContent(children) {
      if (
        !Array.isArray(children) ||
        new Set(children).size !== children.length ||
        children.some(child => !states.has(child))
      )
        refused('Expected an ordered list of EUI children.');
      this.removeChildren();
      for (const child of children) this.addChild(child);
    }
    createChildren() {}
    childrenCreated() {}
    partAdded(_name, _part) {}
    partRemoved(_name, _part) {}
    validateNow() {
      flushLayout();
    }
    get currentState() {
      return state(this).currentState ?? '';
    }
    set currentState(value) {
      const data = state(this);
      if (data.currentState === value) return;
      if (typeof value !== 'string' || (data.skinStates?.length && !data.skinStates.includes(value)))
        refused('Unknown EUI skin state: ' + value);
      const previous = data.currentState;
      data.currentState = value;
      try {
        data.refreshState?.();
      } catch (error) {
        data.currentState = previous;
        throw error;
      }
    }
    get enabled() {
      return this.#enabled;
    }
    set enabled(value) {
      this.#enabled = Boolean(value);
      this.touchEnabled = this.#enabled;
      this.touchChildren = this.#enabled;
      if (this instanceof Button) this.updateState();
      requestLayout(this);
    }
  }
  class Group extends Component {
    #touchThrough = false;
    get touchThrough() {
      return this.#touchThrough;
    }
    set touchThrough(value) {
      if (this.#touchThrough === Boolean(value)) return;
      this.#touchThrough = Boolean(value);
      requestLayout(this);
    }
    get numElements() {
      return this.numChildren;
    }
    getElementAt(index) {
      if (Number.isInteger(index) && index >= 0 && index < this.numChildren) return this.getChildAt(index);
      return undefined;
    }
    getVirtualElementAt(index) {
      return this.getElementAt(index);
    }
    get layout() {
      const data = state(this);
      if (!data.layoutObject && data.layout) {
        const object = layoutFromDescriptor(data.layout);
        if (object) {
          data.layout = bindLayout(object, this, () => requestLayout(this));
          data.layoutObject = object;
        }
      }
      return data.layoutObject ?? null;
    }
    set layout(value) {
      const data = state(this);
      if (value && data.layoutObject === value) return;
      const next =
        value == null ? { type: 'BasicLayout', properties: {} } : bindLayout(value, this, () => requestLayout(this));
      releaseLayout(data.layoutObject, this);
      data.layoutObject = value;
      data.layout = next;
      requestLayout(this);
    }
    dispose() {
      releaseLayout(state(this).layoutObject, this);
      super.dispose();
    }
    #offWheel;
    #scrollH = 0;
    get scrollH() {
      return this.#scrollH;
    }
    set scrollH(value) {
      if (!Number.isFinite(value)) refused('Expected a finite horizontal scroll offset.');
      this.#scrollH = this instanceof DataGroup ? Math.max(0, value) : value;
      requestLayout(this);
    }
    get anchorOffsetX() {
      return super.anchorOffsetX - (state(this)?.viewportOffsetX ?? 0);
    }
    set anchorOffsetX(value) {
      super.anchorOffsetX = value + (state(this)?.viewportOffsetX ?? 0);
    }
    #scrollV = 0;
    #scrollEnabled = false;
    get scrollEnabled() {
      return this.#scrollEnabled;
    }
    set scrollEnabled(value) {
      this.#scrollEnabled = Boolean(value);
      if (!this.#scrollEnabled) this.updateScroll(0, 0);
      requestLayout(this);
    }
    get scrollV() {
      return this.#scrollV;
    }
    set scrollV(value) {
      if (!Number.isFinite(value)) refused('Expected a finite vertical scroll offset.');
      this.#scrollV = this instanceof DataGroup ? Math.max(0, value) : value;
      requestLayout(this);
    }
    get anchorOffsetY() {
      return super.anchorOffsetY - (state(this)?.viewportOffset ?? 0);
    }
    set anchorOffsetY(value) {
      super.anchorOffsetY = value + (state(this)?.viewportOffset ?? 0);
    }
    detachWheel() {
      this.#offWheel?.();
      this.#offWheel = undefined;
    }
    updateScroll(width, height) {
      const data = state(this);
      const active = this.#scrollEnabled && width > 0 && height > 0;
      const dataGroup = this instanceof DataGroup;
      if (active && dataGroup) {
        this.#scrollH = Math.min(this.#scrollH, Math.max(0, this.contentWidth - width));
        this.#scrollV = Math.min(this.#scrollV, Math.max(0, this.contentHeight - height));
      }
      const virtualX = dataGroup && data.virtualRows?.kind === 'horizontal';
      const virtualY = dataGroup && data.virtualRows && data.virtualRows.kind !== 'horizontal';
      const offsetX = active && !virtualX ? this.#scrollH : 0;
      if ((data.viewportOffsetX ?? 0) !== offsetX) {
        super.anchorOffsetX = this.anchorOffsetX + offsetX;
        data.viewportOffsetX = offsetX;
      }
      const offset = active && !virtualY ? this.#scrollV : 0;
      if ((data.viewportOffset ?? 0) !== offset) {
        super.anchorOffsetY = this.anchorOffsetY + offset;
        data.viewportOffset = offset;
      }
      if (!active) {
        this.detachWheel();
        if (data.scrollClip) {
          this.clipRect = undefined;
          data.scrollClip = false;
        }
        return;
      }
      this.clipRect = { x: offsetX, y: offset, width, height };
      data.scrollClip = true;
      if (!stageOf(this)) return;
      if (!this.#offWheel && game?.hover?.events.wheel) {
        this.#offWheel = this.on(game.hover.events.wheel, event => {
          if (event.defaultPrevented || event.payload.zoom) return;
          const { deltaX = 0, deltaY, unit } = event.payload;
          const owner = this.parent instanceof Scroller ? this.parent : undefined;
          owner?.stopAnimation?.();
          let changed = false;
          if (deltaX && owner?.scrollPolicyH !== ScrollPolicy.OFF) {
            const step = unit === 'line' ? 40 : unit === 'page' ? this.width : 1;
            const h = Math.max(0, Math.min(this.contentWidth - this.width, this.#scrollH + deltaX * step));
            if (h !== this.#scrollH) {
              this.scrollH = h;
              changed = true;
            }
          }
          if (changed) event.preventDefault();
          if (owner?.scrollPolicyV === ScrollPolicy.OFF) return;
          const line = this instanceof DataGroup ? this.scrollLineHeight : 40;
          const next = Math.max(
            0,
            Math.min(
              this.contentHeight - this.height,
              this.#scrollV + deltaY * (unit === 'line' ? line : unit === 'page' ? this.height : 1)
            )
          );
          if (next !== this.#scrollV) {
            this.scrollV = next;
            event.preventDefault();
          }
        });
      }
    }
    get contentHeight() {
      return innerSize(this)?.height ?? 0;
    }
    get contentWidth() {
      return innerSize(this)?.width ?? 0;
    }
  }
  class UILayer extends Group {}
  class Skin extends Group {}

  class Rect extends Component {
    #paint = {
      fillColor: 0,
      fillAlpha: 1,
      strokeColor: 0x444444,
      strokeAlpha: 1,
      strokeWeight: 0,
      ellipseWidth: 0,
      ellipseHeight: 0
    };
    #drawn;
    #shape = new sdk.Sprite();
    constructor(width, height, fillColor = 0) {
      super();
      this.touchChildren = false;
      if (width !== undefined) this.width = width;
      if (height !== undefined) this.height = height;
      this.fillColor = fillColor;
      this.addChild(this.#shape);
    }
    #set(key, value) {
      this.#paint[key] = value;
      requestLayout(this);
    }
    get fillColor() {
      return this.#paint.fillColor;
    }
    set fillColor(value) {
      this.#set('fillColor', value);
    }
    get fillAlpha() {
      return this.#paint.fillAlpha;
    }
    set fillAlpha(value) {
      this.#set('fillAlpha', value);
    }
    get strokeColor() {
      return this.#paint.strokeColor;
    }
    set strokeColor(value) {
      this.#set('strokeColor', value);
    }
    get strokeAlpha() {
      return this.#paint.strokeAlpha;
    }
    set strokeAlpha(value) {
      this.#set('strokeAlpha', value);
    }
    get strokeWeight() {
      return this.#paint.strokeWeight;
    }
    set strokeWeight(value) {
      this.#set('strokeWeight', value);
    }
    get ellipseWidth() {
      return this.#paint.ellipseWidth;
    }
    set ellipseWidth(value) {
      this.#set('ellipseWidth', value);
    }
    get ellipseHeight() {
      return this.#paint.ellipseHeight;
    }
    set ellipseHeight(value) {
      this.#set('ellipseHeight', value);
    }
    redraw() {
      const width = this.width,
        height = this.height;
      const { fillColor, fillAlpha, strokeColor, strokeAlpha, strokeWeight, ellipseWidth, ellipseHeight } = this.#paint;
      const signature = JSON.stringify([width, height, ...Object.values(this.#paint)]);
      if (signature === this.#drawn) return;
      const g = this.#shape.graphics;
      g.clear();
      if (width > 0 && height > 0) {
        if (strokeWeight > 0) g.lineStyle(strokeWeight, strokeColor, strokeAlpha);
        g.beginFill(fillColor, fillAlpha);
        if (ellipseWidth > 0 || ellipseHeight > 0)
          g.drawRoundRect(0, 0, width, height, ellipseWidth, ellipseHeight || ellipseWidth);
        else g.drawRect(0, 0, width, height);
        g.endFill();
      }
      this.#drawn = signature;
    }
  }

  class Image extends sized(Bitmap) {
    createChildren() {}
    childrenCreated() {}
    get pixelHitTest() {
      return false;
    }
    set pixelHitTest(value) {
      if (value) refused('Per-pixel EUI image hit testing requires a texture readback adapter.');
    }
    #source;
    #fillMode = 'scale';
    #grid;
    #generation = 0;
    constructor(source) {
      super();
      if (source !== undefined) this.source = source;
    }
    get source() {
      return this.#source;
    }
    get fillMode() {
      return this.#fillMode;
    }
    set fillMode(value) {
      if (!['scale', 'clip', 'repeat'].includes(value)) refused('Unsupported image fill mode.');
      this.#fillMode = value;
      this.resizeImage();
    }
    get scaleMode() {
      return this.#fillMode;
    }
    set scaleMode(value) {
      this.fillMode = value;
    }
    get scale9Grid() {
      return this.#grid ?? this.texture?.scale9Grid;
    }
    set scale9Grid(value) {
      if (value != null && ['x', 'y', 'width', 'height'].some(k => !Number.isFinite(value[k]) || value[k] < 0))
        refused('Invalid nine-slice rectangle.');
      this.#grid = value == null ? undefined : { x: value.x, y: value.y, width: value.width, height: value.height };
      this.resizeImage();
    }
    set source(value) {
      this.#source = value;
      ++this.#generation;
      if (stageOf(this)) this.loadSource();
    }
    get width() {
      return layoutSize(this, 'width', () => this.texture?.textureWidth ?? 0);
    }
    set width(value) {
      super.width = value;
    }
    get height() {
      return layoutSize(this, 'height', () => this.texture?.textureHeight ?? 0);
    }
    set height(value) {
      super.height = value;
    }
    loadSource() {
      const generation = this.#generation;
      const source = this.#source;
      const apply = value => {
        if (generation !== this.#generation || this.isDisposed || !stageOf(this)) return;
        this.texture = value;
        requestLayout(this);
      };
      if (source == null || source === '') {
        apply(null);
        return;
      }
      if (typeof source !== 'string') {
        apply(source);
        return;
      }
      const value = RES.getRes(source);
      if (value != null) apply(value);
      else observe(RES.getResAsync(source).then(apply));
    }
    resizeImage() {
      if (this.texture)
        this.drawLegacyImage(this.width, this.height, this.#grid ?? this.texture?.scale9Grid, this.#fillMode);
    }
  }

  class Label extends sized(TextField) {
    createChildren() {}
    childrenCreated() {}
    #textAlign = 'left';
    #lineSpacing = 0;
    wordWrap = true;
    maxChars = 0;
    get lineSpacing() {
      return this.#lineSpacing;
    }
    set lineSpacing(value) {
      if (!Number.isFinite(value)) refused('Expected finite EUI line spacing.');
      this.#lineSpacing = value;
      this.alignText();
    }
    #verticalAlign = 'top';
    multiline = false;
    #words = '';
    #rows = [];
    #totalLines = 1;
    get legacyRasterLineCount() {
      return this.#rows.length + 1;
    }
    #format;
    #active = true;
    get text() {
      return this.#words;
    }
    set text(value) {
      this.#words = String(value);
      if (this.hasLegacyTextFlow) {
        super.text = this.#words;
        this.#format = undefined;
      }
      this.alignText();
    }
    get textFlow() {
      return super.textFlow;
    }
    set textFlow(value) {
      super.textFlow = value;
      this.#words = super.text;
      while (this.#rows.length) this.#rows.pop().dispose();
      this.alignText();
    }
    setLegacyRasterActive(active) {
      this.#active = active;
      super.setLegacyRasterActive(active);
      for (const row of this.#rows) row.setLegacyRasterActive(active);
    }
    get textAlign() {
      return this.#textAlign;
    }
    set textAlign(value) {
      if (!['left', 'center', 'right'].includes(value)) refused('Unsupported EUI text alignment.');
      this.#textAlign = value;
      this.alignText();
    }
    get verticalAlign() {
      return this.#verticalAlign;
    }
    set verticalAlign(value) {
      if (!['top', 'middle', 'bottom'].includes(value)) refused('Unsupported EUI vertical text alignment.');
      this.#verticalAlign = value;
      this.alignText();
    }
    alignText() {
      if (this.isDisposed) return;
      const width = state(this).arrangedwidth ?? state(this).explicitwidth;
      const height = state(this).arrangedheight ?? state(this).explicitheight;
      if (this.hasLegacyTextFlow) {
        this.setLegacyFlowBox(width, height, this.#textAlign, this.#verticalAlign, this.#lineSpacing);
        return;
      }
      const font = (this.italic ? 'italic ' : '') + (this.bold ? 'bold ' : '') + this.size + 'px ' + this.fontFamily;
      const style = {
        size: this.size,
        weight: this.bold ? 700 : 400,
        italic: this.italic,
        fontFamily: this.fontFamily
      };
      const step = this.size + this.#lineSpacing;
      const key = JSON.stringify([
        this.#words,
        width,
        height,
        font,
        this.textColor,
        this.stroke,
        this.strokeColor,
        step,
        this.wordWrap
      ]);
      if (key !== this.#format) {
        this.#format = key;
        const rows = [];
        for (const line of this.#words.split(/\r\n|[\r\n]/)) {
          if (width === undefined || this.wordWrap === false || !(measureLine(line, font, style) > width)) {
            rows.push(line);
            continue;
          }
          let row = '';
          for (const segment of graphemes(line)) {
            if (row && measureLine(row + segment, font, style) > width) {
              rows.push(row);
              row = '';
            }
            row += segment;
          }
          rows.push(row);
        }
        this.#totalLines = rows.length;
        if (height !== undefined && rows.length > 1) {
          if (this.size / 2 + step > height) rows.length = 1;
          else if (step > 0) rows.length = Math.min(rows.length, 1 + Math.floor((height - this.size / 2) / step));
        }
        if (super.text !== rows[0]) super.text = rows[0];
        while (this.#rows.length > rows.length - 1) this.#rows.pop().dispose();
        for (let i = 1; i < rows.length; i++) {
          let row = this.#rows[i - 1];
          if (!row) {
            row = new TextField();
            row.setLegacyRasterActive(this.#active);
            row.touchEnabled = false;
            row.onLegacyTextReady = () => requestLayout(this);
            this.#rows.push(row);
            this.addChild(row);
          }
          if (row.size !== this.size) row.size = this.size;
          if (row.textColor !== this.textColor) row.textColor = this.textColor;
          if (row.stroke !== this.stroke) row.stroke = this.stroke;
          if (row.strokeColor !== this.strokeColor) row.strokeColor = this.strokeColor;
          if (row.fontFamily !== this.fontFamily) row.fontFamily = this.fontFamily;
          if (row.bold !== this.bold) row.bold = this.bold;
          if (row.italic !== this.italic) row.italic = this.italic;
          if (row.text !== rows[i]) row.text = rows[i];
        }
      }
      const visual = this.legacyTextDisplay;
      if (!visual) return;
      const shift = this.#totalLines === 1 ? measureBaselineShift?.(this) : undefined;
      // Classic single-line alignment uses the font size, independent of raster padding.
      const blockHeight =
        this.#totalLines === 1 && shift === undefined
          ? visual.getBounds().height
          : this.size + (this.#totalLines - 1) * step;
      const top = height === undefined ? 0 : alignment(this.#verticalAlign, Math.max(0, height - blockHeight));
      for (const [i, line] of [visual, ...this.#rows].entries()) {
        const b = line.getBounds();
        line.x = width === undefined ? 0 : alignment(this.#textAlign, width - b.width) - b.x;
        line.y = shift === undefined ? top + i * step - (height === undefined ? 0 : b.y) : Math.round(top) + shift;
      }
    }
    onLegacyTextReady() {
      requestLayout(this);
    }
  }

  class Button extends Component {
    #label = '';
    #icon = null;
    #stopTracking;
    constructor() {
      super();
      this.touchEnabled = true;
      this.touchChildren = false;
      if (game.pointer.events.begin && game.pointer.observe) {
        this.on(game.pointer.events.begin, event => {
          if (
            !this.enabled ||
            this.#stopTracking ||
            (!state(this).skinStates?.includes('down') && !state(this).skinStates?.includes('downAndSelected'))
          )
            return;
          const session = event.payload.session;
          this.#stopTracking = game.pointer.observe(({ kind, contact }) => {
            if (contact.session === session && (kind === 'end' || kind === 'cancel')) this.endPress();
          });
          this.updateState();
        });
      }
    }
    endPress() {
      if (!this.#stopTracking) return;
      this.#stopTracking();
      this.#stopTracking = undefined;
      this.updateState();
    }
    get enabled() {
      return super.enabled;
    }
    set enabled(value) {
      super.enabled = value;
      this.touchChildren = false;
      if (!this.enabled) this.endPress();
    }
    get label() {
      return this.#label;
    }
    set label(value) {
      this.#label = String(value);
      this.updateLabel();
    }
    get icon() {
      return this.#icon;
    }
    set icon(value) {
      this.#icon = value;
      this.updateIcon();
    }
    updateState() {
      const name = !this.enabled ? 'disabled' : this.#stopTracking ? 'down' : 'up';
      if (state(this).skinStates?.includes(name)) this.currentState = name;
    }
    updateLabel() {
      if (this.labelDisplay) {
        if (!(this.labelDisplay instanceof Label)) refused('Button labelDisplay must be an EUI Label.');
        this.labelDisplay.text = this.#label;
      } else if (state(this).initialized && this.#label) refused('A labeled Button needs a labelDisplay skin part.');
    }
    updateIcon() {
      if (this.iconDisplay instanceof Image) this.iconDisplay.source = this.#icon;
    }
  }

  // The three EUI dispatchers skip unobserved events. Release on throws as well,
  // including a renderer whose data accessor fails before dispatch.
  function dispatchEui(target, EventType, type, bubbles, cancelable, prepare) {
    if (!target.hasEventListener(type)) return true;
    const event = LegacyEvent.create(EventType, type, bubbles, cancelable);
    try {
      prepare?.(event);
      return target.dispatchEvent(event);
    } finally {
      LegacyEvent.release(event);
    }
  }
  class UIEvent extends LegacyEvent {
    static MOVE = 'move';
    static COMPLETE = 'complete';
    static CREATION_COMPLETE = 'creationComplete';
    static CHANGE = 'change';
    static CHANGING = 'changing';
    static CHANGE_START = 'changeStart';
    static CHANGE_END = 'changeEnd';
    static CLOSING = 'closing';
    static dispatchUIEvent(target, type, bubbles = false, cancelable = false) {
      return dispatchEui(target, UIEvent, type, bubbles, cancelable);
    }
  }
  class ItemTapEvent extends LegacyEvent {
    static ITEM_TAP = 'itemTap';
    static CHANGE = 'change';
    static CHANGING = 'changing';
    item = null;
    itemRenderer = null;
    itemIndex = -1;
    clean() {
      super.clean();
      this.item = this.itemRenderer = null;
      this.itemIndex = -1;
    }
    static dispatchItemTapEvent(target, type, renderer) {
      return dispatchEui(target, ItemTapEvent, type, false, false, event => {
        event.item = renderer.data;
        event.itemIndex = renderer.itemIndex;
        event.itemRenderer = renderer;
      });
    }
  }
  class CollectionEvent extends LegacyEvent {
    static COLLECTION_CHANGE = 'collectionChange';
    constructor(type, bubbles = false, cancelable = false, kind, location, oldLocation, items, oldItems) {
      super(type, bubbles, cancelable);
      this.#initialize(kind, location, oldLocation, items, oldItems);
    }
    #initialize(kind, location, oldLocation, items, oldItems) {
      this.kind = kind;
      this.location = Number(location) | 0;
      this.oldLocation = Number(oldLocation) | 0;
      this.items = items || [];
      this.oldItems = oldItems || [];
    }
    clean() {
      super.clean();
      this.items = this.oldItems = null;
    }
    static dispatchCollectionEvent(target, type, kind, location, oldLocation, items, oldItems) {
      return dispatchEui(target, CollectionEvent, type, false, false, event => {
        event.#initialize(kind, location, oldLocation, items, oldItems);
      });
    }
  }

  class ArrayCollection extends EventDispatcher {
    #source;
    constructor(source = []) {
      super();
      this.source = source;
    }
    get source() {
      return this.#source;
    }
    set source(value) {
      if (!Array.isArray(value)) refused('ArrayCollection requires an array.');
      this.#source = value;
      this.#notify('reset', -1);
    }
    get length() {
      return this.#source.length;
    }
    getItemAt(index) {
      return this.#source[index];
    }
    getItemIndex(item) {
      return this.#source.indexOf(item);
    }
    #index(index, end = false) {
      if (!Number.isInteger(index) || index < 0 || index >= this.length + Number(end))
        throw new RangeError('ArrayCollection index out of range.');
    }
    #notify(kind, location, items = [], oldItems = []) {
      CollectionEvent.dispatchCollectionEvent(
        this,
        CollectionEvent.COLLECTION_CHANGE,
        kind,
        location,
        -1,
        items,
        oldItems
      );
    }
    addItem(item) {
      this.addItemAt(item, this.length);
    }
    addItemAt(item, index) {
      this.#index(index, true);
      this.#source.splice(index, 0, item);
      this.#notify('add', index, [item]);
    }
    removeItemAt(index) {
      this.#index(index);
      const [old] = this.#source.splice(index, 1);
      this.#notify('remove', index, [old]);
      return old;
    }
    replaceItemAt(item, index) {
      this.#index(index);
      const old = this.#source[index];
      this.#source[index] = item;
      this.#notify('replace', index, [item], [old]);
      return old;
    }
    replaceAll(value) {
      const next = value || [];
      if (!Array.isArray(next)) refused('ArrayCollection requires an array.');
      const before = this.length;
      const after = next.length;
      // Listeners observe each edit on the old array. Adopting the final
      // reference through the source setter would also send a spurious reset.
      for (let remaining = before - after; remaining > 0; remaining--) this.removeItemAt(after);
      const shared = Math.min(before, after);
      for (let i = 0; i < shared; i++) this.replaceItemAt(next[i], i);
      for (let i = shared; i < after; i++) this.addItemAt(next[i], i);
      this.#source = next;
    }
    itemUpdated(item) {
      const index = this.getItemIndex(item);
      if (index >= 0) this.#notify('update', index, [item]);
    }
    removeAll() {
      if (this.#source.length) {
        const removed = this.#source;
        this.#source = [];
        this.#notify('remove', 0, removed);
      }
    }
    refresh() {
      this.#notify('refresh', -1);
    }
  }
  class ItemRenderer extends Component {
    #data;
    #selected = false;
    itemIndex = -1;
    constructor() {
      super();
      this.touchEnabled = true;
    }
    get data() {
      return this.#data;
    }
    set data(value) {
      if (Object.is(value, this.#data)) return;
      this.#data = value;
      if (state(this).initialized && this.dataChanged !== ItemRenderer.prototype.dataChanged)
        callGame(this.dataChanged, this);
    }
    dataChanged() {}
    get selected() {
      return this.#selected;
    }
    set selected(value) {
      this.#selected = Boolean(value);
      const name = this.#selected ? 'upAndSelected' : 'up';
      if (state(this).skinStates?.includes(name)) this.currentState = name;
    }
  }
  class DataGroup extends Group {
    #provider;
    #watching = false;
    #needsInitialWindow = false;
    #renderer = ItemRenderer;
    #skin;
    #rows = new Map();
    #count = 0;
    #virtual = true;
    #rowHeight;
    #colWidth;
    #generation = 0;
    #sample;
    #first = 0;
    #end = 0;
    #requested = new Set();
    #reconciling = false;
    #refreshPending = false;
    get scrollLineHeight() {
      return this.#rowHeight || this.getElementAt(0)?.height || 40;
    }
    get useVirtualLayout() {
      return this.#virtual;
    }
    set useVirtualLayout(value) {
      this.#virtual = Boolean(value);
      requestLayout(this);
    }
    constructor() {
      super();
      state(this).layout = { type: 'VerticalLayout', properties: { gap: 0 } };
    }
    get dataProvider() {
      return this.#provider;
    }
    set dataProvider(value) {
      if (value != null && !(value instanceof ArrayCollection || value instanceof extended.controls.ViewStack))
        refused('An EUI list requires an ArrayCollection or ViewStack.');
      if (value === this.#provider) return;
      this.detachProvider();
      this.#provider = value;
      this.attachProvider();
    }
    get itemRenderer() {
      return this.#renderer;
    }
    set itemRenderer(value) {
      const ctor =
        value === 'eui.ItemRenderer' ? ItemRenderer : typeof value === 'string' ? customTypes.get(value) : value;
      if (ctor !== ItemRenderer && !(ctor?.prototype instanceof ItemRenderer))
        refused('Expected an admitted ItemRenderer.');
      if (ctor !== this.#renderer) {
        this.#renderer = ctor;
        this.#resetRows();
      }
    }
    get itemRendererSkinName() {
      return this.#skin;
    }
    set itemRendererSkinName(value) {
      if (value !== this.#skin) {
        this.#skin = value;
        this.#resetRows();
      }
    }
    get numElements() {
      return this.#count;
    }
    getElementAt(index) {
      return this.#rows.get(index) ?? null;
    }
    getElementIndex(row) {
      return row && this.#rows.get(row.itemIndex) === row ? row.itemIndex : -1;
    }
    getVirtualElementAt(index) {
      if (!Number.isInteger(index) || index < 0 || index >= this.#count) return null;
      if (!this.#rows.has(index) && this.#watching) {
        this.#requested.add(index);
        this.#updateRows();
      }
      return this.getElementAt(index);
    }
    #newRow() {
      const row = new this.#renderer();
      state(row).generation = this.#generation;
      if (typeof this.#skin === 'string') row.skinName = this.#skin;
      else if (this.#skin !== undefined) state(row).inlineSkin = this.#skin;
      return row;
    }
    #resetRows() {
      this.#sample?.dispose();
      this.#sample = undefined;
      this.#rowHeight = undefined;
      this.#colWidth = undefined;
      this.#requested.clear();
      this.#generation++;
      if (this.#watching) this.#updateRows();
      else {
        for (const row of this.#rows.values()) {
          this.removeChild(row);
          row.dispose();
        }
        this.#rows.clear();
        this.#count = 0;
      }
    }
    #sampleSkinProps() {
      const first = this.#rows.values().next().value;
      const row = first && state(first).generation === this.#generation ? first : (this.#sample ??= this.#newRow());
      const skin = state(row).inlineSkin ?? selectedSkin(row);
      return (typeof skin === 'string' ? skins.get(skin) : skin)?.properties ?? {};
    }
    #window() {
      const count = this.#provider?.length ?? 0;
      const s = state(this);
      const viewport = this.parent instanceof Scroller ? state(this.parent) : this.scrollEnabled ? s : undefined;
      const height =
        viewport?.arrangedheight ??
        viewport?.explicitheight ??
        viewport?.properties.height ??
        viewport?.skinProperties.height;
      const width =
        viewport?.arrangedwidth ??
        viewport?.explicitwidth ??
        viewport?.properties.width ??
        viewport?.skinProperties.width;
      const p = s.layout.properties;
      const gap = p.gap ?? 6;
      if (this.#virtual && count) {
        if (s.layout.type === 'VerticalLayout' && typeof height === 'number' && height > 0 && gap >= 0) {
          if (this.#rowHeight === undefined) {
            const declared = this.#sampleSkinProps().height;
            this.#rowHeight = typeof declared === 'number' && declared > 0 ? declared : 0;
          }
          if (this.#rowHeight > 0) {
            const step = this.#rowHeight + gap;
            const extent = count * step - gap;
            const top = p.paddingTop ?? 0;
            const padding = top + (p.paddingBottom ?? 0);
            const origin = top + alignment(p.verticalAlign, Math.max(0, height - padding) - extent);
            const scroll = Math.min(this.scrollV, Math.max(0, padding + extent - height));
            const first = Math.min(count, Math.max(0, Math.floor((scroll - origin + gap) / step)));
            const end = Math.min(count, Math.max(first, Math.ceil((scroll + height - origin) / step)));
            return { first, end, geometry: { kind: 'vertical', step, extent } };
          }
        } else if (s.layout.type === 'HorizontalLayout' && typeof width === 'number' && width > 0 && gap >= 0) {
          if (this.#colWidth === undefined) {
            const declared = this.#sampleSkinProps().width;
            this.#colWidth = typeof declared === 'number' && declared > 0 ? declared : 0;
          }
          if (this.#colWidth > 0) {
            const step = this.#colWidth + gap;
            const extent = count * step - gap;
            const left = p.paddingLeft ?? 0;
            const padding = left + (p.paddingRight ?? 0);
            const origin = left + alignment(p.horizontalAlign, Math.max(0, width - padding) - extent);
            const scroll = Math.min(this.scrollH, Math.max(0, padding + extent - width));
            const first = Math.min(count, Math.max(0, Math.floor((scroll - origin + gap) / step)));
            const end = Math.min(count, Math.max(first, Math.ceil((scroll + width - origin) / step)));
            return { first, end, geometry: { kind: 'horizontal', step, extent } };
          }
        } else if (s.layout.type === 'TileLayout' && typeof height === 'number' && height > 0) {
          if (this.#rowHeight === undefined || this.#colWidth === undefined) {
            const props = this.#sampleSkinProps();
            this.#colWidth ??=
              Number.isFinite(p.columnWidth) && p.columnWidth > 0
                ? p.columnWidth
                : typeof props.width === 'number' && props.width > 0
                  ? props.width
                  : 0;
            this.#rowHeight ??=
              Number.isFinite(p.rowHeight) && p.rowHeight > 0
                ? p.rowHeight
                : typeof props.height === 'number' && props.height > 0
                  ? props.height
                  : 0;
          }
          if (this.#rowHeight > 0 && this.#colWidth > 0) {
            const padX = (p.paddingLeft ?? 0) + (p.paddingRight ?? 0);
            const padY = (p.paddingTop ?? 0) + (p.paddingBottom ?? 0);
            const availW = typeof width === 'number' ? Math.max(0, width - padX) : this.#colWidth;
            const grid = tileGrid(
              [{ width: this.#colWidth, height: this.#rowHeight }],
              availW,
              p,
              Math.max(0, height - padY),
              count
            );
            const { columns, rows, stepY, height: extent } = grid;
            const gapY = stepY - grid.cellHeight;
            const scroll = Math.min(this.scrollV, Math.max(0, padY + extent - height));
            const origin =
              p.verticalAlign === 'bottom' ? (p.paddingBottom ?? 0) + scroll : (p.paddingTop ?? 0) - scroll;
            const firstRow = Math.max(0, Math.floor((gapY - origin) / stepY));
            const endRow = Math.min(rows, Math.max(firstRow, Math.ceil((height - origin) / stepY)));
            return {
              first: Math.min(count, firstRow * columns),
              end: Math.min(count, endRow * columns),
              geometry: { kind: 'tile', ...grid, extent }
            };
          }
        }
      }
      return { first: 0, end: count, geometry: undefined };
    }
    syncWindow() {
      if (!this.#watching || this.#reconciling) return;
      if (this.#needsInitialWindow) {
        this.#needsInitialWindow = false;
        this.#updateRows();
        return;
      }
      const vr = state(this).virtualRows;
      if (vr?.kind === 'vertical' && [...this.#rows.values()].some(row => row.height !== this.#rowHeight))
        this.#rowHeight = 0;
      else if (vr?.kind === 'horizontal' && [...this.#rows.values()].some(row => row.width !== this.#colWidth))
        this.#colWidth = 0;
      const window = this.#window();
      if (
        window.first !== this.#first ||
        window.end !== this.#end ||
        window.geometry?.step !== vr?.step ||
        window.geometry?.extent !== vr?.extent ||
        window.geometry?.columns !== vr?.columns
      ) {
        this.#requested.clear();
        this.#updateRows();
      }
    }
    get realizedRows() {
      return this.#rows.values();
    }
    attachProvider() {
      if (!stageOf(this) || !state(this).initialized || this.#watching) return;
      this.#watching = true;
      this.#provider?.addEventListener('collectionChange', this.#updateRows, this);
      if (mounting && this.#virtual && this.parent instanceof Scroller) {
        this.#needsInitialWindow = true;
        requestLayout(this);
      } else this.#updateRows();
    }
    detachProvider() {
      this.#provider?.removeEventListener('collectionChange', this.#updateRows, this);
      this.#requested.clear();
      this.#needsInitialWindow = false;
      this.#watching = false;
    }
    dispose() {
      this.detachProvider();
      this.#sample?.dispose();
      this.#sample = undefined;
      super.dispose();
    }
    #updateRows(event) {
      if (this.#reconciling) {
        this.#refreshPending = true;
        return;
      }
      let root = this;
      while (states.has(root.parent)) root = root.parent;
      const layout = state(root);
      layout.rowUpdates = (layout.rowUpdates ?? 0) + 1;
      this.#reconciling = true;
      try {
        this.#reconcileRows(event);
        while (this.#refreshPending) {
          this.#refreshPending = false;
          this.#reconcileRows();
        }
      } finally {
        layout.rowUpdates--;
        this.#reconciling = false;
      }
      requestLayout(this);
    }
    #reconcileRows(event) {
      const source = this.#provider;
      const oldRows = this.#rows;
      const selected = this.getElementAt(this.selectedIndex);
      const { first, end, geometry } = this.#window();
      this.#first = first;
      this.#end = end;
      this.#count = source?.length ?? 0;
      state(this).virtualRows = geometry;
      if (event) this.#requested.clear();
      const indexes = Array.from({ length: end - first }, (_, offset) => first + offset);
      for (const index of this.#requested)
        if (index < this.#count && (index < first || index >= end)) indexes.push(index);
      if (indexes.length > end - first) indexes.sort((a, b) => a - b);

      const next = new Map(indexes.map(index => [index, undefined]));
      const positional = event && ['add', 'remove', 'replace', 'update'].includes(event.kind);
      const unused = new Set([...oldRows.values()].filter(row => state(row).generation === this.#generation));
      const byData = new Map();
      for (const row of positional ? [] : [...unused].reverse()) {
        let bucket = byData.get(row.data);
        if (!bucket) byData.set(row.data, (bucket = []));
        bucket.push(row);
      }
      for (const index of indexes) {
        const item = source.getItemAt(index);
        let prior = index;
        if (event?.kind === 'add' && index >= event.location)
          prior = index < event.location + event.items.length ? -1 : index - event.items.length;
        else if (event?.kind === 'remove' && index >= event.location) prior += event.items.length;
        let row;
        if (positional) row = oldRows.get(prior);
        else if (Object.is(oldRows.get(index)?.data, item) && unused.has(oldRows.get(index))) row = oldRows.get(index);
        else {
          const pool = byData.get(item);
          while (pool?.length && !unused.has(pool.at(-1))) pool.pop();
          row = pool?.pop();
        }
        if (unused.has(row)) {
          next.set(index, row);
          unused.delete(row);
        }
      }
      for (const index of indexes) {
        let row = next.get(index);
        if (!row) {
          row = this.#sample ?? (geometry ? unused.values().next().value : undefined) ?? this.#newRow();
          this.#sample = undefined;
          unused.delete(row);
          next.set(index, row);
        }
        row.itemIndex = index;
        row.data = source.getItemAt(index);
        if (
          event?.kind === 'update' &&
          index === event.location &&
          row.dataChanged !== ItemRenderer.prototype.dataChanged
        )
          callGame(row.dataChanged, row);
      }
      const retained = new Set(next.values());
      for (const row of oldRows.values())
        if (!retained.has(row)) {
          this.removeChild(row);
          row.dispose();
        }
      this.#rows = next;
      indexes.forEach((index, slot) => {
        const row = next.get(index);
        if (row.parent !== this || this.getChildAt(slot) !== row) this.addChildAt(row, slot);
      });
      if (this.#sample) {
        this.#sample.dispose();
        this.#sample = undefined;
      }
      if (geometry?.kind === 'vertical' && [...next.values()].some(row => row.height !== this.#rowHeight)) {
        this.#rowHeight = 0;
        this.#refreshPending = true;
      } else if (geometry?.kind === 'horizontal' && [...next.values()].some(row => row.width !== this.#colWidth)) {
        this.#colWidth = 0;
        this.#refreshPending = true;
      }
      this.rowsChanged?.(event, selected);
    }
  }
  class List extends DataGroup {
    #index = -1;
    #pendingIndex;
    #selected;
    #multiple = false;
    #indices = [];
    #items = [];
    #pendingIndices;
    #required = false;
    constructor() {
      super();
      this.touchEnabled = true;
      this.addEventListener('touchTap', this.#tap, this);
    }
    #tap(event) {
      let row = event.target;
      while (row && row.parent !== this) row = row.parent;
      const index = this.getElementIndex(row);
      if (index < 0 || row.enabled === false) return;
      const chosen = this.#indices.includes(index);
      const changes = this.#multiple ? !chosen || !this.#required || this.#indices.length > 1 : index !== this.#index;
      if (changes && this.dispatchEvent(new sdk.Event(events.changing, undefined))) {
        if (this.#multiple) {
          // Egret 5 builds the next selection by prepending each retained index.
          const next = this.#indices.filter(i => i !== index).reverse();
          if (!chosen) next.unshift(index);
          this.selectedIndices = next;
        } else this.selectedIndex = index;
        this.dispatchEvent(new sdk.Event(events.change, undefined));
      }
      ItemTapEvent.dispatchItemTapEvent(this, ItemTapEvent.ITEM_TAP, row);
    }
    get selectedIndex() {
      return this.#index;
    }
    set selectedIndex(value) {
      if (!Number.isInteger(value)) refused('List selection requires an integer index.');
      this.#pendingIndex = this.numElements || value < 0 ? undefined : value;
      // A cleared stack must be able to accept a fresh tap on its first page.
      const cleared =
        this instanceof TabBar &&
        this.dataProvider instanceof extended.controls.ViewStack &&
        this.dataProvider.selectedIndex === -1;
      const minimum = this.#required && !cleared ? 0 : -1;
      const index = this.numElements ? Math.max(minimum, Math.min(this.numElements - 1, value)) : -1;
      this.#pendingIndices = undefined;
      this.#commitSelection(index < 0 ? [] : [index]);
    }
    #commitSelection(indices) {
      this.#indices = indices;
      this.#items = indices.map(index => this.dataProvider.getItemAt(index));
      this.#index = indices[0] ?? -1;
      this.#selected = this.#items[0];
      const selected = new Set(indices);
      for (const row of this.realizedRows) row.selected = selected.has(row.itemIndex);
    }
    get allowMultipleSelection() {
      return this.#multiple;
    }
    set allowMultipleSelection(value) {
      this.#multiple = Boolean(value);
      if (!this.#multiple && (this.#indices.length > 1 || this.#pendingIndices))
        this.selectedIndex = this.#pendingIndices?.[0] ?? this.#index;
    }
    get selectedIndices() {
      return this.#indices.slice();
    }
    set selectedIndices(value) {
      if (!Array.isArray(value) || !value.every(Number.isInteger)) refused('List selection requires integer indices.');
      const indices = [...new Set(value)].filter(i => i >= 0 && (!this.numElements || i < this.numElements));
      if (!this.#multiple) {
        this.selectedIndex = indices[0] ?? -1;
        return;
      }
      this.#pendingIndex = undefined;
      this.#pendingIndices = !this.numElements && indices.length ? indices : undefined;
      if (!indices.length && this.#required && this.numElements) indices.push(0);
      this.#commitSelection(this.numElements ? indices : []);
    }
    get selectedItems() {
      return this.#items.slice();
    }
    set selectedItems(items) {
      if (!Array.isArray(items)) refused('List selection requires an array of items.');
      this.selectedIndices = items.map(item => this.dataProvider?.getItemIndex(item) ?? -1);
    }
    get selectedItem() {
      return this.#selected;
    }
    set selectedItem(value) {
      this.selectedIndex = this.dataProvider?.getItemIndex(value) ?? -1;
    }
    get requireSelection() {
      return this.#required;
    }
    set requireSelection(value) {
      this.#required = Boolean(value);
      if (this.#required && this.#index < 0 && this.numElements) this.selectedIndex = 0;
    }
    rowsChanged(event, previousRow) {
      if (this.#multiple && this.#pendingIndex === undefined) {
        this.selectedIndices =
          this.#pendingIndices ??
          this.#indices.map((index, position) => {
            if (event?.kind === 'add') return index >= event.location ? index + event.items.length : index;
            if (event?.kind === 'remove')
              return index < event.location
                ? index
                : index < event.location + event.items.length
                  ? -1
                  : index - event.items.length;
            if (event?.kind === 'replace' || Object.is(this.dataProvider?.getItemAt(index), this.#items[position]))
              return index;
            return this.dataProvider?.getItemIndex(this.#items[position]) ?? -1;
          });
        return;
      }
      let index = this.#index;
      if (this.#pendingIndex !== undefined) index = this.#pendingIndex;
      else if (index >= 0) {
        if (event?.kind === 'add' && index >= event.location) index += event.items.length;
        else if (event?.kind === 'remove' && index >= event.location)
          index = index < event.location + event.items.length ? -1 : index - event.items.length;
        else if (event?.kind !== 'replace' && !Object.is(this.dataProvider?.getItemAt(index), this.#selected)) {
          index = previousRow && Object.is(previousRow.data, this.#selected) ? this.getElementIndex(previousRow) : -1;
          if (index < 0) index = this.dataProvider?.getItemIndex(this.#selected) ?? -1;
        }
      }
      this.selectedIndex = index;
    }
  }
  class TabBar extends List {
    constructor() {
      super();
      this.requireSelection = true;
      this.useVirtualLayout = false;
      const row = new HorizontalLayout();
      row.gap = 0;
      row.horizontalAlign = 'justify';
      row.verticalAlign = 'contentJustify';
      this.layout = row;
    }
    #switchPage() {
      if (this.dataProvider instanceof extended.controls.ViewStack)
        this.dataProvider.selectedIndex = this.selectedIndex;
    }
    #followPage(event) {
      if (event.property === 'selectedIndex' && this.numElements === this.dataProvider.length)
        this.selectedIndex = this.dataProvider.selectedIndex;
    }
    attachProvider() {
      super.attachProvider();
      if (stageOf(this) && this.dataProvider instanceof extended.controls.ViewStack) {
        this.dataProvider.addEventListener('propertyChange', this.#followPage, this);
        this.addEventListener('change', this.#switchPage, this);
      }
    }
    detachProvider() {
      if (this.dataProvider instanceof extended.controls.ViewStack) {
        this.dataProvider.removeEventListener('propertyChange', this.#followPage, this);
        this.removeEventListener('change', this.#switchPage, this);
      }
      super.detachProvider();
    }
    rowsChanged(event, previousRow) {
      // A stack already accounts for inserted and removed pages. Shifting its index again
      // would select a neighboring tab even though the same page is still visible.
      if (this.dataProvider instanceof extended.controls.ViewStack)
        this.selectedIndex = this.dataProvider.selectedIndex;
      else super.rowsChanged(event, previousRow);
    }
  }
  const ProgressBar = progressClass(Component, game);
  const BitmapLabel = bitmapLabelClass(sized(Container), RES, bitmapFonts, observe, requestLayout, layoutSize);
  class Scroller extends Component {
    #input = [];
    #policyH = ScrollPolicy.AUTO;
    #policyV = ScrollPolicy.AUTO;
    #inertia;
    throwSpeed = 1;
    bounces = false;
    get scrollPolicyH() {
      return this.#policyH;
    }
    set scrollPolicyH(value) {
      this.#policyH = checkScrollPolicy(value);
    }
    get scrollPolicyV() {
      return this.#policyV;
    }
    set scrollPolicyV(value) {
      this.#policyV = checkScrollPolicy(value);
    }
    get viewport() {
      return childrenOf(this)[0];
    }
    set viewport(value) {
      if (value === this.viewport) return;
      if (value != null && !(value instanceof Group)) refused('Expected a Group viewport.');
      this.stopAnimation();
      if (this.viewport) this.removeChild(this.viewport);
      if (value) this.addChild(value);
    }
    stopAnimation() {
      if (this.#inertia) {
        this.#inertia.dispose();
        this.#inertia = undefined;
      }
    }
    removeChild(child) {
      const viewport = child === this.viewport;
      const removed = super.removeChild(child);
      if (viewport) {
        this.stopAnimation();
        child.scrollEnabled = false;
      }
      return removed;
    }
    removeChildren() {
      const viewport = this.viewport;
      this.stopAnimation();
      super.removeChildren();
      if (viewport) viewport.scrollEnabled = false;
    }
    attachScroll() {
      if (this.#input.length || !game.pointer.events.begin || !game.pointer.observe) return;
      let drag;
      let consumed;
      const point = contact => this.globalToLocal(contact.globalX, contact.globalY);
      const axes = viewport => ({
        x:
          this.#policyH !== ScrollPolicy.OFF &&
          (this.#policyH === ScrollPolicy.ON || viewport.contentWidth > viewport.width),
        y:
          this.#policyV !== ScrollPolicy.OFF &&
          (this.#policyV === ScrollPolicy.ON || viewport.contentHeight > viewport.height)
      });
      this.#input.push(
        this.on(
          game.pointer.events.begin,
          event => {
            this.stopAnimation();
            const viewport = this.viewport;
            if (drag || !viewport) return;
            const enabled = axes(viewport);
            if (!enabled.x && !enabled.y) return;
            consumed = undefined;
            const start = point(event.payload);
            drag = {
              session: event.payload.session,
              viewport,
              start,
              lastPos: start,
              lastStamp: event.payload.timestamp,
              vx: 0,
              vy: 0,
              left: viewport.scrollH,
              top: viewport.scrollV,
              moved: false
            };
          },
          { capture: true }
        )
      );
      this.#input.push(
        game.pointer.observe(({ kind, contact }) => {
          if (!drag || contact.session !== drag.session) return;
          if (drag.viewport !== this.viewport) {
            drag = undefined;
            return;
          }
          if (kind === 'move') {
            const active = axes(drag.viewport);
            const here = point(contact);
            const dx = active.x ? drag.start.x - here.x : 0;
            const dy = active.y ? drag.start.y - here.y : 0;
            if (!drag.moved && Math.max(Math.abs(dx), Math.abs(dy)) < 5) return;
            const current = drag;
            if (
              typeof contact.timestamp === 'number' &&
              typeof current.lastStamp === 'number' &&
              contact.timestamp > current.lastStamp
            ) {
              const dt = (contact.timestamp - current.lastStamp) / 1000;
              if (dt > 0 && dt < 0.25) {
                current.vx = active.x ? (current.lastPos.x - here.x) / dt : 0;
                current.vy = active.y ? (current.lastPos.y - here.y) / dt : 0;
              }
            }
            current.lastPos = here;
            current.lastStamp = contact.timestamp;
            if (!current.moved) {
              current.moved = true;
              consumed = current.session;
              UIEvent.dispatchUIEvent(this, UIEvent.CHANGE_START);
            }
            if (current.viewport !== this.viewport || !this.stage) return;
            const view = current.viewport;
            const nextX = Math.max(0, Math.min(view.contentWidth - view.width, current.left + dx));
            const nextY = Math.max(0, Math.min(view.contentHeight - view.height, current.top + dy));
            if (active.x && nextX !== view.scrollH) view.scrollH = nextX;
            if (active.y && nextY !== view.scrollV) view.scrollV = nextY;
            this.dispatchEventWith('change');
          } else if (kind === 'end' || kind === 'cancel') {
            const finished = drag;
            drag = undefined;
            if (!finished.moved) return;
            const speedScale = Math.max(0, Number(this.throwSpeed) || 0);
            let vx = kind === 'end' ? finished.vx * speedScale : 0;
            let vy = kind === 'end' ? finished.vy * speedScale : 0;
            if (Math.hypot(vx, vy) > 80 && game.engine?.clock?.onTick && this.stage) {
              const view = finished.viewport;
              this.#inertia = game.engine.clock.onTick(game.scope, tick => {
                if (this.isDisposed || !this.stage || this.viewport !== view) {
                  this.stopAnimation();
                  return;
                }
                const dt = tick.deltaSeconds;
                if (dt <= 0) return;
                const decay = Math.exp(-5 * dt);
                vx *= decay;
                vy *= decay;
                const maxX = Math.max(0, view.contentWidth - view.width);
                const maxY = Math.max(0, view.contentHeight - view.height);
                const nx = Math.max(0, Math.min(maxX, view.scrollH + vx * dt));
                const ny = Math.max(0, Math.min(maxY, view.scrollV + vy * dt));
                if (nx === 0 || nx === maxX) vx = 0;
                if (ny === 0 || ny === maxY) vy = 0;
                const changed = nx !== view.scrollH || ny !== view.scrollV;
                if (nx !== view.scrollH) view.scrollH = nx;
                if (ny !== view.scrollV) view.scrollV = ny;
                if (changed) this.dispatchEventWith('change');
                if (Math.hypot(vx, vy) < 12) {
                  this.stopAnimation();
                  UIEvent.dispatchUIEvent(this, UIEvent.CHANGE_END);
                }
              });
            } else {
              UIEvent.dispatchUIEvent(this, UIEvent.CHANGE_END);
            }
          }
        })
      );
      this.#input.push(
        this.on(
          game.pointer.events.tap,
          event => {
            if (consumed && event.payload.session === consumed) {
              event.stopImmediatePropagation();
              consumed = undefined;
            }
          },
          { capture: true }
        )
      );
    }
    detachScroll() {
      this.stopAnimation();
      for (const off of this.#input) off();
      this.#input.length = 0;
    }
  }
  class EditableText extends sized(TextField) {
    #verticalAlign = 'top';
    get verticalAlign() {
      return this.#verticalAlign;
    }
    set verticalAlign(value) {
      if (!['top', 'middle', 'bottom'].includes(value)) refused('Unsupported editable text alignment.');
      this.#verticalAlign = value;
      this.alignText();
    }
    onLegacyTextReady() {
      super.onLegacyTextReady();
      this.alignText();
    }
    alignText() {
      const display = this.legacyTextDisplay;
      if (!display || this.isDisposed) return;
      const height = state(this).arrangedheight ?? state(this).explicitheight;
      const shift = measureBaselineShift?.(this);
      const bounds = display.getBounds();
      const remaining = Math.max(0, (height ?? 0) - (shift === undefined ? bounds.height : this.size));
      const top = alignment(this.#verticalAlign, remaining);
      display.y = shift === undefined ? top - (height === undefined ? 0 : bounds.y) : Math.round(top) + shift;
    }
    prompt = '';
    promptColor = 0x888888;
    constructor() {
      super();
      this.type = 'input';
    }
  }

  const extended = createEuiControls({
    sdk,
    game,
    Component,
    Group,
    Button,
    EditableText,
    Label,
    EventDispatcher,
    UIEvent,
    CollectionEvent,
    events,
    state,
    requestLayout,
    watchField,
    callGame
  });

  const classes = {
    EditableText,
    TabBar,
    ProgressBar,
    BitmapLabel,
    Skin,
    Group,
    Component,
    UILayer,
    Rect,
    Image,
    Label,
    Button,
    List,
    DataGroup,
    ItemRenderer,
    Scroller,
    ...extended.controls
  };
  const layoutKeys = new Set([
    'id',
    'width',
    'height',
    'minWidth',
    'maxWidth',
    'minHeight',
    'maxHeight',
    'left',
    'right',
    'top',
    'bottom',
    'horizontalCenter',
    'verticalCenter',
    'percentWidth',
    'percentHeight',
    'includeInLayout'
  ]);

  // A custom tag is untyped during EXML parsing. Convert inherited label
  // literals once its constructor is known, leaving author-defined fields alone.
  function labelLiteral(key, value) {
    if (typeof value !== 'string') return value;
    if (['size', 'lineSpacing', 'stroke', 'maxChars'].includes(key)) {
      const number = Number(value);
      if (
        !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(value) ||
        Math.abs(number) > 1_000_000 ||
        (key === 'size' && number <= 0) ||
        (key === 'stroke' && (number < 0 || number > 512))
      )
        refused('Invalid numeric Label property ' + key + '.');
      return number;
    }
    if (key === 'textColor' || key === 'strokeColor') {
      if (/^#(?:[\da-f]{3}|[\da-f]{6})$/i.test(value)) {
        const hex = value.slice(1);
        return Number.parseInt(hex.length === 3 ? [...hex].map(c => c + c).join('') : hex, 16);
      }
      if (!/^(?:0x[\da-f]{1,6}|\d+)$/i.test(value) || Number(value) > 0xffffff) refused('Invalid Label color.');
      return Number(value);
    }
    if (['bold', 'italic', 'multiline', 'wordWrap'].includes(key)) {
      if (value !== 'true' && value !== 'false') refused('Invalid boolean Label property ' + key + '.');
      return value === 'true';
    }
    return value;
  }

  function refreshProperties(node, owner, active) {
    const data = state(node);
    const descriptor = data.descriptor;
    if (!descriptor) return;
    const overrides = descriptor.overrides?.[owner.currentState] ?? {};
    const values = { ...descriptor.properties, ...overrides };
    data.beforeConstraint ??= {};
    const restorePosition = {};
    for (const [axis, fields] of [
      ['x', ['left', 'right', 'horizontalCenter']],
      ['y', ['top', 'bottom', 'verticalCenter']]
    ]) {
      if (fields.some(key => Object.hasOwn(overrides, key))) {
        if (!Object.hasOwn(data.beforeConstraint, axis)) data.beforeConstraint[axis] = node[axis];
      } else if (Object.hasOwn(data.beforeConstraint, axis)) {
        restorePosition[axis] = data.beforeConstraint[axis];
        delete data.beforeConstraint[axis];
      }
    }
    const keys = new Set([...Object.keys(values), ...data.applied.keys()]);
    for (const key of keys) {
      const value =
        descriptor.type === 'Custom' && node instanceof Label ? labelLiteral(key, values[key]) : values[key];
      const overridden = Object.hasOwn(descriptor.overrides?.[owner.currentState] ?? {}, key);
      const binding = value?.binding;
      const previous = data.applied.get(key);
      if (
        previous &&
        previous.value === value &&
        previous.overridden === overridden &&
        (!binding || Boolean(previous.off) === active)
      )
        continue;
      previous?.off?.();
      if (!data.defaults.has(key) && !layoutKeys.has(key)) {
        if (
          !(key in node) ||
          (typeof node[key] === 'function' && !(key === 'itemRenderer' && node instanceof DataGroup))
        )
          refused('Unsupported EUI property ' + key + ' on ' + node.constructor.name + '.');
        data.defaults.set(key, node[key]);
      }
      const write = next => {
        if (next === undefined || next === null) delete data.properties[key];
        else data.properties[key] = next;
        if (!layoutKeys.has(key)) node[key] = next ?? data.defaults.get(key);
        if (data.initialized) requestLayout(node);
      };
      const restore = previous?.overridden ? previous.restore : undefined;
      const record = {
        value,
        overridden,
        restore: overridden ? (restore ?? { value: layoutKeys.has(key) ? data.properties[key] : node[key] }) : undefined
      };
      data.applied.set(key, record);
      if (binding) {
        if (active) record.off = bind(binding, owner, write, overridden ? undefined : restore);
      } else write(!overridden && restore ? restore.value : value);
      if (value === undefined) data.applied.delete(key);
    }
    Object.assign(node, restorePosition);
  }

  const shadowableEdges = new Set(['left', 'right', 'top', 'bottom', 'horizontalCenter', 'verticalCenter']);
  function skinPart(owner, id, node) {
    const descriptor = Object.getOwnPropertyDescriptor(owner, id);
    if (descriptor === undefined) {
      if (id in owner && !(shadowableEdges.has(id) && state(owner)?.properties?.[id] === undefined))
        refused('EXML skin part conflicts with an inherited member: ' + id);
      Object.defineProperty(owner, id, { value: node, enumerable: true, writable: true, configurable: true });
    } else {
      if (!Object.hasOwn(descriptor, 'value') || !descriptor.writable || descriptor.value != null)
        refused('EXML skin part already exists: ' + id);
      owner[id] = node;
    }
    if (node.name === '') node.name = id;
  }

  function construct(descriptor, owner, groups) {
    const Type = descriptor.type === 'Custom' ? customTypes.get(descriptor.className) : classes[descriptor.type];
    if (!Type || Type === Skin || Type === UILayer)
      refused('Unsupported EUI element ' + (descriptor.className ?? descriptor.type) + '.');
    const node = new Type();
    const data = state(node);
    if (!data) refused('Custom skin children must extend an admitted EUI component.');
    Object.assign(data, { descriptor, owner, applied: new Map(), defaults: new Map() });
    data.layout = descriptor.layout ?? data.layout;
    if (descriptor.inlineSkin) data.inlineSkin = descriptor.inlineSkin;
    if (descriptor.itemRendererSkin) node.itemRendererSkinName = descriptor.itemRendererSkin;
    const id = descriptor.properties.id;
    if (id) skinPart(owner, id, node);
    refreshProperties(node, owner, false);
    // Classic skin assignment exposes parts immediately. Stage callbacks still belong to enter().
    if (descriptor.inlineSkin) attachSkin(node, descriptor.inlineSkin);
    // A compiled skin can be shared. Each instance owns its collection and mutable rows.
    if (descriptor.inlineRows)
      node.dataProvider = new ArrayCollection(descriptor.inlineRows.map(item => ({ ...item })));
    if (descriptor.children.length) {
      const children = descriptor.children.map(child => construct(child, owner, groups));
      groups.push({ parent: node, children });
    }
    return node;
  }

  function applyState(owner, groups) {
    for (const { parent, children } of groups) {
      const wanted = children.filter(child => {
        const { includeIn, excludeFrom } = state(child).descriptor;
        return (!includeIn || includeIn.includes(owner.currentState)) && !excludeFrom?.includes(owner.currentState);
      });
      for (const child of children) {
        if (!wanted.includes(child) && child.parent === parent) parent.removeChild(child);
        refreshProperties(child, owner, Boolean(stageOf(child)));
      }
      for (let index = 0; index < wanted.length; index++) {
        const child = wanted[index];
        if (child.parent === parent) continue;
        const next = wanted.slice(index + 1).find(part => part.parent === parent);
        parent.addChildAt(child, next ? parent.getChildIndex(next) : parent.numChildren);
      }
    }
    requestLayout(owner);
  }

  function resolveDimension(data, axis, parent, start, end, percent) {
    const properties = data.properties;
    if (properties[start] !== undefined && properties[end] !== undefined)
      return Math.max(0, parent - properties[start] - properties[end]);
    const relative = properties[percent] === undefined ? properties[axis] : properties[percent] + '%';
    if (typeof relative === 'string') return dimension(relative, parent);
    const explicit = data['explicit' + axis];
    if (explicit !== undefined) return explicit;
    const value =
      properties[axis] ?? (properties[percent] === undefined ? data.skinProperties[axis] : properties[percent] + '%');
    return value === undefined ? undefined : dimension(value, parent);
  }

  function resolveSize(node, parentWidth, parentHeight) {
    const data = state(node);
    data.arrangedwidth = resolveDimension(data, 'width', parentWidth, 'left', 'right', 'percentWidth');
    data.arrangedheight = resolveDimension(data, 'height', parentHeight, 'top', 'bottom', 'percentHeight');
    if (node instanceof UILayer) {
      data.arrangedwidth ??= stageSize.width;
      data.arrangedheight ??= stageSize.height;
    }
  }

  function alignment(value, available) {
    if (value === 'right' || value === 'bottom') return available;
    if (value === 'center' || value === 'middle') return available / 2;
    return 0;
  }

  function placeBasic(child, properties, width, height) {
    if (properties.left !== undefined) child.x = properties.left + child.anchorOffsetX;
    else if (properties.right !== undefined) child.x = width - properties.right - child.width + child.anchorOffsetX;
    else if (properties.horizontalCenter !== undefined)
      child.x = Math.round((width - child.width) / 2 + properties.horizontalCenter) + child.anchorOffsetX;
    if (properties.top !== undefined) child.y = properties.top + child.anchorOffsetY;
    else if (properties.bottom !== undefined) child.y = height - properties.bottom - child.height + child.anchorOffsetY;
    else if (properties.verticalCenter !== undefined)
      child.y = Math.round((height - child.height) / 2 + properties.verticalCenter) + child.anchorOffsetY;
  }

  function removeViewportLabel(label) {
    if (viewportLabels.delete(label) && !viewportLabels.size) {
      viewportScope?.dispose();
      viewportScope = undefined;
    }
  }

  function updateRaster(label) {
    if (label.isDisposed) {
      removeViewportLabel(label);
      return;
    }
    const height = state(label)?.arrangedheight ?? label.legacyRasterBoxHeight;
    const guard = label.size;
    let bounded = height > 0 && guard > 0 && (label.legacyRasterLineCount ?? 1) === 1 && !/[\n\r]/.test(label.text);
    let top = -guard,
      bottom = height + guard,
      inViewport = false,
      outside = false;
    for (let at = label; at.parent; at = at.parent) {
      const parent = at.parent;
      if (at.scaleX !== 1 || at.scaleY !== 1 || at.rotation || at.skewX || at.skewY) bounded = false;
      const offset = at.y - at.anchorOffsetY - (state(at)?.viewportOffset ?? 0);
      top += offset;
      bottom += offset;
      if (!(parent instanceof Group) || parent instanceof DataGroup || !state(parent).scrollClip) continue;
      inViewport = true;
      const clip = parent.clipRect;
      if (bounded && (bottom <= clip.y || top >= clip.y + clip.height)) {
        outside = true;
        break;
      }
    }
    if (inViewport && stageOf(label)) {
      viewportLabels.add(label);
      if (!viewportScope) {
        viewportScope = game.engine.createScope();
        const watch = game.engine.watchDisplayRevision(viewportScope);
        let last = watch.revision;
        game.engine.clock.onTick(viewportScope, () => {
          if (last === watch.revision) return;
          for (const candidate of viewportLabels) updateRaster(candidate);
          last = watch.revision;
        });
      }
    } else removeViewportLabel(label);
    if (outside && !clippedText.has(label)) {
      clippedText.add(label);
      label.setLegacyRasterActive(false);
    } else if (!outside && clippedText.delete(label)) label.setLegacyRasterActive(true);
  }

  function projectUnmanagedText(node) {
    if (node instanceof TextField) updateRaster(node);
    else if (node instanceof sdk.DisplayObjectContainer)
      for (let i = 0; i < node.numChildren; i++) projectUnmanagedText(node.getChildAt(i));
  }

  function childPercent(child, axis, percentKey) {
    const props = state(child).properties;
    if (typeof props[percentKey] === 'number' && Number.isFinite(props[percentKey]))
      return Math.max(0, props[percentKey]);
    if (typeof props[axis] === 'string' && props[axis].endsWith('%'))
      return Math.max(0, Number.parseFloat(props[axis]) || 0);
    return undefined;
  }

  function arrange(node) {
    const data = state(node);
    if (!data || data.arranging || node.isDisposed) return;
    data.arranging = true;
    try {
      if (node instanceof DataGroup) node.syncWindow();
      const children = childrenOf(node);
      const parentWidth = data.arrangedwidth ?? data.explicitwidth ?? 0;
      const parentHeight = data.arrangedheight ?? data.explicitheight ?? 0;
      for (const child of children) resolveSize(child, parentWidth, parentHeight);
      const width = node.width,
        height = node.height;
      const layout = data.layout?.type ?? 'BasicLayout';
      const p = data.layout?.properties ?? {};
      const left = p.paddingLeft ?? 0,
        top = p.paddingTop ?? 0;
      const innerWidth = Math.max(0, width - left - (p.paddingRight ?? 0));
      const innerHeight = Math.max(0, height - top - (p.paddingBottom ?? 0));
      const gap = p.gap ?? (layout === 'VerticalLayout' || layout === 'HorizontalLayout' ? 6 : 0);
      if (node instanceof Group) node.updateScroll(width, height);
      const included = children.filter(child => state(child).properties.includeInLayout !== false);
      for (const child of children)
        resolveSize(
          child,
          layout === 'VerticalLayout' ? innerWidth : width,
          layout === 'HorizontalLayout' ? innerHeight : height
        );
      if ((layout === 'HorizontalLayout' || layout === 'VerticalLayout') && included.length) {
        const horizontal = layout === 'HorizontalLayout';
        const axis = horizontal ? 'width' : 'height';
        const percentKey = horizontal ? 'percentWidth' : 'percentHeight';
        const innerMain = horizontal ? innerWidth : innerHeight;
        const flexItems = [];
        let fixedTotal = 0;
        for (const child of included) {
          const pct = childPercent(child, axis, percentKey);
          if (pct !== undefined) flexItems.push({ child, pct });
          else fixedTotal += child[axis];
        }
        if (flexItems.length > 0) {
          const remainder = Math.max(0, innerMain - fixedTotal - gap * (included.length - 1));
          const sumPct = flexItems.reduce((acc, item) => acc + item.pct, 0);
          const denom = sumPct > 100 ? sumPct : 100;
          for (const { child, pct } of flexItems) {
            state(child)['arranged' + axis] = clamp(child, axis, Math.round((remainder * pct) / denom));
          }
        }
      }
      if (layout === 'HorizontalLayout' && included.length) {
        if (p.horizontalAlign === 'justify') {
          const preferred = included.map(child => child.width);
          const widths = tabWidths(preferred, Math.max(0, innerWidth - gap * (preferred.length - 1)));
          included.forEach((child, index) => {
            state(child).arrangedwidth = widths[index];
          });
        } else if (p.horizontalAlign === 'contentJustify') {
          const widest = Math.max(innerWidth, ...included.map(child => child.width));
          for (const child of included) state(child).arrangedwidth = clamp(child, 'width', widest);
        }
        if (p.verticalAlign === 'justify') {
          for (const child of included) state(child).arrangedheight = clamp(child, 'height', innerHeight);
        } else if (p.verticalAlign === 'contentJustify') {
          const tallest = Math.max(innerHeight, ...included.map(child => child.height));
          for (const child of included) state(child).arrangedheight = tallest;
        }
      } else if (layout === 'VerticalLayout' && included.length) {
        if (p.horizontalAlign === 'justify') {
          for (const child of included) state(child).arrangedwidth = clamp(child, 'width', innerWidth);
        } else if (p.horizontalAlign === 'contentJustify') {
          const widest = Math.max(innerWidth, ...included.map(child => child.width));
          for (const child of included) state(child).arrangedwidth = clamp(child, 'width', widest);
        }
        if (p.verticalAlign === 'justify' && !data.virtualRows) {
          const preferred = included.map(child => child.height);
          const heights = tabWidths(preferred, Math.max(0, innerHeight - gap * (preferred.length - 1)));
          included.forEach((child, index) => {
            state(child).arrangedheight = heights[index];
          });
        } else if (p.verticalAlign === 'contentJustify' && !data.virtualRows) {
          const tallest = Math.max(innerHeight, ...included.map(child => child.height));
          for (const child of included) state(child).arrangedheight = clamp(child, 'height', tallest);
        }
      }
      const vr = data.virtualRows;
      const totalWidth =
        vr?.kind === 'horizontal'
          ? vr.extent
          : included.reduce((value, child) => value + child.width, 0) + Math.max(0, included.length - 1) * gap;
      const totalHeight =
        vr && vr.kind !== 'horizontal'
          ? vr.extent
          : included.reduce((value, child) => value + child.height, 0) + Math.max(0, included.length - 1) * gap;
      const grid =
        layout === 'TileLayout'
          ? vr?.kind === 'tile'
            ? vr
            : tileGrid(included, innerWidth, p, innerHeight)
          : undefined;
      let cellIndex = 0;
      let cursorX =
        left +
        alignment(p.horizontalAlign, innerWidth - totalWidth) -
        (node instanceof DataGroup && node.scrollEnabled && vr?.kind === 'horizontal' ? node.scrollH : 0);
      let cursorY =
        top +
        alignment(p.verticalAlign, innerHeight - totalHeight) -
        (node instanceof DataGroup && node.scrollEnabled && vr && vr.kind !== 'horizontal' ? node.scrollV : 0);

      for (const child of children) {
        const properties = state(child).properties;
        if (properties.includeInLayout !== false) {
          if (layout === 'HorizontalLayout') {
            child.x = cursorX + child.anchorOffsetX + (vr?.kind === 'horizontal' ? child.itemIndex * vr.step : 0);
            child.y = top + alignment(p.verticalAlign, innerHeight - child.height) + child.anchorOffsetY;
            if (vr?.kind !== 'horizontal') cursorX += child.width + gap;
          } else if (layout === 'VerticalLayout') {
            child.x = left + alignment(p.horizontalAlign, innerWidth - child.width) + child.anchorOffsetX;
            child.y = cursorY + child.anchorOffsetY + (vr?.kind === 'vertical' ? child.itemIndex * vr.step : 0);
            if (vr?.kind !== 'vertical') cursorY += child.height + gap;
          } else if (grid) {
            const idx = vr?.kind === 'tile' ? child.itemIndex : cellIndex++;
            const dx = (idx % grid.columns) * grid.stepX;
            const dy = Math.floor(idx / grid.columns) * grid.stepY;
            const scroll = vr?.kind === 'tile' && node.scrollEnabled ? node.scrollV : 0;
            const x = p.horizontalAlign === 'right' ? innerWidth - grid.cellWidth - dx : dx;
            const y = p.verticalAlign === 'bottom' ? innerHeight - grid.cellHeight - dy : dy;
            if ((p.horizontalAlign ?? 'justify') === 'justify')
              state(child).arrangedwidth = clamp(child, 'width', Math.round(grid.cellWidth));
            if ((p.verticalAlign ?? 'justify') === 'justify')
              state(child).arrangedheight = clamp(child, 'height', Math.round(grid.cellHeight));
            child.x =
              Math.round(left + x + alignment(p.horizontalAlign, grid.cellWidth - child.width)) + child.anchorOffsetX;
            child.y =
              Math.round(top + y + alignment(p.verticalAlign, grid.cellHeight - child.height)) +
              child.anchorOffsetY -
              scroll;
          } else if (layout === 'BasicLayout') placeBasic(child, properties, width, height);
          else refused('Unsupported EUI layout ' + layout + '.');
        }
        if (node instanceof Scroller && node.viewport === child) {
          state(child).arrangedwidth = width;
          state(child).arrangedheight = height;
          child.x = child.anchorOffsetX;
          child.y = child.anchorOffsetY;
          if (!child.scrollEnabled) child.scrollEnabled = true;
        }
        arrange(child);
      }
      if (node instanceof Label) node.alignText();
      if (node instanceof EditableText) {
        node.alignText();
        node.updateLegacyInputArea();
      }
      if (node instanceof TextField) updateRaster(node);
      else if (node.numChildren > children.length) {
        for (let i = 0; i < node.numChildren; i++) {
          const child = node.getChildAt(i);
          if (!states.has(child)) projectUnmanagedText(child);
        }
      }
      if (node instanceof BitmapLabel)
        node.setBitmapBox(data.arrangedwidth ?? data.explicitwidth, data.arrangedheight ?? data.explicitheight);
      if (node instanceof ProgressBar) node.refreshProgress();
      if (node instanceof extended.controls.SliderBase) node.updateSkinDisplayList();
      if (node instanceof Rect) node.redraw();
      if (node instanceof Image) node.resizeImage();
      if (node.touchEnabled && !(node instanceof EditableText)) {
        const minTap = padHitArea > 0 && node instanceof Button ? padHitArea : 0;
        const padX = width > 0 && width < minTap ? (minTap - width) / 2 : 0;
        const padY = height > 0 && height < minTap ? (minTap - height) / 2 : 0;
        node.hitArea =
          !(node instanceof Group && node.touchThrough) && width > 0 && height > 0
            ? {
                x: (data.viewportOffsetX ?? 0) - padX,
                y: (data.viewportOffset ?? 0) - padY,
                width: width + padX * 2,
                height: height + padY * 2
              }
            : undefined;
      }
    } finally {
      data.arranging = false;
    }
  }

  function selectedSkin(node) {
    const data = state(node);
    if (data.skin !== undefined) return data.skin;
    if (!themeLoaded) return undefined;
    const name = customNames.get(node.constructor) ?? node.constructor.name;
    let fallback;
    for (
      let proto = Object.getPrototypeOf(node.constructor);
      proto && proto !== Component;
      proto = Object.getPrototypeOf(proto)
    ) {
      const pName = customNames.get(proto) ?? proto.name;
      fallback = compiledDefaults.get('eui.' + pName) ?? theme?.skins?.['eui.' + pName];
      if (fallback) break;
    }
    return (
      compiledDefaults.get(name) ??
      compiledDefaults.get('eui.' + name) ??
      theme?.skins?.[name] ??
      theme?.skins?.['eui.' + name] ??
      fallback
    );
  }

  function attachTweenGroup(node, group) {
    const { Tween, Ease } = getTweenServices();
    let handles = [];
    let paused = false;
    const pause = () => {
      for (const handle of handles) handle.setPaused(true);
      paused = true;
    };
    const stop = () => {
      pause();
      handles = [];
      paused = false;
    };
    const part = new EventDispatcher();
    part.pause = pause;
    part.stop = stop;
    part.play = position => {
      if (position !== undefined && position !== 0) refused('Only playback from the start or resume is supported.');
      if (paused && position === undefined) {
        for (const handle of handles) handle.setPaused(false);
        paused = false;
        return;
      }
      stop();
      let pending = group.tracks.length;
      for (const track of group.tracks) {
        const handle = Tween.get(node[track.target]);
        handles.push(handle);
        for (const step of track.steps) {
          if (step.kind === 'Wait') handle.wait(step.duration);
          else if (step.kind === 'Set') handle.set(step.values);
          else handle.to(step.values, step.duration, Ease[step.ease]);
        }
        handle.call(() => {
          if (--pending === 0) {
            handles = [];
            part.dispatchEvent(new LegacyEvent('complete'));
          }
        });
      }
    };
    skinPart(node, group.id, part);
    (state(node).skinTweens ??= []).push([group.id, part]);
  }

  function detachSkin(node) {
    const data = state(node);
    if (!data?.skinApplied) return;
    for (const [id, group] of data.skinTweens ?? []) {
      group.stop();
      if (node[id] === group) node[id] = null;
    }
    data.skinTweens = undefined;
    data.stopCompiledBindings?.();
    data.stopCompiledBindings = undefined;
    data.startCompiledBindings = undefined;
    for (const part of data.skinParts ?? []) {
      const id = state(part)?.descriptor?.properties?.id;
      if (id && node[id] === part) {
        if (node.partRemoved && node.partRemoved !== Component.prototype.partRemoved)
          callGame(node.partRemoved, node, id, part);
        node[id] = null;
      }
      if (part.parent === node) node.removeChild(part);
      if (!part.isDisposed) part.dispose();
    }
    if (data.attachedPartIds) {
      for (const [id, part] of data.attachedPartIds) {
        if (node[id] === part) {
          if (node.partRemoved && node.partRemoved !== Component.prototype.partRemoved)
            callGame(node.partRemoved, node, id, part);
          node[id] = null;
        }
      }
      data.attachedPartIds = undefined;
    }
    data.skinParts = undefined;
    data.skinStates = undefined;
    data.skinProperties = {};
    data.refreshState = undefined;
    data.skinApplied = false;
  }

  function attachSkin(node, name) {
    const data = state(node);
    if (data.skinApplied) return;
    const build = compiledSkins.get(name);
    if (build) {
      if (activeSkins.has(build)) refused('Recursive precompiled skin: ' + name);
      activeSkins.add(build);
      let children = [],
        owned = [],
        stop,
        clear;
      const attachedParts = [];
      const before = {
        skin: data.skin,
        skinParts: data.skinParts,
        skinStates: data.skinStates,
        currentState: data.currentState,
        skinProperties: data.skinProperties,
        refreshState: data.refreshState,
        startCompiledBindings: data.startCompiledBindings,
        stopCompiledBindings: data.stopCompiledBindings
      };
      try {
        const value = build(node);
        children = value.children;
        owned = value.owned;
        clear = value.clear;
        if (owned.some(child => !states.has(child)))
          refused('Compiled skin requires an unavailable EUI control: ' + name);
        for (const [id, part] of value.parts) {
          const descriptor = Object.getOwnPropertyDescriptor(node, id);
          skinPart(node, id, part);
          attachedParts.push([id, descriptor]);
        }
        data.attachedPartIds = value.parts.slice();
        data.skinProperties = { ...before.skinProperties };
        for (const key of ['width', 'height', 'minWidth', 'minHeight', 'maxWidth', 'maxHeight']) {
          if (value.skin[key] !== undefined) data.skinProperties[key] = dimension(value.skin[key], 0);
        }
        data.skin = name;
        data.skinParts = owned;
        data.skinStates = value.states;
        data.currentState ||= value.states[0] ?? '';
        data.refreshState = () => {
          if (data.currentState) value.apply(data.currentState);
        };
        if (value.states.length && !value.states.includes(data.currentState))
          refused('Unknown initial EUI state: ' + data.currentState);
        for (const child of children) node.addChild(child);
        const observers = compiledObservers(node, value.bindings);
        stop = data.stopCompiledBindings = observers.stop;
        data.startCompiledBindings = observers.start;
        observers.start();
        if (!stageOf(node)) observers.stop();
        data.refreshState();
        for (const [id, part] of value.parts) callGame(node.partAdded, node, id, part);
        data.skinApplied = true;
      } catch (error) {
        stop?.();
        try {
          clear?.();
        } catch {
          /* Keep the original project callback error. */
        }
        for (const [id, descriptor] of attachedParts.reverse()) {
          if (descriptor) Object.defineProperty(node, id, descriptor);
          else delete node[id];
        }
        for (const child of owned) if (states.has(child) && !child.isDisposed) child.dispose();
        Object.assign(data, before);
        throw error;
      } finally {
        activeSkins.delete(build);
      }
      node.dispatchEvent(new sdk.Event(events.complete, undefined));
      return;
    }
    const skin = typeof name === 'string' ? skins.get(name) : name;
    if (!skin) refused('Unknown EXML skin ' + name + '.');
    if (activeSkins.has(skin)) refused('Recursive EXML skin reference: ' + name + '.');
    activeSkins.add(skin);
    if (typeof name === 'string') data.skin = name;
    data.skinProperties = skin.properties;
    data.layout ??= skin.layout;
    try {
      data.skinStates = skin.states ?? [];
      if (data.currentState && data.skinStates.length && !data.skinStates.includes(data.currentState))
        refused('Unknown initial EUI state: ' + data.currentState);
      data.currentState ||= skin.initialState ?? data.skinStates[0] ?? '';
      const groups = [];
      const parts = skin.children.map(descriptor => construct(descriptor, node, groups));
      groups.push({ parent: node, children: parts });
      data.skinParts = groups.flatMap(group => group.children);
      for (const group of skin.tweenGroups ?? []) attachTweenGroup(node, group);
      data.refreshState = () => applyState(node, groups);
      data.refreshState();
      for (const group of groups)
        for (const part of group.children) {
          const id = state(part).descriptor.properties.id;
          if (id && node.partAdded && node.partAdded !== Component.prototype.partAdded)
            callGame(node.partAdded, node, id, part);
        }
    } finally {
      data.pendingChildren = undefined;
      activeSkins.delete(skin);
    }
    data.skinApplied = true;
    node.dispatchEvent(new sdk.Event(events.complete, undefined));
  }

  function enter(node) {
    if (node instanceof TextField) updateRaster(node);
    const data = state(node);
    if (!data) return;
    liveNodes.add(node);
    if (!data.initialized) {
      data.initialized = true;
      const initial = data.inlineSkin ?? selectedSkin(node);
      if (initial !== undefined) attachSkin(node, initial);
      else data.acceptInitialSkin = true;
      const complete = () => {
        if (!node.isDisposed) UIEvent.dispatchUIEvent(node, UIEvent.CREATION_COMPLETE);
      };
      const finishChildren = () => {
        if (node.isDisposed) return;
        data.acceptInitialSkin = false;
        if (initial === undefined && data.skin !== undefined && !data.skinApplied) attachSkin(node, data.skin);
        if (node instanceof Button) {
          node.updateState();
          node.updateLabel();
          node.updateIcon();
        }
        if (node instanceof ItemRenderer) {
          node.selected = node.selected;
          if (node.dataChanged !== ItemRenderer.prototype.dataChanged) callGame(node.dataChanged, node);
        }
        requestLayout(node);
        const finished =
          node.childrenCreated && node.childrenCreated !== Component.prototype.childrenCreated
            ? callGame(node.childrenCreated, node)
            : undefined;
        if (finished && typeof finished.then === 'function') return Promise.resolve(finished).then(complete);
        complete();
      };
      const created =
        node.createChildren && node.createChildren !== Component.prototype.createChildren
          ? callGame(node.createChildren, node)
          : undefined;
      if (created && typeof created.then === 'function') observe(Promise.resolve(created).then(finishChildren));
      else {
        const finished = finishChildren();
        if (finished && typeof finished.then === 'function') observe(finished);
      }
    }
    data.startCompiledBindings?.();
    if (data.owner) refreshProperties(node, data.owner, true);
    if (node instanceof DataGroup) node.attachProvider();
    if (node instanceof Scroller) node.attachScroll();
    if (node instanceof Image) node.loadSource();
    requestLayout(node);
  }

  function leave(node) {
    if (node instanceof TextField) {
      removeViewportLabel(node);
      if (clippedText.delete(node)) node.setLegacyRasterActive(true);
    }
    if (states.has(node)) detachObservers(node);
  }

  function registerCustomComponent(name, ctor) {
    if (
      !(typeof name === 'string' && /^[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*$/.test(name)) ||
      typeof ctor !== 'function' ||
      !(ctor.prototype instanceof Component || ctor.prototype instanceof Image || ctor.prototype instanceof Label) ||
      compiledTypes.has(name) ||
      (customTypes.has(name) && customTypes.get(name) !== ctor)
    )
      refused('Invalid custom EUI component: ' + name);
    customTypes.set(name, ctor);
    customNames.set(ctor, name);
  }
  class Theme extends Container {
    constructor(url) {
      super();
      if (url !== theme?.themePath) refused('Theme must be admitted by the migration CLI.');
      themeLoaded = true;
      observe(Promise.resolve().then(() => this.dispatchEvent(new sdk.Event(events.complete, undefined))));
    }
  }

  return {
    eui: Object.freeze({
      ...classes,
      BasicLayout,
      HorizontalLayout,
      VerticalLayout,
      TileLayout,
      RowAlign,
      ColumnAlign,
      TileOrientation,
      ScrollPolicy,
      Direction,
      Theme,
      ArrayCollection,
      Watcher: extended.Watcher,
      Binding: extended.Binding,
      registerCustomComponent,
      registerPrecompiledSkins(entries, defaults, types = new Map()) {
        for (const [name, type] of types) {
          if (typeof type !== 'function' || compiledTypes.has(name) || customTypes.has(name))
            refused('Invalid or duplicate precompiled skin type: ' + name);
        }
        for (const key of entries.keys()) if (compiledSkins.has(key)) refused('Duplicate precompiled skin: ' + key);
        for (const [control, target] of Object.entries(defaults)) {
          if (compiledDefaults.has(control) && compiledDefaults.get(control) !== target)
            refused('Conflicting default skin for ' + control);
        }
        for (const [name, type] of types) compiledTypes.set(name, type);
        for (const [key, build] of entries) compiledSkins.set(key, build);
        for (const [control, target] of Object.entries(defaults))
          if (entries.has(target)) compiledDefaults.set(control, target);
      },
      ItemTapEvent,
      CollectionEvent,
      CollectionEventKind: Object.freeze({
        ADD: 'add',
        REMOVE: 'remove',
        REPLACE: 'replace',
        UPDATE: 'update',
        REFRESH: 'refresh',
        RESET: 'reset'
      }),
      PropertyEvent: Object.freeze({
        PROPERTY_CHANGE: 'propertyChange',
        dispatchPropertyEvent(target, type, property) {
          const event = new LegacyEvent(type);
          event.property = property;
          return target.dispatchEvent(event);
        }
      }),
      UIEvent
    }),
    resolveDefinition(name) {
      return customTypes.get(name) ?? compiledTypes.get(name);
    },
    beginMount() {
      mounting++;
    },
    resize() {
      for (const node of [...liveNodes]) if (!node.isDisposed && !states.has(node.parent)) requestLayout(node);
    },
    endMount() {
      if (--mounting === 0) flushLayout();
    },
    prepareReparent(child) {
      const parent = child?.parent;
      if (parent instanceof Scroller && parent.viewport === child)
        return () => {
          if (child.parent !== parent) child.scrollEnabled = false;
        };
      const release = state(parent)?.releasePage;
      if (release) {
        const index = parent.getChildIndex(child);
        return () => {
          if (child.parent !== parent) release(child, index);
        };
      }
    },
    callGame,
    enter,
    leave
  };
}

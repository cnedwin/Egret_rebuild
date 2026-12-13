// SPDX-License-Identifier: Apache-2.0
/** Standard Egret 5 EUI interactive controls and Watcher data-binding helper. */

function finite(value) {
  if (!Number.isFinite(value)) throw new TypeError('Expected a finite numeric value.');
  return value;
}

export function createEuiControls({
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
}) {
  class ToggleButton extends Button {
    #selected = false;
    allowDeselection = true;
    constructor() {
      super();
      this.addEventListener('touchTap', this.#onTap, this);
    }
    #onTap() {
      if (!this.enabled) return;
      if (this.#selected && !this.allowDeselection) return;
      if (!this.buttonReleased()) return;
      this.selected = !this.#selected;
      this.dispatchEvent(new sdk.Event(events.change, undefined));
    }
    buttonReleased() {
      return true;
    }
    get selected() {
      return this.#selected;
    }
    set selected(value) {
      const next = Boolean(value);
      if (this.#selected === next) return;
      this.#selected = next;
      this.updateState();
    }
    updateState() {
      const s = state(this).skinStates ?? [];
      if (!this.#selected) {
        super.updateState();
        return;
      }
      const base = !this.enabled ? 'disabled' : 'up';
      const candidate = base + 'AndSelected';
      if (s.includes(candidate)) this.currentState = candidate;
      else if (s.includes('downAndSelected')) this.currentState = 'downAndSelected';
      else if (s.includes('selected')) this.currentState = 'selected';
      else super.updateState();
    }
  }

  class CheckBox extends ToggleButton {}
  class ToggleSwitch extends ToggleButton {}

  const radioGroups = new Map();
  game.scope.signal.addEventListener('abort', () => radioGroups.clear(), { once: true });

  class RadioButtonGroup extends EventDispatcher {
    #buttons = [];
    #selection = null;
    #selectedValue = undefined;
    #enabled = true;

    get enabled() {
      return this.#enabled;
    }
    set enabled(value) {
      this.#enabled = Boolean(value);
      for (const btn of this.#buttons) btn.updateState();
    }
    get numRadioButtons() {
      return this.#buttons.length;
    }
    getRadioButtonAt(index) {
      return this.#buttons[index] ?? null;
    }
    get selection() {
      return this.#selection;
    }
    set selection(button) {
      this._select(button, false);
    }
    get selectedValue() {
      return this.#selection ? this.#selection.value : this.#selectedValue;
    }
    set selectedValue(value) {
      this.#selectedValue = value;
      const match = this.#buttons.find(btn => Object.is(btn.value, value)) ?? null;
      this._select(match, false);
    }
    _add(button) {
      if (!this.#buttons.includes(button)) this.#buttons.push(button);
      if (button.selected) this._select(button, false);
      else if (
        this.#selection === null &&
        this.#selectedValue !== undefined &&
        Object.is(button.value, this.#selectedValue)
      )
        this._select(button, false);
    }
    _remove(button) {
      const index = this.#buttons.indexOf(button);
      if (index >= 0) this.#buttons.splice(index, 1);
      if (this.#selection === button) this.#selection = null;
    }
    _select(button, fireEvent) {
      if (this.#selection === button) return;
      this.#selection = button;
      for (const item of this.#buttons) item._setSelectedFromGroup(item === button);
      if (fireEvent) this.dispatchEvent(new sdk.Event(events.change, undefined));
    }
  }

  class RadioButton extends ToggleButton {
    #value = null;
    #groupName = 'radioGroup';
    #explicitGroup = null;

    constructor() {
      super();
      this.allowDeselection = false;
      this.addEventListener('addedToStage', () => this.group._add(this), this);
      this.addEventListener('removedFromStage', () => this.#currentGroup()?._remove(this), this);
    }
    #currentGroup() {
      if (this.#explicitGroup) return this.#explicitGroup;
      if (!this.#groupName) return null;
      let group = radioGroups.get(this.#groupName);
      if (!group) radioGroups.set(this.#groupName, (group = new RadioButtonGroup()));
      return group;
    }
    get group() {
      return this.#currentGroup();
    }
    set group(value) {
      if (value != null && !(value instanceof RadioButtonGroup)) throw new TypeError('Expected a RadioButtonGroup.');
      if (this.#explicitGroup === value) return;
      this.#currentGroup()?._remove(this);
      this.#explicitGroup = value;
      if (this.stage) this.#currentGroup()?._add(this);
    }
    get groupName() {
      return this.#groupName;
    }
    set groupName(value) {
      const name = String(value ?? '');
      if (this.#groupName === name) return;
      if (!this.#explicitGroup) this.#currentGroup()?._remove(this);
      this.#groupName = name;
      if (!this.#explicitGroup && this.stage) this.#currentGroup()?._add(this);
    }
    get value() {
      return this.#value;
    }
    set value(v) {
      this.#value = v;
    }
    get selected() {
      return super.selected;
    }
    set selected(v) {
      const next = Boolean(v);
      if (super.selected === next) return;
      super.selected = next;
      const g = this.#currentGroup();
      if (g) {
        if (next) g._select(this, false);
        else if (g.selection === this) g._select(null, false);
      }
    }
    _setSelectedFromGroup(v) {
      super.selected = v;
    }
    buttonReleased() {
      if (super.selected) return false;
      const g = this.#currentGroup();
      if (g && !g.enabled) return false;
      super.selected = true;
      g?._select(this, true);
      this.dispatchEvent(new sdk.Event(events.change, undefined));
      return false;
    }
  }

  class Range extends Component {
    #minimum = 0;
    #maximum = 100;
    #value = 0;
    #snap = 1;

    get minimum() {
      return this.#minimum;
    }
    set minimum(v) {
      this.#minimum = finite(v);
      if (this.#maximum < this.#minimum) this.#maximum = this.#minimum;
      this.value = this.#value;
    }
    get maximum() {
      return this.#maximum;
    }
    set maximum(v) {
      this.#maximum = finite(v);
      if (this.#minimum > this.#maximum) this.#minimum = this.#maximum;
      this.value = this.#value;
    }
    get snapInterval() {
      return this.#snap;
    }
    set snapInterval(v) {
      this.#snap = Math.abs(finite(v));
      this.value = this.#value;
    }
    get value() {
      return this.#value;
    }
    set value(v) {
      const next = this.nearestValidValue(finite(v), this.#snap);
      if (next === this.#value) return;
      this.#value = next;
      this.updateSkinDisplayList();
    }
    nearestValidValue(value, interval = this.#snap) {
      const lo = this.#minimum,
        hi = this.#maximum;
      value = Math.max(lo, Math.min(hi, value));
      if (!interval) return value;
      const lower = Math.max(lo, lo + Math.floor((value - lo) / interval) * interval),
        upper = Math.min(hi, lower + interval);
      return Number((value - lower >= (upper - lower) / 2 ? upper : lower).toPrecision(15));
    }
    updateSkinDisplayList() {
      requestLayout(this);
    }
  }

  class SliderBase extends Range {
    liveDragging = true;
    #pendingValue;
    #vertical;
    #input = [];

    constructor(vertical = false) {
      super();
      this.#vertical = vertical;
      this.touchEnabled = true;
      this.addEventListener('addedToStage', this.#attach, this);
      this.addEventListener('removedFromStage', this.#detach, this);
    }
    get pendingValue() {
      return this.#pendingValue ?? this.value;
    }
    set pendingValue(v) {
      this.#pendingValue = this.nearestValidValue(finite(v));
      this.updateSkinDisplayList();
    }
    pointToValue(x, y) {
      const span = this.maximum - this.minimum;
      if (span <= 0) return this.minimum;
      const thumbSize = this.#vertical ? (this.thumb?.height ?? 0) : (this.thumb?.width ?? 0);
      const trackSize = Math.max(
        1,
        (this.#vertical ? (this.track?.height ?? this.height) : (this.track?.width ?? this.width)) - thumbSize
      );
      const pos = this.#vertical ? trackSize - (y - thumbSize / 2) : x - thumbSize / 2;
      const ratio = Math.max(0, Math.min(1, pos / trackSize));
      return this.nearestValidValue(this.minimum + ratio * span);
    }
    #attach() {
      if (this.#input.length || !game.pointer.events.begin || !game.pointer.observe) return;
      let session;
      const applyAt = contact => {
        const local = this.globalToLocal(contact.globalX, contact.globalY);
        const next = this.pointToValue(local.x, local.y);
        this.#pendingValue = next;
        if (this.liveDragging && next !== this.value) {
          this.value = next;
          this.dispatchEvent(new sdk.Event(events.change, undefined));
        } else {
          this.updateSkinDisplayList();
        }
      };
      this.#input.push(
        this.on(game.pointer.events.begin, event => {
          if (!this.enabled || session) return;
          session = event.payload.session;
          UIEvent.dispatchUIEvent(this, UIEvent.CHANGE_START);
          applyAt(event.payload);
        })
      );
      this.#input.push(
        game.pointer.observe(({ kind, contact }) => {
          if (!session || contact.session !== session) return;
          if (kind === 'move') applyAt(contact);
          else if (kind === 'end' || kind === 'cancel') {
            session = undefined;
            if (!this.liveDragging && this.#pendingValue !== undefined && this.#pendingValue !== this.value) {
              this.value = this.#pendingValue;
              this.dispatchEvent(new sdk.Event(events.change, undefined));
            }
            this.#pendingValue = undefined;
            UIEvent.dispatchUIEvent(this, UIEvent.CHANGE_END);
          }
        })
      );
    }
    #detach() {
      for (const off of this.#input) off();
      this.#input.length = 0;
    }
    updateSkinDisplayList() {
      const thumb = this.thumb;
      const span = this.maximum - this.minimum;
      const shown = this.#pendingValue ?? this.value;
      const ratio = span > 0 ? Math.max(0, Math.min(1, (shown - this.minimum) / span)) : 0;
      if (thumb && !thumb.isDisposed) {
        if (this.#vertical) {
          const trackH = Math.max(0, (this.track?.height ?? this.height) - thumb.height);
          const posY = (this.track?.y ?? 0) + Math.round((1 - ratio) * trackH);
          thumb.y = posY + thumb.anchorOffsetY;
          if (this.trackHighlight && !this.trackHighlight.isDisposed) {
            this.trackHighlight.y = posY + thumb.height / 2;
            this.trackHighlight.height = Math.max(0, (this.track?.height ?? this.height) - posY);
          }
        } else {
          const trackW = Math.max(0, (this.track?.width ?? this.width) - thumb.width);
          const posX = (this.track?.x ?? 0) + Math.round(ratio * trackW);
          thumb.x = posX + thumb.anchorOffsetX;
          if (this.trackHighlight && !this.trackHighlight.isDisposed) {
            this.trackHighlight.x = this.track?.x ?? 0;
            this.trackHighlight.width = Math.max(0, posX);
          }
        }
      }
    }
    dispose() {
      this.#detach();
      super.dispose();
    }
  }

  class HSlider extends SliderBase {
    constructor() {
      super(false);
    }
  }
  class VSlider extends SliderBase {
    constructor() {
      super(true);
    }
  }

  class ScrollBarBase extends SliderBase {
    #viewport = null;
    autoVisibility = true;
    #horizontal;
    constructor(horizontal) {
      super(!horizontal);
      this.#horizontal = horizontal;
    }
    get viewport() {
      return this.#viewport;
    }
    set viewport(v) {
      this.#viewport = v ?? null;
      this.syncFromViewport();
    }
    syncFromViewport() {
      const vp = this.#viewport;
      if (!vp) return;
      const content = this.#horizontal ? vp.contentWidth : vp.contentHeight;
      const size = this.#horizontal ? vp.width : vp.height;
      const max = Math.max(0, content - size);
      this.minimum = 0;
      this.maximum = max;
      this.value = this.#horizontal ? vp.scrollH : vp.scrollV;
      if (this.autoVisibility) this.visible = max > 0;
    }
  }
  class HScrollBar extends ScrollBarBase {
    constructor() {
      super(true);
    }
  }
  class VScrollBar extends ScrollBarBase {
    constructor() {
      super(false);
    }
  }

  class TextInput extends Component {
    #text = '';
    #prompt = '';
    #password = false;
    #maxChars = 0;
    #restrict = null;
    #textColor = 0xffffff;
    #inputType = 'text';
    #editable = true;
    #boundField = null;

    constructor() {
      super();
      this.addEventListener('creationComplete', this.#ensureFallbackPart, this);
    }
    #ensureFallbackPart() {
      if (!this.textDisplay && !this.isDisposed) {
        const field = new EditableText();
        field.percentWidth = 100;
        field.percentHeight = 100;
        this.textDisplay = field;
        this.addChild(field);
        this.#syncParts();
      }
    }
    partAdded(name, instance) {
      super.partAdded(name, instance);
      if (name === 'textDisplay' || name === 'promptDisplay') this.#syncParts();
    }
    #syncParts() {
      const field = this.textDisplay;
      if (field && field !== this.#boundField) {
        if (this.#boundField && !this.#boundField.isDisposed) {
          this.#boundField.removeEventListener('change', this.#onFieldChange, this);
          this.#boundField.removeEventListener('focusIn', this.#onFocusIn, this);
          this.#boundField.removeEventListener('focusOut', this.#onFocusOut, this);
        }
        this.#boundField = field;
        field.addEventListener('change', this.#onFieldChange, this);
        field.addEventListener('focusIn', this.#onFocusIn, this);
        field.addEventListener('focusOut', this.#onFocusOut, this);
      }
      if (field && !field.isDisposed) {
        if (field.text !== this.#text) field.text = this.#text;
        field.displayAsPassword = this.#password;
        field.maxChars = this.#maxChars;
        field.restrict = this.#restrict;
        field.textColor = this.#textColor;
        field.inputType = this.#inputType;
        field.type = this.#editable && this.enabled ? 'input' : 'dynamic';
      }
      if (this.promptDisplay && !this.promptDisplay.isDisposed) {
        this.promptDisplay.text = this.#prompt;
        this.promptDisplay.visible = !this.#text;
      }
    }
    #onFieldChange() {
      this.#text = this.textDisplay?.text ?? '';
      if (this.promptDisplay && !this.promptDisplay.isDisposed) this.promptDisplay.visible = !this.#text;
      this.dispatchEvent(new sdk.Event(events.change, undefined));
    }
    #onFocusIn() {
      if (this.promptDisplay && !this.promptDisplay.isDisposed) this.promptDisplay.visible = false;
      this.dispatchEventWith('focusIn', true);
    }
    #onFocusOut() {
      if (this.promptDisplay && !this.promptDisplay.isDisposed) this.promptDisplay.visible = !this.#text;
      this.dispatchEventWith('focusOut', true);
    }
    setFocus() {
      this.#ensureFallbackPart();
      this.textDisplay?.setFocus?.();
    }
    get text() {
      return this.textDisplay ? this.textDisplay.text : this.#text;
    }
    set text(v) {
      this.#text = String(v ?? '');
      this.#syncParts();
    }
    get prompt() {
      return this.#prompt;
    }
    set prompt(v) {
      this.#prompt = String(v ?? '');
      this.#syncParts();
    }
    get displayAsPassword() {
      return this.#password;
    }
    set displayAsPassword(v) {
      this.#password = Boolean(v);
      this.#syncParts();
    }
    get maxChars() {
      return this.#maxChars;
    }
    set maxChars(v) {
      this.#maxChars = Math.max(0, Math.trunc(Number(v) || 0));
      this.#syncParts();
    }
    get restrict() {
      return this.#restrict;
    }
    set restrict(v) {
      this.#restrict = v == null ? null : String(v);
      this.#syncParts();
    }
    get textColor() {
      return this.#textColor;
    }
    set textColor(v) {
      this.#textColor = v;
      this.#syncParts();
    }
    get inputType() {
      return this.#inputType;
    }
    set inputType(v) {
      this.#inputType = v;
      this.#syncParts();
    }
    get editable() {
      return this.#editable;
    }
    set editable(v) {
      this.#editable = Boolean(v);
      this.#syncParts();
    }
  }

  class ViewStack extends Group {
    #selectedIndex = -1;
    constructor() {
      super();
      state(this).releasePage = (page, index) => this.#releasePage(page, index);
    }
    get length() {
      return this.numChildren;
    }
    getItemAt(index) {
      return this.getElementAt(index)?.name ?? '';
    }
    getItemIndex(name) {
      for (let i = 0; i < this.length; i++) if (this.getItemAt(i) === name) return i;
      return -1;
    }
    get selectedIndex() {
      return this.#selectedIndex;
    }
    set selectedIndex(value) {
      this.#select(Number(value) | 0);
    }
    get selectedChild() {
      return this.getElementAt(this.selectedIndex) ?? null;
    }
    set selectedChild(child) {
      const index = this.getChildIndex(child);
      if (index >= 0) this.selectedIndex = index;
    }
    #select(index) {
      const changed = index !== this.#selectedIndex;
      this.#selectedIndex = index;
      for (let i = 0; i < this.length; i++) this.#show(this.getChildAt(i), i === index);
      requestLayout(this);
      if (changed) this.dispatchEvent(new sdk.Event(events.propertyChange, { property: 'selectedIndex' }));
    }
    #show(child, visible) {
      if (child.visible !== visible) child.visible = visible;
      if ('includeInLayout' in child && child.includeInLayout !== visible) child.includeInLayout = visible;
    }
    #notify(kind, location, items) {
      CollectionEvent.dispatchCollectionEvent(this, CollectionEvent.COLLECTION_CHANGE, kind, location, -1, items);
    }
    addChild(child) {
      return this.addChildAt(child, this.numChildren);
    }
    addChildAt(child, index) {
      const oldIndex = this.getChildIndex(child);
      const active = this.selectedChild;
      const node = super.addChildAt(child, index);
      const added = this.getChildIndex(node);
      if (oldIndex >= 0) {
        if (oldIndex !== added) this.#reordered(active);
      } else {
        // Preserve an authored selectedIndex while EXML is still assembling the initial children.
        if (this.selectedIndex === -1) this.#select(added);
        else if (this.stage && active) this.#select(this.getChildIndex(active));
        else this.#select(this.selectedIndex);
        this.#notify('add', added, [node.name]);
      }
      return node;
    }
    setChildIndex(child, index) {
      const active = this.selectedChild;
      super.setChildIndex(child, index);
      this.#reordered(active);
    }
    swapChildren(first, second) {
      const active = this.selectedChild;
      super.swapChildren(first, second);
      if (first !== second) this.#reordered(active);
    }
    #reordered(active) {
      if (active) this.#select(this.getChildIndex(active));
      this.#notify('refresh', -1, []);
    }
    removeChild(child) {
      const index = this.getChildIndex(child);
      const node = super.removeChild(child);
      this.#releasePage(node, index);
      return node;
    }
    #releasePage(page, index) {
      this.#show(page, true);
      let next = this.selectedIndex;
      if (index === next) next = this.length ? 0 : -1;
      else if (index < next) next--;
      this.#select(next);
      this.#notify('remove', index, [page.name]);
    }
    removeChildren() {
      for (let i = this.length - 1; i >= 0; i--) this.removeChildAt(i);
    }
  }

  class Panel extends Component {
    #title = '';
    #boundClose = null;
    get title() {
      return this.#title;
    }
    set title(value) {
      this.#title = String(value ?? '');
      if (this.titleDisplay && !this.titleDisplay.isDisposed) this.titleDisplay.text = this.#title;
    }
    partAdded(name, instance) {
      super.partAdded(name, instance);
      if (name === 'titleDisplay' && instance) instance.text = this.#title;
      if (name === 'closeButton' && instance !== this.#boundClose) {
        this.#boundClose?.removeEventListener('touchTap', this.#onCloseTap, this);
        this.#boundClose = instance;
        instance?.addEventListener('touchTap', this.#onCloseTap, this);
      }
    }
    #onCloseTap() {
      if (!UIEvent.dispatchUIEvent(this, UIEvent.CLOSING, true, true)) return;
      if (!this.isDisposed && this.parent) this.parent.removeChild(this);
    }
  }

  const Watcher = Object.freeze({
    watch(host, chain, handler, thisObject) {
      if (!Array.isArray(chain) || !chain.length || chain.some(k => typeof k !== 'string' || !k))
        throw new TypeError('Watcher.watch expects a nonempty property chain array.');
      if (typeof handler !== 'function') throw new TypeError('Watcher.watch expects a callback function.');
      let currentHost = host;
      let subs = [];
      let previous = Symbol();
      let initialized = false;
      function clear() {
        for (const off of subs) off();
        subs = [];
      }
      function readValue() {
        clear();
        let cur = currentHost;
        for (const key of chain) {
          if (cur == null) return undefined;
          if (typeof cur === 'object' || typeof cur === 'function') subs.push(watchField(cur, key, notify));
          cur = cur[key];
        }
        return cur;
      }
      function notify() {
        if (game.scope.signal.aborted) {
          clear();
          return;
        }
        const val = readValue();
        if (initialized && !Object.is(val, previous)) {
          previous = val;
          callGame(handler, thisObject, val);
        } else {
          previous = val;
        }
      }
      previous = readValue();
      initialized = true;
      game.scope.signal.addEventListener('abort', clear, { once: true });
      return Object.freeze({
        unwatch: clear,
        getValue: () => previous,
        reset(nextHost) {
          currentHost = nextHost;
          notify();
        }
      });
    }
  });

  const Binding = Object.freeze({
    bindProperty(host, chain, site, prop) {
      const watcher = Watcher.watch(host, chain, val => {
        if (site) site[prop] = val;
      });
      if (site) site[prop] = watcher.getValue();
      return watcher;
    },
    bindHandler(host, chain, handler, thisObject) {
      const watcher = Watcher.watch(host, chain, handler, thisObject);
      callGame(handler, thisObject, watcher.getValue());
      return watcher;
    }
  });

  return {
    controls: {
      ToggleButton,
      CheckBox,
      ToggleSwitch,
      RadioButton,
      RadioButtonGroup,
      Range,
      SliderBase,
      HSlider,
      VSlider,
      ScrollBarBase,
      HScrollBar,
      VScrollBar,
      TextInput,
      ViewStack,
      Panel
    },
    Watcher,
    Binding
  };
}

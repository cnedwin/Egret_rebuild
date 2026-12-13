// SPDX-License-Identifier: Apache-2.0
// Fonts borrow ordinary indexed PNG page assets (JSON, BMFont text, BMFont XML, single or multi-page).
// Labels own their meshes and detach before the font relinquishes its page leases.
export function validateClassicBitmapFont(source) {
  if (typeof source === 'string') {
    if (!source.trim() || source.length > 2 * 1024 * 1024)
      throw new RangeError('Expected a bounded BMFont text or XML descriptor.');
    return;
  }
  const frames = source?.frames;
  if (typeof source?.file !== 'string' || !frames || Array.isArray(frames) || typeof frames !== 'object')
    throw new TypeError('Expected an Egret JSON or BMFont bitmap font descriptor.');
  const entries = Object.entries(frames);
  if (!entries.length || entries.length > 8192) throw new RangeError('Expected 1 to 8192 font glyphs.');
  for (const [character, glyph] of entries) {
    if (
      [...character].length !== 1 ||
      !glyph ||
      typeof glyph !== 'object' ||
      !['x', 'y', 'w', 'h'].every(key => Number.isSafeInteger(glyph[key]) && glyph[key] >= 0) ||
      ['offX', 'offY', 'sourceW', 'sourceH', 'xadvance'].some(key => key in glyph && !Number.isSafeInteger(glyph[key]))
    )
      throw new RangeError('Unsupported bitmap-font glyph metrics: ' + character);
  }
}

const emptyFactor = 0.33;

// Classic atlas JSON uses the first nonempty glyph height for a missing space.
// The new layout otherwise infers its advance from the tallest glyph on the line.
function classicSpaces(source) {
  if (!source.frames || Object.hasOwn(source.frames, ' ')) return source;
  for (const frame of Object.values(source.frames)) {
    const height = frame.sourceH ?? frame.h + (frame.offY ?? 0);
    if (height <= 0) continue;
    const space = { x: 0, y: 0, w: 0, h: 0, sourceW: Math.ceil(height * emptyFactor) };
    return { ...source, frames: { ...source.frames, ' ': space } };
  }
  return source;
}

export function bitmapFontResources(sdk, HashObject = class {}) {
  const fonts = new WeakMap();
  class BitmapFont extends HashObject {}

  return {
    BitmapFont,
    has: value => fonts.has(value),
    async load(source, pageUrls, openImage) {
      if (!sdk.parseBitmapFont || !sdk.createBitmapText)
        throw Object.assign(
          new Error('Build the browser engine with pack-single-file.mjs --with migrate-full (or --with bitmapfont).'),
          {
            code: 'LEGACY_BITMAP_FONT_PROFILE_REQUIRED'
          }
        );
      validateClassicBitmapFont(source);
      const font = sdk.parseBitmapFont(classicSpaces(source));
      const urls = Array.isArray(pageUrls) ? pageUrls : [pageUrls];
      if (!font.pages.length || font.pages.length !== urls.length)
        throw Object.assign(new Error('Bitmap font page count does not match its resolved PNG list.'), {
          code: 'LEGACY_BITMAP_FONT_INVALID'
        });
      const leases = [];
      try {
        for (const url of urls) leases.push(await openImage(url));
      } catch (error) {
        for (const lease of leases) lease.release();
        throw error;
      }
      const value = Object.freeze(new BitmapFont()),
        entry = { font, leases, listeners: new Set() };
      fonts.set(value, entry);
      return {
        value,
        dispose() {
          if (!fonts.delete(value)) return;
          try {
            for (const listener of entry.listeners) listener();
          } finally {
            entry.listeners.clear();
            for (const lease of leases) lease.release();
          }
        }
      };
    },
    open(value, options, retire) {
      const entry = fonts.get(value);
      if (!entry) throw new Error('Expected a live font acquired through RES.');
      const text = sdk.createBitmapText({ ...options, font: entry.font, pages: entry.leases, fallback: null });
      entry.listeners.add(retire);
      return {
        text,
        dispose() {
          entry.listeners.delete(retire);
          text.dispose();
        }
      };
    },
    measure(value, text, options = {}) {
      const entry = fonts.get(value);
      if (!entry || typeof sdk.layoutBitmapText !== 'function') return { width: 0, height: 0 };
      return sdk.layoutBitmapText(entry.font, String(text ?? ''), { ...options, fallback: null });
    }
  };
}

/** Classic egret.BitmapText display object usable outside EUI. */
export function classicBitmapTextClass(Container, fonts) {
  return class BitmapText extends Container {
    static EMPTY_FACTOR = emptyFactor;
    #text = '';
    #font = null;
    #active;
    #align = 'left';
    #vertical = 'top';
    #lineSpacing = 0;
    #letterSpacing = 0;
    #width;
    #height;
    #smoothing = false;
    #autoHitArea;

    constructor() {
      super();
      this.addEventListener('addedToStage', this.#sync, this);
      this.addEventListener('removedFromStage', this.#drop, this);
    }
    #syncHitArea() {
      if (this.isDisposed) return;
      if (this.hitArea !== undefined && this.hitArea !== this.#autoHitArea) return;
      let w = 0;
      let h = 0;
      if (this.#active) {
        const view = this.#active.text;
        w = Math.max(this.#width ?? 0, view.width);
        h = Math.max(this.#height ?? 0, (view.display?.y ?? 0) + view.height);
      } else if (this.#font) {
        const measured = this.#measureLayout();
        w = Math.max(this.#width ?? 0, measured.width);
        h = Math.max(this.#height ?? 0, measured.height);
      } else {
        w = this.#width ?? 0;
        h = this.#height ?? 0;
      }
      try {
        this.hitArea = w > 0 && h > 0 ? { x: 0, y: 0, width: w, height: h } : undefined;
        this.#autoHitArea = this.hitArea;
      } catch {
        // Engine may already be closing during resource teardown.
      }
    }
    get font() {
      return this.#font;
    }
    set font(value) {
      if (value != null && !fonts.has(value))
        throw new TypeError('BitmapText.font expects an egret.BitmapFont loaded from RES.');
      if (this.#font === value) return;
      this.#font = value ?? null;
      this.#sync();
      this.#syncHitArea();
    }
    get text() {
      return this.#text;
    }
    set text(value) {
      this.#text = String(value ?? '');
      if (this.#active) {
        this.#active.text.text = this.#text;
        this.#place();
      } else {
        this.#sync();
        this.#syncHitArea();
      }
    }
    #measureLayout() {
      if (this.#active) return this.#active.text;
      if (!this.#font) return { width: 0, height: 0 };
      return fonts.measure(this.#font, this.#text, {
        align: this.#align,
        maxWidth: this.#width,
        lineSpacing: this.#lineSpacing,
        letterSpacing: this.#letterSpacing
      });
    }
    get width() {
      return this.#width ?? this.#measureLayout().width;
    }
    set width(value) {
      this.#width = Number.isNaN(value) ? undefined : Math.max(0, Number(value) || 0);
      if (this.#active) {
        this.#active.text.maxWidth = this.#width;
        this.#place();
      } else this.#syncHitArea();
    }
    get height() {
      return this.#height ?? this.#measureLayout().height;
    }
    set height(value) {
      this.#height = Number.isNaN(value) ? undefined : Math.max(0, Number(value) || 0);
      this.#place();
      this.#syncHitArea();
    }
    get textWidth() {
      return this.#measureLayout().width;
    }
    get textHeight() {
      return this.#measureLayout().height;
    }
    get textAlign() {
      return this.#align;
    }
    set textAlign(value) {
      if (!['left', 'center', 'right'].includes(value)) throw new RangeError('Invalid bitmap text alignment.');
      this.#align = value;
      if (this.#active) this.#active.text.align = value;
    }
    get verticalAlign() {
      return this.#vertical;
    }
    set verticalAlign(value) {
      if (!['top', 'middle', 'bottom'].includes(value)) throw new RangeError('Invalid bitmap text alignment.');
      this.#vertical = value;
      this.#place();
    }
    get lineSpacing() {
      return this.#lineSpacing;
    }
    set lineSpacing(value) {
      if (!Number.isFinite(value)) throw new TypeError('Expected finite spacing.');
      this.#lineSpacing = value;
      if (this.#active) {
        this.#active.text.lineSpacing = value;
        this.#place();
      }
    }
    get letterSpacing() {
      return this.#letterSpacing;
    }
    set letterSpacing(value) {
      if (!Number.isFinite(value)) throw new TypeError('Expected finite spacing.');
      this.#letterSpacing = value;
      if (this.#active) {
        this.#active.text.letterSpacing = value;
        this.#place();
      }
    }
    get smoothing() {
      return this.#smoothing;
    }
    set smoothing(value) {
      this.#smoothing = Boolean(value);
    }
    #drop(syncHit = true) {
      this.#active?.dispose();
      this.#active = undefined;
      if (syncHit) this.#syncHitArea();
    }
    #place() {
      const view = this.#active?.text;
      if (!view) return;
      const extra = Math.max(0, (this.#height ?? 0) - view.height);
      view.display.y = this.#vertical === 'middle' ? Math.round(extra / 2) : this.#vertical === 'bottom' ? extra : 0;
      this.#syncHitArea();
    }
    #sync() {
      this.#drop();
      if (!this.stage || !this.#font || this.isDisposed) return;
      const active = fonts.open(
        this.#font,
        {
          text: this.#text,
          align: this.#align,
          maxWidth: this.#width,
          lineSpacing: this.#lineSpacing,
          letterSpacing: this.#letterSpacing
        },
        () => this.#drop()
      );
      this.#active = active;
      active.text.display.touchEnabled = false;
      if ('touchChildren' in active.text.display) active.text.display.touchChildren = false;
      this.addChild(active.text.display);
      this.#place();
    }
    dispose() {
      this.#drop(false);
      super.dispose();
    }
  };
}

export function bitmapLabelClass(Base, RES, fonts, observe, invalidate, layoutSize) {
  return class BitmapLabel extends Base {
    #text = '';
    #source;
    #mounted = false;
    #version = 0;
    #active;
    #align = 'left';
    #vertical = 'top';
    #lineSpacing = 0;
    #letterSpacing = 0;
    #width;
    #height;
    #smoothing = false;
    constructor(text = '') {
      super();
      this.#text = String(text);
      this.addEventListener('addedToStage', this.#enter, this);
      this.addEventListener('removedFromStage', this.#leave, this);
    }
    // Layout uses the advance box, including transparent trim, rather than the ink bounds of its mesh.
    get width() {
      return layoutSize(this, 'width', () => this.#active?.text.width ?? 0);
    }
    set width(value) {
      super.width = value;
    }
    get height() {
      return layoutSize(this, 'height', () => this.#active?.text.height ?? 0);
    }
    set height(value) {
      super.height = value;
    }
    #enter() {
      this.#mounted = true;
      this.#refresh();
    }
    #leave() {
      this.#mounted = false;
      this.#version++;
      this.#drop();
    }
    #drop() {
      this.#active?.dispose();
      this.#active = undefined;
    }
    get font() {
      return this.#source;
    }
    set font(source) {
      if (this.#source === source && this.#active) return;
      this.#source = source;
      this.#refresh();
    }
    #refresh() {
      const version = ++this.#version;
      this.#drop();
      if (!this.#mounted || !this.#source) return;
      const source = this.#source;
      const install = value => {
        if (this.#version !== version || !this.#mounted || this.isDisposed) return;
        if (value == null) throw new Error('Unknown bitmap font: ' + source);
        const active = fonts.open(
          value,
          {
            text: this.#text,
            align: this.#align,
            maxWidth: this.#width,
            lineSpacing: this.#lineSpacing,
            letterSpacing: this.#letterSpacing
          },
          () => {
            this.#version++;
            this.#drop();
          }
        );
        this.#active = active;
        this.addChild(active.text.display);
        this.#place();
        invalidate(this);
      };
      if (typeof source !== 'string') {
        install(source);
        return;
      }
      const ready = RES.getRes(source);
      if (ready) install(ready);
      else
        observe(
          RES.getResAsync(source).then(install, error => {
            if (this.#version === version) throw error;
          })
        );
    }
    #place() {
      const view = this.#active?.text;
      if (!view) return;
      const extra = Math.max(0, (this.#height ?? 0) - view.height);
      view.display.y = this.#vertical === 'middle' ? Math.round(extra / 2) : this.#vertical === 'bottom' ? extra : 0;
    }
    setBitmapBox(width, height) {
      if (width !== this.#width) {
        this.#width = width;
        if (this.#active) this.#active.text.maxWidth = width;
      }
      this.#height = height;
      this.#place();
    }
    get text() {
      return this.#text;
    }
    set text(value) {
      this.#text = String(value ?? '');
      if (this.#active) {
        this.#active.text.text = this.#text;
        this.#place();
        invalidate(this);
      }
    }
    get textAlign() {
      return this.#align;
    }
    set textAlign(value) {
      if (!['left', 'center', 'right'].includes(value)) throw new RangeError('Invalid bitmap text alignment.');
      this.#align = value;
      if (this.#active) this.#active.text.align = value;
    }
    get verticalAlign() {
      return this.#vertical;
    }
    set verticalAlign(value) {
      if (!['top', 'middle', 'bottom'].includes(value)) throw new RangeError('Invalid bitmap text alignment.');
      this.#vertical = value;
      this.#place();
    }
    get lineSpacing() {
      return this.#lineSpacing;
    }
    set lineSpacing(value) {
      if (!Number.isFinite(value)) throw new TypeError('Expected finite spacing.');
      this.#lineSpacing = value;
      if (this.#active) {
        this.#active.text.lineSpacing = value;
        this.#place();
      }
    }
    get letterSpacing() {
      return this.#letterSpacing;
    }
    set letterSpacing(value) {
      if (!Number.isFinite(value)) throw new TypeError('Expected finite spacing.');
      this.#letterSpacing = value;
      if (this.#active) {
        this.#active.text.letterSpacing = value;
        this.#place();
      }
    }
    get smoothing() {
      return this.#smoothing;
    }
    set smoothing(value) {
      this.#smoothing = Boolean(value);
    }
    dispose() {
      this.#leave();
      super.dispose();
    }
  };
}

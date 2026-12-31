// SPDX-License-Identifier: Apache-2.0
// A Play overlay has no HTML controls. The window owns composition and
// candidate selection. The skin draws the draft and keeps the committed value.
import type { BrowserTextInput, BrowserTextInputRectangle, BrowserTextInputRequest } from '../textInput.js';
import { widthOf, type SkinMeasureText } from './text.js';

interface OverlayCanvas extends HTMLCanvasElement {
  readonly egretOverlayDevice: unknown;
  setTextInput(caret: BrowserTextInputRectangle | null): void;
}
interface Field extends BrowserTextInputRequest {
  readonly accept?: ((character: string) => boolean) | undefined;
  readonly preview?: () => void;
  readonly measure?: SkinMeasureText | undefined;
}

export function overlayInput(canvas: HTMLCanvasElement, width: number, height: number): OverlayInput | undefined {
  const surface = canvas as OverlayCanvas;
  if (surface.egretOverlayDevice == null || typeof surface.setTextInput !== 'function') return undefined;
  return new OverlayInput(surface, width, height);
}

export class OverlayInput implements BrowserTextInput {
  readonly #canvas: OverlayCanvas;
  #width: number;
  #height: number;
  #field: Field | undefined;
  #value = '';
  #preedit = '';
  #composing = false;
  #disposed = false;
  readonly #remove: (() => void)[] = [];

  constructor(canvas: OverlayCanvas, width: number, height: number) {
    this.#canvas = canvas;
    this.#width = width;
    this.#height = height;
  }

  open(field: Field): void {
    this.commit();
    if (this.#disposed || this.#field) {
      field.onCancel?.();
      return;
    }
    const canvas = this.#canvas,
      page = canvas.ownerDocument,
      win = page.defaultView;
    canvas.focus();
    this.#field = field;
    this.#value = field.value ?? '';
    const listen = (target: EventTarget, type: string, handle: EventListener): void => {
      target.addEventListener(type, handle);
      this.#remove.push(() => target.removeEventListener(type, handle));
    };
    try {
      this.sync();
      listen(canvas, 'compositionstart', () => {
        this.#composing = true;
      });
      listen(canvas, 'compositionupdate', event => {
        this.#composing = true;
        this.#preedit = (event as CompositionEvent).data;
        field.preview?.();
      });
      listen(canvas, 'compositionend', () => {
        this.#composing = false;
        this.#preedit = '';
        field.preview?.();
      });
      // The host sends both a composition end and an input when the user
      // accepts a candidate. Only the latter inserts text.
      listen(canvas, 'input', event => {
        const input = event as InputEvent;
        if (!this.#composing && !input.isComposing && input.data) this.#insert(input.data);
      });
      listen(canvas, 'keydown', event => {
        const key = event as KeyboardEvent;
        if (key.isComposing || this.#composing || key.defaultPrevented) return;
        switch (key.key || key.code) {
          case 'Backspace': {
            key.preventDefault();
            const chars = [...this.#value];
            if (chars.pop() !== undefined) this.#change(chars.join(''));
            break;
          }
          case 'Enter':
          case 'NumpadEnter':
            key.preventDefault();
            if (field.multiline) this.#insert('\n');
            else this.commit();
            break;
          case 'Escape':
            key.preventDefault();
            this.cancel();
            break;
        }
      });
      const away = (): void => (field.blur === 'cancel' ? this.cancel() : this.commit());
      listen(canvas, 'blur', away);
      listen(canvas, 'pointerdown', event => {
        const point = event as PointerEvent,
          box = this.#canvas.getBoundingClientRect(),
          field = this.#field;
        const x = ((point.clientX - box.left) * this.#width) / box.width;
        const y = ((point.clientY - box.top) * this.#height) / box.height;
        if (field && (x < field.x || y < field.y || x >= field.x + field.width || y >= field.y + field.height)) away();
      });
      listen(page, 'visibilitychange', () => {
        if (page.hidden) away();
      });
      if (win) {
        listen(win, 'blur', away);
        listen(win, 'pagehide', away);
        listen(win, 'pointerdown', event => {
          if (event.target !== canvas) away();
        });
      }
    } catch (error) {
      this.#clear();
      throw error;
    }
  }

  #insert(data: string): void {
    const field = this.#field;
    if (!field) return;
    let left = (field.maxLength ?? 1048576) - [...this.#value].length,
      next = this.#value;
    for (const ch of data.replace(/\r\n?/g, '\n')) {
      if (left <= 0) break;
      if ((ch < ' ' && !(ch === '\n' && field.multiline)) || field.accept?.(ch) === false) continue;
      next += ch;
      left--;
    }
    if (next !== this.#value) this.#change(next);
  }

  #change(value: string): void {
    const field = this.#field;
    this.#value = value;
    field?.onChange?.({ value, composing: false });
    if (field === this.#field) this.sync();
  }

  #clear(): void {
    this.#field = undefined;
    this.#preedit = this.#value = '';
    this.#composing = false;
    for (const remove of this.#remove.splice(0)) remove();
    // Releasing the host field may synchronously cancel the composition.
    if (this.#canvas.egretOverlayDevice != null) this.#canvas.setTextInput(null);
  }

  commit(): void {
    const field = this.#field,
      value = this.#value;
    if (!field) return;
    this.#clear();
    field.onCommit?.(value);
  }

  cancel(): void {
    const field = this.#field;
    if (!field) return;
    this.#clear();
    field.onCancel?.();
  }

  setValue(value: string): void {
    if (!this.#field) return;
    this.#value = value;
    // A replacement from the game invalidates any outstanding candidate.
    if (this.#composing) {
      this.#preedit = '';
      this.#composing = false;
      this.#canvas.setTextInput(null);
    }
    this.sync();
  }

  move(box: BrowserTextInputRectangle): void {
    if (!this.#field) return;
    const { x, y, width, height } = box;
    this.#field = { ...this.#field, x, y, width, height };
    this.sync();
  }

  resize(width: number, height: number): void {
    this.#width = width;
    this.#height = height;
    this.sync();
  }

  sync(): void {
    const field = this.#field;
    if (!field) return;
    const rect = this.#canvas.getBoundingClientRect(),
      sx = rect.width / this.#width,
      sy = rect.height / this.#height;
    if (!(sx > 0 && sy > 0)) return;
    const size = field.fontSize ?? 30,
      family = field.fontFamily ?? 'sans-serif',
      line = field.lineHeight ?? size;
    const rows = this.#value.split('\n'),
      last = rows.at(-1)!;
    const shown = field.password ? '•'.repeat([...last].length) : last;
    const advance = shown
      ? widthOf(shown, `${field.fontWeight ?? 400} ${size}px ${family}`, {
          family,
          locale: field.locale ?? 'und',
          measure: field.measure
        })
      : 0;
    const start =
      field.textAlign === 'center'
        ? (field.width - advance) / 2
        : field.textAlign === 'right'
          ? field.width - advance
          : 0;
    const top = field.multiline ? (rows.length - 1) * line : (field.height - size) / 2;
    this.#canvas.setTextInput({
      x: (field.x + Math.max(0, Math.min(start + advance, field.width))) * sx,
      y: (field.y + Math.max(0, Math.min(top, field.height - size))) * sy,
      width: 1,
      height: Math.max(1, Math.min(size, field.height) * sy)
    });
  }

  getSnapshot() {
    const state = this.#disposed ? 'disposed' : this.#field ? 'open' : 'idle';
    return { state, value: this.#value + this.#preedit, composing: this.#composing } as const;
  }

  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    this.cancel();
  }
}

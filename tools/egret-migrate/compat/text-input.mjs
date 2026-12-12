// SPDX-License-Identifier: Apache-2.0
export const TextFieldInputType = Object.freeze({ TEXT: 'text', TEL: 'tel', PASSWORD: 'password' });
export const TextFieldType = Object.freeze({ DYNAMIC: 'dynamic', INPUT: 'input' });

const ALLOWED_MODES = new Set(['text', 'tel', 'password', 'numeric', 'decimal', 'email', 'url', 'search', 'none']);

function unsupported(message) {
  return Object.assign(new Error(message), { code: 'LEGACY_TEXT_INPUT_UNSUPPORTED' });
}

/** Parse Egret 5 / Flash TextField.restrict character sets and ranges ('a-zA-Z0-9_', '^<>', '0-9.\\-') safely. */
export function filterFor(restrict) {
  if (restrict == null || restrict === '') return value => value;
  if (typeof restrict !== 'string' || restrict.length > 1024)
    throw unsupported('Invalid text input restrict specification.');
  const rules = [];
  let cursor = 0;
  let allowAllInitially = false;
  let include = true;
  if (restrict[0] === '^') {
    allowAllInitially = true;
    include = false;
    cursor = 1;
  }
  function readAtom() {
    if (cursor >= restrict.length) return undefined;
    if (restrict[cursor] === '\\') {
      cursor++;
      if (cursor >= restrict.length) return '\\'.codePointAt(0);
    }
    const point = restrict.codePointAt(cursor);
    cursor += point > 0xffff ? 2 : 1;
    return point;
  }
  while (cursor < restrict.length) {
    if (restrict[cursor] === '^') {
      include = !include;
      cursor++;
      continue;
    }
    const start = readAtom();
    if (start === undefined) break;
    if (
      cursor + 1 <= restrict.length &&
      restrict[cursor] === '-' &&
      cursor + 1 < restrict.length &&
      restrict[cursor + 1] !== '^'
    ) {
      cursor++;
      const end = readAtom();
      const lo = Math.min(start, end),
        hi = Math.max(start, end);
      rules.push({ include, lo, hi });
    } else {
      rules.push({ include, lo: start, hi: start });
    }
  }
  return value => {
    let out = '';
    for (const ch of String(value)) {
      const code = ch.codePointAt(0);
      let allowed = allowAllInitially;
      for (const rule of rules) {
        if (code >= rule.lo && code <= rule.hi) allowed = rule.include;
      }
      if (allowed) out += ch;
    }
    return out;
  };
}

export function createClassicEditor(signal, open, dispatch, report) {
  let active;
  function end(session, notify) {
    if (active !== session) return;
    active = undefined;
    try {
      session.port?.close();
    } finally {
      if (session.focused) {
        session.field.setLegacyEditing?.(false);
        if (notify && !signal.aborted && !session.field.isDisposed) dispatch(session.field, 'focusOut');
      }
    }
  }
  signal.addEventListener(
    'abort',
    () => {
      if (active) end(active, false);
    },
    { once: true }
  );
  return {
    detach(field) {
      if (active?.field === field) end(active, true);
    },
    focus(field) {
      if (signal.aborted || !field.stage || field.type !== 'input' || field.isDisposed || active?.field === field)
        return;
      if (!open) throw unsupported('This host has no text editing port.');
      const rawMode = field.inputType ?? 'text';
      if (!ALLOWED_MODES.has(rawMode)) throw unsupported('Unsupported text input mode: ' + String(rawMode));
      const password = Boolean(field.displayAsPassword || rawMode === 'password');
      const inputMode = rawMode === 'password' ? 'text' : rawMode;
      const filter = filterFor(field.restrict);
      if (active) end(active, true);
      // A focusOut listener may have installed another field or removed this one.
      if (active || signal.aborted || !field.stage || field.isDisposed) return;
      const session = { field, focused: false, port: undefined };
      const events = {
        focus() {
          if (active !== session || session.focused || signal.aborted) return;
          session.focused = true;
          field.setLegacyEditing?.(true);
          dispatch(field, 'focusIn');
        },
        change(raw, final = false) {
          if (active !== session || signal.aborted) return;
          const value = filter(raw).slice(0, field.maxChars > 0 ? field.maxChars : undefined);
          if (value !== raw) session.port?.write?.(value);
          if (final && value === field.text) return;
          field.text = value;
          dispatch(field, 'change');
        },
        finish() {
          end(session, true);
        },
        fail(error) {
          if (active === session) {
            end(session, true);
            report(error);
          }
        }
      };
      active = session;
      try {
        const top = field.localToGlobal(0, 0),
          endPoint = field.localToGlobal(field.width || 100, field.height || 30),
          unitY = field.localToGlobal(0, 1);
        const rawScaleY = Math.hypot(unitY.x - top.x, unitY.y - top.y);
        const worldScale = Number.isFinite(rawScaleY) && rawScaleY > 0 ? rawScaleY : 1;
        const baseFontSize = Number.isFinite(field.size) && field.size > 0 ? field.size : 20;
        const port = open(
          {
            value: field.text,
            x: Math.min(top.x, endPoint.x),
            y: Math.min(top.y, endPoint.y),
            width: Math.max(1, Math.abs(endPoint.x - top.x)),
            height: Math.max(1, Math.abs(endPoint.y - top.y)),
            inputMode,
            ...(password ? { password: true } : {}),
            ...(field.maxChars > 0 && { maxLength: field.maxChars }),
            digitsOnly: field.restrict === '0-9',
            multiline: password ? false : field.multiline === true,
            placeholder: field.prompt || '',
            color: field.textColor,
            fontFamily: field.fontFamily,
            fontSize: Math.max(1, baseFontSize * worldScale),
            fontWeight: field.bold ? 700 : 400,
            textAlign: field.textAlign
          },
          events
        );
        if (active === session) session.port = port;
        else port.close();
      } catch (error) {
        end(session, true);
        throw error;
      }
    }
  };
}

export function browserClassicEditor(sdk, canvas, game) {
  return (request, events) => {
    if (typeof sdk.createBrowserTextInput !== 'function')
      throw unsupported(
        'Rebuild the browser bundle with pack-single-file.mjs --with migrate-full (or the text input port).'
      );
    const view = sdk.createBrowserTextInput({
      canvas,
      logicalWidth: game.screen.width,
      logicalHeight: game.screen.height
    });
    let stopResize;
    try {
      view.open({
        ...request,
        blur: 'commit',
        select: 'end',
        onChange: e => {
          if (!e.composing) events.change(e.value);
        },
        onCommit(value) {
          events.change(value, true);
          events.finish();
        },
        onCancel: events.finish
      });
      const field = canvas.ownerDocument.activeElement;
      if (field?.hasAttribute('data-egret-text-input')) {
        stopResize = game.onScreenChange?.(() => {
          if (typeof view.resize === 'function') {
            view.resize(game.screen.width, game.screen.height);
          }
        });
        events.focus();
      } else {
        events.finish();
      }
      return {
        close: () => {
          stopResize?.();
          stopResize = undefined;
          view.dispose();
        },
        write: value => view.setValue(value)
      };
    } catch (error) {
      stopResize?.();
      view.dispose();
      throw error;
    }
  };
}

export function androidClassicEditor(services) {
  return (request, events) => {
    const cancel = new AbortController();
    const pending = services.editText(
      {
        text: request.value,
        multiline: request.multiline,
        inputMode: request.inputMode,
        ...(request.password ? { password: true } : {}),
        maxLength: request.maxLength,
        digitsOnly: request.digitsOnly,
        onFocus: events.focus,
        onChange: events.change
      },
      cancel.signal
    );
    void pending.then(
      result => {
        if (cancel.signal.aborted) return;
        if (result.status === 'confirmed') events.change(result.text, true);
        events.finish();
      },
      error => {
        if (!cancel.signal.aborted) events.fail(error);
      }
    );
    return { close: () => cancel.abort() };
  };
}

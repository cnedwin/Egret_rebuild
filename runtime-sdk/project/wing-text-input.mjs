// SPDX-License-Identifier: Apache-2.0
// What createBrowserTextInput is in a native game: the same object, with no page behind it. On a phone the text editor
// of the device is typed in. A computer has none for a game yet, so its keyboard types into the field on the stage.
import {EgretError, Shape, Sprite} from '@egret/engine';

const MODES = ['text', 'numeric', 'decimal', 'tel', 'email', 'url', 'search', 'none'];
const HINTS = ['enter', 'done', 'go', 'next', 'previous', 'search', 'send'];
const TEXT_LIMIT = 1048576;
// What a native editor takes and gives back at most, in UTF-16 units.
const NATIVE_LIMIT = 8192;
// Half of the time in which the caret goes and comes back, in milliseconds.
const BLINK = 500;
// Words wider than this are drawn in part: only so much of them is seen, and one drawing can only be so wide.
const WIDEST = 1200;
const SELECTION = 0x3390ff;

const fault = code => new EgretError('BROWSER_TEXT_INPUT_' + code);
function scalar(value, minimum, maximum, code) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < minimum || value > maximum) throw fault(code);
  return value;
}
function words(value, maximum, code) {
  if (typeof value !== 'string' || value.length > maximum || value.includes('\0')) throw fault(code);
  return value;
}
function colour(value) {
  if (!Number.isInteger(value) || value < 0 || value > 0xffffff) throw fault('REQUEST');
  return value;
}
function rectangle(value, code) {
  if (!value || typeof value !== 'object') throw fault(code);
  return {
    x:scalar(value.x, -1048576, 1048576, code), y:scalar(value.y, -1048576, 1048576, code),
    width:scalar(value.width, 1, 16384, code), height:scalar(value.height, 1, 16384, code)
  };
}
const count = value => [...value].length;
/** The first characters of a value. A pair of surrogates is one of them. */
const head = (value, most) => most === undefined || value.length <= most ? value : [...value].slice(0, most).join('');

/** Reads a request as the browser's text input does, and names what it leaves out. */
function read(request) {
  if (!request || typeof request !== 'object') throw fault('REQUEST');
  const {multiline = false, password = false, blur = 'commit', maxLength, fontWeight = 'normal', textAlign = 'left',
    select = 'end', lineHeight, inputMode, enterKeyHint, backgroundColor, onChange, onCommit, onCancel} = request;
  if (typeof multiline !== 'boolean' || typeof password !== 'boolean' || (multiline && password) ||
      (blur !== 'commit' && blur !== 'cancel') || (select !== 'all' && select !== 'end') ||
      (maxLength !== undefined && (!Number.isInteger(maxLength) || maxLength < 1 || maxLength > TEXT_LIMIT)) ||
      (fontWeight !== 'normal' && fontWeight !== 'bold' &&
        !(Number.isInteger(fontWeight) && fontWeight >= 1 && fontWeight <= 1000)) ||
      !['left', 'center', 'right'].includes(textAlign) ||
      (inputMode !== undefined && !MODES.includes(inputMode)) ||
      (enterKeyHint !== undefined && !HINTS.includes(enterKeyHint)) ||
      [onChange, onCommit, onCancel].some(callback => callback !== undefined && typeof callback !== 'function'))
    throw fault('REQUEST');
  return {
    place:rectangle(request, 'REQUEST'), multiline, password, blur, maxLength, textAlign, select, inputMode,
    value:head(words(request.value ?? '', TEXT_LIMIT, 'REQUEST'), maxLength),
    placeholder:words(request.placeholder ?? '', 1024, 'REQUEST'),
    placeholderColor:colour(request.placeholderColor ?? 0x757575),
    label:words(request.label ?? '', 256, 'REQUEST'), locale:words(request.locale ?? '', 64, 'REQUEST'),
    fontFamily:words(request.fontFamily ?? 'sans-serif', 256, 'REQUEST') || 'sans-serif',
    fontSize:scalar(request.fontSize ?? 16, 1, 4096, 'REQUEST'),
    fontWeight:fontWeight === 'normal' ? 400 : fontWeight === 'bold' ? 700 : fontWeight,
    padding:scalar(request.padding ?? 0, 0, 4096, 'REQUEST'),
    lineHeight:lineHeight === undefined ? undefined : scalar(lineHeight, 1, 16384, 'REQUEST'),
    color:colour(request.color ?? 0),
    backgroundColor:backgroundColor === undefined ? undefined : colour(backgroundColor),
    onChange, onCommit, onCancel
  };
}

/** The words of an open field, drawn where the field is. A page would show its own field there. */
function drawField(request, {stage, scope, createAtlasLabel, measureText, characters, report}) {
  const {fontSize, fontWeight, fontFamily, locale, multiline, password, textAlign, padding} = request;
  const font = `${fontWeight} ${fontSize}px ${fontFamily}`;
  const width = text => text === '' ? 0 : measureText(text, font, locale, 'alphabetic').width;
  const stands = baseline => measureText('H', font, locale, baseline).actualBoundingBoxAscent;
  // How far letters stand below the middle of a line: where the game itself draws them, so that they do not move.
  const drop = stands('alphabetic') - stands('middle');
  const step = multiline ? request.lineHeight ?? fontSize * 1.4 : fontSize;
  const root = new Sprite(), paper = new Shape(), marks = new Shape(), page = new Sprite(), caret = new Shape();
  root.touchEnabled = root.touchChildren = false;
  for (const part of [paper, marks, page, caret]) root.addChild(part);
  stage.addChild(root);
  const labels = [];
  let {place} = request, across = 0, down = 0, lines = [], shown = '', isOpen = true;
  const room = () => Math.max(1, place.width - 2 * padding);

  /** Cuts a paragraph into the lines that the field has room for, after a word where one ends. */
  function wrap(text, from, into) {
    const parts = characters(text);
    let start = 0, line = '', width_ = 0, space = -1;
    for (let i = 0; i < parts.length; i++) {
      const extent = width(parts[i]);
      if (line !== '' && width_ + extent > room() && !/\s/.test(parts[i])) {
        const end = space > start ? space : i;
        const taken = parts.slice(start, end).join('');
        into.push({from, text:taken});
        from += taken.length;
        start = end;
        line = parts.slice(start, i).join('');
        width_ = width(line);
        space = -1;
      }
      line += parts[i];
      width_ += extent;
      if (/\s/.test(parts[i])) space = i + 1;
    }
    into.push({from, text:parts.slice(start).join('')});
  }
  function plan(text) {
    if (!multiline) return [{from:0, text}];
    const made = [];
    let from = 0;
    for (const paragraph of text.split('\n')) {
      wrap(paragraph, from, made);
      from += paragraph.length + 1;
    }
    return made;
  }
  /** The line that a place in the words is on. Where one ends and the next begins, it is the next. */
  function lineOf(at) {
    let index = 0;
    while (index + 1 < lines.length && lines[index + 1].from <= at) index++;
    return index;
  }
  const inset = line => {
    const free = room() - width(line.text);
    return textAlign === 'left' || free <= 0 ? 0 : textAlign === 'center' ? free / 2 : free;
  };
  const topOf = index => multiline ? padding + index * step : (place.height - step) / 2;
  const xOf = (line, at) => padding + inset(line) + width(line.text.slice(0, at - line.from));

  /** Gives a line its label, once there is one, and says what stands in it by then. */
  function put(i, style, at) {
    const entry = labels[i] ??= {};
    Object.assign(entry, {style, at});
    if (entry.label === undefined) {
      entry.coming ??= createAtlasLabel({scope, fontFamily, fontSize, fontWeight, ...(locale && {locale}), ...style}).then(label => {
        if (!isOpen) return void label.dispose();
        Object.assign(entry, {label, drawn:style});
        page.addChild(label.display);
        put(i, entry.style, entry.at);
      }).catch(report);
      return;
    }
    if (entry.drawn.text !== style.text || entry.drawn.color !== style.color) entry.label.set(entry.drawn = style);
    Object.assign(entry.label.display, at);
  }
  /** Draws words that start at a place of the page, in the label of their line. */
  function write(i, text, x, top, color) {
    // Only what the field shows of a long line is drawn.
    if (width(text) > WIDEST) {
      const parts = characters(text);
      let first = 0, last = parts.length;
      const left = across - x;
      for (let low = 0, high = parts.length; low < high;) {
        const half = (low + high + 1) >> 1;
        if (width(parts.slice(0, half).join('')) <= left - fontSize) low = first = half; else high = half - 1;
      }
      const before = width(parts.slice(0, first).join(''));
      for (let low = first, high = parts.length; low < high;) {
        const half = (low + high) >> 1;
        if (width(parts.slice(0, half).join('')) >= left + place.width + fontSize) high = last = half; else low = half + 1;
      }
      text = parts.slice(first, last).join('');
      x += before;
    }
    put(i, {text, color}, {x:Math.round(x), y:Math.round(top + step / 2 + drop) - Math.round(fontSize)});
  }
  /** Shows the words, what of them is selected and the caret, or no caret where the device has its own. */
  function show({value, from, to, caretAt}) {
    const {x, y, width:wide, height:tall} = place;
    Object.assign(root, {x, y});
    root.clipRect = {x:0, y:0, width:wide, height:tall};
    shown = password ? '\u2022'.repeat(count(value)) : value;
    // Dots stand for characters, so their places are counted, not taken over.
    const seat = at => at === undefined ? undefined : password ? count(value.slice(0, at)) : at;
    lines = plan(shown);
    [from, to, caretAt] = [from, to, caretAt].map(seat);
    if (caretAt !== undefined) {
      const index = lineOf(caretAt), line = lines[index], at = xOf(line, caretAt), end = padding + room();
      // The caret is always seen: the words move under the field.
      if (width(line.text) <= room()) across = 0;
      else across = Math.min(Math.max(across, at - end), at - padding, padding + width(line.text) - end);
      across = Math.max(0, across);
      if (multiline) down = Math.max(0, Math.min(Math.max(down, topOf(index) + step + padding - tall), topOf(index) - padding));
    }
    page.x = marks.x = caret.x = -across;
    page.y = marks.y = caret.y = -down;
    paper.graphics.clear();
    if (request.backgroundColor !== undefined)
      paper.graphics.beginFill(request.backgroundColor).drawRect(0, 0, wide, tall).endFill();
    marks.graphics.clear();
    if (to > from) {
      marks.graphics.beginFill(SELECTION, .35);
      lines.forEach((line, i) => {
        const start = Math.max(from, line.from), stop = Math.min(to, line.from + line.text.length);
        if (stop > start) {
          const left = xOf(line, start);
          marks.graphics.drawRect(left, topOf(i) + (step - fontSize * 1.2) / 2, xOf(line, stop) - left, fontSize * 1.2);
        }
      });
      marks.graphics.endFill();
    }
    let used = 0;
    if (shown === '' && request.placeholder !== '') write(used++, request.placeholder, padding, topOf(0), request.placeholderColor);
    lines.forEach((line, i) => {
      const top = topOf(i);
      if (line.text === '' || top + step < down || top > down + tall) return;
      write(used++, line.text, padding + inset(line), top, request.color);
    });
    for (let i = used; i < labels.length; i++) put(i, {text:'', color:request.color}, {});
    caret.graphics.clear();
    if (caretAt !== undefined) {
      const index = lineOf(caretAt), thick = Math.max(1, Math.round(fontSize / 16));
      caret.graphics.beginFill(request.color)
        .drawRect(Math.round(xOf(lines[index], caretAt)), Math.round(topOf(index) + (step - fontSize * 1.1) / 2), thick, Math.round(fontSize * 1.1)).endFill();
    }
  }
  return {
    show,
    get lines(){return lines;},
    move(next){place = next;},
    set blinks(visible){caret.visible = visible;},
    contains:(x, y) => x >= place.x && y >= place.y && x < place.x + place.width && y < place.y + place.height,
    /** The place in the words that is next to a place on the stage. */
    seatAt(x, y, value) {
      const index = Math.max(0, Math.min(lines.length - 1, multiline ? Math.floor((y - place.y + down - padding) / step) : 0));
      const line = lines[index];
      if (line === undefined) return 0;
      const parts = characters(line.text), target = x - place.x + across - padding - inset(line);
      let low = 0, high = parts.length;
      while (low < high) {
        const half = (low + high) >> 1;
        const left = width(parts.slice(0, half).join('')), right = width(parts.slice(0, half + 1).join(''));
        if (target > (left + right) / 2) low = half + 1; else high = half;
      }
      const at = line.from + parts.slice(0, low).join('').length;
      return password ? [...value].slice(0, at).join('').length : at;
    },
    /** The place one line above or below another, at the same distance from the side. */
    beside(at, lineStep) {
      const index = lineOf(at), next = index + lineStep;
      if (next < 0) return 0;
      if (next >= lines.length) return shown.length;
      const line = lines[next], target = xOf(lines[index], at);
      let best = line.from, nearest = Infinity, reach = line.from;
      for (const part of ['', ...characters(line.text)]) {
        reach += part.length;
        const distance = Math.abs(xOf(line, reach) - target);
        if (distance < nearest) [best, nearest] = [reach, distance];
      }
      return best;
    },
    edges(at) {
      const line = lines[lineOf(at)];
      return [line.from, line.from + line.text.length];
    },
    dispose() {
      isOpen = false;
      for (const {label} of labels) label?.dispose();
      if (!root.isDisposed) root.dispose();
    }
  };
}

/**
 * The text inputs of one game. `editText` types with the editor of the device; without it, `keys` types with the keys
 * that the session hands to `key`, one character a key: a computer's input method and its clipboard do not reach a game yet.
 */
export function wingTextInputs({stage, scope, pointer, createAtlasLabel, measureText, graphemes, editText, keys = false, report}) {
  // The device has one keyboard, so only one field of the game is typed in, whichever input opened it.
  let open;
  // The keys that a field has taken. Their repeats and their release are no keys of the game, even when it has closed.
  const held = new Set();
  function characters(text) {
    if (text === '') return [];
    if (text.length > 4096) return [...text];
    try { return graphemes(text); } catch { return [...text]; }
  }
  const stop = pointer.observe(({kind, contact}) => {
    const session = open;
    if (session === undefined || editText !== undefined) return;
    const {globalX:x, globalY:y} = contact, id = contact.session;
    if (kind === 'begin') {
      if (!session.field.contains(x, y)) return session.end(session.request.blur);
      session.finger = id;
      session.select(session.field.seatAt(x, y, session.value));
    } else if (session.finger === id) {
      if (kind === 'move') session.select(session.field.seatAt(x, y, session.value), true);
      else session.finger = undefined;
    }
  });

  function create(options = {}) {
    if (!options || typeof options !== 'object') throw fault('OPTIONS');
    const {onError} = options;
    if (onError !== undefined && typeof onError !== 'function') throw fault('OPTIONS');
    let own, disposed = false;
    function tell(cause) {
      try { if (onError) return onError(cause); }
      catch (secondary) { cause = secondary; }
      report(cause);
    }
    function guard(action) {
      try { action(); } catch (cause) { tell(cause); }
    }
    const alive = () => { if (disposed) throw fault('DISPOSED'); };

    function begin(request) {
      const field = drawField(request, {stage, scope, createAtlasLabel, measureText, characters, report:tell});
      const lifetime = new AbortController();
      const all = request.value.length;
      const session = {
        request, field, value:request.value, finger:undefined, since:0,
        // Where the selection began, and where the caret is.
        anchor:request.select === 'all' ? 0 : all, caret:all, changing:0,
        draw() {
          const {anchor, caret} = session;
          field.show(editText !== undefined || !keys ? {value:session.value}
            : {value:session.value, from:Math.min(anchor, caret), to:Math.max(anchor, caret), caretAt:caret});
        },
        select(at, extends_ = false) {
          session.caret = at;
          if (!extends_) session.anchor = at;
          session.since = 0;
          guard(session.draw);
        },
        /** Takes another value and tells the game of it. */
        change(value, at) {
          const next = head(value, request.maxLength);
          if (next === session.value) return;
          session.value = next;
          session.anchor = session.caret = Math.min(at ?? next.length, next.length);
          session.since = 0;
          if (request.onChange) {
            session.changing++;
            try { guard(() => request.onChange({value:next, composing:false})); }
            finally { session.changing--; }
          }
          if (own === session) guard(session.draw);
        },
        /** Puts text where the caret is, as much of it as there is room for. */
        insert(text) {
          const from = Math.min(session.anchor, session.caret), to = Math.max(session.anchor, session.caret);
          const {value} = session, rest = value.slice(0, from) + value.slice(to);
          const taken = request.maxLength === undefined ? text : head(text, Math.max(0, request.maxLength - count(rest)));
          session.change(value.slice(0, from) + taken + value.slice(to), from + taken.length);
        },
        remove(from, to) {
          if (from === to) return;
          session.change(session.value.slice(0, from) + session.value.slice(to), from);
        },
        end(kind) {
          if (own !== session) return;
          own = undefined;
          if (open === session) open = undefined;
          lifetime.abort();
          guard(() => field.dispose());
          if (kind === 'commit') {
            if (request.onCommit) guard(() => request.onCommit(session.value));
          } else if (request.onCancel) guard(() => request.onCancel());
        }
      };
      own = open = session;
      guard(session.draw);
      if (editText === undefined) return;
      const units = request.maxLength === undefined ? NATIVE_LIMIT
        : Math.min(NATIVE_LIMIT, request.maxLength + request.value.length - count(request.value));
      let edit;
      try {
        edit = editText({
          text:request.value, multiline:request.multiline, maxLength:units,
          inputMode:request.inputMode === 'numeric' || request.inputMode === 'tel' ? 'tel' : 'text',
          digitsOnly:request.inputMode === 'numeric' && !/[^0-9]/.test(request.value),
          onFocus(){}, onChange(text) { if (own === session) session.change(text); }
        }, lifetime.signal);
      } catch (cause) {
        // An editor that refused shows nothing: no field is open, and nothing is called back.
        own = open = undefined;
        field.dispose();
        throw cause;
      }
      edit.then(result => {
        if (own !== session) return;
        if (result.status !== 'confirmed') return session.end('cancel');
        session.change(result.text);
        session.end('commit');
      }, cause => {
        if (own !== session) return;
        tell(cause);
        session.end('cancel');
      });
    }

    const input = {
      open(request) {
        alive();
        const wanted = read(request);
        // One that is still open is cancelled; that of another input ends as it would when it lost the focus.
        own?.end('cancel');
        open?.end(open.request.blur);
        if (disposed) throw fault('DISPOSED');
        if (own || open) throw fault('REENTRANT');
        const refused = editText === undefined && !keys ? 'This player has neither a text editor nor a keyboard to type with'
          : editText !== undefined && wanted.password ? 'The text editor of this device does not hide what is typed, so no password is typed in it' : undefined;
        if (refused === undefined) return begin(wanted);
        // The game goes on without an edit. An error thrown here would end the touch that asked for it, and the game with it.
        tell(Object.assign(new Error(refused), {name:'NotSupportedError'}));
        if (wanted.onCancel) guard(() => wanted.onCancel());
      },
      commit() { alive(); own?.end('commit'); },
      cancel() { alive(); own?.end('cancel'); },
      setValue(value) {
        alive();
        if (own === undefined) throw fault('IDLE');
        const next = head(words(value, TEXT_LIMIT, 'VALUE'), own.request.maxLength), before = own.value.length;
        own.value = next;
        // A game that takes characters away as they are typed leaves the caret among the others. Else it is at the end.
        own.caret = own.anchor = own.changing > 0 ? Math.max(0, Math.min(next.length, own.caret - Math.max(0, before - next.length))) : next.length;
        guard(own.draw);
      },
      move(place) {
        alive();
        if (own === undefined) throw fault('IDLE');
        own.field.move(rectangle(place, 'RECTANGLE'));
        guard(own.draw);
      },
      resize(width, height) {
        alive();
        scalar(width, .25, 16384, 'SIZE');
        scalar(height, .25, 16384, 'SIZE');
      },
      sync() { alive(); },
      getSnapshot() {
        return {state:disposed ? 'disposed' : own ? 'open' : 'idle', value:own?.value ?? '', composing:false};
      },
      dispose() {
        if (disposed) return;
        own?.end('cancel');
        disposed = true;
      }
    };
    return input;
  }

  const before = (value, at) => at - (characters(value.slice(0, at)).at(-1)?.length ?? 0);
  const after = (value, at) => at + (characters(value.slice(at))[0]?.length ?? 0);
  function word(value, at, direction) {
    const next = direction < 0 ? before : after;
    const seen = from => value.slice(Math.min(from, next(value, from)), Math.max(from, next(value, from)));
    while (seen(at) !== '' && !/[\p{L}\p{N}]/u.test(seen(at))) at = next(value, at);
    while (seen(at) !== '' && /[\p{L}\p{N}]/u.test(seen(at))) at = next(value, at);
    return at;
  }
  function type(session, {key, shiftKey:shift, ctrlKey:ctrl, metaKey:meta, altKey:alt}) {
    const {value, caret, field, request} = session;
    const from = Math.min(session.anchor, caret), to = Math.max(session.anchor, caret);
    const edges = () => request.password ? [0, value.length] : field.edges(caret);
    const [far, words_] = [meta, ctrl || alt];
    switch (key) {
      case 'Escape': return session.end('cancel');
      case 'Tab': return session.end(request.blur);
      case 'Enter': return !request.multiline || ctrl || meta ? session.end('commit') : session.insert('\n');
      case 'Backspace':
        return from !== to ? session.remove(from, to)
          : session.remove(far ? edges()[0] : words_ ? word(value, from, -1) : before(value, from), from);
      case 'Delete':
        return from !== to ? session.remove(from, to)
          : session.remove(from, far ? edges()[1] : words_ ? word(value, from, 1) : after(value, from));
      case 'ArrowLeft':
        return session.select(far ? edges()[0] : words_ ? word(value, caret, -1) : from !== to && !shift ? from : before(value, caret), shift);
      case 'ArrowRight':
        return session.select(far ? edges()[1] : words_ ? word(value, caret, 1) : from !== to && !shift ? to : after(value, caret), shift);
      case 'ArrowUp': return session.select(request.multiline && !far ? field.beside(caret, -1) : 0, shift);
      case 'ArrowDown': return session.select(request.multiline && !far ? field.beside(caret, 1) : value.length, shift);
      case 'Home': return session.select(ctrl ? 0 : edges()[0], shift);
      case 'End': return session.select(ctrl ? value.length : edges()[1], shift);
    }
    if ((ctrl || meta) && !alt && key.toLowerCase() === 'a') {
      session.anchor = 0;
      return session.select(value.length, true);
    }
    // One character is typed. AltGr is told as Ctrl and Alt together. Alt alone types on a Mac, letters of its own.
    if (count(key) === 1 && key >= ' ' && !meta && (ctrl === alt || (alt && key > '~'))) session.insert(key);
  }
  return {
    create,
    get isOpen(){return open !== undefined;},
    /** Whether a field that is typed in on the stage is at a place of it. */
    contains:(x, y) => open !== undefined && editText === undefined && open.field.contains(x, y),
    /** A key of a computer. True when it is typed, so that it is no key of the game. */
    key(kind, sample) {
      const {code, repeat} = sample ?? {};
      if (kind === 'up') return held.delete(code);
      if (kind !== 'down' || typeof sample.key !== 'string') return false;
      if (open === undefined || editText !== undefined || !keys) {
        // A new press of a key whose release was never told, as when the window lost the focus, is one of the game.
        if (repeat !== true) held.delete(code);
        return held.has(code);
      }
      held.add(code);
      type(open, sample);
      return true;
    },
    /** A frame of the player, `ms` after the last: the caret goes and comes back. */
    frame(ms) {
      if (open === undefined || editText !== undefined || !keys) return;
      open.since += ms;
      open.field.blinks = open.since % (2 * BLINK) < BLINK;
    },
    /** The game goes to the background, where the editor of the device is closed. What has been typed stays. */
    pause() {
      held.clear();
      if (editText !== undefined) open?.end(open.request.blur);
    },
    dispose() {
      stop();
      open?.end('cancel');
    }
  };
}

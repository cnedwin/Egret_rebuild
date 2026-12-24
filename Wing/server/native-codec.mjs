// SPDX-License-Identifier: Apache-2.0
// Text and bytes turned into each other as a page does it, for a script engine that has no classes of its own for that.
// Where the player's engine has them, they are the ones that a game is given.

const failure = (name, message) => Object.assign(new Error(message), { name });
const REPLACEMENT = 0xfffd;

/** Writes as much of a text as there is room for, never a part of a character. Half of a pair is written as U+FFFD. */
function writeText(text, bytes) {
  let read = 0,
    written = 0;
  while (read < text.length) {
    let code = text.charCodeAt(read),
      units = 1;
    if (code >= 0xd800 && code < 0xe000) {
      const low = code < 0xdc00 ? text.charCodeAt(read + 1) : 0;
      if (low >= 0xdc00 && low < 0xe000) {
        code = 0x10000 + ((code - 0xd800) << 10) + (low - 0xdc00);
        units = 2;
      } else code = REPLACEMENT;
    }
    const size = code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;
    if (written + size > bytes.length) break;
    if (size === 1) bytes[written] = code;
    else {
      bytes[written] = ((0xff00 >> size) & 0xff) | (code >> (6 * (size - 1)));
      for (let i = 1; i < size; i++) bytes[written + i] = 0x80 | ((code >> (6 * (size - 1 - i))) & 0x3f);
    }
    written += size;
    read += units;
  }
  return { read, written };
}

export class TextEncoder {
  get encoding() {
    return 'utf-8';
  }
  encode(input = '') {
    const text = String(input),
      bytes = new Uint8Array(text.length * 3);
    return bytes.slice(0, writeText(text, bytes).written);
  }
  encodeInto(input, bytes) {
    if (!(bytes instanceof Uint8Array)) throw new TypeError('encodeInto writes into a Uint8Array');
    return writeText(String(input), bytes);
  }
}

const labels = new Map(
  [
    ['utf-8', 'unicode-1-1-utf-8 unicode11utf8 unicode20utf8 utf-8 utf8 x-unicode20utf8'],
    ['utf-16le', 'csunicode iso-10646-ucs-2 ucs-2 unicode unicodefeff utf-16 utf-16le'],
    ['utf-16be', 'unicodefffe utf-16be']
  ].flatMap(([encoding, names]) => names.split(' ').map(name => [name, encoding]))
);

export class TextDecoder {
  #encoding;
  #fatal;
  #ignoreBOM;
  /** What a stream has read so far of the character that it is in, and whether the text has begun. */
  #state;
  constructor(label = 'utf-8', { fatal = false, ignoreBOM = false } = {}) {
    this.#encoding = labels.get(String(label).trim().toLowerCase());
    if (!this.#encoding)
      throw new RangeError(`A native game reads UTF-8 and UTF-16, not "${label}". Save the text as UTF-8.`);
    this.#fatal = Boolean(fatal);
    this.#ignoreBOM = Boolean(ignoreBOM);
    this.#reset();
  }
  get encoding() {
    return this.#encoding;
  }
  get fatal() {
    return this.#fatal;
  }
  get ignoreBOM() {
    return this.#ignoreBOM;
  }
  #reset() {
    this.#state = { begun: false, point: 0, needed: 0, lower: 0x80, upper: 0xbf, lead: -1, byte: -1 };
  }
  decode(input = new Uint8Array(0), { stream = false } = {}) {
    if (!ArrayBuffer.isView(input) && !/ArrayBuffer\]$/.test(Object.prototype.toString.call(input)))
      throw new TypeError('TextDecoder reads an ArrayBuffer or a view of one');
    const bytes = ArrayBuffer.isView(input)
        ? new Uint8Array(input.buffer, input.byteOffset, input.byteLength)
        : new Uint8Array(input),
      state = this.#state;
    let text = '',
      units = [];
    const put = point => {
      if (!state.begun) {
        state.begun = true;
        if (point === 0xfeff && !this.#ignoreBOM) return;
      }
      if (point > 0xffff) units.push(0xd7c0 + (point >> 10), 0xdc00 | (point & 0x3ff));
      else units.push(point);
      if (units.length >= 4096) {
        text += String.fromCharCode.apply(null, units);
        units = [];
      }
    };
    const bad = () => {
      if (this.#fatal) throw new TypeError('The bytes are not valid ' + this.#encoding);
      put(REPLACEMENT);
    };
    try {
      if (this.#encoding === 'utf-8') readUtf8(state, bytes, !stream, put, bad);
      else readUtf16(state, bytes, this.#encoding === 'utf-16le', !stream, put, bad);
    } catch (error) {
      this.#reset();
      throw error;
    }
    if (!stream) this.#reset();
    return text + String.fromCharCode.apply(null, units);
  }
}

// The decoders of the Encoding Standard: a byte that cannot follow is read again as the first of the next character.
function readUtf8(state, bytes, last, put, bad) {
  const renew = () => Object.assign(state, { point: 0, needed: 0, lower: 0x80, upper: 0xbf });
  for (let i = 0; i < bytes.length; i++) {
    const byte = bytes[i];
    if (state.needed === 0) {
      if (byte < 0x80) put(byte);
      else if (byte < 0xc2 || byte > 0xf4) bad();
      else {
        state.needed = byte < 0xe0 ? 1 : byte < 0xf0 ? 2 : 3;
        state.point = byte & (0x3f >> state.needed);
        if (byte === 0xe0) state.lower = 0xa0;
        else if (byte === 0xed) state.upper = 0x9f;
        else if (byte === 0xf0) state.lower = 0x90;
        else if (byte === 0xf4) state.upper = 0x8f;
      }
    } else if (byte < state.lower || byte > state.upper) {
      renew();
      bad();
      i--;
    } else {
      state.lower = 0x80;
      state.upper = 0xbf;
      state.point = (state.point << 6) | (byte & 0x3f);
      if (--state.needed === 0) put(state.point);
    }
  }
  if (last && state.needed) {
    renew();
    bad();
  }
}

function readUtf16(state, bytes, little, last, put, bad) {
  for (const byte of bytes) {
    if (state.byte < 0) {
      state.byte = byte;
      continue;
    }
    const unit = little ? (byte << 8) | state.byte : (state.byte << 8) | byte;
    state.byte = -1;
    if (state.lead >= 0) {
      const lead = state.lead;
      state.lead = -1;
      if (unit >= 0xdc00 && unit < 0xe000) {
        put(0x10000 + ((lead - 0xd800) << 10) + (unit - 0xdc00));
        continue;
      }
      bad();
    }
    if (unit >= 0xd800 && unit < 0xdc00) state.lead = unit;
    else if (unit >= 0xdc00 && unit < 0xe000) bad();
    else put(unit);
  }
  if (last && (state.byte >= 0 || state.lead >= 0)) {
    state.byte = state.lead = -1;
    bad();
  }
}

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/** Bytes as base64: what `btoa` writes of a text of bytes, and what a picture is written as in a data address. */
export function base64Of(bytes) {
  let text = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const triple = (bytes[i] << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0);
    text +=
      LETTERS[triple >> 18] +
      LETTERS[(triple >> 12) & 63] +
      (i + 1 < bytes.length ? LETTERS[(triple >> 6) & 63] : '=') +
      (i + 2 < bytes.length ? LETTERS[triple & 63] : '=');
  }
  return text;
}

export function btoa(input) {
  const text = String(input),
    bytes = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code > 255) throw failure('InvalidCharacterError', 'btoa writes characters up to U+00FF only');
    bytes[i] = code;
  }
  return base64Of(bytes);
}

/** The bytes that a base64 text stands for, or undefined for a text that is none. */
export function bytesOf(input) {
  let text = String(input).replace(/[\t\n\f\r ]+/g, '');
  if (text.length % 4 === 0) text = text.replace(/==?$/, '');
  if (text.length % 4 === 1 || /[^A-Za-z0-9+/]/.test(text)) return undefined;
  const bytes = new Uint8Array(Math.floor((text.length * 3) / 4));
  let held = 0,
    bits = 0,
    at = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    // The digits stand after the small letters, which stand after the capitals.
    held =
      ((held << 6) | (code > 96 ? code - 71 : code > 64 ? code - 65 : code > 47 ? code + 4 : code === 43 ? 62 : 63)) &
      0xffff;
    bits += 6;
    if (bits >= 8) bytes[at++] = held >> (bits -= 8);
  }
  return bytes;
}

export function atob(input) {
  const bytes = bytesOf(input);
  if (!bytes) throw failure('InvalidCharacterError', 'atob reads base64 only');
  let text = '';
  for (let i = 0; i < bytes.length; i += 4096) text += String.fromCharCode.apply(null, bytes.subarray(i, i + 4096));
  return text;
}

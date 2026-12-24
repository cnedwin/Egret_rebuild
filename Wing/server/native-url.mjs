// SPDX-License-Identifier: Apache-2.0
// The addresses of a native game: of the files in its package, and of the servers that its package lists.

export const unavailable = message => Object.assign(new Error(message), { name: 'NotSupportedError' });

const spaced = text => text.replace(/\+/g, ' ');
function read(text) {
  try {
    return decodeURIComponent(spaced(text));
  } catch {
    // Part of a percent sign that stands for itself.
    return spaced(text);
  }
}
const written = text =>
  encodeURIComponent(text)
    .replace(/%20/g, '+')
    .replace(/[!'()~]/g, mark => '%' + mark.charCodeAt(0).toString(16).toUpperCase());

export class URLSearchParams {
  #fields = [];
  constructor(from = '') {
    if (typeof from === 'object' && from !== null) {
      for (const [name, value] of from[Symbol.iterator] ? from : Object.entries(from)) this.append(name, value);
      return;
    }
    for (const pair of String(from).replace(/^\?/, '').split('&')) {
      if (!pair) continue;
      const [name, ...rest] = pair.split('=');
      this.append(read(name), read(rest.join('=')));
    }
  }
  get size() {
    return this.#fields.length;
  }
  append(name, value) {
    this.#fields.push([String(name), String(value)]);
  }
  get(name) {
    return this.getAll(name)[0] ?? null;
  }
  getAll(name) {
    return this.#fields.filter(([key]) => key === name).map(([, value]) => value);
  }
  has(name) {
    return this.#fields.some(([key]) => key === name);
  }
  set(name, value) {
    const at = this.#fields.findIndex(([key]) => key === name);
    this.#fields = this.#fields.filter(([key], i) => i === at || key !== name);
    if (at < 0) this.append(name, value);
    else this.#fields[at] = [String(name), String(value)];
  }
  delete(name) {
    this.#fields = this.#fields.filter(([key]) => key !== name);
  }
  forEach(tell) {
    for (const [name, value] of this) tell(value, name, this);
  }
  *entries() {
    for (const field of this.#fields) yield [...field];
  }
  *keys() {
    for (const [name] of this.#fields) yield name;
  }
  *values() {
    for (const [, value] of this.#fields) yield value;
  }
  [Symbol.iterator]() {
    return this.entries();
  }
  toString() {
    return this.#fields.map(field => field.map(written).join('=')).join('&');
  }
}

/** An address holds the marks of a keyboard alone. The others are written as a browser writes them. */
const inPath = text => text.replace(/[^\x21\x23-\x3b\x3d\x3f-\x5d\x5f\x61-\x7a\x7c\x7e]/gu, encodeURIComponent),
  inQuery = text => text.replace(/[^\x21\x23-\x3b\x3d\x3f-\x7e]/gu, encodeURIComponent).replace(/'/g, '%27');

const SERVER = /^(https?|wss?):\/\/(\[[^\]\s]*\]|[^/?#\\\s:]+)(?::(\d+))?/i;
const USUAL = { 'http:': '80', 'ws:': '80', 'https:': '443', 'wss:': '443' };

// A game can only resolve entries in its own immutable asset table: the path of a file in the package is never passed
// through as an address of a server or a place on the device. An address of a server says so by its `origin`.
export class URL {
  #query = '';
  #fields = '';
  origin = 'wing:';
  protocol = 'wing:';
  host = '';
  hostname = '';
  port = '';
  hash = '';
  constructor(value, base = '/') {
    const own = SERVER.exec(value),
      under = String(base),
      server = own ?? SERVER.exec(under);
    if (server) {
      this.protocol = server[1].toLowerCase() + ':';
      this.hostname = server[2].toLowerCase();
      this.port = server[3] && server[3] !== USUAL[this.protocol] ? server[3] : '';
      this.host = this.hostname + (this.port && ':' + this.port);
      this.origin = this.protocol + '//' + this.host;
    }
    const [, raw, search = '', hash = ''] = /^([^?#]*)(\?[^#]*)?(#[^]*)?$/.exec(
      String(value).slice(own?.[0].length ?? 0)
    );
    if (/^[a-z][\w+.-]*:|^\/\/|[\\\x00-\x1f]/i.test(raw))
      throw unavailable('An address of a native game is that of a file in its package or of a server');
    const [from] = under.slice(server?.[0].length ?? 0).split(/[?#]/, 1),
      path = own || raw.startsWith('/') ? raw : raw ? from.replace(/[^/]*$/, '') + raw : from,
      parts = [];
    for (const segment of path.split('/')) {
      if (!segment || segment === '.') continue;
      if (segment !== '..') parts.push(segment);
      else if (parts.length) parts.pop();
      else if (!server) throw new RangeError('Wing asset outside the game');
    }
    const packaged = '/' + parts.join('/') + (parts.length && path.endsWith('/') ? '/' : '');
    this.pathname = server ? inPath(packaged) : packaged;
    this.search = search;
    if (server && hash.length > 1) this.hash = hash;
  }
  get search() {
    const fields = String(this.searchParams);
    // It stays as it was written until a field changes.
    const query = fields === this.#fields ? this.#query : fields;
    return query && '?' + query;
  }
  set search(text) {
    this.#query = inQuery(String(text).replace(/^\?/, ''));
    this.searchParams = new URLSearchParams(this.#query);
    this.#fields = String(this.searchParams);
  }
  get href() {
    return (this.host ? this.origin + this.pathname : this.pathname.slice(1)) + this.search + this.hash;
  }
  toString() {
    return this.href;
  }
  toJSON() {
    return this.href;
  }
}

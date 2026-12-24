// SPDX-License-Identifier: Apache-2.0
// The network of a mini-game as a page has it: `fetch` of a server, `WebSocket`, and the addresses, fields and headers
// that both are given, over the `request` and `connectSocket` of WeChat and Douyin. An export carries this module in
// its adapter with what it imports, so it uses nothing that a mini-game lacks.
import { URL, URLSearchParams } from './native-url.mjs';

const SERVER = /^(?:https?|wss?):\/\//i;
const SCHEME = /^[a-z][\w+.-]*:/i;
const CONNECTING = 0,
  OPEN = 1,
  CLOSING = 2,
  CLOSED = 3;
/** How long the platform has to say that a socket is closed, once the game has closed it. */
const CLOSE_MS = 3000;

/** The address of a server is read as in a page. Any other is that of a file, joined with its base and left as it is. */
class PageURL extends URL {
  constructor(input, base = '') {
    const text = String(input),
      under = String(base),
      isServer = SERVER.test(text) || (!SCHEME.test(text) && SERVER.test(under));
    super(isServer ? text : '/', isServer ? under : '/');
    if (isServer) return;
    const parts = [];
    for (const part of ((SCHEME.test(text) ? '' : under.replace(/[^/]*$/, '')) + text).split('/')) {
      if (part === '..') parts.pop();
      else if (part !== '.') parts.push(part);
    }
    for (const name of ['origin', 'protocol', 'host', 'hostname', 'port', 'hash']) this[name] = undefined;
    this.pathname = parts.join('/');
    Object.defineProperty(this, 'href', { value: this.pathname });
  }
}

class Headers extends Map {
  constructor(from) {
    super();
    for (const [name, value] of from?.[Symbol.iterator] ? from : Object.entries(from ?? {})) this.append(name, value);
  }
  get(name) {
    return super.get(String(name).toLowerCase()) ?? null;
  }
  has(name) {
    return super.has(String(name).toLowerCase());
  }
  set(name, value) {
    return super.set(String(name).toLowerCase(), String(value));
  }
  append(name, value) {
    const held = this.get(name);
    this.set(name, held === null ? value : held + ', ' + value);
  }
  delete(name) {
    return super.delete(String(name).toLowerCase());
  }
}

// A buffer of the host can come from another realm than the game's.
const isBuffer = value => Object.prototype.toString.call(value) === '[object ArrayBuffer]';
const bufferOf = value =>
  isBuffer(value) ? value.slice(0) : value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength);
/** What the platform takes of a body or a message: a text, or bytes that the game may write into again at once. */
const payload = data =>
  isBuffer(data) || ArrayBuffer.isView(data) ? bufferOf(data) : (data?._bytes?.slice().buffer ?? String(data));
function encoded(text) {
  const bytes = encodeURIComponent(text).replace(/%(..)/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
  return Uint8Array.from(bytes, letter => letter.charCodeAt(0)).buffer;
}

/**
 * Gives `host`, the scope of the game, what it lacks of these, and returns the `fetch` of a server. `api` is `wx` or
 * `tt`, and `textOf` reads the text of a buffer.
 */
export function install({ api, host, textOf }) {
  const failure = (name, message) => new host.DOMException(message, name);

  function response(url, { statusCode: status, data, header }) {
    // An empty answer comes as an empty text from some hosts, whatever the request has asked for.
    const bytes = isBuffer(data) || ArrayBuffer.isView(data) ? bufferOf(data) : encoded(String(data ?? '')),
      headers = new Headers(header),
      text = async () => textOf(bytes);
    return {
      ok: status >= 200 && status < 300,
      status,
      url,
      headers,
      text,
      json: async () => JSON.parse(await text()),
      arrayBuffer: async () => bytes,
      blob: async () => new host.Blob([new Uint8Array(bytes)], { type: headers.get('content-type') ?? '' })
    };
  }

  /** As the `fetch` of a page, but that a mini-game keeps no cookies and that WeChat takes no PATCH. */
  function request(url, { method = 'GET', headers, body, signal } = {}) {
    return new Promise((resolve, reject) => {
      const verb = String(method).toUpperCase(),
        fields = new Headers(headers),
        hasBody = body !== undefined && body !== null;
      if (hasBody && (verb === 'GET' || verb === 'HEAD')) throw new TypeError(`A ${verb} request has no body`);
      if (signal?.aborted) throw signal.reason;
      const data = hasBody ? payload(body) : undefined;
      if (typeof data === 'string' && !fields.has('content-type'))
        fields.set(
          'content-type',
          body instanceof URLSearchParams
            ? 'application/x-www-form-urlencoded;charset=UTF-8'
            : 'text/plain;charset=UTF-8'
        );
      const header = {};
      fields.forEach((value, name) => {
        header[name] = value;
      });
      let task;
      const leave = () => {
        reject(signal.reason);
        task?.abort?.();
      };
      signal?.addEventListener?.('abort', leave);
      const settled = answer => result => {
        signal?.removeEventListener?.('abort', leave);
        answer(result);
      };
      task = api.request({
        url: url.replace(/#.*$/, ''),
        method: verb,
        header,
        ...(hasBody && { data }),
        responseType: 'arraybuffer',
        success: settled(answer => resolve(response(url, answer))),
        fail: settled(error => reject(new TypeError(`Failed to fetch ${url}: ${error?.errMsg ?? error}`)))
      });
    });
  }

  function tell(socket, type, detail) {
    const event = Object.assign(new host.Event(type), detail),
      own = socket['on' + type];
    event.target = event.currentTarget = socket;
    try {
      if (typeof own === 'function') own.call(socket, event);
    } catch (error) {
      console.error('[Egret7 Adapter Event Error]', error);
    }
    socket.dispatchEvent(event);
  }

  class WebSocket extends host.EventTarget {
    binaryType = 'blob';
    extensions = '';
    onopen = null;
    onmessage = null;
    onerror = null;
    onclose = null;
    #state = CONNECTING;
    #address;
    #protocol = '';
    #waiting = 0;
    #task;
    constructor(url, protocols = []) {
      super();
      const address = new PageURL(String(url).replace(/^http/i, 'ws')),
        wanted = [].concat(protocols).map(String);
      if (!address.host) throw failure('SyntaxError', `A socket takes the address of a server, and ${url} is not one`);
      address.hash = '';
      this.#address = address;
      // The game puts its listeners on after it has made the socket, and a host can answer before that.
      const lose = error => Promise.resolve().then(() => this.#lose(error));
      if (typeof api.connectSocket !== 'function') return void lose({ errMsg: 'this host has no connectSocket' });
      const task = api.connectSocket({
        url: address.href,
        ...(wanted.length && { protocols: wanted }),
        fail: lose
      });
      if (!task) return;
      this.#task = task;
      task.onOpen(answer => {
        if (this.#state !== CONNECTING) return;
        this.#state = OPEN;
        this.#protocol = new Headers(answer?.header).get('sec-websocket-protocol') ?? '';
        tell(this, 'open');
      });
      task.onMessage(({ data }) => {
        if (this.#state !== OPEN) return;
        if (typeof data !== 'string')
          data = this.binaryType === 'arraybuffer' ? bufferOf(data) : new host.Blob([new Uint8Array(bufferOf(data))]);
        tell(this, 'message', { data, origin: address.origin });
      });
      task.onError(lose);
      task.onClose(end => {
        const code = end?.code ?? (this.#state === CLOSING ? 1000 : 1006);
        if (code === 1006 || this.#state === CONNECTING)
          this.#lose({ errMsg: end?.reason || 'the connection is gone' });
        else this.#finish(code, end?.reason);
      });
    }
    get url() {
      return this.#address.href;
    }
    get readyState() {
      return this.#state;
    }
    get protocol() {
      return this.#protocol;
    }
    get bufferedAmount() {
      return this.#waiting;
    }
    /** A page closes a socket that fails, and says so after the error. Some hosts tell of the error alone. */
    #lose(error) {
      if (this.#state === CLOSED) return;
      this.#state = CLOSING;
      tell(this, 'error', { message: String(error?.errMsg ?? error) });
      this.#finish(1006);
      try {
        this.#task?.close({ fail() {} });
      } catch {}
    }
    #finish(code, reason = '') {
      if (this.#state === CLOSED) return;
      this.#state = CLOSED;
      tell(this, 'close', { code, reason: String(reason), wasClean: code !== 1006 });
    }
    send(data) {
      if (this.#state === CONNECTING) throw failure('InvalidStateError', 'The socket is not open yet');
      const load = payload(data),
        size = load.byteLength ?? load.length;
      this.#waiting += size;
      if (this.#state !== OPEN) return;
      this.#task.send({
        data: load,
        success: () => {
          this.#waiting -= size;
        },
        fail: error => console.warn(`WebSocket ${this.url}: ${error?.errMsg ?? error}`)
      });
    }
    close(code, reason = '') {
      if (code !== undefined && code !== 1000 && !(code >= 3000 && code <= 4999))
        throw failure('InvalidAccessError', 'A socket is closed with 1000 or a code from 3000 to 4999');
      if (this.#state >= CLOSING) return;
      if (this.#state === CONNECTING) {
        this.#state = CLOSING;
        Promise.resolve().then(() => this.#lose({ errMsg: 'the game closed it before it was open' }));
        return;
      }
      this.#state = CLOSING;
      const end = () => this.#finish(code ?? 1005, reason);
      this.#task.close({ code: code ?? 1000, reason: String(reason), fail: end });
      host.setTimeout?.(end, CLOSE_MS);
    }
  }
  for (const [name, value] of Object.entries({ CONNECTING, OPEN, CLOSING, CLOSED }))
    WebSocket[name] = WebSocket.prototype[name] = value;

  // The host's own `URL` holds nothing but the addresses of pictures, where the adapter has made it.
  if (typeof host.URL !== 'function') host.URL = Object.assign(PageURL, host.URL);
  host.URLSearchParams ??= URLSearchParams;
  host.Headers ??= Headers;
  host.WebSocket ??= WebSocket;
  return request;
}

// SPDX-License-Identifier: Apache-2.0
// `fetch` of a server and `WebSocket`, as a page has them, over the network of the player. It reaches the servers that
// the package lists and no other. A package that lists none has no network: a request is refused there, and a socket
// closes as it does when its server is away, so that a game which plays on without its server does so here too.
import { TextDecoder, TextEncoder } from './native-codec.mjs';
import { EventTarget, fire } from './native-events.mjs';
import { unavailable, URL } from './native-url.mjs';

const failure = (name, message) => Object.assign(new Error(message), { name });
const viewOf = data =>
  ArrayBuffer.isView(data)
    ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
    : data instanceof ArrayBuffer
      ? new Uint8Array(data)
      : undefined;
const CONNECTING = 0,
  OPEN = 1,
  CLOSING = 2,
  CLOSED = 3;

/** What `fetch` answers with. The bytes of `blob()` are those of `arrayBuffer()`: a native game has no `Blob`. */
export function response({ url, status = 200, headers = {}, arrayBuffer, text }) {
  const fields = new Map(Object.entries(headers).map(([name, value]) => [name.toLowerCase(), value]));
  text ??= async () => new TextDecoder().decode(await arrayBuffer());
  return {
    ok: status >= 200 && status < 300,
    status,
    url,
    headers: {
      get: name => fields.get(String(name).toLowerCase()) ?? null,
      has: name => fields.has(String(name).toLowerCase())
    },
    text,
    json: async () => JSON.parse(await text()),
    arrayBuffer,
    blob: arrayBuffer
  };
}

/** `network` is that of the player, or undefined. `warn` writes to the log of the player. */
export function nativeNetwork({ network, signal, warn }) {
  class WebSocket extends EventTarget {
    static CONNECTING = CONNECTING;
    static OPEN = OPEN;
    static CLOSING = CLOSING;
    static CLOSED = CLOSED;
    CONNECTING = CONNECTING;
    OPEN = OPEN;
    CLOSING = CLOSING;
    CLOSED = CLOSED;
    /** Bytes come as an ArrayBuffer whatever this says, as those of `fetch(…).blob()` do. */
    binaryType = 'blob';
    protocol = '';
    extensions = '';
    onopen = null;
    onmessage = null;
    onerror = null;
    onclose = null;
    #state = CONNECTING;
    #address;
    #link;
    #life = new AbortController();
    /** What is sent goes one after another, in the order in which it was given. */
    #sending = Promise.resolve();
    #waiting = 0;
    /** With what the game itself has closed the socket. */
    #code;
    #reason = '';
    constructor(url, protocols = []) {
      super();
      this.#address = new URL(String(url).replace(/^http/i, 'ws'));
      const leave = () => this.#life.abort(signal.reason);
      signal.addEventListener('abort', leave, { once: true });
      this.#run([].concat(protocols)).finally(() => signal.removeEventListener('abort', leave));
    }
    get url() {
      return this.#address.href;
    }
    get readyState() {
      return this.#state;
    }
    get bufferedAmount() {
      return this.#waiting;
    }
    #tell(type, detail) {
      if (!signal.aborted) fire(this, type, detail);
    }
    async #run(protocols) {
      let code = 1006;
      try {
        // A game puts its listeners on after it has made the socket.
        await Promise.resolve();
        this.#life.signal.throwIfAborted();
        if (!network) throw unavailable('the package lists no server that the game may reach');
        if (!this.#address.host)
          throw unavailable('a native game comes from no server, so the address has to name one');
        if (protocols.length) throw unavailable('a native player asks a server for no subprotocol');
        this.#link = await network.connect(this.url, { signal: this.#life.signal, allowText: true });
        if (this.#state === CONNECTING) {
          this.#state = OPEN;
          this.#tell('open');
        }
        for (;;) {
          const packet = await this.#link.receive(this.#life.signal);
          if (packet.done) {
            code = packet.code ?? 1005;
            break;
          }
          if (this.#state !== OPEN) continue;
          const { text, bytes } = packet;
          this.#tell('message', { data: text ?? bytes.slice().buffer, origin: this.#address.origin });
        }
      } catch (error) {
        const message = String(error?.message ?? error);
        // That a game closes its own socket is no news for the log.
        if (this.#code === undefined && !signal.aborted) warn(`WebSocket ${this.url}: ${message}`);
        if ((this.#code ?? 1006) === 1006) {
          this.#state = CLOSING;
          this.#tell('error', { message });
        }
      }
      const link = this.#link;
      this.#link = undefined;
      this.#state = CLOSED;
      code = this.#code ?? code;
      this.#tell('close', { code, reason: this.#reason, wasClean: code !== 1006 });
      await link?.close().catch(() => {});
    }
    send(data) {
      if (this.#state === CONNECTING) throw failure('InvalidStateError', 'The socket is not open yet');
      // The game may write into its bytes again at once.
      const bytes = viewOf(data)?.slice(),
        text = bytes ? '' : String(data),
        size = bytes?.length ?? text.length;
      this.#waiting += size;
      if (this.#state !== OPEN) return;
      this.#sending = this.#sending
        .then(() => (bytes ? this.#link?.send(bytes) : this.#link?.sendText(text)))
        .then(
          () => {
            this.#waiting -= size;
          },
          error => this.#life.abort(error)
        );
    }
    close(code, reason = '') {
      if (code !== undefined && code !== 1000 && !(code >= 3000 && code <= 4999))
        throw failure('InvalidAccessError', 'A socket is closed with 1000 or a code from 3000 to 4999');
      if (this.#state >= CLOSING) return;
      const isOpen = this.#state === OPEN,
        end = () => this.#life.abort(failure('AbortError', 'The game closed the socket'));
      // One that is not open yet fails, as one whose server is away.
      this.#code = isOpen ? (code ?? 1005) : 1006;
      this.#reason = String(reason);
      this.#state = CLOSING;
      // What has been sent before goes first.
      if (isOpen) this.#sending = this.#sending.then(end);
      else end();
    }
  }

  /** The answer of a server. The body of a request is a text, form fields or bytes. */
  async function request(url, { method = 'GET', headers = {}, body, signal: life = signal } = {}) {
    if (!network) throw unavailable('The package lists no server that the game may reach, so there is no ' + url);
    const address = new URL(url),
      fields = {};
    address.hash = '';
    for (const [name, value] of Array.isArray(headers) ? headers : (headers.entries?.() ?? Object.entries(headers)))
      fields[String(name).toLowerCase()] = String(value);
    const { 'content-type': given, ...others } = fields,
      bytes = body === undefined || body === null ? undefined : (viewOf(body) ?? new TextEncoder().encode(body)),
      type =
        typeof body === 'string'
          ? 'text/plain;charset=UTF-8'
          : viewOf(body)
            ? undefined
            : 'application/x-www-form-urlencoded;charset=UTF-8',
      answer = await network.request(address.href, {
        method: String(method).toUpperCase(),
        signal: life,
        ...(Object.keys(others).length && { headers: others }),
        ...(bytes && { bytes, contentType: given ?? type })
      });
    return response({ ...answer, url: address.href, arrayBuffer: async () => answer.bytes.slice().buffer });
  }
  return { WebSocket, request };
}

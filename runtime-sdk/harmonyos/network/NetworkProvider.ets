// SPDX-License-Identifier: Apache-2.0
import { http, webSocket } from '@kit.NetworkKit';
import { util, url } from '@kit.ArkTS';
import { hilog } from '@kit.PerformanceAnalysisKit';
import type { BusinessError } from '@kit.BasicServicesKit';
import { networkOrigins, networkWssStrict } from './NetworkOrigins';

const HTTP_LIMIT = 4 * 1024 * 1024;
const WS_LIMIT = 1024 * 1024;
const WS_TEXT_LIMIT = 256 * 1024;
const WS_QUEUE_LIMIT = 64;
const MAX_CONCURRENT_SOCKETS = 4;
const TIMEOUT = 12000;
const HTTP_METHODS = ['GET', 'HEAD', 'POST', 'PUT', 'DELETE', 'OPTIONS'];
const REQUEST_HEADERS = ['accept', 'accept-language', 'authorization', 'cache-control', 'if-match', 'if-none-match',
  'if-modified-since', 'if-unmodified-since', 'x-request-id', 'x-api-key'];
const FORBIDDEN_CUSTOM_HEADERS = ['x-forwarded-for', 'x-forwarded-host', 'x-forwarded-proto', 'x-forwarded-port', 'x-real-ip'];
const RESPONSE_HEADERS = ['content-type', 'content-length', 'content-language', 'etag', 'last-modified',
  'cache-control', 'location', 'retry-after', 'www-authenticate'];
const HEADER_VALUE_LIMIT = 2048;
const HEADER_TOTAL_LIMIT = 4096;

interface NetworkJob {
  id: number;
  cancel?: boolean;
  json?: string;
}
interface NetworkRequest {
  op: string;
  id?: number;
  url?: string;
  allowText?: boolean;
  method?: string;
  contentType?: string;
  headers?: Record<string, string>;
  body?: string;
  text?: string;
  sequence?: number;
}
interface NetworkReply {
  headers?: Record<string, string>;
  status?: number;
  body?: string;
  text?: string;
  done?: boolean;
  sequence?: number;
  code?: number;
}
interface NetworkCapabilities {
  httpMethods: string[];
  httpHeaders: boolean;
  webSocket: boolean;
  webSocketRedirects: string;
  maxHttpBytes: number;
  maxWebSocketBytes: number;
  maxConcurrentSockets: number;
}
type Reply = (id: number, ok: boolean, text: string) => void;
type Cancel = () => void;

function endpoint(value: string, scheme: string): string {
  if (typeof value !== 'string' || value.length > 2048 || !value.startsWith(scheme + '://') ||
      /[\u0000-\u0020\\]/.test(value)) throw new Error('NETWORK_INVALID_REQUEST');
  const target = url.URL.parseURL(value);
  if (target.protocol !== scheme + ':' || target.username !== '' || target.password !== '' ||
      target.hash !== '' || target.port === '0' || !networkOrigins.includes(target.origin))
    throw new Error('NETWORK_INVALID_REQUEST');
  return target.href;
}

function fromBase64(value: string, maxBytes: number): ArrayBuffer {
  if (typeof value !== 'string' || value.length > 4 * Math.ceil(maxBytes / 3) ||
      !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value))
    throw new Error('NETWORK_INVALID_REQUEST');
  if (value.length === 0) return new ArrayBuffer(0);
  const data = new util.Base64Helper().decodeSync(value);
  if (data.byteLength > maxBytes) throw new Error('NETWORK_INVALID_REQUEST');
  // Use an owned, exact-sized ArrayBuffer even if the platform returns a view.
  return data.slice().buffer;
}

function toBase64(value: ArrayBuffer, maxBytes: number): string {
  if (value.byteLength > maxBytes) throw new Error('NETWORK_BACKPRESSURE');
  return value.byteLength === 0 ? '' : new util.Base64Helper().encodeToStringSync(new Uint8Array(value));
}

function utf8Bytes(text: string): number {
  let bytes = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code < 0x80) bytes += 1;
    else if (code < 0x800) bytes += 2;
    else if (code >= 0xd800 && code <= 0xdbff) {
      if (i + 1 >= text.length) throw new Error('NETWORK_INVALID_REQUEST');
      const low = text.charCodeAt(i + 1);
      if (low < 0xdc00 || low > 0xdfff) throw new Error('NETWORK_INVALID_REQUEST');
      bytes += 4;
      i++;
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      throw new Error('NETWORK_INVALID_REQUEST');
    } else bytes += 3;
  }
  return bytes;
}

function checkedSocketText(value?: string): string {
  if (typeof value !== 'string' || utf8Bytes(value) > WS_TEXT_LIMIT) throw new Error('NETWORK_INVALID_REQUEST');
  return value;
}

function allowedRequestHeader(name: string): boolean {
  return REQUEST_HEADERS.includes(name) ||
    (name.length <= 64 && /^x-[a-z0-9-]+$/.test(name) && !FORBIDDEN_CUSTOM_HEADERS.includes(name));
}

function result(value: NetworkReply): string { return JSON.stringify(value); }

function checkedHeader(value: string): string {
  if (typeof value !== 'string' || value.length > HEADER_VALUE_LIMIT || !/^[ -~]*$/.test(value))
    throw new Error('NETWORK_INVALID_REQUEST');
  return value;
}

function requestHeaders(source?: Record<string, string>): Record<string, string> {
  const headers: Record<string, string> = {};
  if (source === undefined) return headers;
  if (source === null || typeof source !== 'object' || Array.isArray(source)) throw new Error('NETWORK_INVALID_REQUEST');
  let total = 0;
  for (const field of Object.keys(source)) {
    const name = field.toLowerCase();
    if (!allowedRequestHeader(name) || headers[name] !== undefined) throw new Error('NETWORK_INVALID_REQUEST');
    const value = checkedHeader(source[field]);
    total += name.length + value.length;
    if (total > HEADER_TOTAL_LIMIT) throw new Error('NETWORK_INVALID_REQUEST');
    headers[name] = value;
  }
  return headers;
}

function responseHeaders(source: Object): Record<string, string> {
  const fields = source as Record<string, string | string[]>;
  const headers: Record<string, string> = {};
  let total = 0;
  for (const field of Object.keys(fields)) {
    const name = field.toLowerCase();
    if (!RESPONSE_HEADERS.includes(name)) continue;
    const raw = fields[field];
    const value = checkedHeader(Array.isArray(raw) ? (raw as string[]).join(', ') : raw as string);
    if (headers[name] !== undefined) throw new Error('NETWORK_HTTP_FAILED');
    total += name.length + value.length;
    if (total > HEADER_TOTAL_LIMIT) throw new Error('NETWORK_HTTP_FAILED');
    headers[name] = value;
  }
  return headers;
}

function requestMethod(value: string): http.RequestMethod {
  switch (value) {
    case 'GET': return http.RequestMethod.GET;
    case 'HEAD': return http.RequestMethod.HEAD;
    case 'POST': return http.RequestMethod.POST;
    case 'PUT': return http.RequestMethod.PUT;
    case 'DELETE': return http.RequestMethod.DELETE;
    case 'OPTIONS': return http.RequestMethod.OPTIONS;
    default: throw new Error('NETWORK_INVALID_REQUEST');
  }
}

// The diagnostic contains a fixed stage name and platform code. Do not log
// requests, credentials, URLs, message contents or vendor error messages.
function socketDiagnostic(stage: string, error?: BusinessError): void {
  hilog.warn(0, 'EgretRSDKNet', '%{public}s: %{public}d', stage, error?.code ?? 0);
}

interface QueuedSocketMessage {
  bytes?: ArrayBuffer;
  text?: string;
}

class SocketSession {
  private transport: webSocket.WebSocket = webSocket.createWebSocket();
  private messages: QueuedSocketMessage[] = [];
  private deadline: number = -1;
  private opening: number = 0;
  private reader: number = 0;
  private sender: number = 0;
  private sequence: number = 1;
  private failure: string = '';
  private closeCode: number = 1006;
  private connected: boolean = false;
  private retiredTransport: boolean = false;
  readonly allowText: boolean;
  ended: boolean = false;

  readonly id: number;
  private reply: Reply;
  private retired: () => void;

  constructor(id: number, allowText: boolean, reply: Reply, retired: () => void) {
    this.id = id;
    this.allowText = allowText;
    this.reply = reply;
    this.retired = retired;
  }

  open(request: number, target: string): void {
    this.opening = request;
    this.deadline = setTimeout(() => this.release('NETWORK_TIMEOUT'), TIMEOUT);
    this.transport.on('open', (error) => {
      if (this.ended) { this.stopTransport(); return; }
      if (error) { socketDiagnostic('open event', error); this.release('NETWORK_CONNECT_FAILED'); return; }
      clearTimeout(this.deadline);
      this.deadline = -1;
      this.connected = true;
      const opening = this.opening;
      this.opening = 0;
      this.reply(opening, true, 'null');
    });
    this.transport.on('message', (error, value) => {
      if (this.ended) return;
      if (error) { socketDiagnostic('message event', error); this.release('NETWORK_SOCKET_FAILED'); return; }
      if (typeof value === 'string') {
        if (!this.allowText) {
          socketDiagnostic('binary required');
          this.release('NETWORK_BINARY_REQUIRED');
          return;
        }
        let textBytes = WS_TEXT_LIMIT + 1;
        try { textBytes = utf8Bytes(value); } catch { textBytes = WS_TEXT_LIMIT + 1; }
        if (textBytes > WS_TEXT_LIMIT || this.messages.length >= WS_QUEUE_LIMIT) {
          this.release('NETWORK_BACKPRESSURE');
          return;
        }
        this.messages.push({ text: value });
        this.offer();
        return;
      }
      if (!(value instanceof ArrayBuffer)) {
        socketDiagnostic('binary required');
        this.release('NETWORK_BINARY_REQUIRED');
        return;
      }
      if (value.byteLength > WS_LIMIT || this.messages.length >= WS_QUEUE_LIMIT) {
        this.release('NETWORK_BACKPRESSURE');
        return;
      }
      this.messages.push({ bytes: value.slice(0) });
      this.offer();
    });
    this.transport.on('close', (error, value) => {
      if (!this.ended) {
        if (error || this.opening) this.release('NETWORK_CONNECT_FAILED');
        else {
          this.ended = true;
          this.connected = false;
          this.closeCode = value.code;
          this.finishSender('NETWORK_SOCKET_CLOSED');
          this.offer();
        }
      }
      this.retireTransport();
    });
    this.transport.on('error', error => {
      socketDiagnostic('socket error', error);
      this.release('NETWORK_SOCKET_FAILED');
    });
    this.transport.connect(target, { skipServerCertVerification: false }).then(ok => {
      if (!ok) { socketDiagnostic('connect refused'); this.release('NETWORK_CONNECT_FAILED'); this.retireTransport(); }
      else if (this.ended) this.stopTransport();
    }).catch((error: BusinessError) => {
      socketDiagnostic('connect failure', error);
      this.release('NETWORK_CONNECT_FAILED');
      this.retireTransport();
    });
  }

  send(request: number, data: ArrayBuffer | string): void {
    if (this.ended || !this.connected) { this.reply(request, false, 'NETWORK_SOCKET_CLOSED'); return; }
    if (this.sender !== 0) { this.reply(request, false, 'NETWORK_BACKPRESSURE'); return; }
    this.sender = request;
    this.transport.send(data).then(ok => {
      if (this.sender !== request) return;
      if (!ok) socketDiagnostic('send refused');
      this.finishSender(ok ? '' : 'NETWORK_SOCKET_FAILED');
    }).catch((error: BusinessError) => {
      socketDiagnostic('send failure', error);
      if (this.sender === request) this.finishSender('NETWORK_SOCKET_FAILED');
    });
  }

  receive(request: number): void {
    if (this.reader !== 0) { this.reply(request, false, 'NETWORK_READ_PENDING'); return; }
    this.reader = request;
    this.offer();
  }

  cancelRead(request: number): void {
    if (this.reader === request) this.reader = 0;
  }

  acknowledge(request: number, sequence: number): void {
    if (sequence === this.sequence && this.messages.length !== 0) {
      this.messages.shift();
      this.sequence++;
    } else if (!Number.isSafeInteger(sequence) || sequence <= 0 || sequence !== this.sequence - 1) {
      this.reply(request, false, 'NETWORK_STALE_PACKET');
      return;
    }
    this.reply(request, true, 'null');
  }

  release(reason: string): void {
    if (this.ended && this.failure !== '') return;
    this.ended = true;
    this.connected = false;
    this.failure = reason;
    clearTimeout(this.deadline);
    this.deadline = -1;
    if (this.opening) {
      const request = this.opening;
      this.opening = 0;
      this.reply(request, false, reason);
    }
    this.messages = [];
    this.finishSender(reason);
    this.offer();
    this.stopTransport();
  }

  private finishSender(reason: string): void {
    if (this.sender === 0) return;
    const sender = this.sender;
    this.sender = 0;
    this.reply(sender, reason === '', reason || 'null');
  }

  private offer(): void {
    if (this.reader === 0) return;
    if (!this.messages.length && !this.ended) return;
    const reader = this.reader;
    this.reader = 0;
    // The transport owns the head until the consumer acknowledges a sequence.
    if (this.messages.length) {
      const head = this.messages[0];
      if (head.text !== undefined) {
        this.reply(reader, true, result({ done: false, sequence: this.sequence, text: head.text }));
      } else if (head.bytes !== undefined) {
        this.reply(reader, true, result({ done: false, sequence: this.sequence, body: toBase64(head.bytes, WS_LIMIT) }));
      } else {
        this.reply(reader, false, 'NETWORK_SOCKET_FAILED');
      }
    } else if (this.failure) this.reply(reader, false, this.failure);
    else this.reply(reader, true, result({ done: true, code: this.closeCode }));
  }

  private stopTransport(): void {
    // A connect may finish after cancellation; the open callback closes it again.
    try { this.transport.close().catch(() => {}); } catch {}
  }

  private retireTransport(): void {
    if (this.retiredTransport) return;
    this.retiredTransport = true;
    this.transport.off('open');
    this.transport.off('message');
    this.transport.off('close');
    this.transport.off('error');
    this.retired();
  }
}

export class NetworkProvider {
  private pending = new Map<number, Cancel>();
  private requests = new Map<number, http.HttpRequest>();
  private transports = new Set<SocketSession>();
  private sockets = new Map<number, SocketSession>();
  private lastSocket: number = 0;
  private closed: boolean = false;

  private reply: Reply;
  constructor(reply: Reply) { this.reply = reply; }

  dispatch(jobs: string): void {
    if (this.closed) return;
    const batch = JSON.parse(jobs) as NetworkJob[];
    if (!Array.isArray(batch) || batch.length > 8) throw new Error('Invalid network mailbox');
    for (const job of batch) {
      if (this.closed) return;
      if (!Number.isInteger(job.id) || job.id < 1 || job.id > 0x7fffffff) throw new Error('Invalid network request ID');
      if (job.cancel === true) this.cancel(job.id);
      else this.start(job.id, job.json ?? '');
    }
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    for (const id of this.pending.keys()) this.cancel(id);
    for (const socket of this.transports) socket.release('NETWORK_SESSION_CLOSED');
    this.transports.clear();
    this.sockets.clear();
  }

  private finish(id: number, ok: boolean, text: string): void {
    if (!this.pending.delete(id) || this.closed) return;
    this.reply(id, ok, text);
  }

  private cancel(id: number): void {
    const task = this.pending.get(id);
    this.pending.delete(id);
    task?.();
  }

  private activeSocketCount(): number {
    let active = 0;
    for (const item of this.sockets.values()) if (!item.ended) active++;
    return active;
  }

  private trimEndedSockets(): void {
    for (const entry of this.sockets.entries()) {
      if (this.sockets.size < 16) break;
      if (entry[1].ended) this.sockets.delete(entry[0]);
    }
  }

  private start(id: number, json: string): void {
    if (this.pending.has(id)) throw new Error('Duplicate network request');
    this.pending.set(id, () => {});
    try {
      const call = JSON.parse(json) as NetworkRequest;
      if (call.op === 'capabilities') {
        const capabilities: NetworkCapabilities = {
          httpMethods: HTTP_METHODS, httpHeaders: true,
          webSocket: !networkWssStrict, webSocketRedirects: networkWssStrict ? 'unavailable' : 'platform-default',
          maxHttpBytes: HTTP_LIMIT, maxWebSocketBytes: WS_LIMIT, maxConcurrentSockets: MAX_CONCURRENT_SOCKETS
        };
        this.finish(id, true, JSON.stringify(capabilities));
        return;
      }
      if (call.op === 'http') { this.httpRequest(id, call); return; }
      const socketId = call.id ?? 0;
      if (!Number.isInteger(socketId) || socketId < 1 || socketId > 0x7fffffff) throw new Error('NETWORK_INVALID_REQUEST');
      if (call.op === 'open') {
        if (call.allowText !== undefined && typeof call.allowText !== 'boolean') throw new Error('NETWORK_INVALID_REQUEST');
        // No documented NetworkKit option can enforce a final WSS origin
        // before the vendor handshake. Strict projects must fail closed.
        if (networkWssStrict) { this.finish(id, false, 'NETWORK_WSS_REDIRECT_POLICY_UNAVAILABLE'); return; }
        this.openSocket(id, socketId, endpoint(call.url ?? '', 'wss'), call.allowText === true);
        return;
      }
      const socket = this.sockets.get(socketId);
      if (call.op === 'close') {
        this.sockets.delete(socketId);
        if (socket) socket.release('NETWORK_SOCKET_CLOSED');
        this.finish(id, true, 'null');
        return;
      }
      if (!socket) { this.finish(id, false, 'NETWORK_STALE_SOCKET'); return; }
      if (call.op === 'send') socket.send(id, fromBase64(call.body ?? '', WS_LIMIT));
      else if (call.op === 'sendText') {
        if (!socket.allowText) throw new Error('NETWORK_INVALID_REQUEST');
        socket.send(id, checkedSocketText(call.text));
      } else if (call.op === 'ack') socket.acknowledge(id, call.sequence ?? 0);
      else if (call.op === 'receive') {
        this.pending.set(id, () => socket.cancelRead(id));
        socket.receive(id);
      } else this.finish(id, false, 'NETWORK_UNKNOWN_OPERATION');
    } catch {
      this.finish(id, false, 'NETWORK_INVALID_REQUEST');
    }
  }

  private httpRequest(id: number, call: NetworkRequest): void {
    if (this.requests.size >= 4) { this.finish(id, false, 'NETWORK_BACKPRESSURE'); return; }
    const target = endpoint(call.url ?? '', 'https');
    const method = call.method ?? 'GET';
    if (!HTTP_METHODS.includes(method)) throw new Error('NETWORK_INVALID_REQUEST');
    const mime = call.contentType ?? 'application/octet-stream';
    if (typeof mime !== 'string' || mime.length > 128 || !/^[A-Za-z0-9.+-]+\/[A-Za-z0-9.+-]+(?:;[ ]*[A-Za-z0-9.+-]+=[A-Za-z0-9.+-]+)*$/.test(mime)) throw new Error('NETWORK_INVALID_REQUEST');
    const data = call.body === undefined ? undefined : fromBase64(call.body, HTTP_LIMIT);
    if (data !== undefined && method !== 'POST' && method !== 'PUT') throw new Error('NETWORK_INVALID_REQUEST');
    const header = requestHeaders(call.headers);
    if (data !== undefined) header['content-type'] = mime;
    const options: http.HttpRequestOptions = {
      method: requestMethod(method),
      expectDataType: http.HttpDataType.ARRAY_BUFFER,
      usingCache: false, connectTimeout: TIMEOUT, readTimeout: TIMEOUT,
      maxLimit: HTTP_LIMIT, maxRedirects: 0, remoteValidation: 'system',
      header,
      extraData: data
    };
    const request = http.createHttp();
    this.requests.set(id, request);
    const cleanup = () => {
      if (!this.requests.delete(id)) return;
      try { request.destroy(); } catch {}
    };
    this.pending.set(id, cleanup);
    try {
      request.request(target, options).then(response => {
        if (!this.requests.has(id)) return;
        try {
          const status = response.responseCode;
          if (!Number.isInteger(status) || status < 100 || status > 599) throw new Error('NETWORK_HTTP_FAILED');
          const empty = method === 'HEAD' || status === 204 || status === 304;
          const body = empty ? '' : response.result instanceof ArrayBuffer ? toBase64(response.result, HTTP_LIMIT) : '';
          if (!empty && !(response.result instanceof ArrayBuffer)) throw new Error('NETWORK_HTTP_FAILED');
          this.finish(id, true, result({ status, body, headers: responseHeaders(response.header) }));
        } catch { this.finish(id, false, 'NETWORK_HTTP_FAILED'); }
      }).catch(() => this.finish(id, false, 'NETWORK_HTTP_FAILED')).finally(cleanup);
    } catch {
      cleanup();
      this.finish(id, false, 'NETWORK_HTTP_FAILED');
    }
  }

  private openSocket(id: number, socketId: number, target: string, allowText: boolean): void {
    if (socketId <= this.lastSocket || this.sockets.has(socketId) || this.activeSocketCount() >= MAX_CONCURRENT_SOCKETS) {
      this.finish(id, false, 'NETWORK_SOCKET_BUSY');
      return;
    }
    if (this.transports.size >= MAX_CONCURRENT_SOCKETS * 2) { this.finish(id, false, 'NETWORK_BACKPRESSURE'); return; }
    this.trimEndedSockets();
    this.lastSocket = socketId;
    const socket: SocketSession = new SocketSession(socketId, allowText, (request, ok, text) => this.finish(request, ok, text),
      (): void => { this.transports.delete(socket); });
    this.sockets.set(socketId, socket);
    this.transports.add(socket);
    this.pending.set(id, (): void => {
      this.sockets.delete(socketId);
      socket.release('NETWORK_CANCELED');
    });
    try { socket.open(id, target); }
    catch {
      this.sockets.delete(socketId);
      socket.release('NETWORK_CONNECT_FAILED');
      this.transports.delete(socket);
    }
  }
}

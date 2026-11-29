// SPDX-License-Identifier: Apache-2.0
import { http, webSocket } from '@kit.NetworkKit';
import { util, url } from '@kit.ArkTS';
import { hilog } from '@kit.PerformanceAnalysisKit';
import type { BusinessError } from '@kit.BasicServicesKit';
import { networkOrigins } from './NetworkOrigins';

const LIMIT = 32 * 1024;
const TIMEOUT = 12000;

interface NetworkJob {
  id: number;
  cancel?: boolean;
  json?: string;
}
interface NetworkRequest {
  op: string;
  id?: number;
  url?: string;
  method?: string;
  contentType?: string;
  body?: string;
  sequence?: number;
}
interface NetworkReply {
  status?: number;
  body?: string;
  done?: boolean;
  sequence?: number;
  code?: number;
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

function fromBase64(value: string): ArrayBuffer {
  if (typeof value !== 'string' || value.length > 4 * Math.ceil(LIMIT / 3) ||
      !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value))
    throw new Error('NETWORK_INVALID_REQUEST');
  if (value.length === 0) return new ArrayBuffer(0);
  const data = new util.Base64Helper().decodeSync(value);
  if (data.byteLength > LIMIT) throw new Error('NETWORK_INVALID_REQUEST');
  // Use an owned, exact-sized ArrayBuffer even if the platform returns a view.
  return data.slice().buffer;
}

function toBase64(value: ArrayBuffer): string {
  if (value.byteLength > LIMIT) throw new Error('NETWORK_BACKPRESSURE');
  return value.byteLength === 0 ? '' : new util.Base64Helper().encodeToStringSync(new Uint8Array(value));
}

function result(value: NetworkReply): string { return JSON.stringify(value); }

// The diagnostic contains a fixed stage name and platform code. Do not log
// requests, credentials, URLs, message contents or vendor error messages.
function socketDiagnostic(stage: string, error?: BusinessError): void {
  hilog.warn(0, 'EgretRSDKNet', '%{public}s: %{public}d', stage, error?.code ?? 0);
}

class SocketSession {
  private transport: webSocket.WebSocket = webSocket.createWebSocket();
  private messages: ArrayBuffer[] = [];
  private deadline: number = -1;
  private opening: number = 0;
  private reader: number = 0;
  private sender: number = 0;
  private sequence: number = 1;
  private failure: string = '';
  private closeCode: number = 1006;
  private connected: boolean = false;
  private retiredTransport: boolean = false;
  ended: boolean = false;

  readonly id: number;
  private reply: Reply;
  private retired: () => void;

  constructor(id: number, reply: Reply, retired: () => void) {
    this.id = id;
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
      if (!(value instanceof ArrayBuffer)) {
        socketDiagnostic('binary required');
        this.release('NETWORK_BINARY_REQUIRED');
        return;
      }
      if (value.byteLength > LIMIT || this.messages.length >= 8) {
        this.release('NETWORK_BACKPRESSURE');
        return;
      }
      this.messages.push(value.slice(0));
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

  send(request: number, data: ArrayBuffer): void {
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
      this.reply(reader, true, result({ done: false, sequence: this.sequence, body: toBase64(this.messages[0]) }));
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
  private socket: SocketSession | undefined;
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
    this.socket = undefined;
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

  private start(id: number, json: string): void {
    if (this.pending.has(id)) throw new Error('Duplicate network request');
    this.pending.set(id, () => {});
    try {
      const call = JSON.parse(json) as NetworkRequest;
      if (call.op === 'http') { this.httpRequest(id, call); return; }
      const socketId = call.id ?? 0;
      if (!Number.isInteger(socketId) || socketId < 1 || socketId > 0x7fffffff) throw new Error('NETWORK_INVALID_REQUEST');
      if (call.op === 'open') { this.openSocket(id, socketId, endpoint(call.url ?? '', 'wss')); return; }
      const socket = this.socket;
      if (call.op === 'close') {
        if (socket && socket.id === socketId) socket.release('NETWORK_SOCKET_CLOSED');
        this.finish(id, true, 'null');
        return;
      }
      if (!socket || socket.id !== socketId) { this.finish(id, false, 'NETWORK_STALE_SOCKET'); return; }
      if (call.op === 'send') socket.send(id, fromBase64(call.body ?? ''));
      else if (call.op === 'ack') socket.acknowledge(id, call.sequence ?? 0);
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
    if (method !== 'GET' && method !== 'POST') throw new Error('NETWORK_INVALID_REQUEST');
    const mime = call.contentType ?? 'application/octet-stream';
    if (typeof mime !== 'string' || !/^[A-Za-z0-9.+-]+\/[A-Za-z0-9.+-]+$/.test(mime)) throw new Error('NETWORK_INVALID_REQUEST');
    const data = call.body === undefined ? undefined : fromBase64(call.body);
    if (data !== undefined && method !== 'POST') throw new Error('NETWORK_INVALID_REQUEST');
    const options: http.HttpRequestOptions = {
      method: method === 'GET' ? http.RequestMethod.GET : http.RequestMethod.POST,
      expectDataType: http.HttpDataType.ARRAY_BUFFER,
      usingCache: false, connectTimeout: TIMEOUT, readTimeout: TIMEOUT,
      maxLimit: LIMIT, maxRedirects: 0, remoteValidation: 'system',
      header: { 'Content-Type': mime },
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
          if (!(response.result instanceof ArrayBuffer)) throw new Error('NETWORK_HTTP_FAILED');
          this.finish(id, true, result({ status: response.responseCode, body: toBase64(response.result) }));
        } catch { this.finish(id, false, 'NETWORK_HTTP_FAILED'); }
      }).catch(() => this.finish(id, false, 'NETWORK_HTTP_FAILED')).finally(cleanup);
    } catch {
      cleanup();
      this.finish(id, false, 'NETWORK_HTTP_FAILED');
    }
  }

  private openSocket(id: number, socketId: number, target: string): void {
    if (socketId <= this.lastSocket || (this.socket && !this.socket.ended)) {
      this.finish(id, false, 'NETWORK_SOCKET_BUSY');
      return;
    }
    if (this.transports.size >= 4) { this.finish(id, false, 'NETWORK_BACKPRESSURE'); return; }
    this.lastSocket = socketId;
    this.socket?.release('NETWORK_SOCKET_REPLACED');
    const socket: SocketSession = new SocketSession(socketId, (request, ok, text) => this.finish(request, ok, text),
      (): void => { this.transports.delete(socket); });
    this.socket = socket;
    this.transports.add(socket);
    this.pending.set(id, (): void => socket.release('NETWORK_CANCELED'));
    try { socket.open(id, target); }
    catch {
      socket.release('NETWORK_CONNECT_FAILED');
      this.transports.delete(socket);
    }
  }
}

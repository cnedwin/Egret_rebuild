// SPDX-License-Identifier: Apache-2.0
import { base64 } from '../scene/commands.mjs';
import { decodeBytes } from './player-text-assets.mjs';

const httpLimit = 4 * 1024 * 1024;
const wsLimit = 1024 * 1024;
const wsTextLimit = 256 * 1024;
let nextSocket = 0;
const methods = new Set(['GET','HEAD','POST','PUT','DELETE','OPTIONS']);
const bodyMethods = new Set(['POST','PUT']);
const requestNames = new Set(['accept','accept-language','authorization','cache-control','if-match','if-none-match',
  'if-modified-since','if-unmodified-since','x-request-id','x-api-key']);
const forbiddenCustomHeaders = new Set(['x-forwarded-for','x-forwarded-host','x-forwarded-proto','x-forwarded-port','x-real-ip']);
const customHeaderPattern = /^x-[a-z0-9-]+$/;
const responseNames = new Set(['content-type','content-length','content-language','etag','last-modified','cache-control',
  'location','retry-after','www-authenticate']);
const mime = /^[A-Za-z0-9.+-]+\/[A-Za-z0-9.+-]+(?:;[ ]*[A-Za-z0-9.+-]+=[A-Za-z0-9.+-]+)*$/;

function textLength(text) {
  if (typeof text !== 'string') throw new TypeError('Expected a UTF-8 WebSocket text message');
  let length = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code < 0x80) length += 1;
    else if (code < 0x800) length += 2;
    else if (code >= 0xd800 && code <= 0xdbff) {
      const next = i + 1 < text.length ? text.charCodeAt(i + 1) : 0;
      if (next < 0xdc00 || next > 0xdfff) throw new TypeError('Invalid unpaired surrogate in WebSocket text');
      length += 4;
      i++;
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      throw new TypeError('Invalid unpaired surrogate in WebSocket text');
    } else length += 3;
    if (length > wsTextLimit) throw new RangeError('WebSocket text exceeds 256 KiB');
  }
  return length;
}

function encodeUtf8(text) {
  const bytes = new Uint8Array(textLength(text));
  let offset = 0;
  for (let i = 0; i < text.length; i++) {
    let code = text.charCodeAt(i);
    if (code < 0x80) bytes[offset++] = code;
    else if (code < 0x800) {
      bytes[offset++] = 0xc0 | (code >> 6);
      bytes[offset++] = 0x80 | (code & 0x3f);
    } else if (code >= 0xd800 && code <= 0xdbff) {
      const low = text.charCodeAt(++i);
      code = 0x10000 + (((code - 0xd800) << 10) | (low - 0xdc00));
      bytes[offset++] = 0xf0 | (code >> 18);
      bytes[offset++] = 0x80 | ((code >> 12) & 0x3f);
      bytes[offset++] = 0x80 | ((code >> 6) & 0x3f);
      bytes[offset++] = 0x80 | (code & 0x3f);
    } else {
      bytes[offset++] = 0xe0 | (code >> 12);
      bytes[offset++] = 0x80 | ((code >> 6) & 0x3f);
      bytes[offset++] = 0x80 | (code & 0x3f);
    }
  }
  return bytes;
}

function allowedRequestHeader(key) {
  return requestNames.has(key) || (key.length <= 64 && customHeaderPattern.test(key) && !forbiddenCustomHeaders.has(key));
}

// The native provider independently enforces the same bounded application-header
// allowlist. Transport and authority fields can never be provided by the game.
function headers(value, isAllowed) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new TypeError('Expected HTTP headers');
  let size = 0;
  const out = {};
  for (const [name, field] of Object.entries(value)) {
    const key = name.toLowerCase();
    if (!isAllowed(key) || Object.hasOwn(out, key) || typeof field !== 'string' || field.length > 2048 ||
        !/^[\x20-\x7e]*$/.test(field) || (size += key.length + field.length) > 4096)
      throw new TypeError('Invalid or oversized HTTP header');
    out[key] = field;
  }
  return out;
}

function encode(bytes, maxBytes) {
  if (!(bytes instanceof Uint8Array)) throw new TypeError('Expected a Uint8Array payload');
  if (bytes.byteLength > maxBytes) throw new RangeError('Payload exceeds ' + (maxBytes / 1024) + ' KiB');
  return typeof bytes.toBase64 === 'function' ? bytes.toBase64() : base64(bytes);
}

function encodeText(text) {
  textLength(text);
  return text;
}

function decode(text, maxBytes) {
  return decodeBytes(text, maxBytes);
}

/** Opt-in network client. Each operation uses the authority and lifetime of the supplied project host. */
export function createPlayerNetwork(host) {
  const call = (value, signal) => host.call('network.request', value, signal);
  return Object.freeze({
    async capabilities(signal) {
      return call({op:'capabilities'}, signal);
    },
    async request(url, { method = 'GET', bytes, contentType, headers: fields, signal } = {}) {
      if (!methods.has(method) || (bytes !== undefined && !bodyMethods.has(method)))
        throw new TypeError('Unsupported HTTP method or body');
      const body = bytes === undefined ? undefined : encode(bytes, httpLimit);
      if (contentType !== undefined && (typeof contentType !== 'string' || contentType.length > 128 || !mime.test(contentType)))
        throw new TypeError('Invalid HTTP content type');
      const request = {op:'http', url, method, body, contentType};
      if (fields !== undefined) request.headers = headers(fields, allowedRequestHeader);
      const result = await call(request, signal);
      if (!Number.isInteger(result.status) || result.status < 100 || result.status > 599)
        throw new TypeError('Invalid HTTP response status');
      const response = {status: result.status, bytes: decode(result.body, httpLimit)};
      if (result.headers !== undefined) response.headers = headers(result.headers, key => responseNames.has(key));
      return response;
    },
    async connect(url, optionsOrSignal) {
      let signal;
      let allowText = false;
      if (optionsOrSignal !== undefined) {
        if (typeof optionsOrSignal?.aborted === 'boolean' && typeof optionsOrSignal?.addEventListener === 'function') {
          signal = optionsOrSignal;
        } else if (optionsOrSignal && typeof optionsOrSignal === 'object' && !Array.isArray(optionsOrSignal)) {
          signal = optionsOrSignal.signal;
          if (optionsOrSignal.allowText !== undefined) {
            if (typeof optionsOrSignal.allowText !== 'boolean') throw new TypeError('Expected boolean allowText');
            allowText = optionsOrSignal.allowText;
          }
        } else {
          throw new TypeError('Invalid WebSocket connect options');
        }
      }
      if (nextSocket === 0x7fffffff) throw new RangeError('Connection IDs exhausted');
      const id = ++nextSocket;
      const openPayload = allowText ? {op:'open', id, url, allowText: true} : {op:'open', id, url};
      try {
        await call(openPayload, signal);
      } catch (error) {
        // The handshake may have finished just before cancellation, while its reply was still queued.
        if (signal?.aborted) await call({op:'close', id}).catch(() => {});
        throw error;
      }
      let reading = false;
      let ackSequence;
      async function read(textOnly, readSignal) {
        if (reading) throw new Error('NETWORK_READ_PENDING');
        if (textOnly && !allowText) throw new TypeError('WebSocket text mode was not enabled at connect()');
        reading = true;
        try {
          const request = {op:'receive', id};
          // Carry only a successfully decoded packet's ACK. If cancellation races
          // with native admission, the next read repeats the same idempotent ACK.
          if (ackSequence !== undefined) request.ackSequence = ackSequence;
          const result = await call(request, readSignal);
          if (result.done) { ackSequence = undefined; return result; }
          if (ackSequence !== undefined && result.sequence !== ackSequence + 1) throw new Error('NETWORK_STALE_PACKET');
          if (textOnly) {
            if (typeof result.text !== 'string') throw new Error('NETWORK_TEXT_REQUIRED');
            textLength(result.text);
            if (result.ackNext === true) {
              if (!Number.isSafeInteger(result.sequence) || result.sequence < 1) throw new Error('NETWORK_STALE_PACKET');
              ackSequence = result.sequence;
            } else {
              await call({op:'ack', id, sequence:result.sequence});
              ackSequence = undefined;
            }
            return {done:false, text:result.text};
          }
          const packet = allowText && typeof result.text === 'string'
            ? {done:false, bytes:encodeUtf8(result.text), text:result.text}
            : {done:false, bytes:decode(result.body, wsLimit)};
          await call({op:'ack', id, sequence:result.sequence});
          ackSequence = undefined;
          return packet;
        } finally {
          reading = false;
        }
      }
      return Object.freeze({
        async send(bytes, sendSignal) { return call({op:'send', id, body:encode(bytes, wsLimit)}, sendSignal); },
        async sendText(text, sendSignal) {
          if (!allowText) throw new TypeError('WebSocket text mode was not enabled at connect()');
          return call({op:'sendText', id, text:encodeText(text)}, sendSignal);
        },
        receive(readSignal) { return read(false, readSignal); },
        receiveText(readSignal) { return read(true, readSignal); },
        close() { return call({op:'close', id}); }
      });
    }
  });
}

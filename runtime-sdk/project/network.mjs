// SPDX-License-Identifier: Apache-2.0
import { base64 } from '../scene/commands.mjs';
import { decodeBytes } from './player-text-assets.mjs';

const limit = 32 * 1024;
let nextSocket = 0;
const methods = new Set(['GET','HEAD','POST','PUT','DELETE','OPTIONS']);
const requestNames = new Set(['accept','accept-language','authorization','cache-control','if-match','if-none-match',
  'if-modified-since','if-unmodified-since','x-request-id','x-api-key']);
const responseNames = new Set(['content-type','content-length','content-language','etag','last-modified','cache-control',
  'location','retry-after','www-authenticate']);
const mime = /^[A-Za-z0-9.+-]+\/[A-Za-z0-9.+-]+(?:;[ ]*[A-Za-z0-9.+-]+=[A-Za-z0-9.+-]+)*$/;

// The native provider independently enforces the same bounded application-header
// allowlist. Transport and authority fields can never be provided by the game.
function headers(value, allowed) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new TypeError('Expected HTTP headers');
  let size = 0;
  const out = {};
  for (const [name, field] of Object.entries(value)) {
    const key = name.toLowerCase();
    if (!allowed.has(key) || Object.hasOwn(out, key) || typeof field !== 'string' || field.length > 2048 ||
        !/^[\x20-\x7e]*$/.test(field) || (size += key.length + field.length) > 4096)
      throw new TypeError('Invalid or oversized HTTP header');
    out[key] = field;
  }
  return out;
}

function encode(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.byteLength > limit) throw new RangeError('Expected at most 32 KiB');
  return typeof bytes.toBase64 === 'function' ? bytes.toBase64() : base64(bytes);
}

function decode(text) {
  return decodeBytes(text, limit);
}

/** Opt-in network client. Each operation uses the authority and lifetime of the supplied project host. */
export function createPlayerNetwork(host) {
  const call = (value, signal) => host.call('network.request', value, signal);
  return Object.freeze({
    async capabilities(signal) {
      return call({op:'capabilities'}, signal);
    },
    async request(url, { method = 'GET', bytes, contentType, headers: fields, signal } = {}) {
      const body = bytes === undefined ? undefined : encode(bytes);
      if (!methods.has(method) || (bytes !== undefined && method !== 'POST' && method !== 'PUT'))
        throw new TypeError('Unsupported HTTP method or body');
      if (contentType !== undefined && (typeof contentType !== 'string' || contentType.length > 128 || !mime.test(contentType)))
        throw new TypeError('Invalid HTTP content type');
      const request = {op:'http', url, method, body, contentType};
      if (fields !== undefined) request.headers = headers(fields, requestNames);
      const result = await call(request, signal);
      if (!Number.isInteger(result.status) || result.status < 100 || result.status > 599)
        throw new TypeError('Invalid HTTP response status');
      const response = {status: result.status, bytes: decode(result.body)};
      if (result.headers !== undefined) response.headers = headers(result.headers, responseNames);
      return response;
    },
    async connect(url, signal) {
      if (nextSocket === 0x7fffffff) throw new RangeError('Connection IDs exhausted');
      const id = ++nextSocket;
      try {
        await call({op:'open', id, url}, signal);
      } catch (error) {
        // The handshake may have finished just before cancellation, while its reply was still queued.
        if (signal?.aborted) await call({op:'close', id}).catch(() => {});
        throw error;
      }
      let reading = false;
      return Object.freeze({
        send(bytes, sendSignal) { return call({op:'send', id, body:encode(bytes)}, sendSignal); },
        async receive(readSignal) {
          if (reading) throw new Error('NETWORK_READ_PENDING');
          reading = true;
          try {
            const result = await call({op:'receive', id}, readSignal);
            if (result.done) return result;
            const bytes = decode(result.body);
            // The host keeps this packet until JS has actually received and decoded the reply.
            await call({op:'ack', id, sequence:result.sequence});
            return {done:false, bytes};
          } finally {
            reading = false;
          }
        },
        close() { return call({op:'close', id}); }
      });
    }
  });
}

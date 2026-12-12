// SPDX-License-Identifier: Apache-2.0
import { EgretError } from './engine.mjs';
import { createGameCloud } from './cloud.mjs';

// RSDK supplies byte requests. The ECMAScript URI codecs implement strict UTF-8
// on both native engines without browser globals or a second transport.
function encode(body) {
  const text = encodeURIComponent(JSON.stringify(body));
  const bytes = new Uint8Array(Math.min(text.length, 16384));
  let size = 0;
  for (let i = 0; i < text.length; i++) {
    if (size === bytes.length) return;
    if (text[i] === '%') {
      bytes[size++] = Number.parseInt(text.slice(i + 1, i + 3), 16);
      i += 2;
    } else bytes[size++] = text.charCodeAt(i);
  }
  return bytes.subarray(0, size);
}

function decode(bytes) {
  let text = '';
  for (const byte of bytes) {
    // Escape literal percent signs too, including those in a saved URI.
    text += byte < 128 && byte !== 37 ? String.fromCharCode(byte) : '%' + byte.toString(16);
  }
  return JSON.parse(decodeURIComponent(text));
}

export function createNativeGameCloud(network, options) {
  if (typeof network?.request !== 'function') throw new EgretError('NATIVE_GAME_HTTP_UNAVAILABLE');
  return createGameCloud({
    url: options?.url, timeoutMs: options?.timeoutMs,
    async request(url, token, body, signal) {
      const payload = encode(body);
      if (!payload) return { status: 413 };
      const { status, bytes } = await network.request(url, {
        method: 'POST', bytes: payload, contentType: 'application/json',
        headers: { authorization: 'Bearer ' + token }, signal
      });
      if (status !== 200 || !(bytes instanceof Uint8Array) || bytes.byteLength > 65536) return { status };
      try { return { status, data: decode(bytes) }; }
      catch { return { status }; }
    }
  });
}

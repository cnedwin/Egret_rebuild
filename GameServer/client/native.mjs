// SPDX-License-Identifier: Apache-2.0
import { EgretError } from './engine.mjs';
import { isNativeGameEndpoint, createGameTicketProvider } from './GameClient.mjs';

// RSDK applies the packaged origin policy to both endpoints. No browser fetch or
// TextDecoder is required. EGS issues bounded ASCII-only admission envelopes.
export function createNativeGameTicketProvider(network, options) {
  if (typeof network?.request !== 'function') throw new EgretError('NATIVE_GAME_HTTP_UNAVAILABLE');
  return createGameTicketProvider({
    ...options,
    async request(url, grant, signal) {
      const { status, bytes } = await network.request(url, {
        method: 'POST', headers: { authorization: 'Bearer ' + grant }, signal
      });
      if (status !== 200 || bytes.length > 4096 || bytes.some(byte => byte > 127)) return { status };
      try { return { status, data: JSON.parse(String.fromCharCode(...bytes)) }; }
      catch { return { status }; }
    }
  });
}

// The RSDK profile and native provider remain the authority for origins and TLS.
// GameClient still owns deadlines, admission, reconnects and command receipts.
export async function createNativeGameTransport(network, url) {
  if (!isNativeGameEndpoint(url)) {
    throw new EgretError('INVALID_SERVER_URL');
  }
  const caps = await network.capabilities();
  if (caps.webSocket !== true || caps.webSocketRedirects !== 'reject' || typeof network.connect !== 'function') {
    throw new EgretError('NATIVE_GAME_WSS_UNAVAILABLE');
  }
  return Object.freeze({ url, createSocket: () => open(network, url) });
}

function open(network, url) {
  const lifetime = new AbortController();
  let channel;
  let closed = false;
  let writes = Promise.resolve();
  let pending = 0;

  function fail() {
    if (closed) return;
    const notify = socket.onerror;
    socket.close();
    notify?.();
  }
  const socket = {
    onopen: null, onclose: null, onmessage: null, onerror: null,
    get bufferedAmount() { return pending; },
    send(data) {
      if (!channel || closed) throw new EgretError('ROOM_DISCONNECTED');
      // An upper bound for UTF-8 bytes. The shared client checks the exact frame limit.
      const bytes = 3 * data.length;
      pending += bytes;
      writes = writes.then(() => {
        if (!closed) return channel.sendText(data, lifetime.signal);
      }).catch(fail).finally(() => { pending -= bytes; });
    },
    close() {
      if (closed) return;
      closed = true;
      lifetime.abort();
      if (channel) void channel.close().catch(() => {});
    }
  };
  async function read() {
    channel = await network.connect(url, { allowText: true, signal: lifetime.signal });
    if (closed) return channel.close();
    socket.onopen?.();
    while (!closed) {
      const row = channel.receiveText
        ? await channel.receiveText(lifetime.signal) : await channel.receive(lifetime.signal);
      if (closed) return;
      if (row.done) {
        const notify = socket.onclose;
        socket.close();
        notify?.();
        return;
      }
      if (typeof row.text !== 'string') return fail();
      socket.onmessage?.({ data: row.text });
    }
  }
  void read().catch(fail);
  return socket;
}

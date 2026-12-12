// SPDX-License-Identifier: Apache-2.0
import { EgretError } from './engine.mjs';
import { isNativeGameEndpoint } from './GameClient.mjs';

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
      const row = await channel.receive(lifetime.signal);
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

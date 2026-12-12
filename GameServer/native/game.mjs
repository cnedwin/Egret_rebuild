// SPDX-License-Identifier: Apache-2.0
import { createEngine, Sprite } from '@egret/engine';
import { createPlayerNetwork } from '@egret/native-player-network';
import { createGameClient, RoomEvent } from '../client/index.mjs';
import { createNativeGameCloud } from '../client/cloud-native.mjs';
import { createNativeGameTicketProvider, createNativeGameTransport } from '../client/native.mjs';

// This quiz can restore a cosmetic preference using a device credential.
// Awards, scores and room ownership still come from the authoritative service.
async function restore(network, signal, roomId, credential) {
  const cloud = createNativeGameCloud(network, { url: 'https://game.example.invalid/lobby' });
  const cancel = () => cloud.dispose();
  signal.addEventListener('abort', cancel, { once: true });
  try {
    await cloud.login(credential);
    const { data } = await cloud.readSave(0);
    const reply = await cloud.getRoomGrant(roomId);
    if (reply.game !== 'buzzer' || reply.seat !== 'p1') throw new Error('Expected a quiz host');
    await cloud.logout();
    return { grant: reply.grant, starlight: data?.theme === '星光🌌' };
  } catch (error) {
    signal.throwIfAborted();
    throw error;
  } finally {
    signal.removeEventListener('abort', cancel);
    cloud.dispose();
  }
}

// The business backend grants just p1 after login. Never package the grant
// or an administrator key. Each connection obtains a fresh socket ticket.
export async function openGame(services) {
  const { signal } = services;
  signal.throwIfAborted();
  const login = globalThis.takeGameLogin();
  const { roomId, onLoginRequired } = login;
  signal.throwIfAborted();
  const network = createPlayerNetwork(services.host);
  const { grant, starlight } = login.credential === undefined
    ? login : await restore(network, signal, roomId, login.credential);
  signal.throwIfAborted();
  const getTicket = createNativeGameTicketProvider(network, {
    url: 'https://game.example.invalid/v1/session', roomId, grant, game: 'buzzer', seat: 'p1'
  });
  const transport = await createNativeGameTransport(network, 'wss://game.example.invalid/v1/socket');
  signal.throwIfAborted();
  const engine = await createEngine({ host: services });
  const scope = engine.createScope();
  async function close() {
    try { scope.dispose(); } finally { await engine.dispose(); }
  }
  try {
    signal.throwIfAborted();
    const client = scope.use(createGameClient(transport));
    // The scene waits for openGame before calling close. Stop any pending
    // reconnect and admission deadline immediately if the host retires first.
    const cancel = () => client.dispose();
    signal.addEventListener('abort', cancel, { once: true });
    let room;
    try {
      room = await client.joinRoom({ roomId, getTicket, game: 'buzzer' });
    } finally {
      signal.removeEventListener('abort', cancel);
    }
    signal.throwIfAborted();
    // Four input regions double as a progress display for the four seats.
    const bars = ['p1', 'p2', 'p3', 'p4'].map((seat, i) => {
      const bar = scope.use(new Sprite());
      engine.stage.addChild(bar);
      bar.graphics.beginFill(i ? 0x5b82ae : 0x36ccad).drawRect(0, 0, 68, 12).endFill();
      bar.x = 6 + 80 * i;
      return { bar, seat };
    });
    let pending = false;
    let needsLogin = false;
    // An automatic reconnect can lose its grant without any foreground event.
    room.on(RoomEvent.ERROR, ({ payload }) => {
      if (signal.aborted || needsLogin || payload.code !== 'INVALID_TICKET') return;
      needsLogin = true;
      onLoginRequired?.();
    });
    function resume() {
      if (!needsLogin) void room.resume().catch(() => {});
    }
    return {
      width: 320, height: 120, pages: [],
      pause() { if (!needsLogin) room.pause(); },
      resume,
      input(event) {
        if (event.type !== 'down' || pending) return;
        if (room.state === 'disconnected') return resume();
        if (room.state !== 'ready') return;
        const action = room.snapshot.view.actions[0];
        if (!action) return;
        const choice = Math.max(0, Math.min(3, Math.floor(event.x / 80)));
        pending = true;
        void room.sendCommand(action, action === 'answer' ? { choice } : {})
          // An uncertain receipt is never a new intent. Let the client reconnect and redraw the seat view.
          .catch(() => {}).finally(() => { pending = false; });
      },
      capture() {
        const view = room.snapshot.view;
        for (const { bar, seat } of bars) {
          bar.y = 98 - 84 * view.scores[seat] / view.targetScore;
          bar.alpha = room.state !== 'ready' ? 0.2 : view.holder && view.holder !== seat ? 0.4 : 1;
        }
        return engine.captureSharedFrame({ width: 320, height: 120, clearColor: starlight ? 0x192140 : 0x111f31,
          clearAlpha: 1, outputAlpha: 'opaque' });
      },
      close,
    };
  } catch (error) {
    await close();
    signal.throwIfAborted();
    throw error;
  }
}

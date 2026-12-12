// SPDX-License-Identifier: Apache-2.0
import { createEngine, Sprite } from '@egret/engine';
import { createPlayerNetwork } from '@egret/native-player-network';
import { createGameClient } from '../client/index.mjs';
import { createNativeGameTransport } from '../client/native.mjs';

// The embedding app supplies a short-lived invitation after login. Keep it out
// of the bundle, saved game and network profile. This sample expects seat p1.
export async function openGame(services) {
  const { signal } = services;
  signal.throwIfAborted();
  const invitation = globalThis.takeGameInvitation();
  if (typeof invitation?.then === 'function') {
    void Promise.resolve(invitation).catch(() => {});
    throw new Error('Supply the game invitation synchronously after login');
  }
  const { roomId, ticket } = invitation;
  signal.throwIfAborted();
  const network = createPlayerNetwork(services.host);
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
      room = await client.joinRoom({ roomId, ticket, game: 'buzzer' });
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
    return {
      width: 320, height: 120, pages: [],
      input(event) {
        if (event.type !== 'down' || pending || room.state !== 'ready') return;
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
          bar.alpha = view.holder && view.holder !== seat ? 0.4 : 1;
        }
        return engine.captureSharedFrame({ width: 320, height: 120, clearColor: 0x111f31,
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

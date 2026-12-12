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
    if (reply.game !== 'buzzer') throw new Error('Expected a quiz');
    await cloud.logout();
    return { grant: reply.grant, seat: reply.seat, starlight: data?.theme === '星光🌌' };
  } catch (error) {
    signal.throwIfAborted();
    throw error;
  } finally {
    signal.removeEventListener('abort', cancel);
    cloud.dispose();
  }
}

// A tiny digit display works in both portable players without a font atlas.
// Each glyph is five rows of three bits, drawn only when a view changes.
const glyphs = {
  0: [7, 5, 5, 5, 7], 1: [2, 6, 2, 2, 7], 2: [7, 1, 7, 4, 7], 3: [7, 1, 7, 1, 7],
  4: [5, 5, 7, 1, 1], 5: [7, 4, 7, 1, 7], 6: [7, 4, 7, 5, 7], 7: [7, 1, 2, 2, 2],
  8: [7, 5, 7, 5, 7], 9: [7, 5, 7, 1, 7], '+': [0, 2, 7, 2, 0], '=': [0, 7, 0, 7, 0],
  '?': [7, 1, 3, 0, 2], A: [2, 5, 7, 5, 5], B: [6, 5, 6, 5, 6], P: [7, 5, 7, 4, 4],
  '>': [4, 2, 1, 2, 4]
};
function drawQuiz(g, view) {
  const gold = 0xffda58, white = 0xf3f7ff, teal = 0x42dfcb, orange = 0xff985a;
  function box(color, x, y, w, h) {
    g.beginFill(color).drawRect(x, y, w, h).endFill();
  }
  function label(value, x, y, size, color) {
    const text = String(value).replaceAll(' ', '');
    let left = Math.round(x - (text.length * 4 - 1) * size / 2);
    for (const character of text) {
      const mask = glyphs[character];
      if (mask) {
        for (const [row, bits] of mask.entries()) {
          for (let col = 0; col < 3; col++) {
            if (bits & (4 >> col)) box(color, left + col * size, y + row * size, size, size);
          }
        }
      }
      left += 4 * size;
    }
  }
  g.clear();
  const seats = Object.keys(view.scores).sort((a, b) => Number(a.slice(1)) - Number(b.slice(1)));
  const stride = 320 / seats.length;
  for (const [i, seat] of seats.entries()) {
    const left = Math.round(stride * i) + 2;
    const width = Math.round(stride * (i + 1)) - left - 2;
    const team = view.teams?.[seat];
    const won = view.winner === seat || (team && view.winner === team);
    const color = won || view.holder === seat ? gold : team === 'teamB' ? orange : teal;
    box(0x253d5b, left, 4, width, 18);
    const height = 2 + Math.round(16 * view.scores[seat] / view.targetScore);
    box(color, left, 22 - height, width, height);
    if (seat === view.seat) box(white, left, 24, width, 2);
  }
  if (view.teamScores) {
    label('A' + view.teamScores.teamA, 35, 43, 3, teal);
    label('B' + view.teamScores.teamB, 285, 43, 3, orange);
  }
  if (view.phase === 'playing') {
    label(view.question, 160, 39, 5, white);
    for (const [i, choice] of view.choices.entries()) {
      const mine = view.actions.includes('answer');
      box(mine ? gold : 0x253d5b, i * 80 + 3, 76, 74, 39);
      label(choice, 40 + i * 80, 86, 4, mine ? 0x111f31 : white);
    }
  } else {
    const result = view.winner?.startsWith('team') ? view.winner.slice(-1) : view.winner?.toUpperCase();
    label(result ?? view.targetScore, 160, 38, 6, result ? gold : white);
    if (view.actions.includes('start')) label('>', 160, 82, 5, gold);
  }
}

// The business backend grants one seat after login. Never package the grant
// or an administrator key. Each connection obtains a fresh socket ticket.
export async function openGame(services) {
  const { signal } = services;
  signal.throwIfAborted();
  const login = globalThis.takeGameLogin();
  const { roomId, onLoginRequired } = login;
  signal.throwIfAborted();
  const network = createPlayerNetwork(services.host);
  const { grant, seat = 'p1', starlight } = login.credential === undefined
    ? login : await restore(network, signal, roomId, login.credential);
  signal.throwIfAborted();
  const getTicket = createNativeGameTicketProvider(network, {
    url: 'https://game.example.invalid/v1/session', roomId, grant, game: 'buzzer', seat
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
    if (room.snapshot.seat !== seat) throw new Error('Unexpected quiz seat');
    const board = scope.use(new Sprite());
    engine.stage.addChild(board);
    let drawn;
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
        if (view !== drawn) {
          drawQuiz(board.graphics, view);
          drawn = view;
        }
        board.alpha = room.state === 'ready' ? 1 : 0.2;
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

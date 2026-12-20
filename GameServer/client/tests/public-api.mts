// SPDX-License-Identifier: Apache-2.0
import type { Scope } from '@egret/engine';
import {
  createGameClient, createGameTicketProvider, RoomEvent, type GameTicketOptions,
  type JoinRoomOptions, type JoinRoomWithProviderOptions, type RoomSnapshot, type RoomState
} from '../index.mjs';

interface QuizInvitation extends JoinRoomOptions {
  readonly game: 'buzzer';
}

export async function preview(scope: Scope, ticket: string, draw: (snapshot: RoomSnapshot) => void) {
  const client = scope.use(createGameClient({ url: 'wss://example.invalid/v1/socket' }));
  const invite: QuizInvitation = { roomId: 'quiz', game: 'buzzer', ticket };
  const room = await client.joinRoom(invite);
  const off = room.on(RoomEvent.CHANGE, event => { draw(event.payload); }, { priority: 1 });
  room.on(RoomEvent.STATE_CHANGE, event => {
    const state: RoomState = event.payload;
    if (state === 'disconnected') off();
  });
  draw(room.snapshot);
  if (room.snapshot.game === 'dribble' && room.snapshot.inputWindow) {
    await room.setDirection(0, 0);
  }
  if (room.snapshot.seat === 'p1') {
    const receipt = await room.sendCommand('start');
    return receipt.accepted ? receipt.seq : receipt.error;
  }
  return room.snapshot.seq;
}

export async function login(scope: Scope, options: GameTicketOptions) {
  const client = scope.use(createGameClient({
    url: 'wss://example.invalid/v1/socket', fallbackUrls: ['wss://backup.invalid/v1/socket'] as const
  }));
  const { roomId, game } = options;
  const getTicket = createGameTicketProvider({ ...options, fallbackUrls: ['https://backup.invalid/v1/session'] });
  const credentials: JoinRoomWithProviderOptions = { roomId, game, getTicket };
  const room = await client.joinRoom(credentials);
  room.pause();
  if (room.state === 'paused') await room.resume();
  const mixed = { ...credentials, ticket: 'static' };
  // @ts-expect-error A connection requires exactly one source even outside an object literal.
  await client.joinRoom(mixed);
  // @ts-expect-error A bare room identity grants no seat access.
  await client.joinRoom({ roomId, game });
  return room;
}

export function multiplayerTicket(options: GameTicketOptions) {
  createGameTicketProvider({ ...options, game: 'buzzer', seat: 'p16' });
  // @ts-expect-error Player identifiers are bounded and use canonical decimal notation.
  createGameTicketProvider({ ...options, game: 'buzzer', seat: 'p17' });
  // @ts-expect-error Teams cannot become ticket holders.
  createGameTicketProvider({ ...options, game: 'buzzer', seat: 'teamB' });
}

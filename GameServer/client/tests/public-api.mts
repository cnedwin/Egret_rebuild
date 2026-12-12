// SPDX-License-Identifier: Apache-2.0
import type { Scope } from '@egret/engine';
import { createGameClient, RoomEvent, type RoomSnapshot, type RoomState } from '../index.mjs';

export async function preview(scope: Scope, ticket: string, draw: (snapshot: RoomSnapshot) => void) {
  const client = scope.use(createGameClient({ url: 'wss://example.invalid/v1/socket' }));
  const room = await client.joinRoom({ roomId: 'quiz', game: 'buzzer', ticket });
  const off = room.on(RoomEvent.CHANGE, event => { draw(event.payload); }, { priority: 1 });
  room.on(RoomEvent.STATE_CHANGE, event => {
    const state: RoomState = event.payload;
    if (state === 'disconnected') off();
  });
  draw(room.snapshot);
  if (room.snapshot.seat === 'p1') {
    const receipt = await room.sendCommand('start');
    return receipt.accepted ? receipt.seq : receipt.error;
  }
  return room.snapshot.seq;
}

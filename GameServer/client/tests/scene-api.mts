// SPDX-License-Identifier: Apache-2.0
import type { Scope } from '@egret/engine';
import type { PlayGame } from '@egret/engine/play';
import { RoomEvent, type GameRoom, type RoomSnapshot } from '../index.mjs';
import { joinGameRoom, type JoinGameRoomOptions, type JoinGameRoomWithProviderOptions } from '../scene.mjs';

interface CourtInvite extends JoinGameRoomOptions {
  readonly game: 'dribble';
}

export async function joinCourt(game: PlayGame, scope: Scope, ticket: string) {
  const ball = game.circle(0, 0, 10, 0x2db987);
  const options: CourtInvite = {
    url: 'wss://example.invalid/v1/socket', roomId: 'court', game: 'dribble', ticket,
    createSocket: url => new WebSocket(url),
    draw(view, room) {
      const current: RoomSnapshot = room.snapshot;
      if (current.view !== view || typeof view.tick !== 'number') return false;
      ball.x = view.tick;
      // @ts-expect-error A server view is immutable.
      view.tick = 2;
    }
  };
  const room: GameRoom = await joinGameRoom(game, options);
  room.on(RoomEvent.ERROR, event => { const code: string = event.payload.code; void code; });
  await joinGameRoom({ scope }, { ...options, draw() {} });
  const renewable: JoinGameRoomWithProviderOptions = {
    url: options.url, roomId: options.roomId, game: options.game,
    getTicket: async signal => { signal.throwIfAborted(); return options.ticket; },
    draw(view, room) { return view === room.snapshot.view; }
  };
  await joinGameRoom(game, renewable);
  // @ts-expect-error Both credentials are forbidden even when spreading another options object.
  await joinGameRoom(game, { ...options, getTicket: renewable.getTicket });
  // @ts-expect-error Drawing is required with a ticket provider too.
  await joinGameRoom(game, { url: options.url, roomId: options.roomId, game: options.game, getTicket: renewable.getTicket });
  // @ts-expect-error The scene must supply a scope.
  await joinGameRoom({}, options);
  // @ts-expect-error Drawing synchronously follows Egret's event contract.
  await joinGameRoom(game, { ...options, draw: async () => {} });
  // @ts-expect-error Invalidating an Egret frame must also be synchronous.
  await joinGameRoom({ scope, async invalidate() {} }, options);
  // @ts-expect-error Drawing is required.
  await joinGameRoom(game, { url: options.url, roomId: 'court', game: 'dribble', ticket });
  return room;
}

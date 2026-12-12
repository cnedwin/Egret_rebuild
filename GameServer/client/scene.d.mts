// SPDX-License-Identifier: Apache-2.0
import type { Scope } from '@egret/engine';
import type { GameClientOptions, GameRoom, JoinRoomOptions, RoomSnapshot } from './index.mjs';

/** A Play game or a scene with its own Egret scope. */
export interface GameRoomScene {
  readonly scope: Scope;
  /** Request a frame synchronously when rendering on demand. */
  invalidate?(): void | undefined;
}

export interface JoinGameRoomOptions extends GameClientOptions, JoinRoomOptions {
  /** Paint synchronously on join and each room change. Return false to skip invalidation. */
  readonly draw: (view: RoomSnapshot['view'], room: GameRoom) => void | boolean;
}

/**
 * Resolves after the first draw. Later drawing failures emit RoomEvent.ERROR and dispose the room.
 * Disposing the scope closes this connection, including while joining or reconnecting.
 */
export declare function joinGameRoom(scene: GameRoomScene, options: JoinGameRoomOptions): Promise<GameRoom>;

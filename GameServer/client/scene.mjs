// SPDX-License-Identifier: Apache-2.0
import { EgretError, Event } from './engine.mjs';
import { createSceneClient, RoomEvent } from './GameClient.mjs';

function synchronous(result) {
  if (typeof result?.then === 'function') {
    // Reject async painting consistently, including the initial draw before event dispatch.
    void Promise.resolve(result).catch(() => {});
    throw new EgretError('ASYNC_EVENT_HANDLER');
  }
  return result;
}

function paint(scene, draw, room) {
  try {
    const changed = synchronous(draw(room.snapshot.view, room));
    if (changed !== false && room.state !== 'disposed') synchronous(scene.invalidate?.());
  } catch (cause) {
    throw new EgretError('ROOM_DRAW_FAILED', { cause });
  }
}

/** Join a room for one Egret scene. Return the ordinary GameRoom for commands and events. */
export async function joinGameRoom(scene, options) {
  const scope = scene?.scope;
  const draw = options?.draw;
  if (typeof scope?.use !== 'function' || typeof draw !== 'function' ||
      (scene.invalidate !== undefined && typeof scene.invalidate !== 'function')) {
    throw new EgretError('INVALID_GAME_SCENE');
  }

  // Acquire ownership before the first socket opens, including while joinRoom is pending.
  const client = createSceneClient(scope, options);
  try {
    const room = await client.joinRoom(options);
    room.on(RoomEvent.CHANGE, () => {
      try {
        paint(scene, draw, room);
      } catch (error) {
        try {
          if (room.state !== 'disposed') room.dispatchEvent(new Event(RoomEvent.ERROR, error));
        } finally {
          client.dispose();
        }
      }
    }, { signal: scope.signal });
    paint(scene, draw, room);
    if (room.state === 'disposed') throw new EgretError('ROOM_DISPOSED');
    return room;
  } catch (cause) {
    try {
      client.dispose();
    } catch (cleanup) {
      throw new EgretError('ROOM_CLEANUP_FAILED', { cause, cleanupErrors: [cleanup] });
    }
    throw cause;
  }
}

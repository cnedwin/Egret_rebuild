// The game playing itself, when Wing checks it (`wing.autoplay`): it starts at once, and the mission aims and moves
// the player with `aim`, as a player would: it turns to the nearest foe in sight at a player's speed of turning and
// fires once its sights are on it, reloads in a lull, and otherwise makes for the objective ahead. A new system keeps
// it playing: its choices are made here too.
import type { Play3DGame, PlayThing3D } from '@egret/3d';
import type { WingContext } from '@egret/wing/runtime';
import { goal, state } from './state.ts';

let wait = 0;

export function autoplay(seconds: number, game: Play3DGame, wing: WingContext<Play3DGame>): void {
  if (!wing.autoplay) return;
  game.timeScale = 3;
  wait -= seconds;
  if (wait > 0) return;
  wait = 0.4;
  if (wing.scenes.current === 'title') void wing.scenes.goto('mission');
}

/** The turn, in degrees, that looks from `from` to a point on the ground: 0 looks away from the start. */
function turnTo(from: { x: number; z: number }, x: number, z: number): number {
  return (Math.atan2(-(x - from.x), -(z - from.z)) * 180) / Math.PI;
}

/** How the self-play looks, moves and fires now. */
export function aim(
  player: { x: number; z: number },
  yaw: number,
  pitch: number,
  foes: readonly PlayThing3D[]
): { yaw: number; pitch: number; move: { x: number; y: number }; fire: boolean; reload: boolean } {
  const target = [...foes]
    .map(foe => ({ foe, away: Math.hypot(foe.x - player.x, foe.z - player.z) }))
    .filter(entry => entry.away < 20)
    .sort((a, b) => a.away - b.away)[0];
  if (target) {
    const wanted = turnTo(player, target.foe.x, target.foe.z);
    const tilt = (Math.atan2(0.9 - 1.6, target.away) * 180) / Math.PI;
    const off = Math.abs(((((wanted - yaw) % 360) + 540) % 360) - 180) + Math.abs(tilt - pitch);
    // Close in on a foe out of its range of fire, and fire once the sights are on it.
    return {
      yaw: wanted,
      pitch: tilt,
      move: { x: 0, y: target.away > 12 ? -1 : 0 },
      fire: off < 4,
      reload: false
    };
  }
  const at = goal();
  const away = Math.hypot(at.x - player.x, at.z - player.z);
  return {
    yaw: turnTo(player, at.x, at.z),
    pitch: 0,
    move: { x: 0, y: away > 1.5 ? -1 : 0 },
    fire: false,
    reload: state.ammo < state.clip / 3
  };
}

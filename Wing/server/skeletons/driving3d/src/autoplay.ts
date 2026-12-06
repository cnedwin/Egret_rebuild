// The game playing itself, when Wing checks it (`wing.autoplay`): it starts at once, and the road drives the car with
// `drive`, as a driver who sees the road would: towards the next gate, braking for a sharp turn and steering round a
// hazard ahead. A new system keeps it playing: its choices are made here too.
import type { Play3DGame, PlayThing3D } from '@egret/3d';
import type { WingContext } from '@egret/wing/runtime';
import type { Drive } from './rules.ts';
import { nextGate, state } from './state.ts';

let wait = 0;

export function autoplay(seconds: number, game: Play3DGame, wing: WingContext<Play3DGame>): void {
  if (!wing.autoplay) return;
  game.timeScale = 3;
  wait -= seconds;
  if (wait > 0) return;
  wait = 0.4;
  if (wing.scenes.current === 'title') void wing.scenes.goto('road');
}

/** The turn, in degrees from -180 to 180, from the car's heading to the way to a point. */
function turnTo(car: PlayThing3D, heading: number, x: number, z: number): number {
  const wanted = (Math.atan2(-(x - car.x), -(z - car.z)) * 180) / Math.PI;
  return ((((wanted - heading) % 360) + 540) % 360) - 180;
}

/** How the self-play drives now: towards the next gate, round a hazard just ahead, slower into a sharp turn. */
export function drive(car: PlayThing3D, heading: number): Drive {
  const gate = nextGate();
  if (!gate) return { throttle: 0, brake: 1, steer: 0 };
  let turn = turnTo(car, heading, gate.x, gate.z);
  const ahead = state.hazards.find(
    hazard =>
      Math.hypot(hazard.x - car.x, hazard.z - car.z) < 12 && Math.abs(turnTo(car, heading, hazard.x, hazard.z)) < 14
  );
  if (ahead) turn += turnTo(car, heading, ahead.x, ahead.z) >= 0 ? -25 : 25;
  // Steering left turns the heading up: a turn to the left (positive) is a negative steer.
  const steer = Math.max(-1, Math.min(1, -turn / 30));
  const sharp = Math.abs(turn) > 60 && state.speed > 8;
  return { throttle: sharp ? 0 : 1, brake: sharp ? 0.5 : 0, steer };
}

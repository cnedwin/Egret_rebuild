// The rules, apart from the road that shows them: how the car speeds up, brakes, turns and is slowed off the road or
// by a hazard, passing the gates in order, the laps, the time a run may take and the record. A later system (cargo
// lost and won back, rivals, items, fuel) changes these rules here.
import { nextGate, state } from './state.ts';

/** How the car is driven this frame: throttle and brake from 0 to 1, steer from -1 (left) to 1 (right). */
export interface Drive {
  throttle: number;
  brake: number;
  steer: number;
}

/** How a car of these numbers moves: its top speed, how fast it gains and loses it, and how fast it turns. */
export interface Handling {
  top: number;
  accel: number;
  turn: number;
}

/** Starts a run: the first gate of the first lap. */
export function startRun(): void {
  state.record.runs += 1;
  state.lap = 1;
  state.gate = 0;
  state.gatesPassed = 0;
  state.time = 0;
  state.speed = 0;
  state.distance = 0;
  state.hits = 0;
  state.offRoad = 0;
  state.outcome = 'playing';
}

/**
 * The car's new speed and heading, in degrees, after `seconds` of `drive`. A heading of 0 faces away from the camera
 * as the game starts, and steering left turns it up. Off the road the car is held to a third of its top speed.
 */
export function move(
  heading: number,
  drive: Drive,
  handling: Handling,
  onRoad: boolean,
  seconds: number
): { speed: number; heading: number } {
  const top = onRoad ? handling.top : handling.top / 3;
  let speed = state.speed + (drive.throttle * handling.accel - drive.brake * handling.accel * 2) * seconds;
  if (!drive.throttle) speed -= handling.accel * 0.4 * seconds;
  // Above the speed it may keep here, the car slows towards it rather than stopping at once.
  if (speed > top) speed = Math.max(top, state.speed - handling.accel * seconds);
  speed = Math.max(0, speed);
  const grip = Math.min(1, speed / 4);
  state.speed = speed;
  state.distance += speed * seconds;
  if (!onRoad) state.offRoad += seconds;
  return { speed, heading: heading - drive.steer * handling.turn * grip * seconds };
}

/** The step the car makes on the ground at `heading` and `speed` for `seconds`. */
export function step(heading: number, speed: number, seconds: number): { dx: number; dz: number } {
  const angle = (heading * Math.PI) / 180;
  return { dx: -Math.sin(angle) * speed * seconds, dz: -Math.cos(angle) * speed * seconds };
}

/** Whether a point is on the road: near the stretch from the gate before the next to the next. */
export function onRoad(x: number, z: number, width: number): boolean {
  const count = state.gates.length;
  if (count < 2) return true;
  const to = state.gates[state.gate];
  const from = state.gates[(state.gate - 1 + count) % count];
  const along = { x: to.x - from.x, z: to.z - from.z };
  const length = Math.hypot(along.x, along.z) || 1;
  const t = Math.max(0, Math.min(1, ((x - from.x) * along.x + (z - from.z) * along.z) / (length * length)));
  return Math.hypot(x - (from.x + along.x * t), z - (from.z + along.z * t)) <= width / 2;
}

/** Drives through the next gate when the car is in it; after the last gate of the last lap the run is won. */
export function passGate(x: number, z: number, reach: number): boolean {
  const gate = nextGate();
  if (!gate || state.outcome !== 'playing' || Math.hypot(x - gate.x, z - gate.z) > reach) return false;
  state.gatesPassed += 1;
  state.gate += 1;
  if (state.gate >= state.gates.length) {
    state.gate = 0;
    state.lap += 1;
    if (state.lap > state.laps) finish();
  }
  return true;
}

/** A hazard hit: the car loses most of its speed. */
export function hitHazard(): void {
  state.hits += 1;
  state.speed *= 0.3;
}

/** The clock runs; a run that takes longer than its limit is lost. */
export function tick(seconds: number): void {
  if (state.outcome !== 'playing') return;
  state.time += seconds;
  if (state.time > state.timeLimit) state.outcome = 'lost';
}

function finish(): void {
  state.outcome = 'won';
  state.record.finished += 1;
  state.record.best = state.record.best ? Math.min(state.record.best, state.time) : state.time;
}

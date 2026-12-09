// SPDX-License-Identifier: Apache-2.0
// The glide of a scroll view after a pan is released: the speed of the release, read from the contact's own samples,
// and a motion that slows by the same share in every second of the Engine clock. Private to the scroll views of the
// UI entry and of game views.
import type { Scope } from '@egret/runtime';
import type { Engine } from '../core/Engine.js';

/**
 * The glide unless an application says otherwise: the time constant in seconds, and the fastest glide and the slowest
 * release that glides, in the viewport's units per second. Game views glide with these alone.
 */
export const GLIDE_DEFAULTS = Object.freeze({ timeConstant: 0.325, maxSpeed: 8000, minSpeed: 50 });

/** How far back the speed of a release is read, in milliseconds of the contact's own timestamps. */
const RELEASE_WINDOW_MS = 100;
/** The most samples kept; a window holds far fewer at any rate a host delivers. */
const MAX_SAMPLES = 64;
/** A glide lands where it was going once less than this is left to travel, in the viewport's units. */
const SETTLE_DISTANCE = 0.5;

/** The positions of one contact along an axis, and the speed they give at its release. */
export interface ReleaseSamples {
  add(timestamp: number, position: number): void;
  /**
   * Units per second of the contact's timestamps: the least-squares slope of position over time of the samples of the
   * last 100 ms, the newest included. It depends on where the contact was and when, not on how often a frame is drawn
   * or a move delivered. Zero when fewer than two samples fall in the window, as after a contact held still before it
   * lifted, or when they span no time.
   */
  speed(): number;
}

export function createReleaseSamples(): ReleaseSamples {
  const times: number[] = [],
    places: number[] = [];
  return {
    add(timestamp: number, position: number): void {
      if (!Number.isFinite(timestamp) || !Number.isFinite(position)) return;
      // A timestamp that goes back belongs to no window with the ones before it.
      if (times.length > 0 && timestamp < times[times.length - 1]!) {
        times.length = 0;
        places.length = 0;
      }
      times.push(timestamp);
      places.push(position);
      while (times.length > MAX_SAMPLES || (times.length > 1 && timestamp - times[0]! > RELEASE_WINDOW_MS)) {
        times.shift();
        places.shift();
      }
    },
    speed(): number {
      const count = times.length;
      if (count < 2) return 0;
      let meanTime = 0,
        meanPlace = 0;
      for (let index = 0; index < count; index++) {
        meanTime += times[index]!;
        meanPlace += places[index]!;
      }
      meanTime /= count;
      meanPlace /= count;
      let covariance = 0,
        variance = 0;
      for (let index = 0; index < count; index++) {
        const time = times[index]! - meanTime;
        covariance += time * (places[index]! - meanPlace);
        variance += time * time;
      }
      if (!(variance > 0)) return 0;
      const speed = (covariance / variance) * 1000;
      return Number.isFinite(speed) ? speed : 0;
    }
  };
}

/**
 * Where a glide is after `seconds` of game time. It began at `speed` units per second and slows exponentially with
 * the time constant `timeConstant`: its speed is `speed·e^(−t/τ)` and it has gone `speed·τ·(1 − e^(−t/τ))`, so that
 * it travels `speed·τ` in all. Once less than half a unit is left it is `settled`, at that whole distance. The place
 * depends on the time alone, so a glide goes as far at any rate of ticks.
 */
export function glideTravel(
  speed: number,
  timeConstant: number,
  seconds: number
): { readonly distance: number; readonly speed: number; readonly settled: boolean } {
  const total = speed * timeConstant;
  if (!(seconds > 0)) return { distance: 0, speed, settled: Math.abs(total) < SETTLE_DISTANCE };
  const decay = Math.exp(-seconds / timeConstant);
  const left = total * decay;
  if (Math.abs(left) < SETTLE_DISTANCE) return { distance: total, speed: 0, settled: true };
  return { distance: -total * Math.expm1(-seconds / timeConstant), speed: speed * decay, settled: false };
}

/**
 * Calls `step` with the game seconds since the glide began, on every tick of the Engine clock, in a scope of its own,
 * until the returned call stops it. The clock gives game time, so the glide follows its time scale: slower at a scale
 * below 1, held at 0 and while the clock is paused. Undefined when the Engine cannot run it, as once it has closed.
 */
export function runGlide(engine: Engine, step: (seconds: number) => void): (() => void) | undefined {
  let scope: Scope | undefined;
  try {
    scope = engine.createScope();
    const clock = engine.clock,
      start = clock.elapsedSeconds;
    clock.onTick(scope, tick => {
      step(tick.elapsedSeconds - start);
      return undefined;
    });
  } catch {
    try {
      scope?.dispose();
    } catch {
      /* A scope that cannot be made or closed runs no glide; the content stays where the release left it. */
    }
    return undefined;
  }
  const owned = scope;
  let stopped = false;
  return () => {
    if (stopped) return;
    stopped = true;
    owned.dispose();
  };
}

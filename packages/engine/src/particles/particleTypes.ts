// SPDX-License-Identifier: Apache-2.0
import type { AssetLease, DisplayObjectContainer, Texture } from '@egret/runtime';

/** A value picked once for each particle, evenly between the two ends; a number is both ends. */
export type ParticleRange = number | readonly [number, number];
/** Where particles are born, around the place of the emitter. */
export type ParticleShape =
  | { readonly kind: 'point' }
  | { readonly kind: 'rectangle'; readonly width: number; readonly height: number }
  | { readonly kind: 'circle'; readonly radius: number; readonly edge?: boolean };
/** An emitter to make: its texture and how many particles, and how they are born, move, grow, fade and turn. */
export interface ParticleEmitterOptions {
  /** The image of each particle: the whole of the texture. */
  readonly texture: AssetLease<Texture>;
  /** The most particles alive at once, 1 to 16384. Defaults to 512. */
  readonly maxParticles?: number;
  /**
   * Particles born each second while the emitter runs. Defaults to 50. Each is born at its own moment inside the step of
   * an update and is aged and moved for the rest of it, so a long step leaves no clump of particles of the same age.
   */
  readonly rate?: number;
  /** Seconds a particle lives. Defaults to 1. */
  readonly lifetime?: ParticleRange;
  /** Units a second. Defaults to 100. */
  readonly speed?: ParticleRange;
  /** Degrees of the direction a particle sets off in; 0 is right, 90 down. Defaults to [0, 360]. */
  readonly angle?: ParticleRange;
  /** Units a second, every second, across and down. Defaults to none. */
  readonly gravity?: { readonly x: number; readonly y: number };
  /** How much of its speed a particle loses each second, as a rate: 0 none. Defaults to 0. */
  readonly drag?: number;
  /**
   * Units a second, every second, out along the way from a particle's centre to the particle; a negative value pulls it
   * in. The centre of a particle is where the emitter was when it was born, and stays there when the emitter moves. At
   * its centre a particle's way out is the way it moves; at rest there it has none. Defaults to none.
   */
  readonly radialAcceleration?: ParticleRange;
  /**
   * Units a second, every second, across the way out, toward a greater angle when positive: from right toward down,
   * which with y down is clockwise on the screen, the way `angle` and `spin` count. Defaults to none.
   */
  readonly tangentialAcceleration?: ParticleRange;
  /**
   * Turns each particle about its centre, and its velocity with it, by `strength` degrees a second, toward a greater
   * angle when positive. With a `radius` it turns by less the farther it is from its centre, in proportion, and not at
   * all at the radius and beyond. Defaults to none.
   */
  readonly vortex?: { readonly strength: ParticleRange; readonly radius?: number };
  /** The width and height of a particle in units at the scale of 1. Defaults to 8. */
  readonly size?: number | { readonly width: number; readonly height: number };
  /** The scale a particle is born with and dies with. Default to 1. */
  readonly startScale?: ParticleRange;
  readonly endScale?: ParticleRange;
  /** The alpha it is born with and dies with. Default to 1 and 0. */
  readonly startAlpha?: number;
  readonly endAlpha?: number;
  /** The tint it is born with and dies with, as 0xRRGGBB. Default to white. */
  readonly startColor?: number;
  readonly endColor?: number;
  /** Degrees it is born turned by, and turns by each second. Default to 0. */
  readonly rotation?: ParticleRange;
  readonly spin?: ParticleRange;
  /**
   * Whether each particle is born turned to the way it sets off: the direction of its first velocity, with `rotation`
   * added as an offset, so that a texture drawn pointing right points along the path. A particle with a negative speed
   * faces back along `angle`. `spin` still turns it from there. Defaults to false.
   */
  readonly alignToDirection?: boolean;
  readonly shape?: ParticleShape;
  /** The same seed gives the same particles for the same updates. Defaults to 1. */
  readonly seed?: number;
  /** Whether it starts running. Defaults to true. */
  readonly running?: boolean;
  /** Seconds after which it stops by itself. Defaults to running until stopped. */
  readonly duration?: number;
  /**
   * How the particles are combined with what is under them, as `DisplayObject.blendMode`: `add` for glows and sparks.
   * Defaults to `normal`. The same as setting `blendMode` on `emitter.display` after it is made.
   */
  readonly blendMode?: 'normal' | 'add' | 'multiply' | 'screen' | 'erase';
}
/** An emitter as it is now: how many particles live, were born and were refused, and its time. */
export interface ParticleSnapshot {
  readonly alive: number;
  readonly born: number;
  /** Particles that could not be born because the most were alive. */
  readonly refused: number;
  readonly running: boolean;
  readonly time: number;
}
/** A place and a count for one burst in a batch. */
export interface ParticleBurstSite {
  readonly x: number;
  readonly y: number;
  readonly count: number;
}

/** One live particle: where it is and how fast it moves, its age, scale, alpha, color and rotation. */
export interface ParticleView {
  readonly x: number;
  readonly y: number;
  readonly vx: number;
  readonly vy: number;
  /** 0 when born, 1 when it dies. */
  readonly age: number;
  readonly scale: number;
  readonly alpha: number;
  readonly color: number;
  readonly rotation: number;
}
/**
 * Particles drawn as one mesh. Put `display` in the world; the emitter is a place inside it, and a
 * particle stays where it was born when the emitter moves. It keeps no clock: `update` moves it.
 */
export interface ParticleEmitter {
  readonly state: 'active' | 'closed';
  readonly display: DisplayObjectContainer;
  /**
   * The place particles are born around. An update lays what it emits along the straight way from where the emitter
   * was at the previous update to where it is now; the first update after it is made, started or cleared has no way
   * yet and lays them around where it is.
   */
  x: number;
  y: number;
  readonly running: boolean;
  readonly alive: number;
  /** Emits again from the next update; a stopped emitter that starts sets out from where it is then. */
  start(): void;
  /** Stops new particles; those alive live out their lives. */
  stop(): void;
  /** Makes this many particles at once, running or not. */
  burst(count: number): void;
  /**
   * Makes bursts in order at up to 16,384 sites and 1,048,576 requested particles, then builds the mesh once.
   * Every coordinate must be finite and each count a nonnegative safe integer. The final place is that of
   * the last site, even if its count is zero; an empty batch does nothing.
   */
  burstAtMany(sites: readonly ParticleBurstSite[]): void;
  /** Takes every particle away at once, and forgets where the emitter was at the last update. */
  clear(): void;
  /**
   * Ages and moves every particle by this many seconds, lets those at the end of their life go, emits what falls due
   * while it runs, and builds the mesh again.
   */
  update(seconds: number): void;
  /** Each particle alive, in the order they are drawn. For checks and tools. */
  particles(): readonly ParticleView[];
  snapshot(): ParticleSnapshot;
  /** Takes the mesh off the display and lets go of it. A scope can own an emitter through this. */
  dispose(): void;
}

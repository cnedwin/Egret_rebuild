// SPDX-License-Identifier: Apache-2.0
import type { AssetLease, DisplayObject, DisplayObjectContainer, Texture } from '@egret/runtime';

/** A trail to make: what it looks like from its head to its tail, how long a point of it lives, and what it follows. */
export interface Trail2DOptions {
  /**
   * An image laid along the ribbon, stretched once over it: its width runs from the head to the tail, and its height
   * across the ribbon. Leave it out for a plain ribbon in the colours given. The trail borrows the lease and never
   * releases it: release it after the trail is disposed.
   */
  readonly texture?: AssetLease<Texture>;
  /** Seconds a point of the ribbon lives. Defaults to 0.5. */
  readonly lifetime?: number;
  /** The width of the ribbon where a point was just laid, and where a point is about to die. Default to 16 and 0. */
  readonly startWidth?: number;
  readonly endWidth?: number;
  /** Its alpha there. Default to 1 and 0. */
  readonly startAlpha?: number;
  readonly endAlpha?: number;
  /** Its tint there, as 0xRRGGBB. Default to white. */
  readonly startColor?: number;
  readonly endColor?: number;
  /** How far the head moves from the last point before another is laid. Defaults to 4. */
  readonly minDistance?: number;
  /** The most points kept, 2 to 4096; laying another lets the oldest go. Defaults to 256. */
  readonly maxPoints?: number;
  /**
   * A display object whose place the head follows at each update: its origin, in the coordinates of the trail's
   * display. Leave it out and move the head with `moveTo`. A target that is disposed is no longer followed.
   */
  readonly target?: DisplayObject;
  /** Whether it starts laying points. Defaults to true. */
  readonly emitting?: boolean;
  /** How the ribbon is combined with what is under it, as `DisplayObject.blendMode`: `add` for glows. Defaults to `normal`. */
  readonly blendMode?: 'normal' | 'add' | 'multiply' | 'screen' | 'erase';
}
/** One point of the ribbon: where it is, and how far through its life, 0 when laid and 1 when it dies. */
export interface Trail2DPoint {
  readonly x: number;
  readonly y: number;
  readonly age: number;
}
/** A trail as it is now: how many points it keeps and has laid, whether it lays more, and its time. */
export interface Trail2DSnapshot {
  readonly points: number;
  readonly laid: number;
  readonly emitting: boolean;
  readonly time: number;
}
/**
 * A ribbon that follows a moving point, drawn as one mesh over its texture or as plain shapes. Put `display` in the
 * world; the points stay where they were laid. It keeps no clock: `update` ages the points and draws the ribbon.
 */
export interface Trail2D {
  readonly state: 'active' | 'closed';
  readonly display: DisplayObjectContainer;
  /** Where the head is, inside `display`. */
  readonly x: number;
  readonly y: number;
  readonly emitting: boolean;
  /** Moves the head. While it lays points, a point is laid here once it is `minDistance` from the last one. */
  moveTo(x: number, y: number): void;
  start(): void;
  /** Lays no more points; those laid live out their lives. */
  stop(): void;
  /** Takes every point away at once. */
  clear(): void;
  /** Ages every point by this many seconds, lets those at the end of their life go, follows the target, and draws. */
  update(seconds: number): void;
  /** Each point kept, from the newest to the oldest. For checks and tools. */
  points(): readonly Trail2DPoint[];
  snapshot(): Trail2DSnapshot;
  /** Takes the ribbon off the display and lets go of it. The texture lease stays the caller's. */
  dispose(): void;
}

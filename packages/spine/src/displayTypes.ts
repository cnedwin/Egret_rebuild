// SPDX-License-Identifier: Apache-2.0
import type { DisplayObject, DisplayObjectContainer, Rectangle2D } from '@egret/engine';
export interface SpineDisplayOptions {
  readonly colorProfile: 'egret-shared-linear/1';
  readonly maxCommands?: number;
  readonly maxVertices?: number;
  readonly maxIndices?: number;
}
export interface SpineDisplayStatus {
  readonly colorProfile: 'egret-shared-linear/1';
  readonly isDisposed: boolean;
  readonly revision: number;
  readonly commands: number;
  readonly vertices: number;
  readonly indices: number;
  /** Whether the last advance found the display out of its cull view and left the player where it stood. */
  readonly culled: boolean;
  /** Bone followers still in use. */
  readonly followers: number;
}
/** What a bone follower takes from its bone besides its place. Both default to true. */
export interface SpineBoneFollowOptions {
  /** Turn with the bone, and mirror with it. False keeps the follower upright and unmirrored. */
  readonly rotation?: boolean;
  /** Grow, shrink and shear with the bone. False keeps the follower at its own size. */
  readonly scale?: boolean;
}
export interface SpineDisplay {
  /**
   * Placement/opacity/visibility/rectangular clipping use the existing display tree. Children are adapter-owned,
   * apart from what callers add to their bone followers.
   */
  readonly node: DisplayObject;
  getStatus(): SpineDisplayStatus;
  /**
   * A container drawn above the skeleton that stands where a bone is, in the drawing's coordinates, at every
   * drawing. Add nodes to it to carry them with the bone. Dispose it to stop following; at most 32 at a time.
   */
  followBone(bone: string, options?: SpineBoneFollowOptions): DisplayObjectContainer;
  /**
   * Opt-in culling. While the drawing, as last drawn and placed on the stage, misses this rectangle of the stage
   * widened by `margin`, or the node is hidden or off the stage, an advance with no queued command takes its tick and
   * changes nothing else; one with commands applies them with no time and draws. Undefined turns culling off.
   */
  setCullView(view: Rectangle2D | undefined, margin?: number): void;
  dispose(): void;
}

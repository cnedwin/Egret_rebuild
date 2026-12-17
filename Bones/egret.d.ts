// SPDX-License-Identifier: Apache-2.0
import type * as Egret from '@egret/engine';
import type { BonesControls, BonesEvent, BonesPlayer } from './index.js';

export interface BonesHost {
  egret: typeof Egret;
  engine: Egret.Engine;
  parent: Egret.DisplayObjectContainer;
  pageUrl(name: string): string;
  initialize?(actor: BonesPlayer): void;
  nativeTextures?: {
    loadTexture(url: string): Promise<Egret.AssetLease<Egret.Texture>>;
    textureFromPixels(width: number, height: number, pixels: Uint8Array): Promise<Egret.AssetLease<Egret.Texture>>;
  };
}
export interface MountedBones extends BonesControls {
  readonly node: Egret.DisplayObjectContainer;
  readonly visibleRig: boolean;
  update(seconds: number, view?: { width: number; height: number; actors: number; busy?: boolean }): BonesEvent[];
}
/** Local skeleton coordinates (Y up). The lower-left corner is (x, y). */
export interface BonesIdleBounds {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}
export interface PreparedBones {
  (host: BonesHost): Promise<MountedBones>;
  /**
   * Sample the initial skin at time zero of the first clip starting with idle, stand, wait or rest
   * (case-insensitive). Cache the frozen rectangle, or null if no clip matches or the pose
   * has no finite, positive-area bounds. No actor or texture is needed.
   */
  idleBounds(): BonesIdleBounds | null;
}
export function prepareBones(skeleton: unknown, atlasText: string): PreparedBones;
export function mountBones(options: BonesHost & { skeleton: unknown; atlasText: string }): Promise<MountedBones>;

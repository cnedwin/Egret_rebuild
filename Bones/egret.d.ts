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
export function prepareBones(skeleton: unknown, atlasText: string): (host: BonesHost) => Promise<MountedBones>;
export function mountBones(options: BonesHost & { skeleton: unknown; atlasText: string }): Promise<MountedBones>;

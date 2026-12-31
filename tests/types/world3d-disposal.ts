// SPDX-License-Identifier: Apache-2.0
// A 7.6 consumer can still inspect every resource and construct its own disposal record.
import { disposeSubtree3D, disposeSubtreeWithArrays3D, type TextureArray3D } from '@egret/engine/world3d';
import type {
  AnimationTexture3D,
  CubeTexture3D,
  DisposedResources3D,
  DisposeSubtreeOptions3D,
  Geometry3D,
  Material3D,
  Object3D,
  OwnedResource3D,
  Texture3D
} from '@egret/engine/world3d';

type Texture = Texture3D | CubeTexture3D;
type Resource = Geometry3D | Material3D | Texture | AnimationTexture3D;
const textureList = (result: DisposedResources3D): readonly Texture[] => result.textures;
const owned = (resource: OwnedResource3D): Resource => resource;
const retained = (options: DisposeSubtreeOptions3D): readonly (Object3D | Resource)[] => options.keep ?? [];
const empty: DisposedResources3D = { geometries: [], materials: [], textures: [], animations: [] };
const oldOptions = (options: Parameters<typeof disposeSubtree3D>[1]): DisposeSubtreeOptions3D | undefined => options;
const names: Record<keyof ReturnType<typeof disposeSubtree3D>, true> = {
  geometries: true,
  materials: true,
  textures: true,
  animations: true
};
void [textureList, owned, retained, empty, oldOptions, names];

declare const tile: Object3D, layers: TextureArray3D, material: Material3D;
const proxy: typeof disposeSubtree3D = (root: Object3D, options?: DisposeSubtreeOptions3D): DisposedResources3D =>
  disposeSubtree3D(root, options);
export const original = disposeSubtree3D(tile);
const count = (key: keyof typeof original): number => original[key].length;
void [proxy, count];
// @ts-expect-error The 7.6 call still has exactly four keys.
original.textureArrays;

export const report = disposeSubtreeWithArrays3D(tile, { keep: [layers, material], detach: false });
const previous: DisposedResources3D = report;
const textures: readonly Texture[] = report.textures;
const arrays: readonly TextureArray3D[] = report.textureArrays;
// @ts-expect-error A texture array is never mixed into the old texture list.
report.textures.includes(layers);
// @ts-expect-error A keep list rejects unrelated data.
disposeSubtree3D(tile, { keep: [false] });
// @ts-expect-error The detailed call also rejects unrelated data.
disposeSubtreeWithArrays3D(tile, { keep: [false] });
void [previous, textures, arrays];

// SPDX-License-Identifier: Apache-2.0
// What render lists and renderers know of a mass of instances. They import this file and not the class itself, so that
// a game which makes no mass is not given its code and shaders when it is bundled.
import type { Geometry3D } from './Geometry3D.js';
import type { MassInstances3D } from './MassInstances3D.js';
import type { MassPicked3D, MassView3D } from './massCull3D.js';
import type { Material3D } from './Material3D.js';
import type { ShaderExtension3D } from './MaterialExtension3D.js';
import type { Mesh3D } from './Mesh3D.js';

/** What a renderer asks of a mass of instances. Kept out of the public class. */
export interface MassSource3D {
  /** What each level is drawn with: its model, or the quad and the material of its impostor. */
  readonly parts: readonly MassPart3D[];
  readonly picked: MassPicked3D;
  /** Rows that are uploaded once; read it after collecting, as sorting replaces it. */
  readonly rows: Uint32Array;
  /** Increases with every change to `rows`. */
  readonly rowsVersion: number;
  /**
   * Starts the views of one picture and of its shadow maps. `detail` above 1 brings the coarser levels nearer, as a
   * lower quality tier does; `solid` puts the coarsest model where the impostor would be. `camera` is the matrix that
   * places it. False when the node is scaled to nothing, and nothing of it can be drawn.
   */
  begin(camera: ArrayLike<number>, detail: number, solid: boolean): boolean;
  /**
   * What one view draws. Slot 0 is the picture, the slots after it are its shadow maps. The matrix has OpenGL clip
   * conventions. The view belongs to the slot and is filled anew by the next call for it.
   */
  collect(slot: number, viewProjection: ArrayLike<number>): MassView3D;
  /** The view a slot was filled with last. */
  view(slot: number): MassView3D;
  /** Name the instances whose sphere a ray in the space of the node meets, and the matrix that places each in it. */
  cast(
    origin: ArrayLike<number>,
    direction: ArrayLike<number>,
    visit: (index: number, place: ArrayLike<number>) => void
  ): void;
  /** The size of the largest instance placed so far. */
  readonly largest: number;
  /** Rows changed since `version`, written to `out`; -1 when all of them must be uploaded. */
  edits(version: number, out: Uint32Array): number;
  /** What places the rows in WebGPU's shaders, as `MASS_SHADERS_3D` lists it. */
  readonly shaders: readonly ShaderExtension3D[];
}
const sources = new WeakMap<Mesh3D, MassSource3D>();
// Games without a mass ask for each of their meshes in each frame: a flag answers them.
let any = false;
/** Called once for each mass, when it is made. */
export function keepMassSource3D(mesh: Mesh3D, source: MassSource3D): void {
  any = true;
  sources.set(mesh, source);
}
/** Whether a mesh is a mass of instances, for files that are not to import that class. */
export const isMass3D = (mesh: object | undefined): mesh is MassInstances3D =>
  any && mesh !== undefined && sources.has(mesh as Mesh3D);
export const massSource3D = (mesh: MassInstances3D): MassSource3D => sources.get(mesh)!;
/** One level of detail as a renderer draws it. */
export interface MassPart3D {
  readonly geometry: Geometry3D;
  readonly material: Material3D | Material3D[];
  readonly impostor: boolean;
  /** False for a level that ends where the one before it does: shadow maps alone show it. */
  readonly pictured: boolean;
}
/** Name every draw of a view: each level with instances in it, once whole and once fading, for each of its materials. */
export function eachMassDraw3D(
  mesh: MassInstances3D,
  view: MassView3D,
  visit: (geometry: Geometry3D, material: Material3D, start: number, count: number, part: number) => void
): void {
  const { parts } = massSource3D(mesh),
    { starts } = view;
  for (let part = 0; part < parts.length * 2; part++) {
    if (starts[part] === starts[part + 1]) continue;
    const { geometry, material } = parts[part >> 1]!,
      { groups } = geometry;
    if (geometry.isDisposed || geometry.drawCount === 0) continue;
    if (!Array.isArray(material) || groups.length === 0)
      visit(geometry, Array.isArray(material) ? material[0]! : material, 0, geometry.drawCount, part);
    else
      for (let i = 0; i < groups.length; i++) {
        const { materialIndex, start, count } = groups[i]!;
        visit(geometry, material[materialIndex] ?? material[0]!, start, count, part);
      }
  }
}
/** The most draws one view of a mass takes. */
export function mostMassDraws3D(mesh: MassInstances3D): number {
  let most = 0;
  for (const { geometry, material } of massSource3D(mesh).parts)
    most += 2 * (Array.isArray(material) ? Math.max(geometry.groups.length, 1) : 1);
  return most;
}

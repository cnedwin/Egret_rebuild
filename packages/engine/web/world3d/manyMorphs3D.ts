// SPDX-License-Identifier: Apache-2.0
// Which meshes the shaders for more than eight morph targets at once draw. Both renderers ask here, so a mesh is drawn
// by the same rule on either.
import { SkinnedInstancedMesh3D } from '../../rendering/world3d/AnimationTexture3D.js';
import type { Geometry3D } from '../../rendering/world3d/Geometry3D.js';
import type { Mesh3D } from '../../rendering/world3d/Mesh3D.js';
import { DEFAULT_MORPH_INFLUENCES_3D, MAX_MORPH_INFLUENCES_3D } from '../../rendering/world3d/morphInfluences3D.js';

/** The influences the shader for many morph targets holds. */
export const MANY_MORPH_INFLUENCES_3D = MAX_MORPH_INFLUENCES_3D;

/**
 * Whether a mesh is drawn by the shader that holds `MANY_MORPH_INFLUENCES_3D` morph targets. It follows from what the
 * mesh asked for and the targets its geometry has, never from the weights: no movement brings another shader in. Baked
 * instances read their weights from the table of their poses, which the ordinary shader reads in full.
 */
export function manyMorphs3D(mesh: Mesh3D, geometry: Geometry3D): boolean {
  return (
    mesh.maxMorphInfluences > DEFAULT_MORPH_INFLUENCES_3D &&
    geometry.morphTargets.length > DEFAULT_MORPH_INFLUENCES_3D &&
    !(mesh instanceof SkinnedInstancedMesh3D && mesh.skeleton === undefined)
  );
}

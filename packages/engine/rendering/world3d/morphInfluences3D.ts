// SPDX-License-Identifier: Apache-2.0
// How many morph targets a mesh blends at once unless it asks for more, and whether any mesh has asked.

/** The morph targets a mesh blends at once unless it asks for more; the ordinary shaders hold as many. */
export const DEFAULT_MORPH_INFLUENCES_3D = 8;
/** Upper bound shared by the face solver and the two renderer backends. */
export const MAX_MORPH_INFLUENCES_3D = 32;

let asked = false;
/** A mesh has asked for more than the default. */
export function askManyMorphs3D(): void {
  asked = true;
}
/** Whether any mesh ever asked for more than the default: until then a renderer need not look for such meshes. */
export function manyMorphsAsked3D(): boolean {
  return asked;
}

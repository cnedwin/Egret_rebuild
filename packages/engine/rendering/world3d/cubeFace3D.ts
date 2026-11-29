// SPDX-License-Identifier: Apache-2.0
// The cube-map face layout shared by the textures that build a cube from a function of direction.

/**
 * Writes to `out` the direction, not normalized, from the centre of a cube through the point (s, t) of one face,
 * each in [-1, 1]. Faces follow the OpenGL cube-map layout: +X, -X, +Y, -Y, +Z, -Z.
 */
export function cubeFaceDirection3D(face: number, s: number, t: number, out: [number, number, number]): void {
  if (face === 0) {
    out[0] = 1;
    out[1] = -t;
    out[2] = -s;
  } else if (face === 1) {
    out[0] = -1;
    out[1] = -t;
    out[2] = s;
  } else if (face === 2) {
    out[0] = s;
    out[1] = 1;
    out[2] = t;
  } else if (face === 3) {
    out[0] = s;
    out[1] = -1;
    out[2] = -t;
  } else if (face === 4) {
    out[0] = s;
    out[1] = -t;
    out[2] = 1;
  } else {
    out[0] = -s;
    out[1] = -t;
    out[2] = -1;
  }
}

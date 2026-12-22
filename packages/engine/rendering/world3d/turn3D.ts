// SPDX-License-Identifier: Apache-2.0
// Which way a matrix turns the triangles it places. A matrix that is flat should have a determinant of exactly 0, but
// one that was multiplied out of turned places seldom does: rounding leaves a very small number, of either sign.

/**
 * How far from 0 rounding leaves the determinant of a flat matrix, against its longest column times the largest side
 * two of its columns span. Twenty places inside each other leave less than a millionth of that. Columns of very
 * different lengths do not count as flat by this measure: a long thin part still mirrors.
 */
export const FLAT_TURN_3D = 1e-5;

/** 1 where a matrix keeps the way triangles turn, -1 where it mirrors, 0 where it is flat, NaN where it leaves a line or a point. */
export function turnOf3D(m: ArrayLike<number>, o = 0): number {
  const ax = m[o]!,
    ay = m[o + 1]!,
    az = m[o + 2]!,
    bx = m[o + 4]!,
    by = m[o + 5]!,
    bz = m[o + 6]!,
    cx = m[o + 8]!,
    cy = m[o + 9]!,
    cz = m[o + 10]!;
  const ux = by * cz - bz * cy,
    uy = bz * cx - bx * cz,
    uz = bx * cy - by * cx,
    vx = cy * az - cz * ay,
    vy = cz * ax - cx * az,
    vz = cx * ay - cy * ax,
    wx = ay * bz - az * by,
    wy = az * bx - ax * bz,
    wz = ax * by - ay * bx;
  const determinant = ax * ux + ay * uy + az * uz,
    longest = Math.sqrt(
      Math.max(ax * ax + ay * ay + az * az, bx * bx + by * by + bz * bz, cx * cx + cy * cy + cz * cz)
    ),
    side = Math.sqrt(Math.max(ux * ux + uy * uy + uz * uz, vx * vx + vy * vy + vz * vz, wx * wx + wy * wy + wz * wz));
  if (Math.abs(determinant) > FLAT_TURN_3D * longest * side) return determinant > 0 ? 1 : -1;
  return side > FLAT_TURN_3D * longest * longest ? 0 : Number.NaN;
}

const REACH = 'max(length(m[0]), max(length(m[1]), length(m[2]))) * max(length(u), max(length(v), length(w)))';
/** The same question in GLSL, for the matrix that places a vertex; a line or a point answers 0 too. */
export const TURN_GLSL_3D = `float egretTurn(mat3 m) {
    vec3 u = cross(m[1], m[2]), v = cross(m[2], m[0]), w = cross(m[0], m[1]);
    float volume = dot(m[0], u);
    return abs(volume) > ${FLAT_TURN_3D.toFixed(5)} * ${REACH} ? sign(volume) : 0.0;
}`;
/** The same question in WGSL. */
export const TURN_WGSL_3D = `fn egretTurn(m: mat3x3f) -> f32 {
    let u = cross(m[1], m[2]);
    let v = cross(m[2], m[0]);
    let w = cross(m[0], m[1]);
    let volume = dot(m[0], u);
    return select(0.0, sign(volume), abs(volume) > ${FLAT_TURN_3D.toFixed(5)} * ${REACH});
}`;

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

// The square of the measure is asked in the shaders, in an order that keeps the numbers of very small parts in reach.
const SQUARE = (FLAT_TURN_3D * FLAT_TURN_3D).toFixed(10);
/**
 * The same question in GLSL, for the matrix that places a vertex and its cofactors: the sides its columns span, which
 * are the normals of what it places. A line or a point answers 0 too.
 */
export const TURN_GLSL_3D = `mat3 egretCofactors(mat3 m) {
    return mat3(cross(m[1], m[2]), cross(m[2], m[0]), cross(m[0], m[1]));
}
float egretLongest(mat3 m) {
    return max(dot(m[0], m[0]), max(dot(m[1], m[1]), dot(m[2], m[2])));
}
float egretTurn(mat3 m, mat3 sides) {
    float volume = dot(m[0], sides[0]), side = egretLongest(sides);
    return side > 0.0 && volume / egretLongest(m) * (volume / side) > ${SQUARE} ? sign(volume) : 0.0;
}`;
/** The same question in WGSL. A hook may hide a built-in function behind one of its own, so none is called here. */
export const TURN_WGSL_3D = `fn egretCofactors(m: mat3x3f) -> mat3x3f {
    let a = m[0];
    let b = m[1];
    let c = m[2];
    return mat3x3f(b.yzx * c.zxy - b.zxy * c.yzx, c.yzx * a.zxy - c.zxy * a.yzx, a.yzx * b.zxy - a.zxy * b.yzx);
}
fn egretLongest(m: mat3x3f) -> f32 {
    let a = m[0] * m[0];
    let b = m[1] * m[1];
    let c = m[2] * m[2];
    var most = a.x + a.y + a.z;
    if (b.x + b.y + b.z > most) { most = b.x + b.y + b.z; }
    if (c.x + c.y + c.z > most) { most = c.x + c.y + c.z; }
    return most;
}
fn egretTurn(m: mat3x3f, sides: mat3x3f) -> f32 {
    let ahead = m[0] * sides[0];
    let volume = ahead.x + ahead.y + ahead.z;
    let side = egretLongest(sides);
    if (side > 0.0 && volume / egretLongest(m) * (volume / side) > ${SQUARE}) {
        if (volume < 0.0) { return -1.0; }
        return 1.0;
    }
    return 0.0;
}`;

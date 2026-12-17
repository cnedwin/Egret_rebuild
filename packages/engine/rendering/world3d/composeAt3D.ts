// SPDX-License-Identifier: Apache-2.0
import type { NumericArray3D } from './math3D.js';

/** Write one matrix into caller-owned storage, including a slot of an instance stream. */
export function composeAt3D(
  out: NumericArray3D,
  offset: number,
  t: ArrayLike<number>,
  q: ArrayLike<number>,
  s: ArrayLike<number>
): void {
  const x = q[0]!,
    y = q[1]!,
    z = q[2]!,
    w = q[3]!;
  const x2 = x + x,
    y2 = y + y,
    z2 = z + z;
  const xx = x * x2,
    xy = x * y2,
    xz = x * z2,
    yy = y * y2,
    yz = y * z2,
    zz = z * z2,
    wx = w * x2,
    wy = w * y2,
    wz = w * z2;
  const sx = s[0]!,
    sy = s[1]!,
    sz = s[2]!;
  const tx = t[0]!,
    ty = t[1]!,
    tz = t[2]!;
  out[offset] = (1 - (yy + zz)) * sx;
  out[offset + 1] = (xy + wz) * sx;
  out[offset + 2] = (xz - wy) * sx;
  out[offset + 3] = 0;
  out[offset + 4] = (xy - wz) * sy;
  out[offset + 5] = (1 - (xx + zz)) * sy;
  out[offset + 6] = (yz + wx) * sy;
  out[offset + 7] = 0;
  out[offset + 8] = (xz + wy) * sz;
  out[offset + 9] = (yz - wx) * sz;
  out[offset + 10] = (1 - (xx + yy)) * sz;
  out[offset + 11] = 0;
  out[offset + 12] = tx;
  out[offset + 13] = ty;
  out[offset + 14] = tz;
  out[offset + 15] = 1;
}

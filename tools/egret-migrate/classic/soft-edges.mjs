// SPDX-License-Identifier: Apache-2.0
/**
 * Pictures with the edges a 2D canvas on the graphics card gives them. There a pixel that an edge runs through takes
 * as much of the picture as lies on its inside, over a distance of one pixel. Of a picture that is not turned, only
 * pixels whose middle is inside are drawn at all; around a turned one the edge fades out on both sides.
 */
export function createSoftEdges(list) {
  // Three rings of four corners: where the picture is whole, its own edge, and where it ends.
  const corners = new Float64Array(12 * 4),
    cover = new Float64Array(12),
    order = [];

  /**
   * Draws the parallelogram at `x, y` with the sides `ax, ay` and `cx, cy`. The corner of the texels is `u, v`; `us,
   * vs` and `ut, vt` go along the two sides. `soft` tells which of the edges fade: top, right, bottom and left.
   */
  return function draw(picture, paint, smooth, clip, x, y, ax, ay, cx, cy, u, v, us, vs, ut, vt, soft, turned) {
    const area = Math.abs(ax * cy - ay * cx),
      half = 0.5,
      halfS = (half * Math.hypot(cx, cy)) / area,
      halfT = (half * Math.hypot(ax, ay)) / area;
    if (!Number.isFinite(halfS) || !Number.isFinite(halfT)) return;
    const inS = Math.min(halfS, 0.5),
      inT = Math.min(halfT, 0.5);
    const ring = (first, s0, t0, s1, t1, alpha) => {
      for (let i = 0; i < 4; i++) {
        const s = i === 0 || i === 3 ? s0 : s1,
          t = i < 2 ? t0 : t1,
          at = (first + i) * 4;
        // Past the edge the last texel goes on.
        const S = Math.min(Math.max(s, 0), 1),
          T = Math.min(Math.max(t, 0), 1);
        corners[at] = x + s * ax + t * cx;
        corners[at + 1] = y + s * ay + t * cy;
        corners[at + 2] = u + S * us + T * ut;
        corners[at + 3] = v + S * vs + T * vt;
        cover[first + i] = alpha;
      }
    };
    const { top, right, bottom, left } = soft;
    const most = Math.min(
      left || right ? half + (half * inS) / halfS : 1,
      top || bottom ? half + (half * inT) / halfT : 1
    );
    ring(0, left ? inS : 0, top ? inT : 0, right ? 1 - inS : 1, bottom ? 1 - inT : 1, most);
    ring(4, 0, 0, 1, 1, half);
    if (turned) ring(8, left ? -halfS : 0, top ? -halfT : 0, right ? 1 + halfS : 1, bottom ? 1 + halfT : 1, 0);
    order.length = 0;
    order.push(0, 1, 2, 0, 2, 3);
    [top, right, bottom, left].forEach((fades, i) => {
      if (!fades) return;
      const next = (i + 1) % 4;
      order.push(4 + i, 4 + next, next, 4 + i, next, i);
      if (turned) order.push(8 + i, 8 + next, 4 + next, 8 + i, 4 + next, 4 + i);
    });
    list.mesh(picture, paint, smooth, clip, corners, turned ? 12 : 8, order, cover);
  };
}

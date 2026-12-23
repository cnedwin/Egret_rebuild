// SPDX-License-Identifier: Apache-2.0
/**
 * Images with the edges a 2D canvas gives them.
 *
 * Of an image that is not turned, the pixels whose middle is inside are drawn; one that an edge runs through in the
 * middle goes to what lies left of the edge or above it. On the graphics card the edge of the image itself fades: its
 * pixels take as much of the image as lies inside of them. Where only a part of an image is drawn, the cut is sharp,
 * and a linear read takes in what lies past it. Around an image that is turned every edge fades out on both sides, over
 * a distance of one pixel.
 *
 * WebKit gives every pixel as much of the image as covers it, on both sides of an edge, and reads nothing past the edge.
 * Only a part of an image that is drawn at its own size has the sharp cut there too.
 */

/**
 * How the browser puts an image between the pixels of a 2D canvas: on the graphics card (`card`), with sharp edges
 * (`sharp`), or by the area that is covered (`area`).
 */
export function edgesOfCanvas(createCanvas) {
  const dot = createCanvas(4, 4),
    context = createCanvas(300, 300).getContext('2d', { willReadFrequently: false });
  if (!context) return 'sharp';
  dot.getContext('2d').fillRect(0, 0, 4, 4);
  context.drawImage(dot, 10.25, 10.25);
  const { data } = context.getImageData(10, 12, 5, 1);
  if (data[3] === 255) return 'sharp';
  return data[4 * 4 + 3] > 0 ? 'area' : 'card';
}

/** A pixel that is covered by this much is covered whole. */
const WHOLE = 511 / 512;
/** The first pixel whose middle lies past an edge. */
const firstPast = edge => Math.floor(Math.fround(edge) + 0.5);

/** Splits the pixels between two edges by how much of each is covered. A row of `bands` is from, to and cover. */
export function pixelBands(from, to, fadesFrom, fadesTo) {
  const first = firstPast(from),
    end = firstPast(to);
  if (end <= first) return [];
  const head = fadesFrom ? Math.min(1, first + 1 - from) : 1,
    tail = fadesTo ? Math.min(1, to - end + 1) : 1;
  if (end - first === 1) return [[first, end, Math.min(head, tail)]];
  const bands = [],
    start = head < WHOLE ? first + 1 : first,
    stop = tail < WHOLE ? end - 1 : end;
  if (start > first) bands.push([first, start, head]);
  if (stop > start) bands.push([start, stop, 1]);
  if (stop < end) bands.push([stop, end, tail]);
  return bands;
}

/** As `pixelBands`, where a pixel on either side of an edge that fades is covered by as much as lies on it. */
export function areaBands(from, to, fadesFrom, fadesTo) {
  let first = fadesFrom ? Math.floor(from) : firstPast(from),
    end = fadesTo ? Math.ceil(to) : firstPast(to);
  if (fadesFrom && first + 1 - from < 1 - WHOLE) first++;
  if (fadesTo && to - end + 1 < 1 - WHOLE) end--;
  if (end <= first) return [];
  if (end - first === 1) return [[first, end, (fadesTo ? Math.min(to, end) : end) - (fadesFrom ? from : first)]];
  const bands = [],
    head = fadesFrom ? first + 1 - from : 1,
    tail = fadesTo ? to - end + 1 : 1,
    start = head < WHOLE ? first + 1 : first,
    stop = tail < WHOLE ? end - 1 : end;
  if (start > first) bands.push([first, start, head]);
  if (stop > start) bands.push([start, stop, 1]);
  if (stop < end) bands.push([stop, end, tail]);
  return bands;
}

/** Splits bands at places inside of them. */
function splitAt(bands, places) {
  return bands.flatMap(([from, to, cover]) => {
    const cuts = [from, ...places.filter(at => at > from && at < to).sort((one, other) => one - other), to];
    return cuts.slice(1).map((end, i) => [cuts[i], end, cover]);
  });
}

/** `kind` tells how the browser draws images, as `edgesOfCanvas` finds it. */
export function createCanvasEdges(list, kind) {
  const corners = new Float64Array(100 * 4),
    cover = new Float64Array(100),
    order = [];

  /**
   * An image whose sides run along the pixels. Its corner is at `x, y`, its sides are `ax, ay` and `cx, cy`, one part
   * of each being zero. The texel at the corner is `u, v`; `us, vs` and `ut, vt` go along the two sides. `ends` tells
   * which of the sides are not where it goes on in another picture: at the start and the end of the first way, then of
   * the second. `own` tells which of the sides are those of the whole image, and `whole` whether all of them are.
   */
  function straight(picture, paint, smooth, clip, x, y, ax, ay, cx, cy, u, v, us, vs, ut, vt, ends, own, whole) {
    const lying = ax === 0 && ay !== 0,
      wide = ax + cx,
      tall = ay + cy;
    if (wide === 0 || tall === 0) return;
    const long = Math.abs(us + vs),
      high = Math.abs(ut + vt),
      isOwnSize = !lying && Math.abs(Math.abs(wide) - long) < 1e-6 && Math.abs(Math.abs(tall) - high) < 1e-6,
      byArea = kind === 'area' && (whole || (smooth && !isOwnSize)),
      fades = byArea ? ends : own.map(side => side && kind !== 'sharp' && (smooth || kind === 'card')),
      bandsOf = byArea ? areaBands : pixelBands;
    const [startX, endX, startY, endY] = lying ? [fades[2], fades[3], fades[0], fades[1]] : fades;
    let columns = wide > 0 ? bandsOf(x, x + wide, startX, endX) : bandsOf(x + wide, x, endX, startX),
      rows = tall > 0 ? bandsOf(y, y + tall, startY, endY) : bandsOf(y + tall, y, endY, startY);
    // How far from the ends of the image the middle of its first texel is, along the pixels.
    let edgeX = 0,
      edgeY = 0;
    if (byArea) {
      edgeX = 0.5 / (lying ? high : long);
      edgeY = 0.5 / (lying ? long : high);
      columns = splitAt(columns, [x + wide * edgeX, x + wide * (1 - edgeX)]);
      rows = splitAt(rows, [y + tall * edgeY, y + tall * (1 - edgeY)]);
    }
    const inside = (at, edge, start, end) => Math.min(Math.max(at, start ? edge : at), end ? 1 - edge : at);
    let count = 0;
    order.length = 0;
    const corner = (px, py, covered) => {
      const p = byArea ? inside((px - x) / wide, edgeX, startX, endX) : (px - x) / wide,
        q = byArea ? inside((py - y) / tall, edgeY, startY, endY) : (py - y) / tall,
        s = lying ? q : p,
        t = lying ? p : q,
        at = count * 4;
      corners[at] = px;
      corners[at + 1] = py;
      corners[at + 2] = u + s * us + t * ut;
      corners[at + 3] = v + s * vs + t * vt;
      cover[count++] = covered;
    };
    for (const [top, bottom, covers] of rows)
      for (const [left, right, part] of columns) {
        const covered = byArea ? covers * part : Math.min(covers, part);
        order.push(count, count + 1, count + 2, count, count + 2, count + 3);
        corner(left, top, covered);
        corner(right, top, covered);
        corner(right, bottom, covered);
        corner(left, bottom, covered);
      }
    if (count > 0) list.mesh(picture, paint, smooth, clip, corners, count, order, cover);
  }

  /** An image that is turned. `ends` tells which of its sides are not where it goes on in another picture. */
  function turned(picture, paint, smooth, clip, x, y, ax, ay, cx, cy, u, v, us, vs, ut, vt, ends) {
    const area = Math.abs(ax * cy - ay * cx),
      halfS = (0.5 * Math.hypot(cx, cy)) / area,
      halfT = (0.5 * Math.hypot(ax, ay)) / area;
    if (!Number.isFinite(halfS) || !Number.isFinite(halfT)) return;
    const [left, right, top, bottom] = ends,
      inS = Math.min(halfS, 0.5),
      inT = Math.min(halfT, 0.5);
    // Three rings of four corners: where the image is whole, its own edge, and where it ends.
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
    const most = Math.min(left || right ? 0.5 + (0.5 * inS) / halfS : 1, top || bottom ? 0.5 + (0.5 * inT) / halfT : 1);
    ring(0, left ? inS : 0, top ? inT : 0, right ? 1 - inS : 1, bottom ? 1 - inT : 1, most);
    ring(4, 0, 0, 1, 1, 0.5);
    ring(8, left ? -halfS : 0, top ? -halfT : 0, right ? 1 + halfS : 1, bottom ? 1 + halfT : 1, 0);
    order.length = 0;
    order.push(0, 1, 2, 0, 2, 3);
    [top, right, bottom, left].forEach((fades, i) => {
      if (!fades) return;
      const next = (i + 1) % 4;
      order.push(4 + i, 4 + next, next, 4 + i, next, i);
      order.push(8 + i, 8 + next, 4 + next, 8 + i, 4 + next, 4 + i);
    });
    list.mesh(picture, paint, smooth, clip, corners, 12, order, cover);
  }

  return { straight, turned };
}

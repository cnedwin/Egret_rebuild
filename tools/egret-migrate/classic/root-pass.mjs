// SPDX-License-Identifier: Apache-2.0
import { clipSoftly, clipTo, clipToShape } from './draw-list.mjs';
import { createCanvasEdges } from './canvas-edges.mjs';
import { columnOf, PLACES, rowOf } from './device-cuts.mjs';

const OPEN_WHITE = 0xffffff;
const near = value => Math.abs(value - Math.round(value)) < 1 / 512;
/** How much of a texel is read where one of them is drawn over many pixels. */
const THIN = 1 / 1024;

/**
 * Walks the classic display tree as its own renderer does and writes what the stage shows into a draw list. Plain
 * pictures, meshes, text, shapes and rectangular clips are drawn here. What needs a picture of a whole subtree first,
 * such as a filter over a group or a mask of another object, is asked of `classic`. So are the images and drawings in
 * `heavy`, which take more of the frame than what shows of them, the nodes in `odd` and, for one frame, those in
 * `tied`. With `still` the stage looks as the classic canvas renderer paints it: that function gives pictures of text
 * and shapes, and images look as they do on a canvas of the kind `canvas`, which `edgesOfCanvas` tells. `inBytes` tells
 * that the classic renderer keeps the alpha of a corner as a byte.
 */
export function createRootPass({ egret, list, images, nodes, classic, heavy, still, canvas, inBytes }) {
  const odd = new WeakSet(),
    tied = new Set();
  let again = false;
  const sys = egret.sys;
  const typeOf = name => (typeof sys[name] === 'function' ? new sys[name]().type : -1);
  const BITMAP = typeOf('BitmapNode'),
    TEXT = typeOf('TextNode'),
    GRAPHICS = typeOf('GraphicsNode'),
    GROUP = typeOf('GroupNode'),
    MESH = typeOf('MeshNode'),
    NORMAL = typeOf('NormalBitmapNode');
  const blendOf = index => {
    const name = sys.numberToBlendMode?.(index);
    return name === 'add' ? 'add-accumulate' : name === 'erase' ? 'erase' : 'normal';
  };

  // The current matrix, the offset not yet folded into it, and what paints the next draw.
  let a = 1,
    b = 0,
    c = 0,
    d = 1,
    tx = 0,
    ty = 0,
    ox = 0,
    oy = 0;
  let clip,
    scissored = false,
    calls = 0;
  // The size of the canvas, the size the classic renderer reckons with, and what is left of its pixels on the canvas.
  // Clips are in pixels of the canvas; the matrix, and all that is drawn under it, is in those of the classic renderer.
  let width = 0,
    height = 0,
    wide = 0,
    high = 0,
    shrinkX = 1,
    shrinkY = 1;
  /** Where the device has a corner of the classic renderer, in pixels of the canvas. */
  const placeAcross = x => columnOf(x, wide / 2, width / 2) / PLACES,
    placeDown = y => rowOf(y, high / 2, height / 2) / PLACES;
  const paint = { blend: 'normal', alpha: 1, tint: OPEN_WHITE };
  let corners = new Float64Array(1024);
  /** On a canvas: the box an image is drawn to, and which of its sides are the sides of the whole image. */
  let outline;
  const edges = createCanvasEdges(list, canvas);

  function transform(ma, mb, mc, md, mx, my) {
    const a1 = a,
      b1 = b,
      c1 = c,
      d1 = d;
    if (ma !== 1 || mb !== 0 || mc !== 0 || md !== 1) {
      a = ma * a1 + mb * c1;
      b = ma * b1 + mb * d1;
      c = mc * a1 + md * c1;
      d = mc * b1 + md * d1;
    }
    tx = mx * a1 + my * c1 + tx;
    ty = mx * b1 + my * d1 + ty;
  }

  function foldOffset() {
    if (ox !== 0 || oy !== 0) {
      tx += ox * a + oy * c;
      ty += ox * b + oy * d;
      ox = oy = 0;
    }
  }

  /**
   * Draws texels `u, v, w, h` of a picture at `x, y` under the current matrix, `kx` and `ky` units to a texel. `turned`
   * is a picture packed a quarter turn clockwise, whose `w` and `h` are those of the picture before it was turned.
   */
  function place(picture, u, v, w, h, x, y, kx, ky, turned, smooth) {
    if (run !== undefined) endRun();
    if (clip.bands === undefined) lay(picture, u, v, w, h, x, y, kx, ky, turned, smooth);
    else inBands(() => lay(picture, u, v, w, h, x, y, kx, ky, turned, smooth));
  }

  /** Draws once for each band of a clip that covers a part of the pixels at its edge, as much as it covers them. */
  function inBands(draw) {
    const outer = clip,
      { alpha } = paint;
    for (const band of outer.bands) {
      clip = band;
      paint.alpha = alpha * band.cover;
      draw();
    }
    clip = outer;
    paint.alpha = alpha;
  }

  function lay(picture, u, v, w, h, x, y, kx, ky, turned, smooth) {
    const X = (ox + x) * a + (oy + y) * c + tx,
      Y = (ox + x) * b + (oy + y) * d + ty;
    const ax = a * kx * w,
      ay = b * kx * w,
      cx = c * ky * h,
      cy = d * ky * h;
    // One texel on one pixel, on the pixel grid: the nearest texel is what a linear read gives, and costs less.
    const exact =
      !turned &&
      b === 0 &&
      c === 0 &&
      (w === THIN || (near(X * shrinkX - u) && Math.abs(ax * shrinkX - w) < 1 / 512)) &&
      (h === THIN || (near(Y * shrinkY - v) && Math.abs(cy * shrinkY - h) < 1 / 512));
    const fine = smooth && !exact;
    calls++;
    if (outline !== undefined && !exact)
      layOnCanvas(picture, u, v, w, h, x, y, kx, ky, turned, fine, X, Y, ax, ay, cx, cy);
    else if (turned)
      list.quad(
        picture,
        paint,
        fine,
        clip,
        X,
        Y,
        X + ax,
        Y + ay,
        X + ax + cx,
        Y + ay + cy,
        X + cx,
        Y + cy,
        u + h,
        v,
        u + h,
        v + w,
        u,
        v + w,
        u,
        v
      );
    else
      list.quad(
        picture,
        paint,
        fine,
        clip,
        X,
        Y,
        X + ax,
        Y + ay,
        X + ax + cx,
        Y + ay + cy,
        X + cx,
        Y + cy,
        u,
        v,
        u + w,
        v,
        u + w,
        v + h,
        u,
        v + h
      );
  }

  /** Draws all of an image, or a piece of it, as a canvas does. */
  function layOnCanvas(picture, u, v, w, h, x, y, kx, ky, turned, fine, X, Y, ax, ay, cx, cy) {
    const same = (one, other) => Math.abs(one - other) < 1e-6 * (1 + Math.abs(other)),
      ends = [same(x, outline.x0), same(x + w * kx, outline.x1), same(y, outline.y0), same(y + h * ky, outline.y1)],
      straight = (b === 0 && c === 0) || (a === 0 && d === 0),
      draw = straight ? edges.straight : edges.turned,
      own = ends.map((end, i) => end && outline.own[i]),
      whole = outline.own.every(Boolean);
    if (turned) draw(picture, paint, fine, clip, X, Y, ax, ay, cx, cy, u + h, v, 0, w, -h, 0, ends, own, whole);
    else draw(picture, paint, fine, clip, X, Y, ax, ay, cx, cy, u, v, w, 0, 0, h, ends, own, whole);
  }

  /** Where a draw reads: an image, or the pixels of a render target, which are stored bottom up. */
  function sourceOf(image) {
    if (!image) return undefined;
    if (image.texture || image.source?.texture) return classic.sourceOf(image.texture ? image : image.source);
    if (!image.source)
      return image.webGLTexture || image.bitmapCompressedData?.length > 0 ? classic.sourceOfTexture(image) : undefined;
    return images.sourceOf(image);
  }

  // What of a source the clip shows, in its own pixels: from `s0, t0` to `s1, t1`.
  let s0 = 0,
    t0 = 0,
    s1 = 0,
    t1 = 0;
  /** Finds it for a source whose pixel `u, v` is drawn at `x, y`, `kx` and `ky` units to a pixel. */
  function look(u, v, x, y, kx, ky) {
    const A = a * kx,
      B = b * kx,
      C = c * ky,
      D = d * ky,
      X = (ox + x) * a + (oy + y) * c + tx,
      Y = (ox + x) * b + (oy + y) * d + ty;
    const det = A * D - B * C;
    if (det === 0 || !Number.isFinite(det)) return false;
    s0 = t0 = Infinity;
    s1 = t1 = -Infinity;
    for (let i = 0; i < 4; i++) {
      const px = (i & 1 ? clip.x1 : clip.x0) / shrinkX - X,
        py = (i & 2 ? clip.y1 : clip.y0) / shrinkY - Y;
      const s = u + (D * px - C * py) / det,
        t = v + (A * py - B * px) / det;
      s0 = Math.min(s0, s);
      s1 = Math.max(s1, s);
      t0 = Math.min(t0, t);
      t1 = Math.max(t1, t);
    }
    return clip.x1 > clip.x0 && clip.y1 > clip.y0;
  }

  /** Draws `u, v, w, h` of a source at `x, y`, from as many pictures as it takes. */
  function blit(source, u, v, w, h, x, y, kx, ky, smooth) {
    if (!look(u, v, x, y, kx, ky) || !(s1 > u && t1 > v && s0 < u + w && t0 < v + h)) return;
    const small = value => Math.abs(value) < 1e-9,
      straight = (small(b) && small(c)) || (small(a) && small(d)),
      pieces = source.pieces(u, v, w, h, s0, t0, s1, t1, straight);
    if (pieces.length === 1 && pieces[0].picture === undefined) {
      const piece = pieces[0];
      if (piece.left <= u && piece.top <= v && piece.left + piece.width >= u + w && piece.top + piece.height >= v + h) {
        place(piece, u - piece.left, v - piece.top, w, h, x, y, kx, ky, false, smooth);
        return;
      }
    }
    for (const piece of pieces) {
      const { left, top, picture = piece, across = piece.width, down = piece.height } = piece;
      const u0 = Math.max(u, left),
        v0 = Math.max(v, top),
        u1 = Math.min(u + w, left + across),
        v1 = Math.min(v + h, top + down);
      if (!(u1 > u0 && v1 > v0)) continue;
      // Where one column or row stands for many, its middle is read all over.
      const wide = across !== picture.width,
        tall = down !== picture.height;
      place(
        picture,
        wide ? 0.5 : u0 - left,
        tall ? 0.5 : v0 - top,
        wide ? THIN : u1 - u0,
        tall ? THIN : v1 - v0,
        x + (u0 - u) * kx,
        y + (v0 - v) * ky,
        wide ? (kx * (u1 - u0)) / THIN : kx,
        tall ? (ky * (v1 - v0)) / THIN : ky,
        false,
        smooth
      );
    }
  }

  /**
   * Splits `from`, `length` at the ends of an image of `size` pixels: what is past them reads the last pixel again.
   * On a canvas nothing is drawn there.
   */
  function bands(from, length, size) {
    const made = [],
      end = from + length;
    if (still !== undefined) {
      const first = Math.max(from, 0),
        taken = Math.min(end, size) - first;
      return taken > 0 ? [{ at: first, length: taken, read: first, taken }] : [];
    }
    if (from < 0) made.push({ at: from, length: Math.min(end, 0) - from, read: 0.5, taken: THIN });
    if (end > 0 && from < size) {
      const first = Math.max(from, 0),
        taken = Math.min(end, size) - first;
      made.push({ at: first, length: taken, read: first, taken });
    }
    if (end > size) {
      const first = Math.max(from, size);
      made.push({ at: first, length: end - first, read: size - 0.5, taken: THIN });
    }
    return made;
  }

  function image(source, node, sx, sy, sw, sh, dx, dy, dw, dh) {
    if (!(sw > 0 && sh > 0)) return;
    const { imageWidth, imageHeight } = node,
      turned = node.rotated === true,
      smooth = node.smoothing !== false;
    if (!smooth && still === undefined && b === 0 && c === 0 && a !== 0 && d !== 0) {
      // A pixel between two texels reads one of them. Which one depends on where the device puts the corners, so the
      // parts that are left of an image after a clip are measured from there.
      const left = placeAcross((ox + dx) * a + tx),
        top = placeDown((oy + dy) * d + ty);
      dw = (placeAcross((ox + dx + dw) * a + tx) - left) / shrinkX / a;
      dh = (placeDown((oy + dy + dh) * d + ty) - top) / shrinkY / d;
      dx = (left / shrinkX - tx) / a - ox;
      dy = (top / shrinkY - ty) / d - oy;
      if (dw === 0 || dh === 0) return;
    }
    let rx, ry;
    if (still !== undefined) {
      const full = source,
        across = (Math.hypot(a, b) * dw) / sw,
        down = (Math.hypot(c, d) * dh) / sh;
      if (smooth && canvas === 'card') source = turned ? full.fitting(down, across) : full.fitting(across, down);
      rx = source.width / full.width;
      ry = source.height / full.height;
      const part =
        !smooth || canvas !== 'sharp'
          ? undefined
          : turned
            ? full.part(sx, sy, sh, sw, down, across)
            : full.part(sx, sy, sw, sh, across, down);
      if (part !== undefined) {
        source = part;
        rx = part.width / (turned ? sh : sw);
        ry = part.height / (turned ? sw : sh);
        sx = sy = 0;
      }
    } else {
      // The WebGL renderer reads by fractions of the size it was told, which may differ from the size of the image.
      rx = imageWidth > 0 ? source.width / imageWidth : 1;
      ry = imageHeight > 0 ? source.height / imageHeight : 1;
    }
    const u = sx * rx,
      w = turned ? sw * ry : sw * rx,
      h = turned ? sh * rx : sh * ry;
    let v = sy * ry;
    if (source.target) v = source.height - v - h;
    // Where the box of a canvas image ends, and which of its ends are ends of the image: left, right, top and bottom.
    const box = (x0, x1, y0, y1, left, right, top, bottom) => {
      if (still !== undefined)
        outline = { x0, x1, y0, y1, own: turned ? [top, bottom, right, left] : [left, right, top, bottom] };
    };
    if (!turned) {
      const kx = dw / w,
        ky = dh / h;
      if (u > -0.01 && v > -0.01 && u + w < source.width + 0.01 && v + h < source.height + 0.01) {
        box(dx, dx + dw, dy, dy + dh, ...endsOf(u, w, source.width), ...endsOf(v, h, source.height));
        if (smooth || still !== undefined || !source.apart || !undecided(w, h, dx, dy, kx, ky))
          blit(source, u, v, w, h, dx, dy, kx, ky, smooth);
        else if (within(dx, dy, dw, dh)) place(source.apart(), u, v, w, h, dx, dy, kx, ky, false, false);
        else if (shown(dx, dy, dw, dh)) {
          // Corners at a clip would settle it in another way than those of the image do.
          tied.add(node);
          again = true;
        }
      } else
        for (const down of bands(v, h, source.height))
          for (const across of bands(u, w, source.width)) {
            const x = dx + (across.at - u) * kx,
              y = dy + (down.at - v) * ky,
              ends = [
                ...endsOf(across.read, across.taken, source.width),
                ...endsOf(down.read, down.taken, source.height)
              ];
            box(x, x + across.length * kx, y, y + down.length * ky, ...ends);
            blit(
              source,
              across.read,
              down.read,
              across.taken,
              down.taken,
              x,
              y,
              (across.length * kx) / across.taken,
              (down.length * ky) / down.taken,
              smooth
            );
          }
      outline = undefined;
      return;
    }
    if (!shown(dx, dy, dw, dh)) return;
    const picture = source.cover(u, v, h, w);
    if (picture !== undefined) {
      box(dx, dx + dw, dy, dy + dh, ...endsOf(u, h, source.width), ...endsOf(v, w, source.height));
      place(picture, u - picture.left, v - picture.top, w, h, dx, dy, dw / w, dh / h, true, smooth);
      outline = undefined;
    } else strange(node);
  }

  /** Whether a part of an image starts and ends where the image does. */
  const endsOf = (from, length, size) => [from < 0.01, from + length > size - 0.01];

  /** Whether the middle of a pixel lies where two texels meet: which of them it shows is up to how a device rounds. */
  function undecided(w, h, x, y, kx, ky) {
    if (b !== 0 || c !== 0) return false;
    const meets = (from, step, count) => {
      if (count > 2048) return false;
      for (let i = 0; i <= count; i++) {
        const at = from + i * step;
        if (Math.abs(at - Math.floor(at) - 0.5) < 1 / 512) return true;
      }
      return false;
    };
    return (
      meets(((ox + x) * a + tx) * shrinkX, a * kx * shrinkX, w) ||
      meets(((oy + y) * d + ty) * shrinkY, d * ky * shrinkY, h)
    );
  }

  /** Leaves a node to the classic renderer, now and later. The frame is walked again for it. */
  function strange(node) {
    odd.add(node);
    again = true;
  }

  /** Whether the clip shows all of a rectangle under the current matrix, which is not turned. */
  function within(x, y, w, h) {
    const X = ((ox + x) * a + tx) * shrinkX,
      Y = ((oy + y) * d + ty) * shrinkY,
      right = X + w * a * shrinkX,
      bottom = Y + h * d * shrinkY;
    return (
      clip.shape === undefined &&
      Math.min(X, right) >= clip.x0 &&
      Math.max(X, right) <= clip.x1 &&
      Math.min(Y, bottom) >= clip.y0 &&
      Math.max(Y, bottom) <= clip.y1
    );
  }

  /** Whether any of a rectangle under the current matrix is inside the clip. */
  function shown(x, y, w, h) {
    const X = (ox + x) * a + (oy + y) * c + tx,
      Y = (ox + x) * b + (oy + y) * d + ty;
    const x1 = X + a * w,
      x2 = X + c * h,
      x3 = x1 + c * h,
      y1 = Y + b * w,
      y2 = Y + d * h,
      y3 = y1 + d * h;
    return (
      Math.max(X, x1, x2, x3) * shrinkX > clip.x0 &&
      Math.min(X, x1, x2, x3) * shrinkX < clip.x1 &&
      Math.max(Y, y1, y2, y3) * shrinkY > clip.y0 &&
      Math.min(Y, y1, y2, y3) * shrinkY < clip.y1
    );
  }

  function mesh(source, node, sx, sy, sw, sh, dy, dh) {
    const uvs = node.uvs,
      points = node.vertices,
      order = node.indices;
    const count = uvs.length / 2;
    if (count === 0 || order.length === 0) return;
    if (count * 4 > corners.length) corners = new Float64Array(count * 8);
    const rx = node.imageWidth > 0 ? source.width / node.imageWidth : 1,
      ry = node.imageHeight > 0 ? source.height / node.imageHeight : 1;
    foldOffset();
    let left = Infinity,
      top = Infinity,
      right = -Infinity,
      bottom = -Infinity;
    for (let i = 0; i < count; i++) {
      // The classic renderer turns a render target over: its picture and the shape it is drawn on.
      const x = points[i * 2],
        y = source.target ? dh + dy * 2 - points[i * 2 + 1] : points[i * 2 + 1],
        p = uvs[i * 2],
        q = uvs[i * 2 + 1];
      const u = (node.rotated ? sx + (1 - q) * sh : sx + p * sw) * rx;
      let v = (node.rotated ? sy + p * sw : sy + q * sh) * ry;
      if (source.target) v = source.height - v;
      corners[i * 4] = a * x + c * y + tx;
      corners[i * 4 + 1] = b * x + d * y + ty;
      corners[i * 4 + 2] = u;
      corners[i * 4 + 3] = v;
      left = Math.min(left, u);
      right = Math.max(right, u);
      top = Math.min(top, v);
      bottom = Math.max(bottom, v);
    }
    const within = left > -0.5 && top > -0.5 && right < source.width + 0.5 && bottom < source.height + 0.5;
    const picture = within ? source.cover(left, top, right - left, bottom - top) : undefined;
    if (picture === undefined) {
      strange(node);
      return;
    }
    if (run !== undefined) endRun();
    if (picture.left !== 0 || picture.top !== 0)
      for (let i = 0; i < count; i++) {
        corners[i * 4 + 2] -= picture.left;
        corners[i * 4 + 3] -= picture.top;
      }
    calls++;
    const draw = () => list.mesh(picture, paint, node.smoothing !== false, clip, corners, count, order);
    if (clip.bands === undefined) draw();
    else inBands(draw);
  }

  /** Shows a node as the canvas renderer paints it. Returns false for what the device draws. */
  function settled(node) {
    const x = ox * a + oy * c + tx,
      y = ox * b + oy * d + ty,
      made = still(node, a, b, c, d, x, y, paint.alpha, ox, oy, paint.blend === 'add-accumulate');
    if (made === undefined) return false;
    if (made.source !== undefined) stamp(made, paint.blend, made.alpha);
    return true;
  }

  /**
   * Whether the classic WebGL renderer gives an alpha a look that only it can draw. More than 1 makes a picture brighter
   * where the alpha is kept as a number, and less than 0 goes back to the top where it is kept as a byte.
   */
  const isOutside = alpha => still === undefined && !(alpha >= 0 && (alpha <= 1 || inBytes));

  /** How much larger than its own size the current matrix shows something. */
  const stretch = () =>
    Math.max(Math.hypot(a, b) / sys.DisplayList.$canvasScaleX, Math.hypot(c, d) / sys.DisplayList.$canvasScaleY);

  function drawBitmaps(node, mesh3) {
    // The classic renderers pass over an image that is not there, and what follows it still blends as its object does.
    if (!mesh3 && (!node.image || (still !== undefined && !node.image.source))) return;
    const { blend, alpha } = paint,
      strength = node.alpha === node.alpha && node.alpha !== undefined ? alpha * node.alpha : alpha;
    if (node.blendMode) paint.blend = blendOf(node.blendMode);
    if (node.filter || heavy.has(node.image) || odd.has(node) || tied.has(node) || isOutside(strength))
      recoloured(node);
    else {
      const source = sourceOf(node.image);
      if (source !== undefined) {
        const m = node.matrix;
        const saved = [a, b, c, d, tx, ty, ox, oy];
        if (m) {
          foldOffset();
          transform(m.a, m.b, m.c, m.d, m.tx, m.ty);
        }
        paint.alpha = strength;
        const data = node.drawData;
        for (let i = 0; i + 7 < data.length; i += 8)
          if (mesh3) mesh(source, node, data[i], data[i + 1], data[i + 2], data[i + 3], data[i + 5], data[i + 7]);
          else
            image(
              source,
              node,
              data[i],
              data[i + 1],
              data[i + 2],
              data[i + 3],
              data[i + 4],
              data[i + 5],
              data[i + 6],
              data[i + 7]
            );
        [a, b, c, d, tx, ty, ox, oy] = saved;
        paint.alpha = alpha;
      }
    }
    // The classic renderers go back to normal blending after a node that blends in its own way. A canvas then restores
    // what it saved before the matrix of the node.
    paint.blend = node.blendMode && !(still !== undefined && node.matrix) ? 'normal' : blend;
  }

  // Nodes with a filter of their own that follow each other, as the bones of a recoloured figure do. They are drawn
  // over each other first and shown as one picture.
  let run;

  function recoloured(node) {
    if (
      run !== undefined &&
      (run.clip !== clip || run.scissored !== scissored || run.blend !== 'normal' || paint.blend !== 'normal')
    )
      endRun();
    run ??= { items: [], clip, scissored, blend: paint.blend };
    run.items.push({ node, a, b, c, d, tx, ty, ox, oy, alpha: paint.alpha, tint: paint.tint });
  }

  function endRun() {
    const { items, clip: within, scissored: cut, blend } = run;
    run = undefined;
    const outer = clip;
    clip = within;
    stamp(classic.ofNodes(items, within, cut), blend, 1);
    clip = outer;
  }

  function drawNode(node) {
    if (inBytes && Number.isNaN(paint.alpha)) {
      // As a byte this is no alpha, and the colour stays whole: the colour of such a node is added to what is below it.
      const { alpha, blend } = paint;
      paint.alpha = 1;
      paint.blend = 'add-accumulate';
      drawNode(node);
      paint.alpha = alpha;
      paint.blend = blend;
      return;
    }
    switch (node.type) {
      case NORMAL: {
        if (heavy.has(node.image) || odd.has(node) || tied.has(node) || isOutside(paint.alpha)) {
          recoloured(node);
          break;
        }
        const source = sourceOf(node.image);
        if (source === undefined) break;
        const { drawX, drawY, drawW, drawH } = node;
        image(source, node, node.sourceX, node.sourceY, node.sourceW, node.sourceH, drawX, drawY, drawW, drawH);
        break;
      }
      case BITMAP:
        drawBitmaps(node, false);
        break;
      case MESH:
        drawBitmaps(node, true);
        break;
      case TEXT:
      case GRAPHICS: {
        if (heavy.has(node) || isOutside(paint.alpha)) {
          recoloured(node);
          break;
        }
        if (still !== undefined && settled(node)) break;
        const larger = still === undefined ? 1 : stretch(),
          source = node.type === TEXT ? nodes.text(node, larger) : nodes.graphics(node, larger);
        if (source !== undefined)
          blit(source, 0, 0, source.width, source.height, source.x, source.y, source.kx, source.ky, true);
        break;
      }
      case GROUP: {
        const m = node.matrix,
          { blend } = paint;
        const saved = [a, b, c, d, tx, ty, ox, oy];
        if (m) {
          foldOffset();
          transform(m.a, m.b, m.c, m.d, m.tx, m.ty);
        }
        const x = ox,
          y = oy;
        for (const child of node.drawData) {
          ox = x;
          oy = y;
          drawNode(child);
        }
        [a, b, c, d, tx, ty, ox, oy] = saved;
        if (m && still !== undefined) paint.blend = blend;
        break;
      }
    }
  }

  function drawObject(object, x, y, isStage) {
    const cache = object.$displayList;
    let node;
    if (cache && !isStage) {
      const DisplayList = sys.DisplayList;
      if (
        object.$cacheDirty ||
        object.$renderDirty ||
        cache.$canvasScaleX !== DisplayList.$canvasScaleX ||
        cache.$canvasScaleY !== DisplayList.$canvasScaleY
      )
        cache.drawToSurface();
      node = cache.$renderNode;
    } else node = object.$renderDirty ? object.$getRenderNode() : object.$renderNode;
    object.$cacheDirty = false;
    if (node) {
      ox = x;
      oy = y;
      drawNode(node);
      ox = oy = 0;
    }
    if (cache && !isStage) return;
    const children = object.$children;
    if (!children) return;
    if (object.sortableChildren && object.$sortDirty) object.sortChildren();
    for (let i = 0; i < children.length; i++) {
      const child = children[i];
      const alpha = paint.alpha,
        tint = paint.tint;
      if (child.$alpha !== 1) {
        const next = alpha * child.$alpha;
        // A canvas does not take an alpha outside of its range and keeps the last one.
        if (still === undefined || (next >= 0 && next <= 1)) paint.alpha = next;
      }
      // The canvas renderer knows no tint.
      if (still === undefined && child.tint !== undefined && child.tint !== OPEN_WHITE)
        paint.tint = child.$tintRGB || OPEN_WHITE;
      const turned = child.$useTranslate;
      const sa = a,
        sb = b,
        sc = c,
        sd = d,
        sx = tx,
        sy = ty;
      let cx, cy;
      if (turned) {
        const m = child.$getMatrix();
        transform(m.a, m.b, m.c, m.d, x + child.$x, y + child.$y);
        cx = -child.$anchorOffsetX;
        cy = -child.$anchorOffsetY;
      } else {
        cx = x + child.$x - child.$anchorOffsetX;
        cy = y + child.$y - child.$anchorOffsetY;
      }
      switch (child.$renderMode) {
        case 1:
          break;
        case 2:
          drawFiltered(child, cx, cy);
          break;
        case 3:
          drawMasked(child, cx, cy);
          break;
        case 4:
          drawScrolled(child, cx, cy);
          break;
        default:
          drawObject(child, cx, cy, false);
      }
      paint.alpha = alpha;
      paint.tint = tint;
      if (turned) {
        a = sa;
        b = sb;
        c = sc;
        d = sd;
        tx = sx;
        ty = sy;
      }
    }
  }

  /** Clips to a rectangle under the current matrix, on the pixels the classic renderer keeps. */
  function clipBy(x, y, w, h, scissor) {
    const x0 = x * a + y * c + tx,
      y0 = x * b + y * d + ty,
      x1 = x0 + w * a,
      y1 = y0 + w * b,
      x2 = x1 + h * c,
      y2 = y1 + h * d,
      x3 = x0 + h * c,
      y3 = y0 + h * d;
    const straight = (b === 0 && c === 0) || (a === 0 && d === 0);
    if (still !== undefined && straight) {
      clip = clipSoftly(clip, Math.min(x0, x2), Math.min(y0, y2), Math.max(x0, x2), Math.max(y0, y2));
      return;
    }
    if (scissor) {
      const left = Math.min(x0, x2),
        right = Math.max(x0, x2),
        top = Math.min(y0, y2),
        bottom = Math.max(y0, y2);
      // A scissor box is given in whole pixels from the lower left corner, each number cut off towards zero. No shader
      // moves it.
      const l = Math.trunc(left),
        low = Math.trunc(high - bottom);
      clip = clipTo(clip, l, height - low - Math.trunc(bottom - top), l + Math.trunc(right - left), height - low);
      return;
    }
    if (straight) {
      // A stencil keeps the pixels whose centre the rectangle covers. Of those on its edge it keeps the ones on the left
      // and, as its rows count upwards, at the bottom.
      const column = value => Math.ceil(placeAcross(value) - 0.5),
        row = value => Math.floor(placeDown(value) + 0.5);
      clip = clipTo(
        clip,
        column(Math.min(x0, x2)),
        row(Math.min(y0, y2)),
        column(Math.max(x0, x2)),
        row(Math.max(y0, y2))
      );
      return;
    }
    clip = clipToShape(
      clip,
      [x0, y0, x1, y1, x2, y2, x3, y3].map((at, i) => at * (i & 1 ? shrinkY : shrinkX))
    );
  }

  function drawScrolled(object, x, y) {
    const rect = object.$scrollRect ? object.$scrollRect : object.$maskRect;
    if (rect.isEmpty()) return;
    if (object.$scrollRect) {
      x -= rect.x;
      y -= rect.y;
    }
    const outer = clip,
      was = scissored;
    if (scissored || b !== 0 || c !== 0) clipBy(rect.x + x, rect.y + y, rect.width, rect.height, false);
    else {
      clipBy(rect.x + x, rect.y + y, rect.width, rect.height, true);
      scissored = true;
    }
    drawObject(object, x, y, false);
    clip = outer;
    scissored = was;
  }

  function drawMasked(object, x, y) {
    const blend = object.$blendMode !== 0 ? blendOf(object.$blendMode) : 'normal';
    const mask = object.$mask;
    if (mask) {
      const m = mask.$getMatrix();
      if ((m.a === 0 && m.b === 0) || (m.c === 0 && m.d === 0)) return;
    }
    if (!mask && (!object.$children || object.$children.length === 0)) {
      const rect = object.$scrollRect ? object.$scrollRect : object.$maskRect;
      const outer = clip;
      if (rect) clipBy(rect.x + x, rect.y + y, rect.width, rect.height, false);
      paint.blend = blend;
      drawObject(object, x, y, false);
      paint.blend = 'normal';
      clip = outer;
      return;
    }
    baked(object, x, y, blend, false);
  }

  function drawFiltered(object, x, y) {
    if (
      object.$children &&
      object.$children.length === 0 &&
      (!object.$renderNode || object.$renderNode.$getRenderCount() === 0)
    )
      return;
    const blend = object.$blendMode !== 0 ? blendOf(object.$blendMode) : 'normal';
    const bounds = object.$getOriginalBounds();
    if (bounds.width <= 0 || bounds.height <= 0) return;
    baked(object, x, y, blend, true);
  }

  function baked(object, x, y, blend, filtered) {
    if (run !== undefined) endRun();
    // A mask is laid on before the alpha of its object; the classic glow and blur take no alpha at all. On a canvas the
    // renderer gives each thing it paints the alpha.
    const isLaidOn = filtered || still !== undefined || isOutside(paint.alpha),
      alpha = isLaidOn ? paint.alpha : 1;
    const { tint } = paint;
    const made = classic.ofObject({ object, x, y, filtered, a, b, c, d, tx, ty, clip, scissored, alpha, tint });
    stamp(made, blend, isLaidOn ? 1 : paint.alpha);
  }

  /** Draws pixels where the classic renderer would have drawn them, one to a pixel of the canvas. */
  function stamp(made, blend, strength) {
    if (made === undefined) return;
    const saved = [a, b, c, d, tx, ty, ox, oy],
      before = paint.blend;
    const { alpha, tint } = paint;
    a = 1 / shrinkX;
    d = 1 / shrinkY;
    b = c = tx = ty = ox = oy = 0;
    paint.alpha = strength;
    paint.tint = OPEN_WHITE;
    paint.blend = blend;
    const { source } = made;
    blit(source, 0, 0, source.width, source.height, made.left, made.top, 1, 1, made.between === true);
    [a, b, c, d, tx, ty, ox, oy] = saved;
    paint.alpha = alpha;
    paint.tint = tint;
    paint.blend = before;
  }

  function walk(stage, matrix) {
    list.reset(width, height, wide, high);
    again = false;
    a = d = 1;
    b = c = tx = ty = ox = oy = 0;
    calls = 0;
    scissored = false;
    clip = { x0: 0, y0: 0, x1: width, y1: height, shape: undefined };
    paint.blend = 'normal';
    paint.alpha = 1;
    paint.tint = OPEN_WHITE;
    run = undefined;
    transform(matrix.a, matrix.b, matrix.c, matrix.d, 0, 0);
    drawObject(stage, matrix.tx, matrix.ty, true);
    if (run !== undefined) endRun();
  }

  /** Walks the stage for a canvas of `across` by `down` pixels, for which the classic renderer may reckon with more. */
  return function draw(stage, matrix, across, down, classicAcross = across, classicDown = down) {
    width = across;
    height = down;
    wide = classicAcross;
    high = classicDown;
    shrinkX = width / wide;
    shrinkY = height / high;
    walk(stage, matrix);
    if (again) walk(stage, matrix);
    tied.clear();
    return calls;
  };
}

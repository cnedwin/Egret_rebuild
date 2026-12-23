// SPDX-License-Identifier: Apache-2.0
/**
 * What a draw reads. A source has a size in pixels and gives pictures of the parts that are drawn: `pieces` for a
 * rectangle, which may be cut into several, and `cover` for one picture of a whole rectangle, as a mesh needs. A
 * picture has its place in the source, `left` and `top`, and a way to give its pixels to a page: it draws itself on a
 * 2D canvas, or it holds bytes read back from the classic renderer.
 */

/** The longest side of one picture. Two fit across a page, with the pixel around each. */
export const PIECE = 1022;
/** The longest side and the most pixels of a picture that must be in one piece: a page of its own, less its edge. */
const LONGEST = 4094,
  MOST = 4177920;
/** The largest picture made of a whole image; of a larger one, the parts that are drawn become pictures. */
const WHOLE_IMAGE = 512 * 512;

/** Rows of premultiplied bytes, stored from the bottom up, written as straight RGBA into a page. */
function writePremultiplied(target, pageWidth, picture, pixels) {
  const { bytes, stride, first, height: rows } = pixels;
  for (let row = 0; row < picture.height; row++) {
    let at = (first + (rows - 1 - picture.top - row) * stride + picture.left) * 4;
    let to = ((picture.y + row) * pageWidth + picture.x) * 4;
    for (let column = 0; column < picture.width; column++, at += 4, to += 4) {
      const alpha = bytes[at + 3];
      if (alpha === 0) continue;
      if (alpha === 255) {
        target[to] = bytes[at];
        target[to + 1] = bytes[at + 1];
        target[to + 2] = bytes[at + 2];
      } else {
        // Uint8ClampedArray rounds and clamps each channel.
        const scale = 255 / alpha;
        target[to] = bytes[at] * scale;
        target[to + 1] = bytes[at + 1] * scale;
        target[to + 2] = bytes[at + 2] * scale;
      }
      target[to + 3] = alpha;
    }
  }
}

/**
 * Fills the pixel around a picture: where the source goes on it is already the source's own, elsewhere it repeats the
 * edge, as a texture clamped to its edge reads.
 */
function extend(target, pageWidth, picture) {
  const words = new Uint32Array(target.buffer, target.byteOffset, target.byteLength / 4);
  const { x, y, width, height, open } = picture;
  if (!open?.left)
    for (let row = 0; row < height; row++) words[(y + row) * pageWidth + x - 1] = words[(y + row) * pageWidth + x];
  if (!open?.right)
    for (let row = 0; row < height; row++)
      words[(y + row) * pageWidth + x + width] = words[(y + row) * pageWidth + x + width - 1];
  const from = x - 1,
    to = x + width + 1;
  if (!open?.top) words.copyWithin((y - 1) * pageWidth + from, y * pageWidth + from, y * pageWidth + to);
  if (!open?.bottom)
    words.copyWithin(
      (y + height) * pageWidth + from,
      (y + height - 1) * pageWidth + from,
      (y + height - 1) * pageWidth + to
    );
}

/** Paints pages. One canvas serves every page; it stays in memory because each is read back at once. */
export function createPagePainter(createCanvas) {
  let canvas, context;
  return function paint(page, pictures, pixelsOf) {
    const drawn = pictures.some(picture => picture.from === undefined && picture.pixels === undefined);
    let bytes;
    if (drawn) {
      if (canvas === undefined) {
        canvas = createCanvas(page.width, page.height);
        context = canvas.getContext('2d', { willReadFrequently: true });
      }
      canvas.width = page.width;
      canvas.height = page.height;
      for (const picture of pictures) {
        if (picture.from !== undefined || picture.pixels !== undefined) continue;
        const l = picture.open?.left ? 1 : 0,
          t = picture.open?.top ? 1 : 0;
        context.save();
        context.beginPath();
        context.rect(
          picture.x - l,
          picture.y - t,
          picture.width + l + (picture.open?.right ? 1 : 0),
          picture.height + t + (picture.open?.bottom ? 1 : 0)
        );
        context.clip();
        picture.draw(context, picture.x - picture.left, picture.y - picture.top);
        context.restore();
      }
      bytes = context.getImageData(0, 0, page.width, page.height).data;
    } else bytes = new Uint8ClampedArray(page.width * page.height * 4);
    for (const picture of pictures) {
      if (picture.from !== undefined) {
        const source = pixelsOf(picture.from.page),
          wide = picture.from.page.width,
          length = (picture.width + 2) * 4;
        for (let row = -1; row <= picture.height; row++) {
          const at = ((picture.from.y + row) * wide + picture.from.x - 1) * 4;
          bytes.set(source.subarray(at, at + length), ((picture.y + row) * page.width + picture.x - 1) * 4);
        }
        continue;
      }
      if (picture.pixels !== undefined) {
        writePremultiplied(bytes, page.width, picture, picture.pixels);
        picture.pixels = undefined;
      }
      extend(bytes, page.width, picture);
    }
    return bytes;
  };
}

/** Whether a picture can still be drawn: its pixels are on a page, or can be given to one. */
export const isKept = picture =>
  picture !== undefined &&
  !picture.gone &&
  (picture.page !== undefined || picture.pixels !== undefined || picture.draw !== undefined);

/** The whole numbers that hold `from` to `to`; a value within a hair of a whole number is that number. */
export function outward(from, to, most) {
  const near = Math.round(from),
    far = Math.round(to);
  return [
    Math.max(0, Math.abs(from - near) < 1e-6 ? near : Math.floor(from)),
    Math.min(most, Math.abs(to - far) < 1e-6 ? far : Math.ceil(to))
  ];
}

/** Where the source goes on around a rectangle of it. */
export const openTo = (source, x0, y0, x1, y1) => ({
  left: x0 > 0,
  top: y0 > 0,
  right: x1 < source.width,
  bottom: y1 < source.height
});

/**
 * Pixels read back from the classic renderer, as a source cut into pieces. `pixels` is told where they are once the
 * frame is read.
 */
export function createPixelSource(width, height) {
  const pixels = { bytes: undefined, stride: 0, first: 0, width, height },
    pictures = [];
  for (let y = 0; y < height; y += PIECE)
    for (let x = 0; x < width; x += PIECE)
      pictures.push({
        x: 0,
        y: 0,
        left: x,
        top: y,
        width: Math.min(PIECE, width - x),
        height: Math.min(PIECE, height - y),
        pixels
      });
  return {
    width,
    height,
    pixels,
    pictures,
    pieces: () => pictures,
    cover: () => (pictures.length === 1 ? pictures[0] : undefined)
  };
}

/** The images of the classic modules as sources, each kept with the `BitmapData` it reads. */
export function createImages(pages) {
  const known = new WeakMap();

  function forget(bitmapData) {
    const source = known.get(bitmapData);
    if (source === undefined) return;
    known.delete(bitmapData);
    for (const picture of source.pictures.values()) pages.forget(picture);
  }

  function createSource(owner, image, version, width, height) {
    const pictures = new Map();
    const source = {
      image,
      version,
      width,
      height,
      pictures,
      whole: width * height <= WHOLE_IMAGE && width <= PIECE && height <= PIECE,
      picture(x0, y0, x1, y1) {
        const key = x0 + ',' + y0 + ',' + x1 + ',' + y1;
        let picture = pictures.get(key);
        if (picture === undefined || picture.gone) {
          picture = {
            x: 0,
            y: 0,
            left: x0,
            top: y0,
            width: x1 - x0,
            height: y1 - y0,
            owner,
            open: openTo(source, x0, y0, x1, y1),
            draw(context, atX, atY) {
              const { left, top, width: w, height: h, open } = this;
              const l = left - (open.left ? 1 : 0),
                t = top - (open.top ? 1 : 0),
                r = left + w + (open.right ? 1 : 0),
                b = top + h + (open.bottom ? 1 : 0);
              context.imageSmoothingEnabled = false;
              context.drawImage(image, l, t, r - l, b - t, atX + l, atY + t, r - l, b - t);
            }
          };
          pictures.set(key, picture);
        }
        return picture;
      },
      /** One picture that holds the rectangle, of as much more of the image as makes it worth keeping. */
      cover(u, v, w, h) {
        if (source.whole) return source.picture(0, 0, width, height);
        const [x0, x1] = outward(u, u + w, width),
          [y0, y1] = outward(v, v + h, height);
        if (!(x1 > x0 && y1 > y0) || x1 - x0 > LONGEST || y1 - y0 > LONGEST || (x1 - x0) * (y1 - y0) > MOST)
          return undefined;
        return source.picture(x0, y0, x1, y1);
      },
      /** Pictures of a rectangle of which `s0, t0, s1, t1` is shown. */
      pieces(u, v, w, h, s0, t0, s1, t1) {
        if (source.whole || (w <= PIECE && h <= PIECE)) {
          const picture = source.cover(u, v, w, h);
          return picture === undefined ? [] : [picture];
        }
        const [x0, x1] = outward(Math.max(u, s0), Math.min(u + w, s1), width),
          [y0, y1] = outward(Math.max(v, t0), Math.min(v + h, t1), height),
          pieces = [];
        for (let y = Math.floor(y0 / PIECE) * PIECE; y < y1; y += PIECE)
          for (let x = Math.floor(x0 / PIECE) * PIECE; x < x1; x += PIECE)
            pieces.push(source.picture(x, y, Math.min(x + PIECE, width), Math.min(y + PIECE, height)));
        return pieces;
      }
    };
    return source;
  }

  return {
    forget,
    sourceOf(bitmapData) {
      const image = bitmapData.source,
        version = bitmapData.$egret7Version | 0;
      let source = known.get(bitmapData);
      if (source !== undefined && source.image === image && source.version === version) return source;
      if (source !== undefined) forget(bitmapData);
      const width = image.naturalWidth || image.videoWidth || image.width,
        height = image.naturalHeight || image.videoHeight || image.height;
      if (!(width > 0 && height > 0)) return undefined;
      source = createSource(bitmapData, image, version, width, height);
      known.set(bitmapData, source);
      return source;
    }
  };
}

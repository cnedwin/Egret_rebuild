// SPDX-License-Identifier: Apache-2.0
import { layOut } from './pages.mjs';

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
/** An image is halved no more often than this. */
const MOST_HALVED = 12;

/**
 * A smaller copy of a part of an image as a browser makes it before the upload: each pixel is one linear read of the
 * part, which has its corner at `left, top` and is `wide` by `tall` pixels.
 */
function smallerCopy(createCanvas, image, left, top, wide, tall, width, height) {
  const full = createCanvas(wide, tall).getContext('2d', { willReadFrequently: true });
  full.drawImage(image, -left, -top);
  const { data } = full.getImageData(0, 0, wide, tall),
    copy = createCanvas(width, height),
    context = copy.getContext('2d', { willReadFrequently: true }),
    made = context.createImageData(width, height);
  // The two pixels each read lies between, and how far it is from the first.
  const reads = (from, to) =>
    Array.from({ length: to }, (_, i) => {
      const at = ((i + 0.5) * from) / to - 0.5,
        first = Math.floor(at);
      return [Math.max(first, 0), Math.min(first + 1, from - 1), at - first];
    });
  const across = reads(wide, width);
  let to = 0;
  for (const [y0, y1, down] of reads(tall, height))
    for (const [x0, x1, over] of across) {
      let red = 0,
        green = 0,
        blue = 0,
        alpha = 0;
      const add = (x, y, weight) => {
        const at = (y * wide + x) * 4,
          part = data[at + 3] * weight;
        red += data[at] * part;
        green += data[at + 1] * part;
        blue += data[at + 2] * part;
        alpha += part;
      };
      add(x0, y0, (1 - over) * (1 - down));
      add(x1, y0, over * (1 - down));
      add(x0, y1, (1 - over) * down);
      add(x1, y1, over * down);
      if (alpha > 0) {
        made.data[to] = red / alpha;
        made.data[to + 1] = green / alpha;
        made.data[to + 2] = blue / alpha;
        made.data[to + 3] = alpha;
      }
      to += 4;
    }
  context.putImageData(made, 0, 0);
  return copy;
}

/** Rows of premultiplied bytes, stored from the bottom up, written as straight RGBA into a page. */
function writePremultiplied(target, pageWidth, picture, { bytes, width, height }) {
  const from = new Uint32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4),
    into = new Uint32Array(target.buffer, target.byteOffset, target.byteLength / 4);
  for (let row = 0; row < picture.height; row++) {
    let at = (height - 1 - picture.top - row) * width + picture.left;
    let to = (picture.y + row) * pageWidth + picture.x;
    for (let column = 0; column < picture.width; column++, at++, to++) {
      // Every device that runs a browser stores the lowest byte first: alpha is the highest.
      const word = from[at],
        alpha = word >>> 24;
      if (alpha === 255) into[to] = word;
      else if (alpha !== 0) {
        // Uint8ClampedArray rounds and clamps each channel.
        const scale = 255 / alpha,
          byte = to * 4;
        target[byte] = (word & 255) * scale;
        target[byte + 1] = ((word >> 8) & 255) * scale;
        target[byte + 2] = ((word >> 16) & 255) * scale;
        target[byte + 3] = alpha;
      }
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
  // The rows above and below are part of this where the source goes on there.
  for (let row = open?.top ? -1 : 0; row < height + (open?.bottom ? 1 : 0); row++) {
    const first = (y + row) * pageWidth + x;
    if (!open?.left) words[first - 1] = words[first];
    if (!open?.right) words[first + width] = words[first + width - 1];
  }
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

/** Multiplies a copy of a picture, and the pixels around it that its source has, by its tint. */
function giveTint(target, pageWidth, { x, y, width, height, apart, tint }) {
  const edge = apart ? 0 : 1,
    red = (tint & 255) / 255,
    green = ((tint >> 8) & 255) / 255,
    blue = ((tint >> 16) & 255) / 255;
  for (let row = -edge; row < height + edge; row++) {
    const first = ((y + row) * pageWidth + x - edge) * 4,
      end = first + (width + 2 * edge) * 4;
    for (let at = first; at < end; at += 4) {
      // Uint8ClampedArray rounds.
      target[at] *= red;
      target[at + 1] *= green;
      target[at + 2] *= blue;
    }
  }
}

/**
 * Sorts boards into layers in which none lies over another, so that a layer is painted in one go. A board is a part of
 * the stage: `left`, `top`, `width` and `height` in whole pixels.
 */
export function layersOf(boards) {
  const layers = [];
  for (const board of boards) {
    const free = layer =>
      layer.every(
        other =>
          other.left >= board.left + board.width ||
          other.left + other.width <= board.left ||
          other.top >= board.top + board.height ||
          other.top + other.height <= board.top
      );
    const layer = layers.find(free);
    if (layer === undefined) layers.push([board]);
    else layer.push(board);
  }
  return layers;
}

const NO_EDGE = { left: 0, top: 0, right: 0, bottom: 0 };
/** How many pixels around a picture show where its source goes on. */
const edgeOf = ({ open }) =>
  open === undefined ? NO_EDGE : { left: +open.left, top: +open.top, right: +open.right, bottom: +open.bottom };

/** A drawing as a board: it may be painted anywhere. */
function boardOf(picture) {
  const { left, top, right, bottom } = edgeOf(picture);
  return {
    left: picture.left - left,
    top: picture.top - top,
    width: picture.width + left + right,
    height: picture.height + top + bottom,
    paint: picture.draw,
    anywhere: true
  };
}

/**
 * Paints pages. One canvas serves every page; it stays in memory because each is read back at once. Pictures with a
 * `board` are painted on a canvas such as the classic renderer uses: a browser draws edges and letters in other ways on
 * a canvas it keeps in memory. There it also rounds them by where on the canvas they are, so they are painted where
 * `stage` has them. On the graphics card (`onDevice`) what is whole pixels away looks the same: the boards that can be
 * painted elsewhere are laid next to each other and read back in one go. The pictures of drawings that were made on the
 * graphics card, which are marked `device`, are painted with them.
 */
export function createPagePainter(createCanvas, stage, onDevice) {
  let canvas, context, sheet, onSheet;

  /** An empty canvas to paint boards on. */
  function clearSheet(width, height) {
    const lost = onSheet?.isContextLost?.() === true;
    if (sheet === undefined || lost) {
      sheet = createCanvas(width, height);
      onSheet = sheet.getContext('2d', { willReadFrequently: lost });
      return;
    }
    if (sheet.width < width || sheet.height < height) {
      sheet.width = Math.max(sheet.width, width);
      sheet.height = Math.max(sheet.height, height);
      return;
    }
    onSheet.setTransform(1, 0, 0, 1, 0, 0);
    onSheet.clearRect(0, 0, width, height);
  }

  /** Paints a board `dx, dy` pixels from where the stage has it. */
  function paintBoard(board, dx, dy) {
    onSheet.save();
    onSheet.beginPath();
    onSheet.rect(board.left + dx, board.top + dy, board.width, board.height);
    onSheet.clip();
    board.paint(onSheet, dx, dy);
    onSheet.restore();
  }

  function paintBoards(bytes, wide, pictures) {
    const boards = new Map();
    for (const picture of pictures) {
      const board = picture.board ?? boardOf(picture);
      if (boards.has(board)) boards.get(board).push(picture);
      else boards.set(board, [picture]);
    }
    /** Copies the pixels of a board, which start at `left, top` of what was read. */
    const take = (board, read, left, top) => {
      for (const picture of boards.get(board)) {
        // The board of a drawing is the picture with the pixels around it. Others are cut into pictures.
        const drawn = picture.board === undefined,
          edge = drawn ? edgeOf(picture) : NO_EDGE,
          width = picture.width + edge.left + edge.right,
          height = picture.height + edge.top + edge.bottom,
          fromX = drawn ? left : left + picture.left,
          fromY = drawn ? top : top + picture.top;
        for (let row = 0; row < height; row++) {
          const at = ((fromY + row) * read.width + fromX) * 4;
          bytes.set(
            read.data.subarray(at, at + width * 4),
            ((picture.y - edge.top + row) * wide + picture.x - edge.left) * 4
          );
        }
      }
    };
    const movable = [],
      fixed = [];
    for (const board of boards.keys()) (onDevice && board.anywhere ? movable : fixed).push(board);
    const boxes = movable.map(board => ({ board, w: board.width + 2, h: board.height + 2, page: undefined }));
    layOut(boxes).forEach((size, index) => {
      const laid = boxes.filter(box => box.page === index);
      clearSheet(size.width, size.height);
      for (const { board, x, y } of laid) paintBoard(board, x + 1 - board.left, y + 1 - board.top);
      const read = onSheet.getImageData(0, 0, size.width, size.height);
      for (const { board, x, y } of laid) take(board, read, x + 1, y + 1);
    });
    for (const layer of layersOf(fixed)) {
      clearSheet(stage.width, stage.height);
      for (const board of layer) paintBoard(board, 0, 0);
      // One read for all of a layer, unless its boards are few and far apart.
      const x0 = Math.min(...layer.map(board => board.left)),
        y0 = Math.min(...layer.map(board => board.top)),
        x1 = Math.max(...layer.map(board => board.left + board.width)),
        y1 = Math.max(...layer.map(board => board.top + board.height)),
        room = layer.reduce((sum, board) => sum + board.width * board.height, 0);
      if (layer.length > 8 || (x1 - x0) * (y1 - y0) < 3 * room) {
        const read = onSheet.getImageData(x0, y0, x1 - x0, y1 - y0);
        for (const board of layer) take(board, read, board.left - x0, board.top - y0);
      } else
        for (const board of layer)
          take(board, onSheet.getImageData(board.left, board.top, board.width, board.height), 0, 0);
    }
  }

  return function paint(page, pictures, pixelsOf) {
    const onBoard = picture => picture.board !== undefined || picture.device === true,
      fresh = pictures.filter(picture => picture.from === undefined && picture.pixels === undefined),
      boarded = fresh.filter(onBoard),
      drawn = boarded.length < fresh.length;
    let bytes;
    if (drawn) {
      if (canvas === undefined) {
        canvas = createCanvas(page.width, page.height);
        context = canvas.getContext('2d', { willReadFrequently: true });
      }
      canvas.width = page.width;
      canvas.height = page.height;
      for (const picture of fresh) {
        if (onBoard(picture)) continue;
        const { left, top, right, bottom } = edgeOf(picture);
        context.save();
        context.beginPath();
        context.rect(picture.x - left, picture.y - top, picture.width + left + right, picture.height + top + bottom);
        context.clip();
        picture.draw(context, picture.x - picture.left, picture.y - picture.top);
        context.restore();
      }
      bytes = context.getImageData(0, 0, page.width, page.height).data;
    } else bytes = new Uint8ClampedArray(page.width * page.height * 4);
    if (boarded.length > 0) paintBoards(bytes, page.width, boarded);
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
        const { pixels } = picture;
        writePremultiplied(bytes, page.width, picture, pixels);
        // A game may keep thousands of things that were drawn once. Their pixels are on the page now.
        if (!pixels.kept) {
          picture.pixels = undefined;
          if (--pixels.waiting === 0) pixels.bytes = undefined;
        }
      }
      if (picture.tint !== undefined) giveTint(bytes, page.width, picture);
      if (!picture.apart) extend(bytes, page.width, picture);
    }
    return bytes;
  };
}

/** Whether a picture can still be drawn: its pixels are on a page, or can be given to one. */
export const isKept = picture =>
  picture !== undefined &&
  !picture.gone &&
  (picture.page !== undefined ||
    picture.pixels !== undefined ||
    picture.draw !== undefined ||
    picture.board !== undefined);

/** The whole numbers that hold `from` to `to`; a value within a hair of a whole number is that number. */
export function outward(from, to, most) {
  const near = Math.round(from),
    far = Math.round(to);
  return [
    Math.max(0, Math.abs(from - near) < 1e-6 ? near : Math.floor(from)),
    Math.min(most, Math.abs(to - far) < 1e-6 ? far : Math.ceil(to))
  ];
}

/** A canvas of the project's own or a video: its pixels may change at any time, and nothing tells of it. */
export const isLive = image => image.$egret7Version === undefined && Boolean(image.getContext || image.videoWidth);

const CLOSED = { left: false, top: false, right: false, bottom: false };

/** Where the source goes on around a rectangle of it. */
export const openTo = (source, x0, y0, x1, y1) => ({
  left: x0 > 0,
  top: y0 > 0,
  right: x1 < source.width,
  bottom: y1 < source.height
});

/**
 * Pixels read back from the classic renderer, as a source cut into pieces. `pixels` gets them once the frame is read,
 * and holds them until all pieces are on pages, or for as long as the source is there if they are `kept`.
 */
export function createPixelSource(width, height, kept = false) {
  const pixels = { bytes: undefined, width, height, kept, waiting: 0 },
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
  pixels.waiting = pictures.length;
  return {
    width,
    height,
    pixels,
    pictures,
    pieces: () => pictures,
    cover: () => (pictures.length === 1 ? pictures[0] : undefined)
  };
}

/**
 * What `paint` draws on a part of the stage, given in whole pixels, as a source cut into pieces. `anywhere` tells that
 * it can draw that part whole pixels away from there, and `passing` that the pictures will soon be made anew.
 */
export function createBoardSource(pages, { left, top, width, height, paint, anywhere = false, passing = false }) {
  const board = { left, top, width, height, paint, anywhere },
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
        board,
        passing
      });
  return {
    width,
    height,
    pictures,
    pieces: () => pictures,
    forget() {
      for (const picture of pictures) pages.forget(picture);
    }
  };
}

/**
 * The images of the classic modules as sources, each kept with the `BitmapData` it reads. In a project that asks for
 * the canvas renderer the pixels of a canvas or a video are read anew in every frame: they are `live`.
 */
export function createImages(pages, { live = false, createCanvas } = {}) {
  const known = new WeakMap();

  function letGo(source) {
    if (source === undefined) return;
    for (const picture of source.pictures.values()) pages.forget(picture);
    letGo(source.small?.source);
    source.parts?.forEach(letGo);
  }

  function forget(bitmapData) {
    letGo(known.get(bitmapData));
    known.delete(bitmapData);
  }

  const halved = (size, level) => Math.ceil(size / 2 ** level);
  /** How often `width, height` can be halved, up to `most` times, and still be as large as `kx, ky` times its size. */
  function levelFor(width, height, kx, ky, most) {
    const wide = Math.ceil(width * kx - 1 / 512),
      tall = Math.ceil(height * ky - 1 / 512);
    let level = 0;
    while (level < most && halved(width, level + 1) >= wide && halved(height, level + 1) >= tall) level++;
    return level;
  }

  function createSource(owner, image, version, width, height) {
    const pictures = new Map();
    const source = {
      image,
      version,
      width,
      height,
      pictures,
      /** The most it may be halved: as often as the largest size it was drawn at so far allows. */
      most: MOST_HALVED,
      small: undefined,
      parts: undefined,
      /**
       * The image as a canvas on the graphics card reads it, to be drawn at `kx` by `ky` times its size. A browser
       * uploads an image that is only drawn small as a halved copy, and reads that. It keeps the copy that is large
       * enough for all sizes the image was drawn at.
       */
      fitting(kx, ky) {
        if (!image.naturalWidth) return source;
        const level = levelFor(width, height, kx, ky, source.most);
        source.most = level;
        if (level === 0) return source;
        if (source.small?.level !== level) {
          letGo(source.small?.source);
          const w = halved(width, level),
            h = halved(height, level),
            copy = smallerCopy(createCanvas, image, 0, 0, width, height, w, h);
          source.small = { level, source: createSource(owner, copy, version, w, h) };
        }
        return source.small.source;
      },
      /**
       * A part of the image as a browser reads it that draws without the graphics card. For a draw at `kx` by `ky` times
       * its size such a browser halves the part alone, once and again. Undefined where it reads the image itself.
       */
      part(x, y, w, h, kx, ky) {
        if (!image.naturalWidth || ![x, y, w, h].every(Number.isInteger)) return undefined;
        if (x < 0 || y < 0 || x + w > width || y + h > height) return undefined;
        const level = levelFor(w, h, kx, ky, MOST_HALVED);
        if (level === 0) return undefined;
        source.parts ??= new Map();
        const key = [x, y, w, h, level].join();
        let part = source.parts.get(key);
        if (part === undefined) {
          let copy = image,
            left = x,
            top = y,
            wide = w,
            tall = h;
          for (let i = 0; i < level; i++) {
            const nextWide = halved(wide, 1),
              nextTall = halved(tall, 1);
            copy = smallerCopy(createCanvas, copy, left, top, wide, tall, nextWide, nextTall);
            left = top = 0;
            wide = nextWide;
            tall = nextTall;
          }
          part = createSource(owner, copy, version, wide, tall);
          source.parts.set(key, part);
        }
        return part;
      },
      whole: width * height <= WHOLE_IMAGE && width <= PIECE && height <= PIECE,
      picture(x0, y0, x1, y1, open = openTo(source, x0, y0, x1, y1)) {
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
            open,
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
      /** The whole image on a page of its size, which a device reads as it read the texture of the classic renderer. */
      apart() {
        let picture = pictures.get('apart');
        if (picture === undefined || picture.gone) {
          picture = { ...source.picture(0, 0, width, height, CLOSED), page: undefined, gone: false, apart: true };
          pictures.set('apart', picture);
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
      const image = bitmapData.source;
      let version = (bitmapData.$egret7Version | 0) + (image.$egret7Version | 0);
      if (live && isLive(image)) version = -pages.frame;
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

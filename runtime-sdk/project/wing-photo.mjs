// SPDX-License-Identifier: Apache-2.0
// Photographs of the stage. A page reads the dots of its canvas for one. A native player keeps no canvas, so what is on
// the stage is captured at once and painted here afterwards, dot by dot and as a page mixes it: by the codes of the
// colours, not by light. Every frame of the display goes on with it for a few milliseconds only, so that the game does
// not stop for it, also where scripts are not compiled. A call, and a number that is no whole one of 31 bits, are dear there.
//
// A dot is a word of four bytes, red in the lowest one, with its colour times its alpha. Two of its bytes at a time are
// multiplied by a part from 0 to 128, which leaves room for both products in 31 bits.
import {isImageData2D} from '@egret/engine';
import {numbersOf} from './wing-frame.mjs';
import {toCode, toLight} from './wing-glow.mjs';
import {boxOf, dotsOf, outlineOf, wideOf} from './wing-ground.mjs';
import {refusal} from './wing-names.mjs';

const PAIR = 0xff00ff, HALF = 0x400040, CARRY = 0x1000100, SOLID = -0x1000000, WHOLE = 128;
// A place in a picture is told in these parts of a dot, which leaves room for 32768 of them.
const FINE = 65536, FAR = 30000;
// A photograph goes on until half of the time of a frame is over, or for so many milliseconds at least. The slowest
// frames that count are those of 30 in a second.
const LEAST = 3, SLOWEST = 34;
// How many bytes of pictures it holds at once.
const HELD = 24 * 1024 * 1024;
// The effects of a page reach so many dots at most.
const REACH = 16;

const LIGHTS = Float64Array.from({length:256}, (_, i) => toLight(i / 255));
const codeOf = light => light <= 0 ? 0 : light >= 1 ? 255 : Math.round(255 * toCode(light));
/** The product of two codes, as one. */
function times(a, b) {
  const all = a * b + 128;
  return all + (all >> 8) >> 8;
}
/** Two bytes that may have gone over 255, held there. */
const heldPair = pair => pair & PAIR | (pair >>> 8 & 0x10001) * 255;

/** A dot over another one. `part` is how much there is of it, from 0 to 128. */
function over(under, dot, part) {
  let low = dot & PAIR, high = dot >>> 8 & PAIR;
  if (part < WHOLE) {
    low = low * part + HALF >>> 7 & PAIR;
    high = high * part + HALF >>> 7 & PAIR;
  }
  if (under === 0) return high << 8 | low;
  const rest = WHOLE - ((high >>> 16) + 1 >> 1);
  low += (under & PAIR) * rest + HALF >>> 7 & PAIR;
  high += (under >>> 8 & PAIR) * rest + HALF >>> 7 & PAIR;
  if (((low | high) & CARRY) !== 0) {
    low = heldPair(low);
    high = heldPair(high);
  }
  return high << 8 | low | (under >> 24 === -1 ? SOLID : 0);
}
/** A dot between two others, `part` of 128 on the way to the second. */
function between(one, two, part) {
  const rest = WHOLE - part;
  return ((one >>> 8 & PAIR) * rest + (two >>> 8 & PAIR) * part + HALF >>> 7 & PAIR) << 8 | (one & PAIR) * rest + (two & PAIR) * part + HALF >>> 7 & PAIR;
}
/** Two dots added, as light is. */
function sum(under, dot, part) {
  const low = ((dot & PAIR) * part + HALF >>> 7 & PAIR) + (under & PAIR), high = ((dot >>> 8 & PAIR) * part + HALF >>> 7 & PAIR) + (under >>> 8 & PAIR);
  return ((low | high) & CARRY) === 0 ? high << 8 | low : heldPair(high) << 8 | heldPair(low);
}
/** What the blends of a page make of a dot and `part` of another one over it. */
const mixers = {
  normal:over,
  'add-accumulate':sum,
  'add-preserve':(under, dot, part) => sum(under, dot, part) & 0xffffff | under & SOLID,
  'multiply-factor'(under, dot, part) {
    const own = over(0, dot, part), alpha = own >>> 24, rest = 255 - alpha;
    return alpha + times(under >>> 24, rest) << 24 | times(under >>> 16 & 255, (own >>> 16 & 255) + rest) << 16 |
      times(under >>> 8 & 255, (own >>> 8 & 255) + rest) << 8 | times(under & 255, (own & 255) + rest);
  },
  screen(under, dot, part) {
    const own = over(0, dot, part), alpha = own >>> 24, blue = own >>> 16 & 255, green = own >>> 8 & 255, red = own & 255;
    return alpha + times(under >>> 24, 255 - alpha) << 24 | blue + times(under >>> 16 & 255, 255 - blue) << 16 |
      green + times(under >>> 8 & 255, 255 - green) << 8 | red + times(under & 255, 255 - red);
  },
  erase:(under, dot, part) => between(under, 0, (dot >>> 24) * part + WHOLE >> 8)
};
/** How much there is of an opacity, from 0 to 128. */
const partOf = opacity => opacity <= 0 ? 0 : opacity >= 1 ? WHOLE : Math.round(WHOLE * opacity);

const WHITE = [1, 1, 1], NONE = [0, 0, 0], UNTINTED = [0, 1, 0, 1, 0, 1];
/** What a draw does to the light of its picture, for each colour: what it adds, and how much of the light is left. */
function tintOf({light, dark}, own = WHITE, ownDark = NONE) {
  const tint = [];
  for (let i = 0; i < 3; i++) {
    const span = light[i] - dark[i];
    tint.push(dark[i] + ownDark[i] * span, (own[i] - ownDark[i]) * span);
  }
  return tint;
}
const isPlainTint = tint => tint.every((value, i) => Math.abs(value - i % 2) < 1e-6);
/** The codes that a tint makes of the 256 codes of each colour, worked out as they are asked for. */
function tablesOf(tint) {
  const tables = [0, 1, 2].map(() => new Int32Array(256).fill(-1));
  return (i, code) => {
    const known = tables[i][code];
    return known >= 0 ? known : tables[i][code] = codeOf(tint[2 * i] + tint[2 * i + 1] * LIGHTS[code]);
  };
}
/** Makes dots of the words of a picture, which has its colours without their alpha. */
function dotMaker(tint) {
  const table = isPlainTint(tint) ? undefined : tablesOf(tint);
  // Many dots of a picture are like the one before them.
  let last = 0, made = 0;
  return word => {
    if (word === last) return made;
    last = word;
    const alpha = word >>> 24;
    if (alpha === 0) return made = 0;
    let red = word & 255, green = word >>> 8 & 255, blue = word >>> 16 & 255;
    if (table !== undefined) {
      red = table(0, red);
      green = table(1, green);
      blue = table(2, blue);
    }
    return made = alpha === 255 ? SOLID | blue << 16 | green << 8 | red :
      alpha << 24 | times(blue, alpha) << 16 | times(green, alpha) << 8 | times(red, alpha);
  };
}
/** The dot of one colour, of which a tint is told with the light of all white. */
const dotOfTint = tint => SOLID | codeOf(tint[4] + tint[5]) << 16 | codeOf(tint[2] + tint[3]) << 8 | codeOf(tint[0] + tint[1]);

/** Where the place `i` of a side of so many dots is looked up, as the address mode of a material says. */
const ADDRESS = {
  'clamp-to-edge':(i, size) => i < 0 ? 0 : i >= size ? size - 1 : i,
  repeat:(i, size) => i >= 0 && i < size ? i : (i % size + size) % size,
  'mirror-repeat'(i, size) {
    const at = (i % (2 * size) + 2 * size) % (2 * size);
    return at < size ? at : 2 * size - 1 - at;
  }
};

/** The first whole dot whose middle is not before a place. */
const firstDot = place => Math.ceil(place - .5 - 1e-6);
/** What of a row lies inside the slanted sides of an area: `from` and `to` are told in the list. */
function cutRow(sides, row, span) {
  for (const [across, down, start] of sides) {
    const here = down * (row + .5) + start;
    if (Math.abs(across) < 1e-12) {
      if (!(here >= 0 && here < 1)) span[1] = span[0];
      continue;
    }
    const one = -here / across, two = (1 - here) / across;
    span[0] = Math.max(span[0], firstDot(Math.min(one, two)));
    span[1] = Math.min(span[1], firstDot(Math.max(one, two)));
  }
}

/** One row of a picture that lies straight, so that one line of it, or a mix of two, is under all of the row. */
function straightRow(dots, at, end, source, u, v, du, part, mix) {
  const {isSmooth, wraps, width} = source, j = Math.floor(v), below = isSmooth ? Math.floor((v - j) * WHOLE) : 0, isWhole = mix === over && part === WHOLE;
  // Two columns are next to each other for a smooth picture. One that repeats begins again after its last one.
  const last = Math.floor(u + du * (end - at - 1)), from = wraps ? -1 : Math.max(-1, Math.min(Math.floor(u), last)), to = wraps ? width + 1 :
    Math.min(width + 1, Math.max(Math.floor(u), last) + 3);
  const upper = source.lineOf(j, from, to), lower = below === 0 ? upper : source.lineOf(j + 1, from, to), above = WHOLE - below;
  const step = Math.round(du * FINE), round = width * FINE;
  // A line has one dot more before its first one, so that a column is one further there.
  let place = Math.floor(u * FINE) + FINE, column = -9, near = 0, far = 0;
  for (; at < end; at++, place += step) {
    let i = place >> 16;
    if (i !== column) {
      while (i > width && wraps) {
        place -= round;
        column -= width;
        i -= width;
      }
      if (i === column + 1) near = far;
      else near = upper[i] === lower[i] ? upper[i] : between(upper[i], lower[i], below);
      if (isSmooth) {
        const p = upper[i + 1], q = lower[i + 1];
        far = p === q ? p : ((p >>> 8 & PAIR) * above + (q >>> 8 & PAIR) * below + HALF >>> 7 & PAIR) << 8 |
          (p & PAIR) * above + (q & PAIR) * below + HALF >>> 7 & PAIR;
      } else far = near;
      column = isSmooth ? i : -9;
    }
    let dot = near;
    if (near !== far) {
      const right = place >> 9 & 127, left = WHOLE - right;
      dot = ((near >>> 8 & PAIR) * left + (far >>> 8 & PAIR) * right + HALF >>> 7 & PAIR) << 8 |
        (near & PAIR) * left + (far & PAIR) * right + HALF >>> 7 & PAIR;
    }
    if (dot === 0) continue;
    dots[at] = isWhole && dot >> 24 === -1 ? dot : mix(dots[at], dot, part);
  }
}
/** One row of a picture that is turned. */
function turnedRow(dots, at, end, source, u, v, du, dv, part, mix) {
  const {words, dotOf, isPlain, isSmooth, across, down, first, limit, lines} = source, isOver = mix === over;
  const right = Math.round(du * FINE), under = Math.round(dv * FINE);
  let x = Math.floor(u * FINE), y = Math.floor(v * FINE);
  for (; at < end; at++, x += right, y += under) {
    const i = x >> 16, j = y >> 16;
    let dot;
    if (!isSmooth) dot = source.dotAt(i, j);
    else {
      let a, b, c, d;
      if (i >= 0 && j >= 0 && i < limit - 1 && j < lines - 1) {
        const place = first + i * across + j * down;
        a = words[place];
        b = words[place + across];
        c = words[place + down];
        d = words[place + down + across];
        if ((a | b | c | d) === 0) continue;
        if (!isPlain || (a & b & c & d) >> 24 !== -1) {
          a = dotOf(a);
          b = dotOf(b);
          c = dotOf(c);
          d = dotOf(d);
        }
      } else {
        a = source.dotAt(i, j);
        b = source.dotAt(i + 1, j);
        c = source.dotAt(i, j + 1);
        d = source.dotAt(i + 1, j + 1);
      }
      dot = a;
      if (a !== b || a !== c || a !== d) {
        const far = x >> 9 & 127, near = WHOLE - far, below = y >> 9 & 127, above = WHOLE - below;
        dot = (((a >>> 8 & PAIR) * near + (b >>> 8 & PAIR) * far + HALF >>> 7 & PAIR) * above +
          ((c >>> 8 & PAIR) * near + (d >>> 8 & PAIR) * far + HALF >>> 7 & PAIR) * below + HALF >>> 7 & PAIR) << 8 |
          ((a & PAIR) * near + (b & PAIR) * far + HALF >>> 7 & PAIR) * above +
          ((c & PAIR) * near + (d & PAIR) * far + HALF >>> 7 & PAIR) * below + HALF >>> 7 & PAIR;
      }
    }
    if (isOver && part === WHOLE && dot >> 24 === -1) dots[at] = dot;
    else if (dot !== 0) dots[at] = mix(dots[at], dot, part);
  }
}
/** One row of a colour, of which there is as much everywhere. */
function plainRow(dots, at, end, dot, part, mix) {
  if (mix === over && part === WHOLE) {
    dots.fill(dot, at, end);
    return;
  }
  let last = 0, mixed = mix(0, dot, part);
  for (; at < end; at++) {
    const under = dots[at];
    if (under !== last) {
      last = under;
      mixed = mix(under, dot, part);
    }
    dots[at] = mixed;
  }
}
/** One row of a colour, of which there is more at one end than at the other. `share` and `step` are parts of a part. */
function fadingRow(dots, at, end, dot, share, step, mix) {
  const isOver = mix === over;
  for (; at < end; at++, share += step) {
    const part = share >= WHOLE << 16 ? WHOLE : share >> 16;
    if (part <= 0) continue;
    dots[at] = isOver ? between(dots[at], dot, part) : mix(dots[at], dot, part);
  }
}
/**
 * One row of a colour that goes on to another one. It is worked out at every eighth dot, and goes on evenly from one of
 * them to the next. `share` and `step` tell how much there is of it, as in a row that fades, and `dotAt` what it is.
 */
function shadedRow(dots, at, end, dotAt, share, step, mix) {
  let one = dotAt(0);
  for (let along = 8; at < end; along += 8) {
    const two = dotAt(along);
    for (let i = 0; i < WHOLE && at < end; i += 16, at++, share += step) {
      const part = share >= WHOLE << 16 ? WHOLE : share >> 16;
      if (part > 0) dots[at] = mix(dots[at], one === two ? one : between(one, two, i), part);
    }
    one = two;
  }
}

/**
 * Paints a captured frame on `width` by `height` dots, `density` of them to a unit of the stage, and gives the words of
 * a picture. It goes on until `isLate` says that it is time for something else.
 */
export function* paintFrame({commands, materials, regions, pages, geometries}, {width, height, density}, isLate = () => false) {
  const pictures = new Map(), makers = new Map(), sources = new Map(), spare = [], span = [0, 0];
  let held = 0;
  // A page of compressed blocks has no dots to tell.
  const hasDots = page => page.compressedSource === undefined && isImageData2D(page.source);
  /** The words of a page. Those that were not asked for lately are let go of when there are many. */
  function wordsOf(image) {
    let words = pictures.get(image);
    if (words === undefined) {
      const {buffer, byteOffset, length} = dotsOf(image);
      words = new Int32Array(buffer, byteOffset, length / 4);
      held += length;
      for (const [other, {length:size}] of pictures) {
        if (held <= HELD) break;
        pictures.delete(other);
        for (const [key, source] of sources) if (source.image === other) sources.delete(key);
        held -= 4 * size;
      }
    } else pictures.delete(image);
    pictures.set(image, words);
    return words;
  }
  function makerOf(tint) {
    const key = tint.join();
    let maker = makers.get(key);
    if (maker === undefined) makers.set(key, maker = {dotOf:dotMaker(tint), isPlain:isPlainTint(tint)});
    return maker;
  }
  /** What a draw takes from a page: a region of it, or all of it, with the colours that a tint makes of them. */
  function sourceOf(region, {samplingDomain, filter, addressU, addressV}, tint) {
    const page = pages[region.pageIndex], isPage = samplingDomain === 'page', {packed, quarterTurn, trimX, trimY} = region;
    if (!hasDots(page)) return undefined;
    const image = page.source;
    const {x, y, width:wide, height:tall} = isPage ? {x:0, y:0, width:image.width, height:image.height} : packed;
    const turn = isPage ? 0 : quarterTurn, key = [region.pageIndex, x, y, wide, tall, turn, isPage, trimX, trimY, filter, addressU, addressV, ...tint].join();
    const words = wordsOf(image);
    let made = sources.get(key);
    if (made !== undefined) return made;
    const line = image.width, corner = y * line + x;
    // The first dot, and the way to the next one on the right and below, of a region that lies turned on its page.
    const [first, across, down] = [[corner, 1, line], [corner + wide - 1, line, -1], [corner + (tall - 1) * line + wide - 1, -1, -line],
      [corner + (tall - 1) * line, -line, 1]][turn];
    const columns = turn % 2 === 0 ? wide : tall, lines = turn % 2 === 0 ? tall : wide;
    const size = isPage ? {width:wide, height:tall} : {width:region.logicalWidth, height:region.logicalHeight};
    const [left, top] = isPage ? [0, 0] : [trimX, trimY], isWhole = size.width === columns && size.height === lines;
    const [column, row] = [ADDRESS[addressU], ADDRESS[addressV]];
    function columnAt(i) {
      const at = column(i, size.width) - left;
      return at >= 0 && at < columns ? at : -1;
    }
    function lineAt(j) {
      const at = row(j, size.height) - top;
      return at >= 0 && at < lines ? first + at * down : -1;
    }
    const {dotOf, isPlain} = makerOf(tint), kept = [];
    /** Tells the dots of a line from one column to another. */
    function fill({dots, place}, from, to) {
      dots.fill(0, from + 1, to + 1);
      if (place < 0) return;
      const start = Math.max(from, left), end = Math.min(to, left + columns);
      if (across === 1 && start < end) dots.set(words.subarray(place + start - left, place + end - left), start + 1);
      else for (let i = start; i < end; i++) dots[i + 1] = words[place + (i - left) * across];
      for (let i = start + 1; i <= end; i++) {
        const word = dots[i];
        if (word !== 0 && (!isPlain || word >> 24 !== -1)) dots[i] = dotOf(word);
      }
      for (const i of [-1, size.width]) if (from <= i && i < to) {
        const at = columnAt(i);
        dots[i + 1] = at < 0 ? 0 : dotOf(words[place + at * across]);
      }
    }
    /** The dots of a line, at least those of some columns. The next row asks for the same lines, so the last ones are kept. */
    function lineOf(j, from, to) {
      const place = lineAt(j), known = kept.findIndex(line => line.place === place);
      const line = known >= 0 ? kept.splice(known, 1)[0] : kept.length < 3 ? {dots:new Int32Array(size.width + 2)} : kept.shift();
      if (known < 0) Object.assign(line, {place, from, to:from});
      if (from < line.from) {
        fill(line, from, line.from);
        line.from = from;
      }
      if (to > line.to) {
        fill(line, line.to, to);
        line.to = to;
      }
      kept.push(line);
      return line.dots;
    }
    made = {image, words, dotOf, isPlain, isSmooth:filter !== 'nearest', across, down, first, width:size.width, height:size.height, lineOf,
      isRepeating:addressU !== 'clamp-to-edge' || addressV !== 'clamp-to-edge', wraps:addressU === 'repeat',
      // As far as these a dot is there without a look at the edges.
      limit:isWhole ? columns : 0, lines:isWhole ? lines : 0,
      dotAt(i, j) {
        const place = lineAt(j), at = columnAt(i);
        return place < 0 || at < 0 ? 0 : dotOf(words[place + at * across]);
      }};
    sources.set(key, made);
    return made;
  }

  const layerOf = () => {
    const layer = spare.pop() ?? {dots:new Int32Array(width * height)};
    return Object.assign(layer, {left:width, top:height, right:0, bottom:0});
  };
  /** Tells a layer that something is drawn in this area of it. */
  function mark(layer, {left, top, right, bottom}) {
    layer.left = Math.min(layer.left, left);
    layer.top = Math.min(layer.top, top);
    layer.right = Math.max(layer.right, right);
    layer.bottom = Math.max(layer.bottom, bottom);
  }
  /** The dots that are inside all of these rectangles: a box, and the sides of those that do not lie straight. */
  function areaOf(places) {
    const area = {left:0, top:0, right:width, bottom:height, sides:[]};
    for (const {matrix, rect} of places) {
      const {a, b, c, d, tx, ty} = matrix, size = (a * d - b * c) * density;
      if (!(Math.abs(size) > 1e-12 && rect.width > 0 && rect.height > 0)) return undefined;
      const box = boxOf(matrix, rect);
      area.left = Math.max(area.left, firstDot(box.left * density));
      area.right = Math.min(area.right, firstDot(box.right * density));
      area.top = Math.max(area.top, firstDot(box.top * density));
      area.bottom = Math.min(area.bottom, firstDot(box.bottom * density));
      if (Math.min(Math.abs(b) + Math.abs(c), Math.abs(a) + Math.abs(d)) > 1e-9) area.sides.push(
        [d / size / rect.width, -c / size / rect.width, ((c * ty - d * tx) / size * density - rect.x) / rect.width],
        [-b / size / rect.height, a / size / rect.height, ((b * tx - a * ty) / size * density - rect.y) / rect.height]);
    }
    return area.left < area.right && area.top < area.bottom ? area : undefined;
  }
  /** What there is of a row of an area, in `span`. */
  function rowOf({left, right, sides}, row) {
    span[0] = left;
    span[1] = right;
    if (sides.length > 0) cutRow(sides, row, span);
    return span[0] < span[1];
  }
  /** Paints a part of a row with a picture. `u` and `v` tell the place in it under the middle of the first dot. */
  function pictureRow(dots, row, from, to, source, u, v, du, dv, part, mix) {
    const at = row * width + from, end = row * width + to, count = to - from;
    if (source.isRepeating) {
      u -= Math.floor(u / (2 * source.width)) * 2 * source.width;
      v -= Math.floor(v / (2 * source.height)) * 2 * source.height;
    }
    if (Math.abs(u) + Math.abs(du) * count > FAR || Math.abs(v) + Math.abs(dv) * count > FAR) {
      // Far beside the picture there is only its edge. What repeats so often has no dots to tell apart.
      for (let i = 0; i < count; i++) {
        const dot = source.dotAt(Math.floor(u + i * du), Math.floor(v + i * dv));
        if (dot !== 0) dots[at + i] = mix(dots[at + i], dot, part);
      }
      return;
    }
    const last = u + du * count, isInside = source.wraps ? du > 0 : Math.min(u, last) >= -1 && Math.max(u, last) < source.width;
    if (isInside && Math.abs(dv) * count < 1 / WHOLE) straightRow(dots, at, end, source, u, v, du, part, mix);
    else turnedRow(dots, at, end, source, u, v, du, dv, part, mix);
  }

  function* drawRectangle(layer, {matrix, rect, clips, opacity, fillColor, fillAlpha}, material) {
    const area = areaOf([{matrix, rect}, ...clips]), part = partOf(opacity * fillAlpha * material.light[3]);
    if (area === undefined || part === 0) return;
    const table = tablesOf(tintOf(material)), mix = mixers[material.blend];
    const dot = SOLID | table(2, fillColor & 255) << 16 | table(1, fillColor >>> 8 & 255) << 8 | table(0, fillColor >>> 16 & 255);
    mark(layer, area);
    for (let row = area.top; row < area.bottom; row++) {
      if (rowOf(area, row)) plainRow(layer.dots, row * width + span[0], row * width + span[1], dot, part, mix);
      if (isLate()) yield;
    }
  }
  function* drawPicture(layer, {matrix, rect, clips, opacity, regionIndex}, material) {
    const area = areaOf([{matrix, rect}, ...clips]), part = partOf(opacity * material.light[3]), region = regions[regionIndex];
    if (area === undefined || part === 0) return;
    const tint = tintOf(material), mix = mixers[material.blend];
    mark(layer, area);
    const {a, b, c, d, tx, ty} = matrix, size = a * d - b * c, isBuiltin = pages[region.pageIndex].builtin !== undefined;
    const source = isBuiltin ? undefined : sourceOf(region, material, tint);
    if (source === undefined && !isBuiltin) return;
    for (let row = area.top; row < area.bottom; row++) {
      if (rowOf(area, row)) {
        const [from, to] = span;
        if (isBuiltin) plainRow(layer.dots, row * width + from, row * width + to, dotOfTint(tint), part, mix);
        else {
          const wide = source.width / rect.width, tall = source.height / rect.height, shift = source.isSmooth ? .5 : 0;
          const x = (from + .5) / density - tx, y = (row + .5) / density - ty;
          pictureRow(layer.dots, row, from, to, source, ((d * x - c * y) / size - rect.x) * wide - shift, ((a * y - b * x) / size - rect.y) * tall - shift,
            d / size * wide / density, -b / size * tall / density, part, mix);
        }
      }
      if (isLate()) yield;
    }
  }

  /**
   * One row of a mesh with a picture whose corners do not have the same colours. All of it is worked out for each dot:
   * `value` has the place in the picture, the light with its alpha and the dark, and `step` how they go on.
   */
  function variedRow(dots, at, end, source, {light, dark}, opacity, mix, value, step) {
    let [u, v, red, green, blue, alpha, darkRed, darkGreen, darkBlue] = value;
    const own = [0, 0, 0], shift = source.isSmooth ? .5 : 0, share = opacity * light[3];
    for (; at < end; at++) {
      const part = partOf(share * alpha);
      let word = 0;
      if (part > 0) {
        const x = Math.floor(u - shift), y = Math.floor(v - shift);
        word = source.dotAt(x, y);
        if (shift > 0) {
          const right = partOf(u - shift - x);
          word = between(between(word, source.dotAt(x + 1, y), right), between(source.dotAt(x, y + 1), source.dotAt(x + 1, y + 1), right), partOf(v - shift - y));
        }
      }
      const cover = word >>> 24;
      if (cover > 0) {
        for (let i = 0; i < 3; i++) {
          const code = Math.min(255, Math.round((word >>> 8 * i & 255) * 255 / cover)), lit = LIGHTS[code];
          const all = i === 0 ? lit * red + (1 - lit) * darkRed : i === 1 ? lit * green + (1 - lit) * darkGreen : lit * blue + (1 - lit) * darkBlue;
          own[i] = times(codeOf(all * light[i] + (1 - all) * dark[i]), cover);
        }
        dots[at] = mix(dots[at], cover << 24 | own[2] << 16 | own[1] << 8 | own[0], part);
      }
      u += step[0];
      v += step[1];
      red += step[2];
      green += step[3];
      blue += step[4];
      alpha += step[5];
      darkRed += step[6];
      darkGreen += step[7];
      darkBlue += step[8];
    }
  }
  function* drawMesh(layer, {matrix, clips, opacity, regionIndex, geometryIndex}, material) {
    const mesh = numbersOf(geometries[geometryIndex]), region = regions[regionIndex], isBuiltin = pages[region.pageIndex].builtin !== undefined;
    const bounds = areaOf([{matrix, rect:outlineOf(mesh)}]), room = areaOf(clips), share = opacity * material.light[3];
    if (bounds === undefined || room === undefined || partOf(share) === 0) return;
    const area = {sides:room.sides, left:Math.max(room.left, bounds.left), right:Math.min(room.right, bounds.right),
      top:Math.max(room.top, bounds.top), bottom:Math.min(room.bottom, bounds.bottom)};
    if (area.left >= area.right || area.top >= area.bottom) return;
    mark(layer, area);
    const {a, b, c, d, tx, ty} = matrix, mix = mixers[material.blend], {dots} = layer;
    const {indices, vertexCount, darkColors} = mesh, p = wideOf(mesh.positions), uvs = wideOf(mesh.uvs), light = wideOf(mesh.lightColors);
    const x = new Float64Array(vertexCount), y = new Float64Array(vertexCount);
    for (let i = 0; i < vertexCount; i++) {
      x[i] = (a * p[2 * i] + c * p[2 * i + 1] + tx) * density;
      y[i] = (b * p[2 * i] + d * p[2 * i + 1] + ty) * density;
    }
    const isAbove = (i, j) => y[i] < y[j] || y[i] === y[j] && x[i] < x[j];
    const isSame = (i, j) => light[4 * i] === light[4 * j] && light[4 * i + 1] === light[4 * j + 1] && light[4 * i + 2] === light[4 * j + 2] &&
      (darkColors === undefined || darkColors[3 * i] === darkColors[3 * j] && darkColors[3 * i + 1] === darkColors[3 * j + 1] &&
        darkColors[3 * i + 2] === darkColors[3 * j + 2]);
    // The corner whose colour was asked for last, with what is drawn in it. Many corners have one colour.
    let known = -1, dot = 0, source;
    for (let i = 0; i < indices.length; i += 3) {
      if (i % 192 === 0 && isLate()) yield;
      // The corners from the top down, so that two triangles find the same dots along a side that they share.
      let one = indices[i], two = indices[i + 1], three = indices[i + 2], other;
      if (isAbove(two, one)) { other = one; one = two; two = other; }
      if (isAbove(three, two)) { other = two; two = three; three = other; }
      if (isAbove(two, one)) { other = one; one = two; two = other; }
      const start = Math.max(area.top, firstDot(y[one])), end = Math.min(area.bottom, firstDot(y[three]));
      if (start >= end) continue;
      const u = x[two] - x[one], v = y[two] - y[one], s = x[three] - x[one], t = y[three] - y[one], size = u * t - s * v;
      if (size === 0) continue;
      const first = light[4 * one + 3], second = light[4 * two + 3], third = light[4 * three + 3], isEven = first === second && first === third;
      if (isEven && first === 0) continue;
      const isSimple = isSame(one, two) && isSame(one, three) && (isEven || isBuiltin);
      if (!isSimple) {
        known = -1;
        source = isBuiltin ? undefined : sourceOf(region, material, UNTINTED);
      } else if (known < 0 || !isSame(one, known)) {
        known = one;
        const tint = tintOf(material, light.slice(4 * one, 4 * one + 3), darkColors?.slice(3 * one, 3 * one + 3));
        if (isBuiltin) dot = dotOfTint(tint);
        else source = sourceOf(region, material, tint);
      }
      if (source === undefined && !isBuiltin) return;
      const long = s / t, upper = v > 0 ? u / v : 0, lower = t > v ? (s - u) / (t - v) : 0;
      // The values of the corners, each with the way that it goes on from the first of them, to the right and down.
      const values = [], tell = (e, f, g) => values.push(e, ((f - e) * t - (g - e) * v) / size, ((g - e) * u - (f - e) * s) / size);
      if (isBuiltin && isSimple) tell(first, second, third);
      else {
        for (let j = 0; j < 2; j++) {
          const side = source === undefined ? 1 : j === 0 ? source.width : source.height;
          tell(side * uvs[2 * one + j], side * uvs[2 * two + j], side * uvs[2 * three + j]);
        }
        if (!isSimple) {
          for (let j = 0; j < 4; j++) tell(light[4 * one + j], light[4 * two + j], light[4 * three + j]);
          for (let j = 0; j < 3; j++) tell(...[one, two, three].map(corner => darkColors?.[3 * corner + j] ?? 0));
        }
      }
      for (let row = start; row < end; row++) {
        const below = row + .5 - y[one], from = x[one] + below * long, to = below < v ? x[one] + below * upper : x[two] + (below - v) * lower;
        const left = firstDot(Math.min(from, to)), right = firstDot(Math.max(from, to));
        if (left < right && rowOf(area, row) && Math.max(span[0], left) < Math.min(span[1], right)) {
          const begin = Math.max(span[0], left), stop = Math.min(span[1], right), at = row * width + begin, along = begin + .5 - x[one];
          const here = j => values[3 * j] + values[3 * j + 1] * along + values[3 * j + 2] * below;
          if (isBuiltin && isEven && isSimple) plainRow(dots, at, at + stop - begin, dot, partOf(first * share), mix);
          else if (isBuiltin) {
            const alpha = isSimple ? 0 : 5, much = Math.floor(WHOLE * FINE * share * here(alpha) + FINE / 2), goesOn = Math.trunc(WHOLE * FINE * share * values[3 * alpha + 1]);
            if (isSimple) fadingRow(dots, at, at + stop - begin, dot, much, goesOn, mix);
            else {
              const colourAt = along => [2, 3, 4].map(j => here(j) + along * values[3 * j + 1]);
              shadedRow(dots, at, at + stop - begin, along => dotOfTint(tintOf(material, colourAt(along))), much, goesOn, mix);
            }
          } else if (isSimple) {
            const shift = source.isSmooth ? .5 : 0;
            pictureRow(dots, row, begin, stop, source, here(0) - shift, here(1) - shift, values[1], values[4], partOf(first * share), mix);
          } else {
            const all = Array.from({length:9}, (_, j) => j);
            variedRow(dots, at, at + stop - begin, source, material, opacity, mix, all.map(here), all.map(j => values[3 * j + 1]));
          }
        }
        if (isLate()) yield;
      }
    }
  }

  /** An area with so many dots more on each side. */
  const grown = ({left, top, right, bottom}, by) => ({left:Math.max(0, left - by), top:Math.max(0, top - by), right:Math.min(width, right + by),
    bottom:Math.min(height, bottom + by)});
  function release(layer) {
    layer.dots.fill(0);
    spare.push(layer);
  }
  /**
   * What an area of a layer has around each dot, along the rows and then down the columns, as far as `radius`: the mean of
   * the dots, or, for `isMost`, the largest alpha. It is in a layer of its own, which is to be released.
   */
  function* spread(layer, {left, top, right, bottom}, radius, isMost = false) {
    const held = [layerOf(), layerOf()], count = 2 * radius + 1, share = Math.ceil(FINE / count);
    for (const isDown of [false, true]) {
      const from = isDown ? held[0].dots : layer.dots, to = held[isDown ? 1 : 0].dots;
      const [first, last, start, end, step, side, limit] = isDown ? [left, right, top, bottom, width, 1, height] : [top, bottom, left, right, 1, width, width];
      for (let line = first; line < last; line++) {
        const base = line * side;
        let low = 0, high = 0;
        if (isMost) for (let i = start; i < end; i++) {
          let most = 0;
          for (let j = Math.max(0, i - radius), stop = Math.min(limit - 1, i + radius); j <= stop && most < 255; j++) {
            const alpha = from[base + j * step] >>> 24;
            if (alpha > most) most = alpha;
          }
          if (most > 0) to[base + i * step] = most << 24;
        } else {
          for (let i = Math.max(0, start - radius); i < Math.min(limit, start + radius); i++) {
            const dot = from[base + i * step];
            low += dot & PAIR;
            high += dot >>> 8 & PAIR;
          }
          for (let i = start; i < end; i++) {
            const next = i + radius < limit ? from[base + (i + radius) * step] : 0;
            low += next & PAIR;
            high += next >>> 8 & PAIR;
            if (high !== 0) to[base + i * step] = ((high >>> 16) * share >>> 16) << 24 | ((low >>> 16) * share >>> 16) << 16 |
              ((high & 0xffff) * share >>> 16) << 8 | (low & 0xffff) * share >>> 16;
            const past = i >= radius ? from[base + (i - radius) * step] : 0;
            low -= past & PAIR;
            high -= past >>> 8 & PAIR;
          }
        }
        if (isLate()) yield;
      }
    }
    release(held[0]);
    return held[1];
  }
  /** The dot of a group after a matrix of twenty numbers, which works on the codes of a colour without its alpha. */
  function recoloured(dot, m) {
    const alpha = dot >>> 24, codes = [0, 8, 16].map(shift => alpha === 0 ? 0 : Math.min(255, (dot >>> shift & 255) * 255 / alpha));
    const [red, green, blue, all] = [0, 5, 10, 15].map(row =>
      Math.max(0, Math.min(255, Math.round(m[row] * codes[0] + m[row + 1] * codes[1] + m[row + 2] * codes[2] + m[row + 3] * alpha + m[row + 4]))));
    return all << 24 | times(blue, all) << 16 | times(green, all) << 8 | times(red, all);
  }
  /** A dot of a group with its glow, of which there is `amount` around it. */
  function lit(dot, amount, {kind, color, alpha, strength, inner, knockout}) {
    const cover = dot >>> 24, glow = SOLID | (color & 255) << 16 | color & 0xff00 | color >>> 16;
    const own = partOf(alpha * Math.min(1, inner ? (1 - amount / 255) * strength : kind === 'outline' ? amount / 255 : amount / 255 * strength));
    if (inner) {
      const inside = over(0, glow, partOf(cover / 255));
      return knockout ? over(0, inside, own) : between(dot, inside, own);
    }
    const around = over(0, glow, own);
    return knockout ? over(0, around, partOf(1 - cover / 255)) : over(around, dot, WHOLE);
  }
  /** Puts a group on what is under it, with its effect, inside its mask and its clips. */
  function* compose(group, {blurRadius, colorMatrix, glow, maskPageIndex, maskRect, matrix, clips}, under) {
    const mask = pages[maskPageIndex], image = mask !== undefined && hasDots(mask) ? mask.source : undefined;
    const area = areaOf(image === undefined ? clips : [...clips, {matrix, rect:maskRect}]);
    // A matrix may give alpha to what has none.
    const isFilled = colorMatrix !== undefined && colorMatrix[19] > 0;
    if (area === undefined || !isFilled && group.left >= group.right) return;
    let box = isFilled ? grown(group, width + height) : group, soft, halo;
    if (blurRadius > 0) {
      const radius = Math.min(REACH, Math.ceil(blurRadius * density));
      box = grown(box, radius);
      soft = yield* spread(group, box, radius);
    }
    const {dots} = soft ?? group;
    let right = 0, down = 0;
    if (glow !== undefined) {
      const isMost = glow.kind === 'outline', radius = Math.min(REACH, isMost ? Math.max(1, Math.round(glow.spread * density)) : Math.ceil(glow.spread * density));
      right = Math.round(glow.offsetX * density);
      down = Math.round(glow.offsetY * density);
      box = grown(box, radius);
      halo = yield* spread(soft ?? group, box, radius, isMost);
      box = grown(box, Math.max(Math.abs(right), Math.abs(down)));
    }
    const seen = {sides:area.sides, left:Math.max(area.left, box.left), top:Math.max(area.top, box.top), right:Math.min(area.right, box.right),
      bottom:Math.min(area.bottom, box.bottom)};
    if (seen.left < seen.right && seen.top < seen.bottom) {
      mark(under, seen);
      const {a, b, c, d, tx, ty} = matrix, size = a * d - b * c, words = image === undefined ? undefined : wordsOf(image);
      let last = 0, made = colorMatrix === undefined ? 0 : recoloured(0, colorMatrix);
      for (let row = seen.top; row < seen.bottom; row++) {
        if (rowOf(seen, row)) for (let column = span[0], end = span[1]; column < end; column++) {
          const at = row * width + column;
          let dot = dots[at], part = WHOLE;
          if (colorMatrix !== undefined) {
            if (dot !== last) made = recoloured(last = dot, colorMatrix);
            dot = made;
          }
          if (halo !== undefined) {
            const x = column - right, y = row - down;
            dot = lit(dot, x >= 0 && y >= 0 && x < width && y < height ? halo.dots[y * width + x] >>> 24 : 0, glow);
          }
          if (dot === 0) continue;
          if (words !== undefined) {
            const x = (column + .5) / density - tx, y = (row + .5) / density - ty;
            const i = Math.floor(((d * x - c * y) / size - maskRect.x) / maskRect.width * image.width);
            const j = Math.floor(((a * y - b * x) / size - maskRect.y) / maskRect.height * image.height);
            part = (words[Math.max(0, Math.min(image.height - 1, j)) * image.width + Math.max(0, Math.min(image.width - 1, i))] >>> 24) + 1 >> 1;
          }
          if (part > 0) under.dots[at] = over(under.dots[at], dot, part);
        }
        if (isLate()) yield;
      }
    }
    if (soft !== undefined) release(soft);
    if (halo !== undefined) release(halo);
  }

  const draws = {rect:drawRectangle, image:drawPicture, mesh:drawMesh}, groups = [];
  let layer = layerOf();
  for (const command of commands) {
    const {kind, reason} = command;
    if (reason === 'effect-enter') {
      groups.push({effect:command.effect, under:layer});
      layer = layerOf();
    } else if (reason === 'effect-exit') {
      const {effect, under} = groups.pop();
      yield* compose(layer, effect, under);
      release(layer);
      layer = under;
    } else if (kind !== 'barrier') yield* draws[kind](layer, command, materials[command.materialIndex]);
    if (isLate()) yield;
  }
  // A picture has its colours without their alpha.
  const {dots} = layer;
  for (let row = 0; row < height; row++) {
    for (let at = row * width, end = at + width; at < end; at++) {
      const dot = dots[at];
      if (dot >> 24 === -1 || dot === 0) continue;
      const alpha = dot >>> 24;
      const part = shift => Math.min(255, Math.round((dot >>> shift & 255) * 255 / alpha)) << shift;
      dots[at] = alpha === 0 ? 0 : alpha << 24 | part(16) | part(8) | part(0);
    }
    if (isLate()) yield;
  }
  return dots;
}

/**
 * The photographs of a game. `capture` gives what is on its stage as a frame, `createCanvas` one of the canvases that a
 * game paints on, and `now` the time in milliseconds.
 */
export function wingPhotos({capture, createCanvas, now = () => performance.now()}) {
  const waiting = [];
  let usual = 1000 / 60;
  return {
    /** Captures the stage at once, and gives a canvas with it when it is painted. */
    take({width, height, density}) {
      const canvas = createCanvas(width, height), frame = capture({width:width / density, height:height / density, clearAlpha:0});
      return new Promise((resolve, reject) => {
        let end = 0;
        const painting = paintFrame(frame, {width, height, density}, () => now() >= end);
        waiting.push({reject, goOn(until) {
          end = until;
          const {done, value} = painting.next();
          if (!done) return false;
          canvas.data.set(new Uint8Array(value.buffer, value.byteOffset, value.byteLength));
          // All of its dots in a text would take longer than a frame, and a player has nowhere to save a picture.
          canvas.toDataURL = () => { throw refusal('A file of a photograph', 'the player saves no pictures', 'game.browser.textureFromCanvas() shows it'); };
          resolve(canvas);
          return true;
        }});
      });
    },
    /**
     * Goes on with the first one that is not ready. The frame `began` at this time, `interval` after the one before it,
     * and what the game has taken of it since then is not left for a photograph.
     */
    work(began, interval) {
      if (waiting.length === 0) {
        // Only the frames without a photograph tell how fast they come.
        if (interval > 0) usual += (Math.min(interval, SLOWEST) - usual) / 8;
        return;
      }
      const [{goOn, reject}] = waiting;
      try { if (goOn(Math.max(now() + LEAST, began + usual / 2))) waiting.shift(); }
      catch (error) {
        waiting.shift();
        reject(error);
      }
    },
    dispose(reason) {
      for (const {reject} of waiting.splice(0)) reject(reason);
    }
  };
}

// SPDX-License-Identifier: Apache-2.0
// Shapes as pictures. A page gives the corners of a shape to the graphics card once and draws them from there. The
// packet of a native player has the corners of all shapes in every frame, up to a size, and a map with hundreds of soft
// lines and dots is several times larger. So the shapes for which a frame has no room are painted into pages here, once
// and as finely as the player shows them, and drawn from there: a picture takes as much of the packet as a rectangle.
import {copyImageData2DPixels, createImageData2D} from '@egret/engine';
import {toCode, toLight} from './wing-glow.mjs';
import {outlineOf} from './wing-ground.mjs';

// The side of a page of shapes, and how many pages there are where nobody tells: 16 MiB.
const EDGE = 1024, PAGES = 4;
// What a picture takes of the packet besides what every mesh does, what each other part of it takes where it is wider or
// higher than a page, and what a shape has to spare for it at least.
const PICTURE = 16, PART = 96, LEAST = 64;
// Panels grow to their size when they open, and most games draw their shapes for that size. A shape that is painted on
// the way there is painted for it.
const GROWING = {least:.5, most:1.12};
// How far from the size at which it is seen a shape may have been painted, and after how many frames of one size it is
// painted again.
const NEAR = .02, STILL = 6;
// How many frames a page stays that none of them draws from.
const UNSEEN = 120;

let codes, lights;
/** A dot over another one: the light of three colours that covers a part of it. Both are words of four bytes. */
function over(under, red, green, blue, part) {
  codes ??= Uint8Array.from({length:4096}, (_, i) => Math.round(255 * toCode(i / 4095)));
  const before = (under >>> 24) / 255 * (1 - part), all = before + part;
  if (all === 0) return 0;
  if (before > 0) {
    lights ??= Float32Array.from({length:256}, (_, i) => toLight(i / 255));
    red = (red * part + lights[under & 255] * before) / all;
    green = (green * part + lights[under >>> 8 & 255] * before) / all;
    blue = (blue * part + lights[under >>> 16 & 255] * before) / all;
  }
  return (255 * all + .5 | 0) << 24 | codes[4095 * blue + .5 | 0] << 16 | codes[4095 * green + .5 | 0] << 8 | codes[4095 * red + .5 | 0];
}
const within = value => value <= 0 ? 0 : value >= 1 ? 1 : value;
const partOf = value => value <= 0 ? 0 : value >= 1 ? 255 : 255 * value + .5 | 0;
const codeOf = light => Math.round(255 * toCode(light));

/**
 * Paints a part of a mesh into a page of dots, one triangle over the other. `across` and `down` are the dots of a unit,
 * `left` and `top` the first ones of the part, which go to a place of the page. Phones run this without a compiler for
 * it, where every step of a triangle and every call counts: a triangle that has no dot here is left before the rest.
 */
function paint({positions:p, indices, lightColors:light, vertexCount}, {across, down}, {left, top, width, height}, dots, toX, toY) {
  const x = new Float64Array(vertexCount), y = new Float64Array(vertexCount), right = toX + width, bottom = toY + height;
  for (let i = 0; i < vertexCount; i++) {
    x[i] = p[2 * i] * across - left + toX;
    y[i] = p[2 * i + 1] * down - top + toY;
  }
  // The colour of the last corner whose colour was asked for. Many have one.
  let red = -1, green = -1, blue = -1, word = 0;
  for (let i = 0, count = indices.length; i < count; i += 3) {
    let a = indices[i], b = indices[i + 1], c = indices[i + 2], ax = x[a], bx = x[b], cx = x[c], other;
    // Most triangles of a shape that is wider than a page are in the other parts of it.
    if (ax <= toX ? bx <= toX && cx <= toX : ax >= right && bx >= right && cx >= right) continue;
    let ay = y[a], by = y[b], cy = y[c];
    // The corners from the top down, so that two triangles find the same dots along a side that they share. Neither
    // leaves one out there, and none is painted twice.
    if (by < ay || (by === ay && bx < ax)) {
      other = a; a = b; b = other;
      other = ax; ax = bx; bx = other;
      other = ay; ay = by; by = other;
    }
    if (cy < by || (cy === by && cx < bx)) {
      other = b; b = c; c = other;
      other = bx; bx = cx; cx = other;
      other = by; by = cy; cy = other;
      if (by < ay || (by === ay && bx < ax)) {
        other = a; a = b; b = other;
        other = ax; ax = bx; bx = other;
        other = ay; ay = by; by = other;
      }
    }
    let row = ay <= toY ? toY : Math.ceil(ay - .5);
    const last = cy >= bottom ? bottom : Math.ceil(cy - .5);
    if (row >= last) continue;
    const u = bx - ax, v = by - ay, s = cx - ax, t = cy - ay, area = u * t - s * v;
    if (area === 0) continue;
    const j = 4 * a, k = 4 * b, l = 4 * c, first = light[j + 3], second = light[k + 3] - first, third = light[l + 3] - first;
    const isFlat = second === 0 && third === 0;
    if (isFlat && first === 0) continue;
    const isPlain = light[j] === light[k] && light[j] === light[l] && light[j + 1] === light[k + 1] && light[j + 1] === light[l + 1] &&
      light[j + 2] === light[k + 2] && light[j + 2] === light[l + 2];
    if (isPlain && (light[j] !== red || light[j + 1] !== green || light[j + 2] !== blue)) {
      red = light[j];
      green = light[j + 1];
      blue = light[j + 2];
      word = codeOf(blue) << 16 | codeOf(green) << 8 | codeOf(red);
    }
    // How a value of the corners goes on from the first of them, to the right and down.
    const step = (second * t - third * v) / area, drop = (third * u - second * s) / area;
    const long = s / t, upper = v > 0 ? u / v : 0, lower = t > v ? (s - u) / (t - v) : 0;
    const whole = isPlain && isFlat ? partOf(first) << 24 | word : 0;
    for (; row < last; row++) {
      const below = row + .5 - ay, one = ax + below * long, two = below < v ? ax + below * upper : bx + (below - v) * lower;
      const start = one < two ? one : two, stop = one < two ? two : one;
      const from = start <= toX ? toX : Math.ceil(start - .5), to = stop >= right ? right : Math.ceil(stop - .5);
      if (from >= to) continue;
      let at = row * EDGE + from;
      const end = row * EDGE + to;
      if (whole !== 0) {
        if (first === 1) dots.fill(whole, at, end);
        else for (; at < end; at++) {
          const under = dots[at];
          dots[at] = under === 0 ? whole : over(under, red, green, blue, first);
        }
        continue;
      }
      let along = from + .5 - ax, opacity = first + step * along + drop * below;
      if (isPlain) for (; at < end; at++, opacity += step) {
        const under = dots[at], part = opacity <= 0 ? 0 : opacity >= 1 ? 1 : opacity;
        dots[at] = under === 0 ? (255 * part + .5 | 0) << 24 | word : over(under, red, green, blue, part);
      } else for (; at < end; at++, along++, opacity += step) {
        const f = (along * t - below * s) / area, g = (below * u - along * v) / area, e = 1 - f - g;
        dots[at] = over(dots[at], within(e * light[j] + f * light[k] + g * light[l]), within(e * light[j + 1] + f * light[k + 1] + g * light[l + 1]),
          within(e * light[j + 2] + f * light[k + 2] + g * light[l + 2]), within(opacity));
      }
    }
  }
}
/** The dots that a shape takes in a page at a size, with an empty one on each side, and its first dot. */
function lookOf({x, y, width, height}, across, down, right, under) {
  const left = Math.floor(x * across + right) - 1, top = Math.floor(y * down + under) - 1;
  return {across, down, left:left - right, top:top - under, width:Math.ceil((x + width) * across + right) + 1 - left,
    height:Math.ceil((y + height) * down + under) + 1 - top};
}
/** The parts of such a look, which lie beside each other, each no wider and no higher than a page. Most looks are one. */
function partsOf({left, top, width, height}) {
  const parts = [];
  for (let y = 0; y < height; y += EDGE) for (let x = 0; x < width; x += EDGE)
    parts.push({left:left + x, top:top + y, width:Math.min(EDGE, width - x), height:Math.min(EDGE, height - y)});
  return parts;
}
const smooth = new WeakMap();
/** The material of a shape for its picture. */
function picturesque(material) {
  if (material.filter === 'linear' && material.magFilter === 'linear' && material.minFilter === 'linear' &&
      material.samplingDomain === 'region') return material;
  if (!smooth.has(material)) smooth.set(material, Object.freeze({...material, filter:'linear', magFilter:'linear', minFilter:'linear',
    samplingDomain:'region', regionIsolation:'bounded'}));
  return smooth.get(material);
}

/**
 * The pictures of the shapes of a game. `publish` puts an image in a page of the player, or gives nothing when none is
 * free, `hasRoom` tells whether the player holds so many bytes of these with the pictures of the frame, `density` is its
 * dots in a unit, and `most` how many pages there may be.
 */
export function wingBakes({publish, hasRoom, density, most = PAGES}) {
  // What is known of a shape: the first frame that had it and the last one, for how many it was as large as it is, and
  // its picture.
  const known = new WeakMap(), pages = new Set();
  let retired = [], given = [], serial = 0;

  function isShape(frame, {kind, materialIndex, regionIndex, shader}) {
    if (kind !== 'mesh' || shader !== undefined || frame.pages[frame.regions[regionIndex].pageIndex].builtin !== 'solid-white') return false;
    const {blend, dark} = frame.materials[materialIndex];
    // What two triangles of a shape erase one after the other is what their opacities cover together.
    return (blend === 'normal' || blend === 'erase') && dark[0] === 0 && dark[1] === 0 && dark[2] === 0;
  }
  /** The picture of a shape, as long as the pages of all its parts are there. */
  function pictureOf(mesh) {
    const picture = known.get(mesh)?.picture;
    return picture?.parts.every(({page}) => pages.has(page)) ? picture : undefined;
  }
  /** Sees which shapes a frame has, to tell what stays from what the game draws anew each time. */
  function look(frame) {
    serial++;
    for (const command of frame.commands) {
      if (command.kind !== 'mesh') continue;
      const mesh = frame.geometries[command.geometryIndex];
      if (!known.has(mesh)) known.set(mesh, {since:serial, seen:0, still:0, across:0, down:0, picture:undefined});
    }
  }

  /**
   * The shapes of a frame for which a picture spares something, those first that spare most for their size. `isNew` tells
   * that there are others, which no frame had before. They are among the shapes where `takesNew` tells so.
   */
  function shapesOf(frame, cornersOf, takesNew = false) {
    const all = new Map(), list = [];
    let isNew = false, isMoving = false;
    for (const command of frame.commands) {
      if (!isShape(frame, command)) continue;
      const mesh = frame.geometries[command.geometryIndex], spared = cornersOf(mesh) - PICTURE;
      if (spared < LEAST) continue;
      const {a, b, c, d, tx, ty} = command.matrix, across = Math.hypot(a, b) * density, down = Math.hypot(c, d) * density;
      if (across === 0 || down === 0) continue;
      let shape = all.get(mesh);
      if (shape === undefined) all.set(mesh, shape = {mesh, spared:0, uses:0, across:0, down:0, right:0, under:0});
      shape.spared += spared;
      shape.uses++;
      // What stands upright is painted dot for dot as it lies on the stage.
      const isUpright = b === 0 && c === 0;
      if (across > shape.across) {
        shape.across = across;
        shape.right = isUpright && a > 0 ? tx * density % 1 : 0;
      }
      if (down > shape.down) {
        shape.down = down;
        shape.under = isUpright && d > 0 ? ty * density % 1 : 0;
      }
    }
    for (const {mesh, across, down} of all.values()) {
      const about = known.get(mesh), wasSeen = about.seen === serial - 1;
      const isSame = wasSeen && Math.abs(across - about.across) + Math.abs(down - about.down) < 1e-4 * across;
      if (wasSeen && !isSame) isMoving = true;
      about.still = isSame ? about.still + 1 : 0;
      about.seen = serial;
      about.across = across;
      about.down = down;
    }
    for (const {mesh, spared:most, uses, across, down, right, under} of all.values()) {
      const about = known.get(mesh), picture = pictureOf(mesh), size = across / density;
      if (about.since === serial) {
        isNew = true;
        if (!takesNew) continue;
      }
      const isWrong = picture !== undefined && about.still > 0 && about.still % STILL === 0 &&
        Math.max(Math.abs(across / picture.across - 1), Math.abs(down / picture.down - 1)) > NEAR;
      // One that has come to rest has its own size from then on, whatever else still grows.
      const isGrowing = isMoving && !isWrong && Math.abs(across - down) < 1e-4 * across && size > GROWING.least && size < GROWING.most;
      const look = isGrowing ? lookOf(outlineOf(mesh), density, density, 0, 0) : lookOf(outlineOf(mesh), across, down, right, under);
      const {width, height} = look, spared = most - PART * uses * (Math.ceil(width / EDGE) * Math.ceil(height / EDGE) - 1);
      // One that covers more than a page would leave no room to the others, which spare more for their size.
      if (spared < LEAST || width * height > EDGE * EDGE || mesh.darkColors?.some(value => value !== 0)) continue;
      list.push({mesh, about, look, spared, isWrong, dots:width * height});
    }
    return {isNew, list:list.sort((a, b) => b.spared / b.dots - a.spared / a.dots)};
  }

  /** A free place of a size, in a row of a page that is about as high. */
  function placeFor(width, height) {
    for (const page of pages) {
      for (const row of page.rows) if (height <= row.height && 2 * height > row.height && row.end + width <= EDGE) {
        row.end += width;
        return {page, x:row.end - width, y:row.top};
      }
      if (page.end + height <= EDGE) {
        page.rows.push({top:page.end, height, end:width});
        page.end += height;
        return {page, x:0, y:page.end - height};
      }
    }
    if (pages.size === most) return undefined;
    pages.add({rows:[], end:0, image:undefined, handle:undefined, drawn:serial});
    return placeFor(width, height);
  }
  /** Places for all parts of a shape. Where one of them has none, the others take none. */
  function placesFor(parts) {
    const before = parts.length > 1 ? [...pages].map(page => ({page, end:page.end, rows:page.rows.map(row => ({...row}))})) : undefined;
    const places = [];
    for (const {width, height} of parts) {
      const place = placeFor(width, height);
      if (place === undefined) {
        if (before !== undefined) {
          pages.clear();
          for (const {page, end, rows} of before) pages.add(Object.assign(page, {end, rows}));
        }
        return undefined;
      }
      places.push(place);
    }
    return places;
  }
  /** How many bytes the pages take that are there besides one of them. */
  const besides = page => [...pages].reduce((sum, {image}) => image === undefined || image === page.image ? sum : sum + 4 * EDGE * image.height, 0);
  /** Paints shapes and gives their pages to the player. Tells how many there was no place for. */
  function fill(shapes) {
    const full = new Map(), placed = new Map();
    // Higher ones come first, so that what is in a row is about as high.
    for (const shape of [...shapes].sort((a, b) => b.look.height - a.look.height)) {
      const parts = partsOf(shape.look), places = placesFor(parts);
      if (places === undefined) continue;
      placed.set(shape, places.map((place, i) => ({...place, part:parts[i]})));
      for (const place of placed.get(shape)) {
        if (!full.has(place.page)) full.set(place.page, []);
        full.get(place.page).push({shape, place});
      }
    }
    for (const [page, all] of full) {
      let height = 128;
      while (height < page.end) height *= 2;
      const {image:old, handle:before} = page, bytes = 4 * EDGE * height;
      let handle;
      if (hasRoom(besides(page) + bytes)) {
        const pixels = new Uint8Array(bytes), dots = new Uint32Array(pixels.buffer);
        if (old !== undefined) pixels.set(copyImageData2DPixels(old));
        for (const {shape:{mesh, look}, place:{x, y, part}} of all) paint(mesh, look, part, dots, x, y);
        page.image = createImageData2D({width:EDGE, height, pixels});
        handle = publish(page.image);
      }
      if (handle === undefined) {
        page.image = old;
        if (old === undefined) pages.delete(page);
        for (const {shape} of all) placed.delete(shape);
        continue;
      }
      if (before !== undefined) retired.push({image:old, handle:before});
      page.handle = handle;
      page.drawn = serial;
    }
    for (const [{about, look:{across, down}}, places] of placed) about.picture = {across, down,
      parts:places.map(({page, x, y, part:{left, top, width, height}}) => ({page, packed:{x, y, width, height},
        rect:{x:left / across, y:top / down, width:width / across, height:height / down}}))};
    return shapes.length - placed.size;
  }
  /** Takes a page away once no frame shows it. */
  function retire(page) {
    retired.push({image:page.image, handle:page.handle});
    pages.delete(page);
  }
  const clear = () => pages.forEach(retire);
  /**
   * Paints some of the shapes of a frame, and tells whether there was a place for any. Where most of the pages is of
   * shapes that the frame does not have, all that it has goes to new ones.
   */
  function give(wanted, list) {
    if (wanted.length === 0) return false;
    const left = fill(wanted);
    if (left === 0) return true;
    const sizeOf = shapes => shapes.reduce((sum, {dots}) => sum + dots, 0), page = EDGE * EDGE;
    const all = list.filter(shape => wanted.includes(shape) || pictureOf(shape.mesh) !== undefined);
    if (2 * sizeOf(all) > pages.size * page || !hasRoom(4 * page * Math.ceil(1.5 * sizeOf(all) / page))) return left < wanted.length;
    clear();
    return fill(all) < all.length;
  }

  return {
    look, shapesOf, clear,
    /** Paints those of the shapes again that have come to rest at another size. */
    refresh({list}) { give(list.filter(({isWrong}) => isWrong), list); },
    /** Paints shapes until a frame is smaller by so many bytes, and tells whether it is smaller at all. */
    paint({list}, spare) {
      const wanted = [];
      for (const shape of list) {
        if (spare <= 0) break;
        if (pictureOf(shape.mesh) !== undefined) continue;
        wanted.push(shape);
        spare -= shape.spared;
      }
      return give(wanted, list);
    },
    /** A frame that draws those of its shapes from the pages that are there. */
    drawn(frame) {
      if (pages.size === 0) {
        given = [];
        return frame;
      }
      const next = {...frame, commands:[], materials:[...frame.materials], regions:[...frame.regions], pages:[...frame.pages]}, {commands} = next;
      const places = new Map();
      const place = (table, key, make) => {
        if (!places.has(key)) places.set(key, next[table].push(make()) - 1);
        return places.get(key);
      };
      for (const command of frame.commands) {
        const picture = command.kind === 'mesh' ? pictureOf(frame.geometries[command.geometryIndex]) : undefined;
        if (picture === undefined || !isShape(frame, command)) {
          commands.push(command);
          continue;
        }
        const {[command.materialIndex]:material} = frame.materials, plain = picturesque(material);
        const materialIndex = plain === material ? command.materialIndex : place('materials', plain, () => plain);
        for (const part of picture.parts) {
          const {page, packed, rect} = part;
          page.drawn = serial;
          const regionIndex = place('regions', part, () => ({pageIndex:place('pages', page, () => ({source:page.image})), packed,
            logicalWidth:packed.width, logicalHeight:packed.height, quarterTurn:0, trimX:0, trimY:0}));
          // One that is the same in the next frame is given again, so that the encoder keeps what it made of it.
          const last = given[commands.length];
          if (last?.rect !== rect || last.regionIndex !== regionIndex || last.materialIndex !== materialIndex ||
              last.matrix !== command.matrix || last.opacity !== command.opacity || last.clips !== command.clips) {
            const {geometryIndex, ...draw} = command;
            commands.push({...draw, kind:'image', rect, regionIndex, materialIndex});
          } else commands.push(last);
        }
      }
      given = commands;
      return places.size === 0 ? frame : next;
    },
    /** Takes the pages back from the player that have been replaced, and those not drawn for long, where `shown` has none of them. */
    settle(shown) {
      for (const page of pages) if (serial - page.drawn > UNSEEN) retire(page);
      const isShown = ({image}) => shown.some(({source}) => source === image);
      for (const old of retired) if (!isShown(old)) old.handle.release();
      if (retired.length > 0) retired = retired.filter(isShown);
    },
    /** Takes all of them back at once. */
    dispose() {
      clear();
      for (const {handle} of retired) handle.release();
      retired = [];
    }
  };
}

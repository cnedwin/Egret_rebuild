// SPDX-License-Identifier: Apache-2.0
// Cuts one character illustration into parts by pixel ownership, fills what each part hides at rest, and checks that
// the parts rebuild the illustration exactly. Every colour test is a rule written in the plan, not built in.
import { createMask, createRaster, dilate, erode, fillPolygon, fillRect, floodFill } from './raster.mjs';
import { verifyParts } from './verify.mjs';

const PART_NAME = /^[a-z][a-z0-9_]*$/;
const CHANNEL = { r: 0, g: 1, b: 2, a: 3 };

function fail(message) {
  throw new Error('Cut plan: ' + message);
}
function area(value, width, height, label) {
  if (!Array.isArray(value) || value.length !== 4 || !value.every(Number.isInteger))
    fail(label + ' must be [left, top, right, bottom]');
  const [left, top, right, bottom] = value;
  if (!(left >= 0 && left < right && right <= width && top >= 0 && top < bottom && bottom <= height))
    fail(label + ' falls outside the canvas');
  return value;
}
/**
 * A colour rule: `{r: [min, max], g: […], b: […], a: […], 'r-g': [min, max], …}`, each range inclusive, on 0–255
 * channels or the difference of two channels. A pixel matches when every listed range holds.
 */
export function colorTest(rule, label) {
  if (!rule || typeof rule !== 'object' || Array.isArray(rule) || !Object.keys(rule).length)
    fail(label + ' needs a colour rule');
  const tests = Object.entries(rule).map(([key, range]) => {
    const pair = /^([rgba])-([rgba])$/.exec(key);
    if (!(key in CHANNEL) && !pair) fail(label + ' colour rule has an unknown key ' + key);
    if (!Array.isArray(range) || range.length !== 2 || !range.every(Number.isFinite) || range[0] > range[1])
      fail(label + ' colour range ' + key + ' must be [min, max]');
    const [min, max] = range;
    if (pair) {
      const a = CHANNEL[pair[1]],
        b = CHANNEL[pair[2]];
      return (data, i) => {
        const value = data[i + a] - data[i + b];
        return value >= min && value <= max;
      };
    }
    const c = CHANNEL[key];
    return (data, i) => data[i + c] >= min && data[i + c] <= max;
  });
  return (data, i) => tests.every(test => test(data, i));
}

/** A traced region: pixels matching a colour rule inside an area, connected to a seed, with small gaps closed. */
function trace(source, rule, size) {
  const [left, top, right, bottom] = area(rule.area, source.width, source.height, 'trace area');
  const matches = colorTest(rule.color, 'trace');
  const width = right - left,
    height = bottom - top;
  const limit = rule.rightLimit;
  if (limit !== undefined && (!Array.isArray(limit) || limit.length < 2)) fail('trace rightLimit lists [y, x] points');
  const limitAt = y => {
    if (!limit) return Infinity;
    if (y <= limit[0][0]) return limit[0][1];
    for (let i = 1; i < limit.length; i++)
      if (y <= limit[i][0]) {
        const [y0, x0] = limit[i - 1],
          [y1, x1] = limit[i];
        return x0 + ((x1 - x0) * (y - y0)) / (y1 - y0);
      }
    return limit.at(-1)[1];
  };
  const grey = { width, height, data: new Uint8Array(width * height) };
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const i = ((top + y) * source.width + left + x) * 4;
      if (source.data[i + 3] > 0 && matches(source.data, i) && left + x <= limitAt(top + y))
        grey.data[y * width + x] = 255;
    }
  const [sx, sy] = [rule.seed[0] - left, rule.seed[1] - top];
  if (!(sx >= 0 && sx < width && sy >= 0 && sy < height) || grey.data[sy * width + sx] !== 255)
    fail('the trace seed must lie on a matching pixel');
  floodFill(grey, sx, sy, 128);
  // Closing small gaps: the region is padded first, so a part that reaches the area's edge keeps its edge pixels.
  if (!Number.isInteger(size) || size < 1 || size % 2 !== 1) fail('trace close is an odd window size');
  const pad = (size - 1) / 2,
    pw = width + 2 * pad;
  let padded = createMask(pw, height + 2 * pad);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) padded.data[(y + pad) * pw + x + pad] = grey.data[y * width + x] === 128 ? 1 : 0;
  padded = erode(dilate(padded, size), size);
  const mask = createMask(width, height);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) mask.data[y * width + x] = padded.data[(y + pad) * pw + x + pad];
  // Fill holes: whatever the outside cannot reach is inside.
  const outside = { width: width + 2, height: height + 2, data: new Uint8Array((width + 2) * (height + 2)) };
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) outside.data[(y + 1) * (width + 2) + x + 1] = mask.data[y * width + x] ? 255 : 0;
  floodFill(outside, 0, 0, 128);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++)
      mask.data[y * width + x] = outside.data[(y + 1) * (width + 2) + x + 1] !== 128 ? 1 : 0;
  return { left, top, width, height, mask };
}

/** Assigns every visible pixel to one part. The first part takes whatever no later part claims. */
function ownership(source, parts, readMask) {
  const { width, height } = source;
  const owner = new Uint16Array(width * height);
  const indices = new Map(parts.map((part, i) => [part.name, i]));
  const selections = ['mask', 'polygon', 'rectangles', 'excludeRectangles', 'traces', 'reject', 'within'];
  const given = selections.find(key => parts[0][key] !== undefined);
  if (given)
    fail(
      'the first part (' +
        parts[0].name +
        ') takes the pixels no later part claims, so its "' +
        given +
        '" would do nothing; give selections to later parts'
    );
  for (const [p, part] of parts.entries()) {
    if (p === 0) continue;
    const selection = part.mask ? readMask(part.mask) : createMask(width, height);
    if (selection.width !== width || selection.height !== height)
      fail('mask of ' + part.name + ' must cover the canvas');
    // One polygon, or a list of them for a part in several pieces.
    if (part.polygon) {
      const polygons = Array.isArray(part.polygon[0]?.[0]) ? part.polygon : [part.polygon];
      for (const [n, polygon] of polygons.entries()) {
        try {
          fillPolygon(selection, polygon, 1);
        } catch (error) {
          fail('polygon ' + (polygons.length > 1 ? n + ' ' : '') + 'of ' + part.name + ': ' + error.message);
        }
      }
    }
    for (const rect of part.rectangles ?? [])
      fillRect(selection, ...area(rect, width, height, part.name + ' rectangle'), 1);
    for (const rule of part.traces ?? []) {
      const traced = trace(source, rule, rule.close ?? 5);
      for (let y = 0; y < traced.height; y++)
        for (let x = 0; x < traced.width; x++)
          // A trace adds the pixels it found; it never clears what an earlier selection claimed.
          if (traced.mask.data[y * traced.width + x]) selection.data[(traced.top + y) * width + traced.left + x] = 1;
    }
    // Exclusions come out of every additive selection above, traces included.
    for (const rect of part.excludeRectangles ?? [])
      fillRect(selection, ...area(rect, width, height, part.name + ' exclusion'), 0);
    for (const rule of part.reject ?? []) {
      const [left, top, right, bottom] = rule.area
        ? area(rule.area, width, height, part.name + ' reject area')
        : [0, 0, width, height];
      const matches = colorTest(rule.color, part.name + ' reject');
      for (let y = top; y < bottom; y++)
        for (let x = left; x < right; x++)
          if (matches(source.data, (y * width + x) * 4)) selection.data[y * width + x] = 0;
    }
    const within = part.within === undefined ? undefined : indices.get(part.within);
    if (part.within !== undefined && within === undefined)
      fail(part.name + ' is within an unknown part ' + part.within);
    for (let i = 0; i < selection.data.length; i++)
      if (selection.data[i] && (within === undefined || owner[i] === within)) owner[i] = p;
  }
  return { owner, indices };
}

/** Grows a part's pixels into a hidden area by repeating its nearest edge pixels, one ring at a time. */
function extend(image, occupied, eligible, region, distance) {
  const [left, top, right, bottom] = region,
    width = image.width;
  for (let step = 0; step < distance; step++) {
    const before = occupied.slice();
    let grew = false;
    for (const [dy, dx] of [
      [-1, 0],
      [0, -1],
      [1, 0],
      [0, 1]
    ])
      for (let y = top; y < bottom; y++)
        for (let x = left; x < right; x++) {
          const sx = x - dx,
            sy = y - dy;
          if (sx < left || sx >= right || sy < top || sy >= bottom) continue;
          const to = y * width + x,
            from = sy * width + sx;
          if (before[from] && eligible[to] && !occupied[to]) {
            image.data.copyWithin(to * 4, from * 4, from * 4 + 4);
            occupied[to] = 1;
            grew = true;
          }
        }
    if (!grew) break;
  }
}

/**
 * Cuts the source into parts.
 * @param {{width:number,height:number,data:Uint8Array}} source - the rest pose, straight RGBA.
 * @param {object} plan - the cut plan (see the art reference).
 * @param {{readMask: (file: string) => object, readImage: (file: string) => object}} assets - files the plan names.
 * @returns {{manifest: object, images: Map<string, object>}} the part manifest and each part image by file name.
 */
export function cutParts(source, plan, assets) {
  const { width, height } = source;
  if (!Array.isArray(plan.size) || plan.size[0] !== width || plan.size[1] !== height)
    fail('size must match the source image');
  const parts = plan.parts;
  if (!Array.isArray(parts) || !parts.length) fail('no parts');
  const names = new Set(parts.map(part => part.name));
  if (names.size !== parts.length || names.has('root') || [...names].some(name => !PART_NAME.test(name)))
    fail('parts need unique lowercase identifiers; root is reserved');
  const order = new Map((plan.drawOrder ?? []).map((name, i) => [name, i]));
  if (order.size !== parts.length || [...names].some(name => !order.has(name)))
    fail('drawOrder must list each part once');
  const { owner, indices } = ownership(source, parts, file => assets.readMask(file));
  const alpha = i => source.data[i * 4 + 3];
  // Opaque pixels at a moving part's attachment stay on its anchor, so the join does not open.
  const pinned = new Map();
  for (const edge of plan.anchoredEdges ?? []) {
    if (!indices.has(edge.anchor) || !indices.has(edge.moving))
      fail('an anchored edge names an unknown part: ' + (indices.has(edge.anchor) ? edge.moving : edge.anchor));
    if (!(Number.isInteger(edge.pixels) && edge.pixels > 0))
      fail('the anchored edge of ' + edge.moving + ' needs "pixels", how far the anchor grows');
    if (!(order.get(edge.anchor) > order.get(edge.moving))) fail('an edge anchor must be drawn over ' + edge.moving);
    const [left, top, right, bottom] = area(edge.area, width, height, 'anchored edge');
    const matches = edge.color ? colorTest(edge.color, 'anchored edge') : () => true;
    const anchor = indices.get(edge.anchor),
      moving = indices.get(edge.moving);
    const w = right - left,
      h = bottom - top;
    let grown = createMask(w, h);
    const eligible = new Uint8Array(w * h),
      anchored = new Uint8Array(w * h);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const i = (top + y) * width + left + x,
          j = y * w + x;
        const opaque = alpha(i) === 255;
        eligible[j] = owner[i] === moving && opaque ? 1 : 0;
        anchored[j] = owner[i] === anchor && opaque ? 1 : 0;
        grown.data[j] = anchored[j] && matches(source.data, i * 4) ? 1 : 0;
      }
    for (let step = 0; step < edge.pixels; step++) {
      const ring = dilate(grown, 3);
      for (let j = 0; j < ring.data.length; j++) if (ring.data[j] && (eligible[j] || anchored[j])) grown.data[j] = 1;
    }
    const cells = [];
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const j = y * w + x;
        if (grown.data[j] && eligible[j]) {
          const i = (top + y) * width + left + x;
          owner[i] = anchor;
          cells.push(i);
        }
      }
    if (!pinned.has(edge.moving)) pinned.set(edge.moving, []);
    pinned.get(edge.moving).push(cells);
    grown = undefined;
  }
  const underlaps = new Map();
  for (const overlap of plan.underlaps ?? []) {
    const { name, coveredBy } = overlap;
    if (!order.has(name) || !coveredBy?.length || coveredBy.some(other => !(order.get(other) > order.get(name))))
      fail('underlap covers must be drawn over ' + name);
    area(overlap.area, width, height, 'underlap of ' + name);
    if (!underlaps.has(name)) underlaps.set(name, []);
    underlaps.get(name).push(overlap);
  }
  const manifest = { width, height, coordinates: 'native-image-top-left', parts: [] };
  if (plan.exclusiveRegions) manifest.exclusiveRegions = plan.exclusiveRegions;
  const images = new Map();
  for (const name of plan.drawOrder) {
    const part = parts.find(item => item.name === name);
    const self = indices.get(name);
    const image = createRaster(width, height);
    const occupied = new Uint8Array(width * height);
    for (let i = 0; i < occupied.length; i++)
      if (owner[i] === self && alpha(i) > 0) {
        occupied[i] = 1;
        image.data.set(source.data.subarray(i * 4, i * 4 + 4), i * 4);
      }
    for (const cells of pinned.get(name) ?? [])
      for (const i of cells) {
        occupied[i] = 1;
        image.data.set(source.data.subarray(i * 4, i * 4 + 4), i * 4);
      }
    for (const overlap of underlaps.get(name) ?? []) {
      const [left, top, right, bottom] = overlap.area;
      const covers = new Set(overlap.coveredBy.map(other => indices.get(other)));
      const eligible = new Uint8Array(width * height);
      for (let y = top; y < bottom; y++)
        for (let x = left; x < right; x++) {
          const i = y * width + x;
          if (covers.has(owner[i]) && alpha(i) === 255) eligible[i] = 1;
        }
      if (overlap.patch !== undefined) {
        if (overlap.pixels !== undefined || overlap.preserveSource)
          fail('a painted patch needs an underlap entry of its own: ' + name);
        const patch = assets.readImage(overlap.patch);
        if (patch.width !== right - left || patch.height !== bottom - top)
          fail('patch size must match its area: ' + overlap.patch);
        let painted = 0;
        for (let y = 0; y < patch.height; y++)
          for (let x = 0; x < patch.width; x++) {
            const p = (y * patch.width + x) * 4,
              i = (top + y) * width + left + x;
            if (!patch.data[p + 3]) continue;
            if (!eligible[i]) fail('a painted patch must lie under opaque declared cover: ' + overlap.patch);
            image.data.set(patch.data.subarray(p, p + 4), i * 4);
            occupied[i] = 1;
            painted++;
          }
        if (!painted) fail('a painted patch is empty: ' + overlap.patch);
        continue;
      }
      if (overlap.pixels !== undefined) {
        let seeds = occupied;
        if (overlap.donorColor) {
          // Only pixels of the donor colour grow, e.g. hair into a hidden temple, not skin.
          const matches = colorTest(overlap.donorColor, 'underlap donor');
          seeds = new Uint8Array(occupied.length);
          for (let i = 0; i < seeds.length; i++) seeds[i] = occupied[i] && matches(image.data, i * 4) ? 1 : 0;
        }
        extend(image, seeds, eligible, overlap.area, overlap.pixels);
        for (let i = 0; i < seeds.length; i++) if (seeds[i]) occupied[i] = 1;
        for (let i = 0; i < eligible.length; i++) if (!occupied[i]) eligible[i] = 0;
      }
      if (overlap.preserveSource)
        for (let i = 0; i < eligible.length; i++)
          if (eligible[i]) {
            image.data.set(source.data.subarray(i * 4, i * 4 + 4), i * 4);
            occupied[i] = 1;
          }
    }
    if (part.fadeJoin) {
      // The join with a neighbour fades over a few pixels, so its seam is soft where the parts meet.
      const fade = part.fadeJoin;
      const [left, top, right, bottom] = area(fade.area, width, height, 'fade join');
      const other = indices.get(fade.name);
      if (other === undefined) fail('the fade join of ' + part.name + ' names an unknown part: ' + fade.name);
      const w = right - left,
        h = bottom - top;
      const allowed = new Uint8Array(w * h),
        grown = new Uint8Array(w * h);
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          const i = (top + y) * width + left + x;
          allowed[y * w + x] = owner[i] === self && alpha(i) === 255 ? 1 : 0;
          grown[y * w + x] = owner[i] === other && alpha(i) === 255 ? 1 : 0;
        }
      for (let distance = 1; distance <= fade.pixels; distance++) {
        const added = [];
        for (let y = 0; y < h; y++)
          for (let x = 0; x < w; x++) {
            const j = y * w + x;
            if (grown[j] || !allowed[j]) continue;
            if (
              (y > 0 && grown[j - w]) ||
              (y + 1 < h && grown[j + w]) ||
              (x > 0 && grown[j - 1]) ||
              (x + 1 < w && grown[j + 1])
            )
              added.push(j);
          }
        for (const j of added) {
          grown[j] = 1;
          const i = (top + Math.floor(j / w)) * width + left + (j % w);
          image.data[i * 4 + 3] = Math.round((255 * (distance - 1)) / fade.pixels);
        }
      }
    }
    let minX = width,
      minY = height,
      maxX = -1,
      maxY = -1;
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++)
        if (occupied[y * width + x]) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
    if (maxX < 0) fail('no visible pixels in ' + name);
    let left = Math.max(0, minX - 2),
      top = Math.max(0, minY - 2),
      right = Math.min(width, maxX + 3),
      bottom = Math.min(height, maxY + 3);
    if (part.cropBounds) {
      const [l, t, r, b] = part.cropBounds;
      if (
        !(
          l >= 0 &&
          l <= left &&
          left <= right &&
          right <= r &&
          r <= width &&
          t >= 0 &&
          t <= top &&
          top <= bottom &&
          bottom <= b &&
          b <= height
        )
      )
        fail('a fixed crop leaves out visible pixels of ' + name);
      [left, top, right, bottom] = part.cropBounds;
    }
    const crop = createRaster(right - left, bottom - top);
    for (let y = top; y < bottom; y++)
      crop.data.set(image.data.subarray((y * width + left) * 4, (y * width + right) * 4), (y - top) * crop.width * 4);
    const region = {
      name,
      file: name + '.png',
      left,
      top,
      width: right - left,
      height: bottom - top,
      pivot: part.pivot,
      parent: part.parent ?? null
    };
    for (const key of ['ground_pin', 'joint_radius', 'joint_anchor', 'mesh_joint', 'role', 'binding'])
      if (key in part) region[key] = part[key];
    images.set(region.file, crop);
    for (const [variant, spec] of Object.entries(part.variants ?? {})) {
      if (!PART_NAME.test(variant) || variant === name) fail('invalid variant ' + variant + ' of ' + name);
      const picture = assets.readImage(spec.file);
      const file = name + '-' + variant + '.png';
      (region.variants ??= {})[variant] = {
        file,
        left: spec.left ?? left,
        top: spec.top ?? top,
        width: picture.width,
        height: picture.height
      };
      images.set(file, picture);
    }
    manifest.parts.push(region);
  }
  verifyParts(source, manifest, file => images.get(file));
  return { manifest, images };
}

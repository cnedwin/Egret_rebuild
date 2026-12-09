// SPDX-License-Identifier: Apache-2.0
// The rest pose must rebuild the illustration exactly: every visible pixel and every alpha value.
import { alphaComposite, createRaster, equalVisible } from './raster.mjs';

function fail(message) {
  throw new Error('Parts: ' + message);
}
function anyAlphaIn(image, left, top, right, bottom) {
  for (let y = Math.max(0, top); y < Math.min(image.height, bottom); y++)
    for (let x = Math.max(0, left); x < Math.min(image.width, right); x++)
      if (image.data[(y * image.width + x) * 4 + 3]) return true;
  return false;
}

/**
 * Composites the parts back to front over transparency and compares the result with the source.
 * Also enforces `exclusiveRegions`: areas that only one part may draw into, hidden pixels included.
 * @returns {{width:number,height:number,data:Uint8Array}} the composite.
 */
export function verifyParts(source, manifest, readImage) {
  if (manifest.width !== source.width || manifest.height !== source.height)
    fail('manifest size differs from the source');
  const parts = manifest.parts;
  const parents = new Map(parts.map(part => [part.name, part.parent ?? null]));
  // A parent is another part or another part's end bone.
  const bones = new Set([
    ...parents.keys(),
    ...parts.filter(part => part.mesh_joint).map(part => part.mesh_joint.name)
  ]);
  if (!parts.length) fail('the manifest has no parts');
  if (parents.size !== parts.length) {
    const seen = new Set();
    fail('part names must be unique: ' + parts.map(part => part.name).find(name => seen.has(name) || !seen.add(name)));
  }
  for (const [name, parent] of parents)
    if (parent !== null && !bones.has(parent)) fail(name + ' names a parent that is not a part or end bone: ' + parent);
  const regions = (manifest.exclusiveRegions ?? []).map(item => {
    const [left, top, right, bottom] = item.area;
    if (
      !parents.has(item.part) ||
      !item.area.every(Number.isInteger) ||
      !(left >= 0 && left < right && right <= source.width && top >= 0 && top < bottom && bottom <= source.height) ||
      !anyAlphaIn(source, left, top, right, bottom)
    )
      fail('an exclusive region must name a part and cover visible source pixels: ' + item.part);
    return { part: item.part, left, top, right, bottom };
  });
  const composite = createRaster(source.width, source.height);
  for (const part of parts) {
    const [px, py] = part.pivot ?? [];
    if (!(px >= 0 && px < source.width && py >= 0 && py < source.height))
      fail(
        'the pivot of ' +
          part.name +
          ' is ' +
          JSON.stringify(part.pivot) +
          '; it is [x, y] inside the ' +
          source.width +
          '×' +
          source.height +
          ' canvas'
      );
    for (const spec of [part, ...Object.values(part.variants ?? {}).map(variant => ({ ...part, ...variant }))]) {
      const { left: x, top: y, width, height, file } = spec;
      if (!(x >= 0 && y >= 0 && x + width <= source.width && y + height <= source.height))
        fail('crop lies outside the canvas: ' + file);
      if (typeof file !== 'string' || !/^[A-Za-z0-9_.-]+\.png$/.test(file))
        fail('a part image is a PNG beside the manifest: ' + file);
      const image = readImage(file);
      if (!image || image.width !== width || image.height !== height) fail('image size differs from its crop: ' + file);
      if (!anyAlphaIn(image, 0, 0, width, height) && !(spec === part && part.variants))
        fail('part image is empty: ' + file);
      for (const region of regions)
        if (
          region.part !== part.name &&
          anyAlphaIn(image, region.left - x, region.top - y, region.right - x, region.bottom - y)
        )
          fail(`exclusive region of ${region.part} holds pixels of ${part.name} (${file})`);
      if (spec === part) alphaComposite(composite, image, x, y);
    }
  }
  if (!equalVisible(source, composite))
    fail('the rest pose does not rebuild the source exactly: ' + difference(source, composite, parts));
  return composite;
}

/** Where the parts' composite differs from the source: how many pixels, the first, the largest gap and its parts. */
function difference(source, composite, parts) {
  let count = 0,
    first = null,
    largest = 0;
  for (let i = 0; i < source.width * source.height; i++) {
    const p = source.data.subarray(i * 4, i * 4 + 4),
      q = composite.data.subarray(i * 4, i * 4 + 4);
    const gap =
      p[3] !== q[3] ? Math.abs(p[3] - q[3]) : p[3] ? Math.max(...[0, 1, 2].map(c => Math.abs(p[c] - q[c]))) : 0;
    if (!gap) continue;
    count++;
    largest = Math.max(largest, gap);
    first ??= [i % source.width, Math.floor(i / source.width), [...p], [...q]];
  }
  const [x, y, want, got] = first;
  const over = parts
    .filter(part => x >= part.left && x < part.left + part.width && y >= part.top && y < part.top + part.height)
    .map(part => part.name);
  return (
    count +
    ' pixels differ, by up to ' +
    largest +
    ' levels; the first at (' +
    x +
    ', ' +
    y +
    ') is ' +
    JSON.stringify(want) +
    ' in the source and ' +
    JSON.stringify(got) +
    ' from the parts (' +
    (over.join(', ') || 'no part covers it') +
    '). Export each layer without blend modes or effects, at its place on the canvas.'
  );
}

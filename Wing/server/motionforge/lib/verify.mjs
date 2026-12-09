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
  if (
    !parts.length ||
    parents.size !== parts.length ||
    [...parents.values()].some(parent => parent !== null && !bones.has(parent))
  )
    fail('parts need unique names and existing parents');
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
      fail('pivot lies outside the canvas: ' + part.name);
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
  if (!equalVisible(source, composite)) fail('the rest pose does not rebuild the source exactly');
  return composite;
}

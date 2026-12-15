// SPDX-License-Identifier: Apache-2.0
// Both CLI jobs and Wing's virtual input folders must reconstruct the source exactly.
import { cutParts } from './cut.mjs';
import { verifyParts } from './verify.mjs';

/** A first draft of a joint: the centre of the pixels a part and its parent both cover. */
function overlapJoint(part, parent, readPart) {
  const left = Math.max(part.left, parent.left),
    top = Math.max(part.top, parent.top);
  const right = Math.min(part.left + part.width, parent.left + parent.width),
    bottom = Math.min(part.top + part.height, parent.top + parent.height);
  if (left >= right || top >= bottom)
    throw new Error('No overlap between ' + part.name + ' and its parent; give its pivot');
  const a = readPart(part.file),
    b = readPart(parent.file);
  let sx = 0,
    sy = 0,
    n = 0;
  for (let y = top; y < bottom; y++)
    for (let x = left; x < right; x++) {
      const pa = a.data[((y - part.top) * a.width + x - part.left) * 4 + 3],
        pb = b.data[((y - parent.top) * b.width + x - parent.left) * 4 + 3];
      if (Math.min(pa, pb) >= 128) {
        sx += x;
        sy += y;
        n++;
      }
    }
  if (!n) throw new Error('No shared visible pixels between ' + part.name + ' and its parent; give its pivot');
  return [Math.round((sx / n + 0.5) * 1000) / 1000, Math.round((sy / n + 0.5) * 1000) / 1000];
}

/** Reads each layer relative to the manifest or cut plan. No filesystem access is needed here. */
export function separateParts(source, input, readImage) {
  let manifest, images;
  if (input.manifest) {
    manifest = structuredClone(input.manifest);
    images = new Map();
    for (const part of manifest.parts)
      for (const entry of [part, ...Object.values(part.variants ?? {})]) {
        if (!/^[A-Za-z0-9_.-]+\.png$/.test(entry.file))
          throw new Error('Part images are PNGs beside the manifest: ' + entry.file);
        images.set(entry.file, readImage(entry.file));
      }
    const byName = new Map(manifest.parts.map(part => [part.name, part]));
    for (const part of manifest.parts)
      if (!part.pivot) {
        const parent = byName.get(part.parent);
        if (!parent) throw new Error('Give the pivot of the root or unparented part ' + part.name);
        part.pivot = overlapJoint(part, parent, file => images.get(file));
        part.pivotSource = 'alpha-overlap';
      }
    verifyParts(source, manifest, file => images.get(file));
  } else {
    const plan = input.cutPlan;
    if (!plan.parts?.length) throw new Error('The cut plan has no parts yet');
    const asMask = file => {
      const image = readImage(file);
      const mask = { width: image.width, height: image.height, data: new Uint8Array(image.width * image.height) };
      for (let i = 0; i < mask.data.length; i++) {
        const value = image.data[i * 4];
        if (value !== 0 && value !== 255) throw new Error('A mask is black and white only: ' + file);
        mask.data[i] = value === 255 ? 1 : 0;
      }
      return mask;
    };
    ({ manifest, images } = cutParts(source, plan, { readImage, readMask: asMask }));
  }
  return { manifest, images };
}

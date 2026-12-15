// SPDX-License-Identifier: Apache-2.0
// Local material continuation. Only the auto-plan's rectangles participate.
// An opaque covering pixel is mandatory: the reconstructed rest image is verified by cutParts.
import { createRaster } from './motionforge/lib/raster.mjs';

export function repairOcclusions({ width, height, data }, plan, shape, joints, hem) {
  const patches = new Map();
  const owner = new Uint8Array(width * height);
  let repairedPixels = 0;
  for (const [id, part] of plan.parts.entries()) {
    for (const [left, top, right, bottom] of part.rectangles ?? []) {
      for (let y = top; y < bottom; y++) owner.fill(id, y * width + left, y * width + right);
    }
  }
  const id = name => plan.parts.findIndex(part => part.name === name);
  const opaque = (i, layer) => owner[i] === layer && data[4 * i + 3] === 255;

  // Reflect an interior strip into the hidden area. Near the seam keep the colour
  // continuous; farther in, carry the visible texture, never the covering material.
  function paint(name, cover, vertical, direction, distance, from, to, shoulderY) {
    const self = id(name),
      other = id(cover),
      stride = vertical ? width : 1;
    const depth = Math.max(2, Math.round(distance));
    const step = stride * direction;
    let l = width,
      t = height,
      r = 0,
      b = 0;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const i = y * width + x;
        if (owner[i] !== other) continue;
        if (x < l) l = x;
        if (x >= r) r = x + 1;
        if (y < t) t = y;
        if (y >= b) b = y + 1;
      }
    }
    if (vertical) {
      l = Math.max(from, l);
      r = Math.min(r, to);
    } else {
      t = Math.max(from, t);
      b = Math.min(b, to);
    }
    if (r <= l || b <= t) return;
    const patch = createRaster(r - l, b - t);
    let count = 0;
    for (let y = t; y < b; y++)
      for (let x = l; x < r; x++) {
        const start = y * width + x;
        const cross = vertical ? y : x,
          size = vertical ? height : width;
        if (cross - direction < 0 || cross - direction >= size || !opaque(start, other) || !opaque(start - step, self))
          continue;
        const available = direction > 0 ? cross : size - cross - 1;
        const first = start - step;
        let sample = first;
        // A sleeve that merely touches a robe below the shoulder must not
        // widen the robe by a full shoulder radius when the arm swings away.
        const reach =
          shoulderY === undefined
            ? depth
            : Math.max(1, Math.round(depth * Math.min(1, Math.max(0.08, 1 - (y - shoulderY) / (depth * 4)))));
        for (let n = 0; n < reach; n++) {
          const dx = vertical ? x : x + n * direction,
            dy = vertical ? y + n * direction : y;
          if (dx < l || dx >= r || dy < t || dy >= b || !opaque(start + n * step, other)) break;
          if (n > 0 && n < available && opaque(sample - step, self)) sample -= step;
          const k = 4 * ((dy - t) * (r - l) + dx - l);
          const mix = Math.min(0.94, (n + 1) * 0.32);
          for (let c = 0; c < 3; c++)
            patch.data[k + c] = Math.round(data[first * 4 + c] * (1 - mix) + data[sample * 4 + c] * mix);
          patch.data[k + 3] = 255;
          count++;
        }
      }
    if (count) {
      const file = name + '-behind-' + cover + '.png';
      patches.set(file, patch);
      plan.underlaps.push({ name, coveredBy: [cover], area: [l, t, r, b], patch: file });
      repairedPixels += count;
    }
  }
  const split = Math.round((joints.leg[0] + joints.back_leg[0]) / 2);
  for (const { side, leg, arm, thickness, legWidth } of shape.limbs) {
    const suffix = side ? 'front' : 'back';
    paint(
      'leg_' + suffix,
      'torso',
      true,
      -1,
      Math.max(legWidth * 0.35, hem - joints[leg][1] + legWidth * 0.16),
      side ? split : 0,
      side ? width : split
    );
    paint(
      'torso',
      'arm_' + suffix,
      false,
      side ? 1 : -1,
      thickness * 0.45,
      Math.round(joints.head[1]),
      Math.round(shape.bottom),
      joints[arm][1]
    );
  }
  const radius = Math.max(2, Math.round((joints.arm[0] - joints.back_arm[0]) * 0.27));
  paint(
    'torso',
    'head',
    true,
    -1,
    radius * 0.55,
    Math.round(joints.head[0]) - radius,
    Math.round(joints.head[0]) + radius
  );
  return { patches, repairedPixels };
}

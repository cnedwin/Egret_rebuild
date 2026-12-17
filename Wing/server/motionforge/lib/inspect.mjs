// SPDX-License-Identifier: Apache-2.0
// Pictures to review without a browser: frames of a built rig drawn by MotionForge's own evaluator (which poses a rig
// as the official Spine runtime does), and a cut's ownership overlay with the stray pixel islands a part should not
// carry. An agent or a person can look at these PNG files and keep them as captures.
import { parseAtlas } from './atlas.mjs';
import { createRig } from './pose.mjs';
import { createRaster } from './raster.mjs';

// Distinct colours for parts in the ownership overlay.
const PALETTE = [
  [230, 25, 75],
  [60, 180, 75],
  [0, 130, 200],
  [245, 130, 48],
  [145, 30, 180],
  [70, 240, 240],
  [240, 50, 230],
  [210, 245, 60],
  [250, 190, 190],
  [0, 128, 128],
  [170, 110, 40],
  [128, 0, 0],
  [170, 255, 195],
  [128, 128, 0],
  [0, 0, 128],
  [255, 225, 25]
];

/** Straight-alpha `over` of one colour onto a raster pixel. */
function blendOver(target, i, r, g, b, a, additive) {
  if (a <= 0) return;
  const d = target.data;
  // On an opaque review sheet, blend the source colour before alpha compositing.
  if (additive === 'multiply' || additive === 'screen') {
    const mix = (src, dst) => (additive === 'multiply' ? (src * dst) / 255 : src + dst - (src * dst) / 255);
    r = mix(r, d[i]);
    g = mix(g, d[i + 1]);
    b = mix(b, d[i + 2]);
  }
  if (additive === true || additive === 'additive') {
    d[i] = Math.min(255, d[i] + r * a);
    d[i + 1] = Math.min(255, d[i + 1] + g * a);
    d[i + 2] = Math.min(255, d[i + 2] + b * a);
    d[i + 3] = Math.max(d[i + 3], Math.round(a * 255));
    return;
  }
  const da = d[i + 3] / 255,
    out = a + da * (1 - a);
  for (const [k, value] of [
    [0, r],
    [1, g],
    [2, b]
  ])
    d[i + k] = Math.round((value * a + d[i + k] * da * (1 - a)) / out);
  d[i + 3] = Math.round(out * 255);
}

/** Bilinear sample of a straight-alpha page at normalised (u, v). */
function sample(page, u, v) {
  const x = Math.min(page.width - 1, Math.max(0, u * page.width - 0.5)),
    y = Math.min(page.height - 1, Math.max(0, v * page.height - 0.5));
  const x0 = Math.floor(x),
    y0 = Math.floor(y),
    x1 = Math.min(page.width - 1, x0 + 1),
    y1 = Math.min(page.height - 1, y0 + 1);
  const fx = x - x0,
    fy = y - y0;
  const out = [0, 0, 0, 0];
  for (const [px, py, w] of [
    [x0, y0, (1 - fx) * (1 - fy)],
    [x1, y0, fx * (1 - fy)],
    [x0, y1, (1 - fx) * fy],
    [x1, y1, fx * fy]
  ]) {
    const i = (py * page.width + px) * 4,
      a = page.data[i + 3] / 255;
    out[0] += page.data[i] * a * w;
    out[1] += page.data[i + 1] * a * w;
    out[2] += page.data[i + 2] * a * w;
    out[3] += a * w;
  }
  return out[3] > 0 ? [out[0] / out[3], out[1] / out[3], out[2] / out[3], out[3]] : [0, 0, 0, 0];
}

/** One textured triangle, positions in pixels with y down. */
export function fillTriangle(target, page, p, uv, color, additive, halfOpen = false, cover) {
  const [x0, y0, x1, y1, x2, y2] = p;
  const area = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0);
  if (Math.abs(area) < 1e-9) return;
  // Opt in for motion sheets. Top-left ownership makes a shared edge belong to
  // one triangle, including reversed winding. Legacy captures retain their tolerance.
  const topLeft = (ax, ay, bx, by) =>
    area > 0 ? by < ay || (by === ay && bx > ax) : by > ay || (by === ay && bx < ax);
  const edge0 = halfOpen && topLeft(x1, y1, x2, y2),
    edge1 = halfOpen && topLeft(x2, y2, x0, y0),
    edge2 = halfOpen && topLeft(x0, y0, x1, y1);
  const left = Math.max(0, Math.floor(Math.min(x0, x1, x2))),
    right = Math.min(target.width - 1, Math.ceil(Math.max(x0, x1, x2)));
  const top = Math.max(0, Math.floor(Math.min(y0, y1, y2))),
    bottom = Math.min(target.height - 1, Math.ceil(Math.max(y0, y1, y2)));
  for (let y = top; y <= bottom; y++)
    for (let x = left; x <= right; x++) {
      const px = x + 0.5,
        py = y + 0.5;
      const w0 = ((x1 - px) * (y2 - py) - (x2 - px) * (y1 - py)) / area,
        w1 = ((x2 - px) * (y0 - py) - (x0 - px) * (y2 - py)) / area,
        w2 = halfOpen ? ((x0 - px) * (y1 - py) - (x1 - px) * (y0 - py)) / area : 1 - w0 - w1;
      if (halfOpen) {
        if (w0 < 0 || w1 < 0 || w2 < 0 || (!edge0 && w0 === 0) || (!edge1 && w1 === 0) || (!edge2 && w2 === 0))
          continue;
      } else if (w0 < -1e-6 || w1 < -1e-6 || w2 < -1e-6) continue;
      const [r, g, b, a] = sample(page, w0 * uv[0] + w1 * uv[2] + w2 * uv[4], w0 * uv[1] + w1 * uv[3] + w2 * uv[5]);
      if (cover && a * color[3] >= 0.8) cover(y * target.width + x);
      blendOver(target, (y * target.width + x) * 4, r * color[0], g * color[1], b * color[2], a * color[3], additive);
    }
}

/** A one-pixel line, for the mesh overlay. */
function line(target, x0, y0, x1, y1, rgba) {
  const steps = Math.max(1, Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0))));
  for (let s = 0; s <= steps; s++) {
    const x = Math.round(x0 + ((x1 - x0) * s) / steps),
      y = Math.round(y0 + ((y1 - y0) * s) / steps);
    if (x >= 0 && y >= 0 && x < target.width && y < target.height)
      blendOver(target, (y * target.width + x) * 4, rgba[0], rgba[1], rgba[2], rgba[3]);
  }
}

/**
 * Frames of a rig, one row per clip, as one image: the camera frames every pose drawn, y down.
 * @param {{skeleton: object, atlas: string, pages: Map<string, {width: number, height: number, data: Uint8Array}>}}
 *   rig - the candidate's runtime files, pages decoded.
 * @param {{clips: string[], frames?: number, cell?: number, mesh?: boolean, background?: number[]}} options
 * @returns {{image: object, poses: {clip: string, time: number}[]}}
 */
export function renderFrames(
  { skeleton, atlas, pages },
  { clips, frames = 5, cell = 220, mesh = false, background = [242, 247, 244, 255] }
) {
  const parsed = parseAtlas(atlas);
  const rig = createRig(skeleton, parsed);
  const images = parsed.pages.map(page => {
    const image = pages.get(page.name);
    if (!image) throw new Error('The atlas page ' + page.name + ' is missing');
    return image;
  });
  const poses = [];
  for (const clip of clips) {
    const animation = rig.animations.find(item => item.name === clip);
    if (!animation)
      throw new Error('The rig has no clip ' + clip + '; it has ' + rig.animations.map(a => a.name).join(', '));
    for (let k = 0; k < frames; k++) {
      const time = frames > 1 ? (animation.duration * k) / (frames - 1) : 0;
      poses.push({ clip, time, draws: rig.pose({ animation: clip, time }).draws });
    }
  }
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  for (const pose of poses)
    for (const draw of pose.draws)
      for (let i = 0; i < draw.positions.length; i += 2) {
        minX = Math.min(minX, draw.positions[i]);
        maxX = Math.max(maxX, draw.positions[i]);
        minY = Math.min(minY, draw.positions[i + 1]);
        maxY = Math.max(maxY, draw.positions[i + 1]);
      }
  const scale = (cell * 0.9) / Math.max(maxX - minX, maxY - minY, 1e-6);
  const image = createRaster(cell * frames, cell * clips.length);
  for (let i = 0; i < image.data.length; i += 4) image.data.set(background, i);
  poses.forEach((pose, index) => {
    const ox = (index % frames) * cell + cell / 2 - ((minX + maxX) / 2) * scale,
      oy = Math.floor(index / frames) * cell + cell / 2 + ((minY + maxY) / 2) * scale;
    for (const draw of pose.draws) {
      const p = new Float64Array(draw.positions.length);
      for (let i = 0; i < p.length; i += 2) {
        p[i] = ox + draw.positions[i] * scale;
        p[i + 1] = oy - draw.positions[i + 1] * scale;
      }
      for (let t = 0; t < draw.triangles.length; t += 3) {
        const [a, b, c] = [draw.triangles[t], draw.triangles[t + 1], draw.triangles[t + 2]];
        fillTriangle(
          image,
          images[draw.page],
          [p[a * 2], p[a * 2 + 1], p[b * 2], p[b * 2 + 1], p[c * 2], p[c * 2 + 1]],
          [
            draw.uvs[a * 2],
            draw.uvs[a * 2 + 1],
            draw.uvs[b * 2],
            draw.uvs[b * 2 + 1],
            draw.uvs[c * 2],
            draw.uvs[c * 2 + 1]
          ],
          draw.color,
          draw.blend === 'additive'
        );
        if (mesh)
          for (const [m, n] of [
            [a, b],
            [b, c],
            [c, a]
          ])
            line(image, p[m * 2], p[m * 2 + 1], p[n * 2], p[n * 2 + 1], [20, 110, 90, 0.6]);
      }
    }
  });
  return { image, poses: poses.map(({ clip, time }) => ({ clip, time: Math.round(time * 1000) / 1000 })) };
}

/**
 * The cut seen over the source: each part's pixels tinted in its own colour, and the islands of pixels a part holds
 * apart from its main body, which usually belong to a neighbour.
 * @returns {{image: object, islands: {part: string, pixels: number, at: number[]}[]}}
 */
export function cutOverlay(source, manifest, images) {
  const image = createRaster(source.width, source.height);
  image.data.set(source.data);
  for (let i = 0; i < image.data.length; i += 4) image.data[i + 3] = Math.round(image.data[i + 3] * 0.35);
  const islands = [];
  manifest.parts.forEach((part, index) => {
    const picture = images.get(part.file);
    const [r, g, b] = PALETTE[index % PALETTE.length];
    const { width, height } = picture;
    const seen = new Uint8Array(width * height);
    const components = [];
    for (let start = 0; start < width * height; start++) {
      if (seen[start] || picture.data[start * 4 + 3] === 0) continue;
      const stack = [start];
      seen[start] = 1;
      let pixels = 0;
      while (stack.length) {
        const i = stack.pop(),
          x = i % width,
          y = (i - x) / width;
        pixels++;
        for (let dy = -1; dy <= 1; dy++)
          for (let dx = -1; dx <= 1; dx++) {
            const nx = x + dx,
              ny = y + dy,
              j = ny * width + nx;
            if (nx < 0 || ny < 0 || nx >= width || ny >= height || seen[j] || picture.data[j * 4 + 3] === 0) continue;
            seen[j] = 1;
            stack.push(j);
          }
      }
      components.push({ pixels, at: [part.left + (start % width), part.top + Math.floor(start / width)] });
    }
    components.sort((a, b) => b.pixels - a.pixels);
    for (const island of components.slice(1))
      if (island.pixels >= 4) islands.push({ part: part.name, pixels: island.pixels, at: island.at });
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        const a = picture.data[(y * width + x) * 4 + 3] / 255;
        if (a > 0) blendOver(image, ((part.top + y) * source.width + part.left + x) * 4, r, g, b, 0.55 * a);
      }
  });
  return { image, islands };
}

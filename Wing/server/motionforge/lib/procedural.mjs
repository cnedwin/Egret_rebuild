// SPDX-License-Identifier: Apache-2.0
// An original character drawn from simple shapes, part by part and complete under every overlap, then composited into
// the rest-pose illustration. It is MotionForge's own sample art and the body Egret Wing rigs when a game asks for
// skeletal animation before any picture exists. Colours and the held item come from the caller.
import { alphaComposite, createRaster } from './raster.mjs';

// Preview and publication must apply the same local palette and held item.
export function humanPalette(prompt) {
  let style = {
    coat: '#2F8F83',
    trim: '#F4C95D',
    cape: '#7A3B69',
    hair: '#3B2A4D',
    item: '#E8E2D0',
    held: /法杖|巫|魔|星|staff|mage/i.test(prompt)
      ? 'staff'
      : /盾|坦|卫|shield/i.test(prompt)
        ? 'shield'
        : /灯|lantern/i.test(prompt)
          ? 'lantern'
          : 'blade'
  };
  if (/火|焰|红|赤|烈|fire|flame/i.test(prompt))
    style = { ...style, coat: '#C2410C', trim: '#FDE047', cape: '#7F1D1D', item: '#FDBA74' };
  else if (/暗|影|紫|冥|shadow|void/i.test(prompt))
    style = { ...style, coat: '#5B21B6', trim: '#65DCD1', cape: '#2E1065', item: '#C4B5FD' };
  else if (/金|圣|光|皇|paladin|gold/i.test(prompt))
    style = { ...style, coat: '#E5B300', trim: '#FFFFFF', cape: '#0F766E', item: '#65DCD1' };

  if (/空手|徒手|unarmed|empty.handed/i.test(prompt)) style.held = 'none';
  return style;
}

const WIDTH = 320,
  HEIGHT = 420,
  SAMPLES = 4;

const hex = value => {
  const match = /^#?([0-9a-f]{6})$/i.exec(String(value ?? ''));
  if (!match) throw new Error('Colours are #RRGGBB: ' + value);
  const n = Number.parseInt(match[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
const shade = (rgb, amount) =>
  rgb.map(c => Math.max(0, Math.min(255, Math.round(amount < 0 ? c * (1 + amount) : c + (255 - c) * amount))));

// Shapes are inside-tests in canvas pixels, y down.
const ellipse = (cx, cy, rx, ry) => (x, y) => ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1;
function capsule(x1, y1, x2, y2, r) {
  const dx = x2 - x1,
    dy = y2 - y1,
    length = dx * dx + dy * dy;
  return (x, y) => {
    const t = length ? Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / length)) : 0;
    return (x - x1 - t * dx) ** 2 + (y - y1 - t * dy) ** 2 <= r * r;
  };
}
function polygon(points) {
  return (x, y) => {
    let inside = false;
    for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
      const [xi, yi] = points[i],
        [xj, yj] = points[j];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  };
}
function roundRect(left, top, width, height, r) {
  return (x, y) => {
    const qx = Math.max(left + r - x, 0, x - (left + width - r)),
      qy = Math.max(top + r - y, 0, y - (top + height - r));
    return qx * qx + qy * qy <= r * r;
  };
}
const union =
  (...shapes) =>
  (x, y) =>
    shapes.some(shape => shape(x, y));

/** Paints a shape over a raster with antialiased edges and a top-lit vertical shade. */
function paint(raster, shape, rgb, { light = 0.12, dark = -0.18, top = 0, bottom = HEIGHT, alpha = 1 } = {}) {
  const span = Math.max(1, bottom - top);
  for (let y = 0; y < raster.height; y++)
    for (let x = 0; x < raster.width; x++) {
      let covered = 0;
      for (let sy = 0; sy < SAMPLES; sy++)
        for (let sx = 0; sx < SAMPLES; sx++) if (shape(x + (sx + 0.5) / SAMPLES, y + (sy + 0.5) / SAMPLES)) covered++;
      if (!covered) continue;
      const t = Math.max(0, Math.min(1, (y - top) / span));
      const color = shade(rgb, light + (dark - light) * t);
      const a = (covered / (SAMPLES * SAMPLES)) * alpha;
      const i = (y * raster.width + x) * 4;
      const da = raster.data[i + 3] / 255,
        out = a + da * (1 - a);
      for (let c = 0; c < 3; c++)
        raster.data[i + c] = Math.round((color[c] * a + raster.data[i + c] * da * (1 - a)) / out);
      raster.data[i + 3] = Math.round(out * 255);
    }
}
/** Shape and outline: the outline is the shape grown by `width`, painted first in the dark line colour. */
function outlined(raster, shape, grown, rgb, line, options) {
  paint(raster, grown, line, { light: 0, dark: 0 });
  paint(raster, shape, rgb, options);
}
function crop(raster) {
  let left = raster.width,
    top = raster.height,
    right = -1,
    bottom = -1;
  for (let y = 0; y < raster.height; y++)
    for (let x = 0; x < raster.width; x++)
      if (raster.data[(y * raster.width + x) * 4 + 3]) {
        left = Math.min(left, x);
        right = Math.max(right, x);
        top = Math.min(top, y);
        bottom = Math.max(bottom, y);
      }
  if (right < 0) throw new Error('An empty part');
  left = Math.max(0, left - 2);
  top = Math.max(0, top - 2);
  right = Math.min(raster.width, right + 3);
  bottom = Math.min(raster.height, bottom + 3);
  const image = createRaster(right - left, bottom - top);
  for (let y = top; y < bottom; y++)
    image.data.set(
      raster.data.subarray((y * raster.width + left) * 4, (y * raster.width + right) * 4),
      (y - top) * image.width * 4
    );
  return { image, left, top };
}

export const DEFAULT_STYLE = Object.freeze({
  skin: '#F2C7A5',
  hair: '#3B2A4D',
  coat: '#2F8F83',
  trim: '#F4C95D',
  cape: '#7A3B69',
  boots: '#3A3F4B',
  item: '#E8E2D0',
  line: '#1E2230',
  held: 'lantern'
});
const ITEMS = ['lantern', 'blade', 'staff', 'shield', 'none'];

/**
 * Draws the character.
 * @param {Partial<typeof DEFAULT_STYLE>} style - colours as #RRGGBB and `held`: lantern, blade, staff, shield or none.
 * @returns {{source: object, manifest: object, images: Map<string, object>, roles: Record<string, string>}}
 *   the rest-pose illustration, a part manifest in MotionForge's pre-separated form, the part images, and the semantic
 *   roles of its bones for motion briefs.
 */
export function drawCharacter(style = {}) {
  const s = { ...DEFAULT_STYLE, ...style };
  if (!ITEMS.includes(s.held)) throw new Error('held is one of ' + ITEMS.join(', '));
  const c = Object.fromEntries(
    ['skin', 'hair', 'coat', 'trim', 'cape', 'boots', 'item', 'line'].map(key => [key, hex(s[key])])
  );
  const line = c.line;
  const parts = [];
  const add = (name, parent, pivot, draw, extra = {}) => {
    const raster = createRaster(WIDTH, HEIGHT);
    draw(raster);
    const { image, left, top } = crop(raster);
    parts.push({ name, parent, pivot, image, left, top, ...extra });
  };
  // Back to front.
  add(
    'cape',
    'torso',
    [160, 236],
    r =>
      outlined(
        r,
        polygon([
          [132, 232],
          [188, 232],
          [212, 338],
          [108, 338]
        ]),
        polygon([
          [129, 229],
          [191, 229],
          [216, 341],
          [104, 341]
        ]),
        c.cape,
        line,
        { top: 230, bottom: 340 }
      ),
    { joint_radius: 26 }
  );
  add(
    'arm_back',
    'torso',
    [130, 240],
    r => {
      outlined(r, capsule(130, 240, 116, 302, 11), capsule(130, 240, 116, 302, 13.5), shade(c.coat, -0.2), line, {
        top: 230,
        bottom: 310
      });
      outlined(r, ellipse(115, 310, 10, 10), ellipse(115, 310, 12.5, 12.5), shade(c.skin, -0.12), line, {
        top: 300,
        bottom: 320
      });
    },
    { joint_radius: 16 }
  );
  add(
    'leg_back',
    'torso',
    [142, 318],
    r => {
      outlined(r, capsule(142, 318, 138, 380, 14), capsule(142, 318, 138, 380, 16.5), shade(c.coat, -0.3), line, {
        top: 310,
        bottom: 390
      });
      outlined(r, roundRect(118, 378, 36, 18, 8), roundRect(115.5, 375.5, 41, 23, 10), c.boots, line, {
        top: 378,
        bottom: 396
      });
    },
    { joint_radius: 18 }
  );
  add(
    'leg_front',
    'torso',
    [178, 318],
    r => {
      outlined(r, capsule(178, 318, 184, 380, 14), capsule(178, 318, 184, 380, 16.5), shade(c.coat, -0.15), line, {
        top: 310,
        bottom: 390
      });
      outlined(r, roundRect(170, 378, 38, 18, 8), roundRect(167.5, 375.5, 43, 23, 10), c.boots, line, {
        top: 378,
        bottom: 396
      });
    },
    { joint_radius: 18 }
  );
  add('torso', null, [160, 322], r => {
    outlined(r, roundRect(122, 222, 76, 106, 22), roundRect(119.5, 219.5, 81, 111, 24), c.coat, line, {
      top: 222,
      bottom: 328
    });
    paint(r, roundRect(122, 292, 76, 10, 3), c.trim, { light: 0.1, dark: -0.1, top: 292, bottom: 302 });
    paint(r, roundRect(156, 228, 8, 64, 3), shade(c.trim, -0.1), { top: 228, bottom: 292 });
  });
  add(
    'head',
    'torso',
    [160, 218],
    r => {
      outlined(r, ellipse(160, 160, 60, 56), ellipse(160, 160, 62.5, 58.5), c.skin, line, {
        top: 104,
        bottom: 216,
        light: 0.15,
        dark: -0.08
      });
      paint(r, union(ellipse(160, 132, 64, 38), ellipse(116, 160, 16, 34), ellipse(206, 158, 14, 30)), c.hair, {
        top: 94,
        bottom: 190
      });
      paint(r, ellipse(140, 168, 7, 9), line, { light: 0, dark: 0 });
      paint(r, ellipse(184, 168, 7, 9), line, { light: 0, dark: 0 });
      paint(r, ellipse(142, 165, 2.4, 2.8), [255, 255, 255], { light: 0, dark: 0 });
      paint(r, ellipse(186, 165, 2.4, 2.8), [255, 255, 255], { light: 0, dark: 0 });
      paint(r, ellipse(130, 186, 9, 5), shade([236, 120, 120], 0), { light: 0, dark: 0, alpha: 0.35 });
      paint(r, ellipse(194, 186, 9, 5), shade([236, 120, 120], 0), { light: 0, dark: 0, alpha: 0.35 });
      paint(r, capsule(156, 192, 166, 192, 2.2), shade(line, 0.15), { light: 0, dark: 0 });
    },
    { joint_radius: 22 }
  );
  // The front arm is one continuous picture from shoulder to hand; its hand bone bends it at the wrist.
  add(
    'arm_front',
    'torso',
    [192, 240],
    r => {
      outlined(r, capsule(192, 240, 206, 300, 11), capsule(192, 240, 206, 300, 13.5), c.coat, line, {
        top: 230,
        bottom: 305
      });
      paint(r, roundRect(196, 286, 20, 9, 3), c.trim, { top: 286, bottom: 295 });
      outlined(r, ellipse(208, 310, 10.5, 10.5), ellipse(208, 310, 13, 13), c.skin, line, { top: 300, bottom: 322 });
    },
    {
      role: 'forearm',
      joint_radius: 16,
      mesh_joint: { name: 'front_hand', pivot: [206, 300], towards: [209, 318], transition: 12, grid: 8 }
    }
  );
  if (s.held !== 'none')
    add(
      'held',
      'front_hand',
      [208, 310],
      r => {
        const item = c.item;
        if (s.held === 'lantern') {
          paint(r, capsule(208, 312, 208, 326, 1.6), line, { light: 0, dark: 0 });
          outlined(r, roundRect(196, 326, 24, 30, 6), roundRect(193.5, 323.5, 29, 35, 8), c.trim, line, {
            top: 326,
            bottom: 356
          });
          paint(r, roundRect(201, 332, 14, 18, 4), [255, 236, 170], { light: 0.2, dark: 0, top: 332, bottom: 350 });
        } else if (s.held === 'blade') {
          outlined(
            r,
            polygon([
              [204, 306],
              [212, 306],
              [214, 226],
              [208, 210],
              [202, 226]
            ]),
            polygon([
              [201.5, 308],
              [214.5, 308],
              [216.5, 224],
              [208, 205],
              [199.5, 224]
            ]),
            item,
            line,
            { top: 210, bottom: 306, light: 0.25, dark: -0.05 }
          );
          outlined(r, roundRect(194, 304, 28, 6, 2), roundRect(191.5, 301.5, 33, 11, 3), c.trim, line);
        } else if (s.held === 'staff') {
          outlined(r, capsule(208, 340, 214, 218, 4), capsule(208, 340, 214, 218, 6.5), shade(c.boots, 0.35), line, {
            top: 218,
            bottom: 340
          });
          outlined(r, ellipse(214, 212, 11, 11), ellipse(214, 212, 13.5, 13.5), item, line, {
            light: 0.3,
            dark: -0.1,
            top: 200,
            bottom: 224
          });
        } else {
          outlined(r, ellipse(214, 304, 24, 30), ellipse(214, 304, 26.5, 32.5), item, line, { top: 274, bottom: 334 });
          paint(r, ellipse(214, 304, 9, 11), c.trim, { top: 294, bottom: 316 });
        }
      },
      { binding: 'rigid' }
    );
  const source = createRaster(WIDTH, HEIGHT);
  const images = new Map();
  const manifest = { width: WIDTH, height: HEIGHT, coordinates: 'native-image-top-left', parts: [] };
  for (const part of parts) {
    alphaComposite(source, part.image, part.left, part.top);
    const file = part.name + '.png';
    images.set(file, part.image);
    const { image, ...rest } = part;
    manifest.parts.push({ ...rest, file, width: image.width, height: image.height });
  }
  const roles = {
    body: 'torso',
    head: 'head',
    arm: 'arm_front',
    wrist: 'front_hand',
    back_arm: 'arm_back',
    back_leg: 'leg_back',
    front_leg: 'leg_front',
    cape: 'cape'
  };
  if (s.held !== 'none') roles.item = 'held';
  return { source, manifest, images, roles };
}

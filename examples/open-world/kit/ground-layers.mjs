// SPDX-License-Identifier: Apache-2.0
// Twelve ground materials made in code: each is a square that tiles, with colour and height in one picture and bumps,
// roughness and occlusion in the other, packed the way layered ground reads them. Nothing here needs a page, so a
// worker can run it.
import { tilingNoise } from './kit.mjs';

const clamp = (value, low = 0, high = 1) => Math.min(high, Math.max(low, value));
const mix = (a, b, t) => a + (b - a) * t;
const ease = (low, high, value) => {
  const t = clamp((value - low) / (high - low));
  return t * t * (3 - 2 * t);
};
const rgb = hex => [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255];
const pick = (random, colors) => colors[Math.floor(random() * colors.length) % colors.length];

/** A square that tiles: height, colour (sRGB, 0 to 255) and roughness for each texel, painted from low to high. */
class Patch {
  constructor(size, random) {
    this.size = size;
    this.random = random;
    this.height = new Float32Array(size * size);
    this.color = new Float32Array(size * size * 3);
    this.rough = new Float32Array(size * size);
  }
  /** Noise of several octaves, about 0 to 1, with `cells` bumps across the first. */
  noise(cells, octaves = 4, fall = 0.5) {
    const layers = [];
    let total = 0,
      weight = 1;
    for (let i = 0; i < octaves; i++) {
      layers.push([tilingNoise(this.random, cells << i), cells << i, weight]);
      total += weight;
      weight *= fall;
    }
    return (u, v) => {
      let sum = 0;
      for (const [noise, count, w] of layers) sum += noise(u * count, v * count) * w;
      return sum / total;
    };
  }
  /** Nearest points of a jittered grid: distance to the nearest and to the border with the next, and its number. */
  cells(count, jitter = 0.9) {
    const px = Float32Array.from({ length: count * count }, () => 0.5 + (this.random() - 0.5) * jitter),
      py = Float32Array.from({ length: count * count }, () => 0.5 + (this.random() - 0.5) * jitter);
    const out = { near: 0, border: 0, id: 0 };
    return (u, v) => {
      const x = u * count,
        y = v * count,
        cx = Math.floor(x),
        cy = Math.floor(y);
      let first = 9,
        second = 9;
      for (let j = -1; j <= 1; j++)
        for (let i = -1; i <= 1; i++) {
          const id = ((((cy + j) % count) + count) % count) * count + ((((cx + i) % count) + count) % count);
          const d = Math.hypot(cx + i + px[id] - x, cy + j + py[id] - y);
          if (d < first) {
            second = first;
            first = d;
            out.id = id;
          } else if (d < second) second = d;
        }
      out.near = first;
      out.border = second - first;
      return out;
    };
  }
  /** Set every texel: `at(u, v)` answers [height, r, g, b, roughness]. */
  fill(at) {
    const { size } = this;
    for (let y = 0, i = 0; y < size; y++)
      for (let x = 0; x < size; x++, i++) {
        const [h, r, g, b, rough] = at(x / size, y / size);
        this.height[i] = h;
        this.color[i * 3] = r;
        this.color[i * 3 + 1] = g;
        this.color[i * 3 + 2] = b;
        this.rough[i] = rough;
      }
  }
  /**
   * Lay one shape over what is there where it stands higher. `shape(s, t)`, both -1 to 1 along and across, answers its
   * thickness from 0 to 1, or less than 0 outside it.
   */
  stamp({ x, y, along, across, turn, base, thick, color, rough, shape }) {
    const { size } = this,
      cos = Math.cos(turn),
      sin = Math.sin(turn),
      reach = Math.ceil(Math.hypot(along, across));
    for (let j = -reach; j <= reach; j++)
      for (let i = -reach; i <= reach; i++) {
        const s = (i * cos + j * sin) / along,
          t = (j * cos - i * sin) / across;
        if (s < -1 || s > 1 || t < -1 || t > 1) continue;
        const depth = shape(s, t);
        if (depth < 0) continue;
        const at = ((((y + j) % size) + size) % size) * size + ((((x + i) % size) + size) % size),
          h = base + thick * depth;
        if (h <= this.height[at]) continue;
        this.height[at] = h;
        const shade = 0.72 + 0.4 * depth;
        for (let c = 0; c < 3; c++) this.color[at * 3 + c] = color[c] * shade;
        this.rough[at] = rough;
      }
  }
  /** Scatter shapes; `each(k)` with k from 0 to 1 answers what `stamp` takes besides the place. */
  scatter(count, each) {
    const { random, size } = this;
    for (let i = 0; i < count; i++)
      this.stamp({
        x: Math.floor(random() * size),
        y: Math.floor(random() * size),
        turn: random() * Math.PI * 2,
        ...each(i / count)
      });
  }
  /** Mean over a square that reaches `reach` texels to each side, across the borders too, from running sums. */
  soften(values, reach) {
    const { size } = this,
      line = new Float32Array(size);
    for (const step of [1, size])
      for (let r = 0; r < size; r++) {
        const start = step === 1 ? r * size : r;
        let sum = 0;
        for (let i = -reach; i <= reach; i++) sum += values[start + ((i + size) % size) * step];
        for (let i = 0; i < size; i++) {
          line[i] = sum / (2 * reach + 1);
          sum += values[start + ((i + reach + 1) % size) * step] - values[start + ((i - reach + size) % size) * step];
        }
        for (let i = 0; i < size; i++) values[start + i * step] = line[i];
      }
    return values;
  }
  /** The two packed pictures. `relief` is the height of the ground as a share of the tile's width. */
  finish(relief) {
    const { size, height, color, rough } = this,
      count = size * size,
      sorted = Float32Array.from(height).sort(),
      low = sorted[Math.floor(count * 0.005)],
      high = sorted[Math.floor(count * 0.995)],
      h = Float32Array.from(height, value => clamp((value - low) / (high - low || 1)));
    // Occlusion: how far a point lies under the mean of what surrounds it.
    const blur = this.soften(Float32Array.from(h), Math.max(2, size >> 6));
    // Broad light and dark patches are what the eye finds again in the next tile, so they are evened out.
    const light = Float32Array.from(h, (_, i) => color[i * 3] * 0.3 + color[i * 3 + 1] * 0.6 + color[i * 3 + 2] * 0.1),
      mean = light.reduce((sum, value) => sum + value, 0) / count,
      broad = this.soften(this.soften(light, size >> 3), size >> 3);
    for (let i = 0; i < count; i++) {
      const even = mix(1, mean / broad[i], 0.85);
      for (let c = 0; c < 3; c++) color[i * 3 + c] *= even;
    }
    const packedColor = new Uint8Array(count * 4),
      surface = new Uint8Array(count * 4);
    for (let y = 0, i = 0; y < size; y++)
      for (let x = 0; x < size; x++, i++) {
        const row = y * size,
          dx = h[row + ((x + 1) % size)] - h[row + ((x + size - 1) % size)],
          dy = h[((y + 1) % size) * size + x] - h[((y + size - 1) % size) * size + x],
          nx = -dx * 0.5 * size * relief,
          // Rows run down the picture and green points up it.
          ny = dy * 0.5 * size * relief,
          length = Math.hypot(nx, ny, 1),
          shadow = clamp(1 - Math.max(0, blur[i] - h[i]) * 1.6, 0.25);
        for (let c = 0; c < 3; c++) packedColor[i * 4 + c] = clamp(color[i * 3 + c] * (0.6 + 0.4 * shadow), 0, 255);
        packedColor[i * 4 + 3] = Math.round(h[i] * 255);
        surface[i * 4] = Math.round((nx / length) * 127.5 + 127.5);
        surface[i * 4 + 1] = Math.round((ny / length) * 127.5 + 127.5);
        surface[i * 4 + 2] = Math.round(clamp(rough[i], 0.05) * 255);
        surface[i * 4 + 3] = Math.round(shadow * 255);
      }
    return { color: packedColor, surface };
  }
}

const tint = (color, by) => color.map(value => value * by);
const blade = (s, t) => {
  const width = 1 - Math.abs(s) ** 3;
  return Math.abs(t) < width ? (1 - (t / width) ** 2) * (0.45 + 0.55 * (s * 0.5 + 0.5)) : -1;
};
const pebble = (s, t) => {
  const d = s * s + t * t;
  return d < 1 ? Math.sqrt(1 - d) : -1;
};
const leaf = (s, t) => {
  const width = (1 - s * s) * (0.75 - 0.25 * s);
  if (Math.abs(t) >= width) return -1;
  return Math.abs(t) < 0.06 ? 0.35 : 0.6 + 0.4 * Math.abs(t / width);
};

function soil(patch, dark, light, { cells = 6, grains = 0.35, roughness = 0.95 } = {}) {
  const broad = patch.noise(cells, 5),
    fine = patch.noise(64, 2),
    a = rgb(dark),
    b = rgb(light);
  patch.fill((u, v) => {
    const n = broad(u, v),
      g = fine(u, v),
      h = n * (1 - grains) + g * grains,
      t = clamp(h * 1.6 - 0.3);
    return [h * 0.3, mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t), roughness];
  });
}
function grass(patch, count, colors, long, roughness) {
  const scale = patch.size / 512;
  patch.scatter(count * scale * scale, k => ({
    along: (long * (0.6 + patch.random() * 0.8) * scale) / 2 + 2,
    across: (1.1 + patch.random() * 1.1) * scale + 0.4,
    base: 0.15 + 0.5 * k,
    thick: 0.35,
    color: tint(rgb(pick(patch.random, colors)), 0.5 + 0.55 * k + patch.random() * 0.15),
    rough: roughness,
    shape: blade
  }));
}
function stones(patch, count, [small, large], colors, { base = 0.1, thick = 1, flat = 0.75, roughness = 0.75 } = {}) {
  const scale = patch.size / 512;
  patch.scatter(count, () => {
    const radius = mix(small, large, patch.random() ** 2) * scale;
    return {
      along: radius,
      across: radius * mix(flat, 1, patch.random()),
      base,
      thick: (thick * radius) / (large * scale),
      color: tint(rgb(pick(patch.random, colors)), 0.8 + patch.random() * 0.35),
      rough: roughness + patch.random() * 0.12,
      shape: pebble
    };
  });
}

/** Name, metres one tile covers, relief as a share of the tile, blend depth and the painter of each layer. */
export const GROUND_LAYERS = [
  {
    name: 'grass',
    size: 2.2,
    relief: 0.035,
    heightBlend: 0.45,
    paint(p) {
      soil(p, 0x2c2a18, 0x4a4426);
      grass(p, 9000, [0x66703a, 0x5b6833, 0x737a44, 0x4f5d30, 0x857f4e], 46, 0.82);
    }
  },
  {
    name: 'dry-grass',
    size: 2.6,
    relief: 0.035,
    heightBlend: 0.45,
    paint(p) {
      soil(p, 0x4a3b22, 0x7a6640);
      grass(p, 7000, [0xb39a5a, 0xa58b4c, 0xc2ab6e, 0x8f7a42, 0x92904e], 54, 0.86);
    }
  },
  {
    name: 'litter',
    size: 1.8,
    relief: 0.03,
    heightBlend: 0.35,
    paint(p) {
      soil(p, 0x241a10, 0x44321e);
      const scale = p.size / 512;
      p.scatter(1500, k => {
        const long = (11 + p.random() * 13) * scale;
        return {
          along: long,
          across: long * (0.4 + p.random() * 0.25),
          base: 0.1 + 0.7 * k,
          thick: 0.16,
          color: tint(
            rgb(pick(p.random, [0x8a5a2c, 0x74481f, 0xa1733a, 0x5e3d20, 0x90682f, 0x6b5a30])),
            0.55 + 0.5 * k
          ),
          rough: 0.72 + p.random() * 0.15,
          shape: leaf
        };
      });
    }
  },
  {
    name: 'moss',
    size: 2.4,
    relief: 0.04,
    heightBlend: 0.6,
    paint(p) {
      const cushions = p.cells(11, 1),
        swell = p.noise(9, 3);
      const lumps = (u, v) => {
        const w = (swell(u, v) - 0.5) * 0.12,
          { near } = cushions(u + w, v - w);
        return clamp(1 - near * near * 1.3) * 0.7 + swell(v, u) * 0.3;
      };
      p.fill((u, v) => {
        const h = lumps(u, v),
          t = clamp(h * 1.5 - 0.25);
        return [h * 0.75, mix(30, 62, t), mix(36, 66, t), mix(14, 26, t), 0.95];
      });
      const scale = p.size / 512;
      // Short stalks that follow the cushions: each starts from the height it is laid on.
      for (let i = 0; i < 26000 * scale * scale; i++) {
        const x = Math.floor(p.random() * p.size),
          y = Math.floor(p.random() * p.size),
          h = p.height[y * p.size + x];
        p.stamp({
          x,
          y,
          turn: p.random() * Math.PI * 2,
          along: 4.5 * scale,
          across: 1.2 * scale + 0.3,
          base: Math.min(h, lumps(x / p.size, y / p.size) * 0.75) + p.random() * 0.06,
          thick: 0.12,
          color: tint(
            rgb(pick(p.random, [0x7b8134, 0x6a7430, 0x8d8b45, 0x59662a])),
            0.55 + 0.6 * h + p.random() * 0.15
          ),
          rough: 0.93,
          shape: blade
        });
      }
    }
  },
  {
    name: 'soil',
    size: 2.4,
    relief: 0.03,
    heightBlend: 0.3,
    paint(p) {
      soil(p, 0x3a2a1a, 0x7d6143, { cells: 9, grains: 0.45 });
      stones(p, 170, [2, 8], [0x85705a, 0x6d5c49, 0x978674], { base: 0.18, thick: 0.2 });
    }
  },
  {
    name: 'cracked-mud',
    size: 3,
    relief: 0.02,
    heightBlend: 0.15,
    paint(p) {
      const plates = p.cells(8),
        wobble = p.noise(16, 3),
        grain = p.noise(48, 3);
      p.fill((u, v) => {
        const w = (wobble(u, v) - 0.5) * 0.045,
          cell = plates(u + w, v - w),
          plate = ease(0.02, 0.16, cell.border),
          g = grain(u, v),
          shade = 0.86 + ((cell.id * 37) % 11) / 40;
        const h = plate * 0.8 + g * 0.2 - ease(0.2, 0.8, cell.near) * 0.15;
        const c = mix(0.35, 1, plate) * (0.8 + 0.35 * g) * shade;
        return [h, 138 * c, 116 * c, 90 * c, mix(0.98, 0.8, plate)];
      });
    }
  },
  {
    name: 'sand',
    size: 2.8,
    relief: 0.012,
    heightBlend: 0.5,
    paint(p) {
      const bend = p.noise(3, 3),
        grain = p.noise(128, 2),
        broad = p.noise(4, 3);
      p.fill((u, v) => {
        const wave = 0.5 + 0.5 * Math.sin((v * 17 + bend(u, v) * 2.6) * Math.PI * 2),
          g = grain(u, v),
          h = wave ** 1.6 * 0.75 + g * 0.25,
          c = 0.84 + 0.12 * h + 0.1 * (broad(u, v) - 0.5) + 0.12 * (g - 0.5);
        return [h, 214 * c, 184 * c, 136 * c, 0.93];
      });
    }
  },
  {
    name: 'gravel',
    size: 1.6,
    relief: 0.035,
    heightBlend: 0.12,
    paint(p) {
      soil(p, 0x3c362d, 0x6a6052);
      stones(p, 2600, [4, 15], [0x8d8778, 0x6f6a60, 0xa39a88, 0x7d7264, 0x575650], { base: 0.12 });
    }
  },
  {
    name: 'cobbles',
    size: 3,
    relief: 0.05,
    heightBlend: 0.12,
    paint(p) {
      soil(p, 0x3d3526, 0x716249);
      stones(p, 900, [5, 12], [0x7b766a, 0x938b7b], { base: 0.08, thick: 0.35 });
      stones(p, 230, [20, 46], [0x86857d, 0x6c6e6d, 0x9b968a, 0x5d5f60, 0x8b7d6b], { base: 0.05, roughness: 0.6 });
    }
  },
  {
    name: 'rock',
    size: 5,
    relief: 0.06,
    heightBlend: 0.2,
    paint(p) {
      const broad = p.noise(3, 6, 0.55),
        folds = p.noise(4, 5, 0.5),
        grain = p.noise(64, 3),
        cracks = p.cells(4),
        lichen = p.noise(9, 4);
      p.fill((u, v) => {
        const n = broad(u, v),
          w = (folds(v, u) - 0.5) * 0.22,
          // Folded noise makes sharp crests; steps in it make the ledges of split stone.
          crest = 1 - Math.abs(folds(u, v) * 2 - 1) ** 0.7,
          raised = (n * 0.6 + crest * 0.4) * 7,
          step = (Math.floor(raised) + ease(0.55, 1, raised - Math.floor(raised))) / 7,
          crack = ease(0, 0.045, cracks(u + w, v - w).border),
          g = grain(u, v);
        const h = step * 0.75 + n * 0.25 + g * 0.05 - (1 - crack) * 0.16;
        const moss = ease(0.6, 0.75, lichen(u, v)) * 0.5,
          c = (0.8 + 0.2 * crack) * (0.62 + 0.42 * step + 0.2 * (g - 0.5));
        return [h, mix(146, 128, moss) * c, mix(140, 126, moss) * c, mix(130, 88, moss) * c, 0.78 + 0.14 * g];
      });
    }
  },
  {
    name: 'cliff',
    size: 9,
    relief: 0.055,
    heightBlend: 0.2,
    paint(p) {
      const warp = p.noise(3, 4),
        rough = p.noise(10, 5, 0.6),
        bands = 15,
        shift = Array.from({ length: bands }, () => p.random()),
        tone = Array.from({ length: bands }, () => p.random()),
        joints = p.cells(9);
      p.fill((u, v) => {
        // Layers of rock run across the picture, each standing out by its own amount and weathered at its edge.
        const y = v * bands + 0.7 * Math.sin(v * 12.566) + 0.12 * Math.sin(v * 31.416 + 1.3) + (warp(u, v) - 0.5) * 1.3,
          whole = Math.floor(y),
          band = ((whole % bands) + bands) % bands,
          part = y - whole,
          edge = ease(0, 0.16, part) * ease(1, 0.72, part),
          n = rough(u, v),
          joint = ease(0, 0.03, joints(u, v * 0.999).border),
          h = edge * (0.35 + 0.5 * shift[band]) * (0.75 + 0.25 * joint) + n * 0.45,
          c = (0.5 + 0.35 * edge + 0.35 * n) * (0.86 + 0.24 * tone[band]) * (0.8 + 0.2 * joint);
        return [h, 164 * c, mix(136, 150, tone[band]) * c, mix(108, 134, tone[band]) * c, 0.86];
      });
    }
  },
  {
    name: 'scree',
    size: 3.4,
    relief: 0.06,
    heightBlend: 0.12,
    paint(p) {
      soil(p, 0x34322f, 0x5b5750);
      const scale = p.size / 512;
      p.scatter(1500, k => {
        const long = (9 + p.random() ** 2 * 34) * scale,
          skew = p.random() * 0.6 - 0.3;
        return {
          along: long,
          across: long * (0.4 + p.random() * 0.4),
          base: 0.1 + 0.35 * k,
          thick: 0.5,
          color: tint(rgb(pick(p.random, [0x77756f, 0x62625f, 0x8b867c, 0x54555a, 0x7f7668])), 0.75 + p.random() * 0.4),
          rough: 0.78 + p.random() * 0.12,
          // A broken slab: straight sides, a tilted face and worn corners.
          shape: (s, t) => {
            const side = 1 - Math.max(Math.abs(s + t * skew), Math.abs(t), (Math.abs(s) + Math.abs(t)) * 0.72);
            return side < 0 ? -1 : ease(0, 0.18, side) * (0.72 + 0.28 * s);
          }
        };
      });
    }
  }
];

/** Paint the layers, `size` texels a side; returns for each its two packed pictures. */
export function paintGroundLayers(seeded, size = 512) {
  return GROUND_LAYERS.map((layer, index) => {
    const patch = new Patch(size, seeded(101 + index));
    layer.paint(patch);
    return patch.finish(layer.relief);
  });
}

// SPDX-License-Identifier: Apache-2.0
// Layered ground: the data format of layers and weights, tools that make weights from a height field and pack the maps
// of a layer, and the material that draws them. DOM-free.
import { World3DError, requireCount3D, requireFinite3D, requirePositive3D } from './core3D.js';
import type { HeightField3D } from './Terrain3D.js';
import { TERRAIN_LAYER_UNIFORMS_3D } from './terrainLayersShader3D.js';

/** The most layers one ground can have, and the largest side of a weight map made here. */
export const TERRAIN_LAYERS3D_LIMITS = Object.freeze({ maxLayers: 16, maxWeightSize: 4096 } as const);

/** Floats in the uniforms of layered ground. */
export const TERRAIN_LAYER_FLOATS_3D = (TERRAIN_LAYER_UNIFORMS_3D.layers + TERRAIN_LAYERS3D_LIMITS.maxLayers) * 4;

/** How one layer of the ground repeats and joins the others. */
export interface TerrainLayer3D {
  /** Metres one repeat of its pictures covers. */
  readonly size: number;
  /**
   * How softly it blends with a layer standing higher, from 0 (only the higher one shows, with a sharp border that
   * follows the stones) to 1 (an even fade). Default 0.35.
   */
  readonly heightBlend?: number;
  /** Strength of its bumps. Default 1. */
  readonly normalScale?: number;
  /** Multiplies the roughness of its picture. Default 1. */
  readonly roughness?: number;
}
/** The settings of layered ground that become its uniforms. */
export interface TerrainLayersSettings3D {
  /** One to sixteen layers, in the order of the pictures and of the weight channels. */
  readonly layers: readonly TerrainLayer3D[];
  /**
   * The world rectangle the weight map covers, from its corner at the smallest x and z. Without it the map follows the
   * coordinates of the mesh, which cover a terrain with `uvScale` 1 once.
   */
  readonly area?: { readonly x: number; readonly z: number; readonly width: number; readonly depth: number };
  /**
   * Steepness, as 1 minus the upward part of the normal, where pictures begin to be projected from the sides and where
   * they are so entirely. `false` always projects from above, which stretches them on cliffs. Default 0.2 to 0.4.
   */
  readonly triplanar?: { readonly start: number; readonly end: number } | false;
  /** Shift the pictures from place to place so that their repeats do not line up. Default true. */
  readonly breakRepetition?: boolean;
  /** Strength of slow changes of shade across the land, 0 to 1. Default 0.14. */
  readonly macroVariation?: number;
  /** How much water can stand on level ground when it is wet, 0 to 1. Default 0.7. */
  readonly puddles?: number;
}

const share = (value: number | undefined, fallback: number, name: string): number => {
  const result = requireFinite3D(value ?? fallback, name);
  if (result < 0 || result > 1) throw new World3DError('WORLD3D_INPUT_INVALID', name + ' is from 0 to 1');
  return result;
};

/** The uniforms of layered ground, checked; the weight map's size comes from its picture. */
export function terrainLayerUniforms3D(
  settings: TerrainLayersSettings3D,
  weightWidth: number,
  weightHeight: number,
  out = new Float32Array(TERRAIN_LAYER_FLOATS_3D)
): Float32Array {
  const layers = settings.layers;
  if (!Array.isArray(layers) || layers.length < 1 || layers.length > TERRAIN_LAYERS3D_LIMITS.maxLayers)
    throw new World3DError(
      'WORLD3D_INPUT_INVALID',
      `layered ground takes 1 to ${TERRAIN_LAYERS3D_LIMITS.maxLayers} layers`
    );
  const U = TERRAIN_LAYER_UNIFORMS_3D,
    triplanar = settings.triplanar ?? { start: 0.2, end: 0.4 };
  let start = 10,
    end = 11;
  if (triplanar !== false) {
    start = share(triplanar.start, 0, 'triplanar.start');
    end = share(triplanar.end, 0, 'triplanar.end');
    if (end <= start) throw new World3DError('WORLD3D_INPUT_INVALID', 'triplanar.end lies above triplanar.start');
  }
  out.set([layers.length, start, end, share(settings.macroVariation, 0.14, 'macroVariation')], U.options * 4);
  const area = settings.area;
  if (area) {
    const width = requirePositive3D(area.width, 'area.width'),
      depth = requirePositive3D(area.depth, 'area.depth');
    out.set(
      [1 / width, 1 / depth, -requireFinite3D(area.x, 'area.x') / width, -requireFinite3D(area.z, 'area.z') / depth],
      U.area * 4
    );
  } else out.set([1, 1, 0, 0], U.area * 4);
  out.set([weightWidth, weightHeight, area ? 1 : 0, settings.breakRepetition === false ? 0 : 1], U.weightMap * 4);
  out.set([0.82, 0.86, 0.92, share(settings.puddles, 0.7, 'puddles')], U.snow * 4);
  for (let i = 0; i < layers.length; i++) {
    const layer = layers[i]!;
    out.set(
      [
        1 / requirePositive3D(layer.size, 'layer size'),
        // Nothing at all below the highest layer would leave a border one pixel wide that flickers.
        Math.max(0.02, share(layer.heightBlend, 0.35, 'layer heightBlend')),
        requireFinite3D(layer.normalScale ?? 1, 'layer normalScale'),
        requirePositive3D(layer.roughness ?? 1, 'layer roughness')
      ],
      (U.layers + i) * 4
    );
  }
  return out;
}

/**
 * Where one layer goes. Layers are laid in order, each over the ones before, so the first is what remains where no
 * other one goes and needs no rule.
 */
export interface TerrainLayerRule3D {
  /** Lowest and highest ground it covers, in the heights of the field. */
  readonly height?: readonly [number, number];
  /** How far past `height` it fades out. Default: a tenth of the range, at least a tenth of a metre. */
  readonly heightFade?: number;
  /** Gentlest and steepest ground it covers: 0 is level and 1 a vertical wall, as for `colorAt`. */
  readonly slope?: readonly [number, number];
  /** How far past `slope` it fades out. Default 0.08. */
  readonly slopeFade?: number;
  /** Leaves patches bare: `size` is how wide they are in metres and `amount`, 0 to 1, how much of the layer they take. */
  readonly patches?: { readonly size: number; readonly amount: number };
  /** Anything else, such as a path or a shore: called with a point of the field, answers 0 to 1. */
  readonly mask?: (x: number, z: number, height: number, slope: number) => number;
  /** How much of it lies where the rules hold entirely. Default 1. */
  readonly strength?: number;
}
/** The size of a weight map and where its field lies. */
export interface TerrainWeightsOptions3D {
  /** Texels along x and z. Default: one a sample of the field. */
  readonly width?: number;
  readonly height?: number;
  /** World position of the field's center, so that patches run on from one streamed tile to the next. Default 0, 0. */
  readonly origin?: readonly [number, number];
  /** Heights past the edges of the field, as for `createTerrain3D`, so that tiles agree on the slope at their border. */
  readonly beyond?: (x: number, z: number) => number | undefined;
}
/** Weights of layers as RGBA pages: layer `i` is channel `i % 4` of page `i / 4`. They add up to 255 at each texel. */
export interface TerrainWeights3D {
  readonly width: number;
  readonly height: number;
  readonly pages: readonly Uint8Array[];
}

function patchHash(x: number, z: number): number {
  let h = Math.imul(x, 0x9e3779b1) ^ Math.imul(z, 0x85ebca77);
  h = Math.imul(h ^ (h >>> 15), 0xc2b2ae3d);
  return ((h ^ (h >>> 13)) & 0xffffff) / 0xffffff;
}
function patchNoise(x: number, z: number): number {
  const ix = Math.floor(x),
    iz = Math.floor(z),
    fx = x - ix,
    fz = z - iz,
    sx = fx * fx * (3 - 2 * fx),
    sz = fz * fz * (3 - 2 * fz);
  const near = patchHash(ix, iz) * (1 - sx) + patchHash(ix + 1, iz) * sx,
    far = patchHash(ix, iz + 1) * (1 - sx) + patchHash(ix + 1, iz + 1) * sx;
  return near * (1 - sz) + far * sz;
}
const ease = (low: number, high: number, value: number): number => {
  const t = Math.min(1, Math.max(0, (value - low) / (high - low)));
  return t * t * (3 - 2 * t);
};
/** 1 from `low` to `high`, falling to 0 over `fade` on either side. */
const between = (low: number, high: number, fade: number, value: number): number =>
  fade > 0
    ? ease(low - fade, low, value) * (1 - ease(high, high + fade, value))
    : value >= low && value <= high
      ? 1
      : 0;

/**
 * Make weight maps from the heights and slopes of a field. The outermost texels lie on the border of the field, so the
 * maps of tiles that share their border samples meet. It runs at once: a map of 1024 x 1024 with twelve rules takes
 * tenths of a second, so make large ones in a worker or while loading.
 */
export function createTerrainWeights3D(
  field: HeightField3D,
  rules: readonly TerrainLayerRule3D[],
  options: TerrainWeightsOptions3D = {}
): TerrainWeights3D {
  if (!Array.isArray(rules) || rules.length < 1 || rules.length > TERRAIN_LAYERS3D_LIMITS.maxLayers)
    throw new World3DError(
      'WORLD3D_INPUT_INVALID',
      `terrain weights take 1 to ${TERRAIN_LAYERS3D_LIMITS.maxLayers} layer rules`
    );
  const limit = TERRAIN_LAYERS3D_LIMITS.maxWeightSize,
    width = requireCount3D(options.width ?? Math.min(field.columns, limit), 'weight map width', limit),
    height = requireCount3D(options.height ?? Math.min(field.rows, limit), 'weight map height', limit);
  if (width < 2 || height < 2)
    throw new World3DError('WORLD3D_INPUT_INVALID', 'a weight map needs at least 2 x 2 texels');
  const originX = requireFinite3D(options.origin?.[0] ?? 0, 'origin'),
    originZ = requireFinite3D(options.origin?.[1] ?? 0, 'origin');
  const plans = rules.map(rule => {
    const [low, high] = rule.height ?? [0, 0],
      [flat, steep] = rule.slope ?? [0, 0];
    if (!(low <= high) || !(flat <= steep))
      throw new World3DError('WORLD3D_INPUT_INVALID', 'a layer rule gives its height and slope from low to high');
    const heightFade = requireFinite3D(
        rule.heightFade ?? Math.max(0.1, Math.min(high - low, field.maxHeight - field.minHeight) * 0.1),
        'heightFade'
      ),
      slopeFade = requireFinite3D(rule.slopeFade ?? 0.08, 'slopeFade');
    if (heightFade < 0 || slopeFade < 0)
      throw new World3DError('WORLD3D_INPUT_INVALID', 'heightFade and slopeFade are not negative');
    return {
      rule,
      low,
      high,
      flat,
      steep,
      heightFade,
      slopeFade,
      strength: share(rule.strength, 1, 'strength'),
      patch: rule.patches ? 1 / requirePositive3D(rule.patches.size, 'patches.size') : 0,
      bare: rule.patches ? share(rule.patches.amount, 0, 'patches.amount') : 0
    };
  });
  const count = plans.length,
    pages = Array.from({ length: Math.ceil(count / 4) }, () => new Uint8Array(width * height * 4)),
    weights = new Float64Array(count),
    normal = [0, 1, 0];
  for (let row = 0; row < height; row++) {
    const z = (row / (height - 1) - 0.5) * field.depth;
    for (let column = 0; column < width; column++) {
      const x = (column / (width - 1) - 0.5) * field.width,
        y = field.heightAt(x, z);
      field.normalAt(x, z, normal, options.beyond);
      const slope = 1 - normal[1]!;
      weights.fill(0);
      weights[0] = 1;
      for (let i = 1; i < count; i++) {
        const plan = plans[i]!,
          { rule } = plan;
        let cover = plan.strength;
        if (rule.height) cover *= between(plan.low, plan.high, plan.heightFade, y);
        if (rule.slope) cover *= between(plan.flat, plan.steep, plan.slopeFade, slope);
        if (cover > 0 && plan.bare > 0) {
          const px = (x + originX) * plan.patch + i * 13,
            pz = (z + originZ) * plan.patch - i * 7,
            n =
              patchNoise(px, pz) * 0.56 + patchNoise(px * 3.1, pz * 3.1) * 0.26 + patchNoise(px * 9.7, pz * 9.7) * 0.18;
          // The noise seldom leaves 0.25 to 0.75; stretched, `amount` is about the share left bare.
          cover *= ease(plan.bare - 0.2, plan.bare + 0.2, (n - 0.25) / 0.5 + (plan.bare >= 1 ? -1 : 0));
        }
        if (cover > 0 && rule.mask)
          cover *= Math.min(1, Math.max(0, requireFinite3D(rule.mask(x, z, y, slope), 'mask')));
        if (cover <= 0) continue;
        for (let below = 0; below < i; below++) weights[below]! *= 1 - cover;
        weights[i] = cover;
      }
      // Rounded down, then what is missing to 255 goes to the strongest layer.
      const at = (row * width + column) * 4;
      let left = 255,
        strongest = 0;
      for (let i = 0; i < count; i++) {
        const whole = Math.floor(weights[i]! * 255 + 1e-6);
        pages[i >> 2]![at + (i & 3)] = whole;
        left -= whole;
        if (weights[i]! > weights[strongest]!) strongest = i;
      }
      pages[strongest >> 2]![at + (strongest & 3)]! += left;
    }
  }
  return { width, height, pages };
}

/** The pictures of one layer, each RGBA pixels of one size; grey ones are read from their red channel. */
export interface TerrainLayerMaps3D {
  readonly width: number;
  readonly height: number;
  /** Colour, sRGB. */
  readonly color: ArrayLike<number>;
  /** How far each point stands out, 0 to 255. Without it the layer blends as if level. */
  readonly heights?: ArrayLike<number>;
  /** Bumps, with green up the picture. */
  readonly normal?: ArrayLike<number>;
  readonly roughness?: ArrayLike<number>;
  readonly occlusion?: ArrayLike<number>;
}
/**
 * Pack the pictures of a layer into the two that layered ground reads: `color` with the height in its alpha, and
 * `surface` with the bumps in red and green, the roughness in blue and the occlusion in alpha.
 */
export function packTerrainLayer3D(maps: TerrainLayerMaps3D): {
  readonly color: Uint8Array;
  readonly surface: Uint8Array;
} {
  const texels = requirePositive3D(maps.width, 'width') * requirePositive3D(maps.height, 'height'),
    { heights, normal, roughness, occlusion } = maps;
  for (const name of ['color', 'heights', 'normal', 'roughness', 'occlusion'] as const) {
    const data = maps[name];
    if ((data !== undefined || name === 'color') && data?.length !== texels * 4)
      throw new World3DError('WORLD3D_INPUT_INVALID', `${name} is RGBA pixels of ${maps.width} x ${maps.height}`);
  }
  const color = new Uint8Array(texels * 4),
    surface = new Uint8Array(texels * 4);
  for (let i = 0; i < texels * 4; i += 4) {
    color[i] = maps.color[i]!;
    color[i + 1] = maps.color[i + 1]!;
    color[i + 2] = maps.color[i + 2]!;
    color[i + 3] = heights ? heights[i]! : 128;
    surface[i] = normal ? normal[i]! : 128;
    surface[i + 1] = normal ? normal[i + 1]! : 128;
    surface[i + 2] = roughness ? roughness[i]! : 230;
    surface[i + 3] = occlusion ? occlusion[i]! : 255;
  }
  return { color, surface };
}

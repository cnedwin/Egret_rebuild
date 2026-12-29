// SPDX-License-Identifier: Apache-2.0
// A model as pictures of itself, taken from many directions of the upper half sphere and kept in two atlases, for
// drawing it far away as one quad. The directions lie on an octahedral grid, so that the pictures around any view are
// found without a search and three of them are blended (octahedral impostors after R. Brucks, 2018; octahedral mapping
// after Engelhardt and Dachsbacher, 2008).
import { Resource3D, World3DError, requireCount3D, requirePositive3D } from './core3D.js';
import type { Geometry3D } from './Geometry3D.js';
import { IMPOSTOR_SHADER_3D } from './massShader3D.js';
import { Material3D } from './Material3D.js';
import { createMaterialExtension3D } from './MaterialExtension3D.js';
import { createPlaneGeometry3D } from './primitives3D.js';
import { RenderTarget3D, Texture3D } from './Texture3D.js';
import type { TextureSource3D } from './Texture3D.js';

/** The most pictures along an edge of the atlas, and the largest picture. */
export const IMPOSTOR3D_LIMITS = Object.freeze({ maxGrid: 16, maxTile: 512, maxAtlas: 8192 } as const);

/** The pictures of a model, as `bakeImpostor3D` makes them. Plain values, to be saved and loaded. */
export interface ImpostorData3D {
  /** Pictures along each edge of the atlas. */
  readonly grid: number;
  /** The sphere around the model: centre and radius, in the model's own space. */
  readonly center: readonly [number, number, number];
  readonly radius: number;
  /** One roughness for the whole model. */
  readonly roughness: number;
  /** Atlas of colours, sRGB, with coverage in alpha. */
  readonly color: TextureSource3D;
  /** Atlas of normals in the model's space, 0 to 255 for -1 to 1, with the height above the picture's plane in alpha. */
  readonly normalDepth: TextureSource3D;
}

const invalid = (what: string) => new World3DError('WORLD3D_INPUT_INVALID', what);

/** The view direction, from the model outward, of picture `column`, `row` of a grid. */
export function impostorDirection3D(out: number[], column: number, row: number, grid: number): number[] {
  const u = (column / (grid - 1)) * 2 - 1,
    v = (row / (grid - 1)) * 2 - 1;
  const x = (u + v) * 0.5,
    z = (u - v) * 0.5,
    y = Math.max(0, 1 - Math.abs(x) - Math.abs(z)),
    length = Math.hypot(x, y, z);
  out[0] = x / length;
  out[1] = y / length;
  out[2] = z / length;
  return out;
}

/** The right and up axes of the picture seen from `direction`, six numbers; the shader builds the same ones. */
export function impostorAxes3D(out: number[], direction: ArrayLike<number>): number[] {
  const x = direction[0]!,
    y = direction[1]!,
    z = direction[2]!;
  // Straight above there is no level right hand; the one of a view from the south is taken.
  const flat = Math.hypot(x, z),
    rx = flat > 1e-4 ? z / flat : 1,
    rz = flat > 1e-4 ? -x / flat : 0;
  out[0] = rx;
  out[1] = 0;
  out[2] = rz;
  out[3] = y * rz;
  out[4] = z * rx - x * rz;
  out[5] = -y * rx;
  return out;
}

/**
 * Three pictures around a view direction with their shares: column, row and share of each. A view from below takes
 * the pictures at the horizon.
 */
export function impostorFrames3D(out: number[], direction: ArrayLike<number>, grid: number): number[] {
  const y = Math.max(direction[1]!, 0),
    sum = Math.abs(direction[0]!) + y + Math.abs(direction[2]!) || 1,
    x = direction[0]! / sum,
    z = direction[2]! / sum;
  const u = Math.min(Math.max((x + z) * 0.5 + 0.5, 0), 1) * (grid - 1),
    v = Math.min(Math.max((x - z) * 0.5 + 0.5, 0), 1) * (grid - 1);
  const column = Math.min(Math.floor(u), grid - 2),
    row = Math.min(Math.floor(v), grid - 2),
    fu = u - column,
    fv = v - row,
    wide = fu > fv;
  out[0] = column;
  out[1] = row;
  out[2] = 1 - Math.max(fu, fv);
  out[3] = wide ? column + 1 : column;
  out[4] = wide ? row : row + 1;
  out[5] = Math.abs(fu - fv);
  out[6] = column + 1;
  out[7] = row + 1;
  out[8] = Math.min(fu, fv);
  return out;
}

/**
 * Shrink one picture drawn `scale` times too large into its place in the atlases. `color`, `normal` and `surface`
 * hold RGBA bytes, top row first; the surface picture has height in red, coverage in green and roughness in blue.
 * Returns the sums of roughness and coverage. Texels the model does not cover take the values of the nearest ones it
 * does, so that smaller copies of the atlas do not mix in the black around it.
 */
export function placeImpostorTile3D(
  atlasColor: Uint8Array,
  atlasNormal: Uint8Array,
  grid: number,
  tile: number,
  column: number,
  row: number,
  scale: number,
  color: Uint8Array,
  normal: Uint8Array,
  surface: Uint8Array
): [roughness: number, covered: number] {
  const wide = tile * scale,
    edge = grid * tile,
    sums = new Float64Array(tile * tile * 7),
    shares = new Float64Array(tile * tile);
  let roughness = 0,
    covered = 0;
  for (let y = 0; y < wide; y++)
    for (let x = 0; x < wide; x++) {
      const from = (y * wide + x) * 4;
      if (surface[from + 1]! < 128) continue;
      const at = Math.floor(y / scale) * tile + Math.floor(x / scale),
        o = at * 7;
      // Colours are averaged as light, or fine leaves grow darker than the model they stand for.
      for (let c = 0; c < 3; c++) {
        sums[o + c]! += LIGHT[color[from + c]!]!;
        sums[o + 3 + c]! += normal[from + c]! - 127.5;
      }
      sums[o + 6]! += surface[from]!;
      shares[at]!++;
      roughness += surface[from + 2]!;
      covered++;
    }
  const nearest = nearestCovered(shares, tile);
  for (let y = 0; y < tile; y++)
    for (let x = 0; x < tile; x++) {
      const at = y * tile + x,
        source = nearest[at]!,
        to = ((row * tile + y) * edge + column * tile + x) * 4;
      if (source < 0) {
        atlasColor.fill(0, to, to + 4);
        atlasNormal[to] = atlasNormal[to + 1] = atlasNormal[to + 2] = atlasNormal[to + 3] = 128;
        continue;
      }
      const o = source * 7,
        share = shares[source]!,
        length = Math.hypot(sums[o + 3]!, sums[o + 4]!, sums[o + 5]!) || 1;
      for (let c = 0; c < 3; c++) {
        atlasColor[to + c] = bytesOfLight(sums[o + c]! / share);
        atlasNormal[to + c] = Math.round((sums[o + 3 + c]! / length) * 127.5 + 127.5);
      }
      atlasColor[to + 3] = Math.round((shares[at]! / (scale * scale)) * 255);
      atlasNormal[to + 3] = Math.round(sums[o + 6]! / share);
    }
  return [roughness, covered];
}

const LIGHT = Float64Array.from({ length: 256 }, (_, i) => {
  const c = i / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
});
function bytesOfLight(light: number): number {
  return Math.round(255 * (light <= 0.0031308 ? light * 12.92 : 1.055 * light ** (1 / 2.4) - 0.055));
}

/** For every texel the nearest one with a share, found by handing neighbours on in shrinking steps (jump flooding). */
function nearestCovered(shares: Float64Array, edge: number): Int32Array {
  let found = Int32Array.from(shares, (share, at) => (share > 0 ? at : -1)),
    next = found.slice();
  // The steps run from the edge to 1, and 1 once more for the few texels a single run gets wrong.
  for (let step = edge, final = false; ; ) {
    for (let y = 0; y < edge; y++)
      for (let x = 0; x < edge; x++) {
        let best = found[y * edge + x]!,
          away = best < 0 ? Infinity : ((best % edge) - x) ** 2 + (Math.floor(best / edge) - y) ** 2;
        for (let j = -1; j <= 1; j++)
          for (let i = -1; i <= 1; i++) {
            const sx = x + i * step,
              sy = y + j * step;
            if (sx < 0 || sy < 0 || sx >= edge || sy >= edge) continue;
            const other = found[sy * edge + sx]!;
            if (other < 0) continue;
            const distance = ((other % edge) - x) ** 2 + (Math.floor(other / edge) - y) ** 2;
            if (distance < away) {
              away = distance;
              best = other;
            }
          }
        next[y * edge + x] = best;
      }
    [found, next] = [next, found];
    if (step > 1) step >>= 1;
    else if (final) return found;
    else final = true;
  }
}

/** Texels along the edge of an atlas in any of the forms a texture takes, at least one. */
function impostorAtlasEdge(source: TextureSource3D): number {
  const width = (source as { readonly width?: unknown }).width;
  return typeof width === 'number' && width > 0 ? width : 1;
}

/** A model baked into pictures. Use it as the last level of a mass of instances. */
export class Impostor3D extends Resource3D {
  readonly grid: number;
  readonly roughness: number;
  /** Centre and radius of the model it stands for. */
  readonly sphere: Float32Array;
  /** Atlas of colours with coverage in alpha. */
  readonly color: Texture3D;
  /** Atlas of normals with height in alpha. */
  readonly normalDepth: Texture3D;
  /** The quad every instance is drawn on, from -1 to 1; the shader turns it to the viewer. */
  readonly geometry: Geometry3D;
  /** What the quad is drawn with. Its colour tints the pictures, and its roughness is the one that was baked. */
  readonly material: Material3D;

  constructor(data: ImpostorData3D) {
    super();
    if (!data || typeof data !== 'object') throw invalid('impostor data');
    this.grid = requireCount3D(data.grid, 'impostor grid', IMPOSTOR3D_LIMITS.maxGrid);
    if (this.grid < 2) throw invalid('impostor grid: at least 2');
    const center = data.center;
    if (!center || center.length !== 3 || !Array.from(center).every(Number.isFinite)) throw invalid('impostor center');
    this.sphere = new Float32Array([...center, requirePositive3D(data.radius, 'impostor radius')]);
    if (typeof data.roughness !== 'number' || !(data.roughness >= 0 && data.roughness <= 1))
      throw invalid('impostor roughness: from 0 to 1');
    this.roughness = data.roughness;
    for (const source of [data.color, data.normalDepth])
      if (!source || source instanceof RenderTarget3D)
        throw invalid('impostor atlas: needs pixels, a decoded picture or a compressed chain, not a render target');
    const options = { wrapS: 'clamp', wrapT: 'clamp', mipmaps: true } as const;
    this.color = new Texture3D(data.color, { ...options, colorSpace: 'srgb', name: 'impostor color' });
    this.normalDepth = new Texture3D(data.normalDepth, { ...options, colorSpace: 'linear', name: 'impostor normals' });
    this.geometry = createPlaneGeometry3D({ width: 2, height: 2 });
    this.material = new Material3D('standard');
    this.material.name = 'impostor';
    this.material.metallic = 0;
    this.material.roughness = this.roughness;
    // The quad turns to the viewer by itself, also below a mirrored node, where its front would be culled.
    this.material.side = 'double';
    this.material.extension = createMaterialExtension3D(IMPOSTOR_SHADER_3D, {
      // A texel as a share of a picture, and how much of a pixel the model must cover to be drawn there.
      uniforms: [...this.sphere, this.grid, this.grid / impostorAtlasEdge(data.color), 0.5, 0],
      textures: { impostorColors: this.color, impostorNormals: this.normalDepth }
    });
  }
  override dispose(): void {
    if (this.isDisposed) return;
    this.color.dispose();
    this.normalDepth.dispose();
    this.geometry.dispose();
    this.material.dispose();
    super.dispose();
  }
}

/** Makes an impostor of saved pictures; `bakeImpostor3D` takes them from a model. */
export function createImpostor3D(data: ImpostorData3D): Impostor3D {
  return new Impostor3D(data);
}

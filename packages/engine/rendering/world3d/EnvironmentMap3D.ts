// SPDX-License-Identifier: Apache-2.0
// Environment maps that keep light brighter than 1: a cube of half floats whose levels are blurred the way a surface
// of each roughness reflects, so that the standard material reads them as it reads any other environment.
// Method: Karis, "Real Shading in Unreal Engine 4", 2013 (split sum); Krivanek and Colbert, "Real-time Shading with
// Filtered Importance Sampling", 2008.
import { World3DError, requireCount3D, requireFinite3D, requirePositive3D } from './core3D.js';
import { BakeTask3D, type BakeProgress3D } from './BakeTask3D.js';
import { cubeFaceDirection3D } from './cubeFace3D.js';
import type { HdrImage3D } from './Hdr3D.js';
import { linearToSrgb, srgbToLinear } from './math3D.js';
import { SkyLight3D, addRadianceSample3D } from './SkyLight3D.js';
import { CubeTexture3D, type TexturePixels3D } from './Texture3D.js';

/** The largest value a half float holds. */
export const HALF_FLOAT_MAX_3D = 65504;
/** Edge of the last level, which also lights diffuse surfaces. At 4 a bright sun left its edge of light jagged. */
const LAST_EDGE = 8;

const floats = new Float32Array(1),
  bits = new Uint32Array(floats.buffer);
/** The half float nearest to a number; what is too large becomes the largest half float, not infinity. */
export function floatToHalf3D(value: number): number {
  if (!(Math.abs(value) < HALF_FLOAT_MAX_3D)) {
    if (value !== value) return 0;
    return value > 0 ? 0x7bff : 0xfbff;
  }
  floats[0] = value;
  const word = bits[0]!,
    sign = (word >>> 16) & 0x8000,
    exponent = (word >>> 23) & 255,
    fraction = word & 0x7fffff;
  if (exponent < 102) return sign;
  // Below the smallest normal half the leading one is stored too, shifted down.
  if (exponent < 113) {
    const shift = 126 - exponent,
      whole = fraction | 0x800000,
      half = whole >>> shift;
    return sign | (half + ((whole >>> (shift - 1)) & 1));
  }
  return Math.min(sign | (((exponent - 112) << 10) + (fraction >>> 13) + ((fraction >>> 12) & 1)), sign | 0x7bff);
}
/** The number a half float stands for. */
export function halfToFloat3D(half: number): number {
  const sign = half & 0x8000 ? -1 : 1,
    exponent = (half >>> 10) & 31,
    fraction = half & 1023;
  if (exponent === 0) return sign * fraction * 2 ** -24;
  if (exponent === 31) return fraction ? NaN : sign * Infinity;
  return sign * (1 + fraction / 1024) * 2 ** (exponent - 15);
}

/** One level of a half-float cube: six faces in +X, -X, +Y, -Y, +Z, -Z order, four half floats a texel. */
export interface HdrCubeLevel3D {
  readonly size: number;
  readonly faces: readonly Uint16Array[];
}

/** A cube texture of half floats with every level given. Use it as `scene.environment` and `scene.background`. */
export class HdrCubeTexture3D extends CubeTexture3D {
  /** Largest first, each half the size of the one before. Level i is blurred for roughness i / (levels - 1). */
  readonly levels: readonly HdrCubeLevel3D[];
  /** The same light as nine terms, for lighting probes and diffuse surfaces. */
  readonly light: SkyLight3D;
  #eightBit: CubeTexture3D | undefined;
  /** `light` is worked out from the levels when it is left out. */
  constructor(levels: readonly HdrCubeLevel3D[], name = 'environment', light?: SkyLight3D) {
    if (!Array.isArray(levels) || levels.length === 0) invalid('levels');
    levels.forEach((level: HdrCubeLevel3D, i) => {
      if (
        level?.size !== levels[0]!.size >> i ||
        level.size < 1 ||
        level.faces?.length !== 6 ||
        !level.faces.every(face => face instanceof Uint16Array && face.length === level.size * level.size * 4)
      )
        invalid(`level ${i}: six faces of ${levels[0]!.size >> i} by ${levels[0]!.size >> i} half-float texels`);
    });
    const { size: edge, faces: largest } = levels[0]!;
    super(
      largest.map((data: Uint16Array, face: number) => ({
        width: edge,
        height: edge,
        data,
        mips: levels.slice(1).map(level => level.faces[face]!)
      })),
      { mipmaps: true, name }
    );
    this.levels = Object.freeze([...levels]);
    this.light = light ?? new SkyLight3D();
    if (light) return;
    // The next levels are blurred already, so the largest is read, at every few texels.
    const { size, faces } = this.levels[0]!,
      stride = Math.max(size >> 5, 1);
    projectLight(this.light, size / stride, (face, x, y, out) => {
      const o = ((y * stride + (stride >> 1)) * size + x * stride + (stride >> 1)) * 4;
      for (let c = 0; c < 3; c++) out[c] = halfToFloat3D(faces[face]![o + c]!);
    });
  }
  /** Edge of the largest level in texels. */
  get size(): number {
    return this.levels[0]!.size;
  }
  /** A small copy of 8 bits a channel, white where the light is brighter, for tools that take no half floats. */
  get eightBit(): CubeTexture3D {
    return (this.#eightBit ??= new CubeTexture3D(
      eightBitFaces(this.levels.find(level => level.size <= 64) ?? this.levels[this.levels.length - 1]!),
      { colorSpace: 'srgb', mipmaps: true, name: this.name }
    ));
  }
  /** Bytes the levels take, here and on the graphics card. */
  get byteLength(): number {
    return this.levels.reduce((sum, level) => sum + level.size * level.size * 48, 0);
  }
}

/** How a panorama becomes a half-float environment. */
export interface HdrCubeOptions3D {
  /** Edge of each face in texels, a power of two from 16 to 1024. 256 by default. */
  readonly size?: number;
  /** Multiplier applied to the linear light. */
  readonly exposure?: number;
  /**
   * Largest value kept, 65504 by default. When a directional light stands for the sun, give a small number such as 8:
   * the sun's disc would otherwise light the scene a second time.
   */
  readonly maxValue?: number;
  readonly name?: string;
}

function invalid(detail: string): never {
  throw new World3DError('WORLD3D_INPUT_INVALID', 'environment: ' + detail);
}

/**
 * Start turning a panorama into a half-float environment. Step the task between frames; at 256 texels it is about
 * half a second of work in all.
 */
export function startHdrCubeTexture3D(
  image: HdrImage3D | TexturePixels3D,
  options: HdrCubeOptions3D = {}
): BakeTask3D<HdrCubeTexture3D> {
  const width = image?.width,
    height = image?.height,
    source = image?.data;
  const channels = source instanceof Float32Array ? 3 : 4;
  if (!source || !(width > 0) || !(height > 0) || source.length !== width * height * channels)
    invalid('a panorama holds three floats or four bytes a pixel');
  const size = requireCount3D(options.size ?? 256, 'environment size: at most 1024', 1024);
  if (size < 16 || (size & (size - 1)) !== 0) invalid(`size ${size}: use a power of two from 16 to 1024`);
  const exposure = requireFinite3D(options.exposure ?? 1, 'environment exposure'),
    limit = Math.min(
      requirePositive3D(options.maxValue ?? HALF_FLOAT_MAX_3D, 'environment maxValue'),
      HALF_FLOAT_MAX_3D
    );
  const progress: BakeProgress3D = { done: 0, total: 1 };
  return new BakeTask3D(
    buildEnvironment(image, size, exposure, limit, options.name ?? 'environment', progress),
    progress
  );
}
/** Turn a panorama into a half-float environment at once, as a loading screen can. */
export function createHdrCubeTexture3D(
  image: HdrImage3D | TexturePixels3D,
  options: HdrCubeOptions3D = {}
): HdrCubeTexture3D {
  return startHdrCubeTexture3D(image, options).finish();
}

/** Linear colours with a border of one texel taken from the neighbouring faces, so that sampling shows no seams. */
interface Padded {
  readonly size: number;
  readonly faces: readonly Float32Array[];
}
const direction: [number, number, number] = [0, 0, 0];
/** Face, and place on it from 0 to 1, that a direction meets. */
const at = { face: 0, s: 0, t: 0 };
function project(x: number, y: number, z: number): void {
  const ax = Math.abs(x),
    ay = Math.abs(y),
    az = Math.abs(z);
  let s: number, t: number, m: number;
  if (ax >= ay && ax >= az) {
    at.face = x > 0 ? 0 : 1;
    m = ax;
    s = x > 0 ? -z : z;
    t = -y;
  } else if (ay >= az) {
    at.face = y > 0 ? 2 : 3;
    m = ay;
    s = x;
    t = y > 0 ? z : -z;
  } else {
    at.face = z > 0 ? 4 : 5;
    m = az;
    s = z > 0 ? x : -x;
    t = -y;
  }
  at.s = (s / m) * 0.5 + 0.5;
  at.t = (t / m) * 0.5 + 0.5;
}
function pad(level: Padded): void {
  const { size, faces } = level,
    row = size + 2;
  for (let face = 0; face < 6; face++)
    for (let i = 0; i < row; i++)
      for (const [x, y] of [
        [i, 0],
        [i, row - 1],
        [0, i],
        [row - 1, i]
      ] as const) {
        // The middle of the texel just past the edge lies on the next face.
        cubeFaceDirection3D(face, ((x - 0.5) / size) * 2 - 1, ((y - 0.5) / size) * 2 - 1, direction);
        project(direction[0], direction[1], direction[2]);
        const u = Math.min(Math.floor(at.s * size), size - 1) + 1,
          v = Math.min(Math.floor(at.t * size), size - 1) + 1,
          from = faces[at.face]!,
          to = faces[face]!;
        for (let c = 0; c < 3; c++) to[(y * row + x) * 3 + c] = from[(v * row + u) * 3 + c]!;
      }
}

/** Solid angle of a texel, as a share of the sphere. */
function texelShare(size: number, s: number, t: number): number {
  return 1 / ((1 + s * s + t * t) ** 1.5 * size * size * Math.PI);
}
function projectLight(
  light: SkyLight3D,
  size: number,
  read: (face: number, x: number, y: number, out: number[]) => void
): void {
  const sum = new Float64Array(light.coefficients.length),
    color = [0, 0, 0];
  for (let face = 0; face < 6; face++)
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) {
        const s = ((x + 0.5) / size) * 2 - 1,
          t = ((y + 0.5) / size) * 2 - 1;
        cubeFaceDirection3D(face, s, t, direction);
        read(face, x, y, color);
        const length = Math.hypot(direction[0], direction[1], direction[2]);
        addRadianceSample3D(
          sum,
          direction[0] / length,
          direction[1] / length,
          direction[2] / length,
          color[0]!,
          color[1]!,
          color[2]!,
          texelShare(size, s, t)
        );
      }
  light.coefficients.set(sum);
}
function eightBitFaces(level: HdrCubeLevel3D): TexturePixels3D[] {
  return level.faces.map(face => {
    const data = new Uint8Array(face.length);
    for (let i = 0; i < face.length; i++)
      data[i] = (i & 3) === 3 ? 255 : Math.round(linearToSrgb(Math.min(Math.max(halfToFloat3D(face[i]!), 0), 1)) * 255);
    return { width: level.size, height: level.size, data };
  });
}
/** Texels copied or averaged between two pauses. */
const TEXELS_A_PIECE = 16384;
function* halves(level: Padded): Generator<void, HdrCubeLevel3D, void> {
  const { size } = level,
    row = size + 2,
    faces: Uint16Array[] = [];
  let texels = 0;
  for (const face of level.faces) {
    const data = new Uint16Array(size * size * 4);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const from = ((y + 1) * row + x + 1) * 3,
          to = (y * size + x) * 4;
        data[to] = floatToHalf3D(face[from]!);
        data[to + 1] = floatToHalf3D(face[from + 1]!);
        data[to + 2] = floatToHalf3D(face[from + 2]!);
        data[to + 3] = 0x3c00;
      }
      if ((texels += size) >= TEXELS_A_PIECE) {
        texels = 0;
        yield;
      }
    }
    faces.push(data);
  }
  return { size, faces };
}

function* buildEnvironment(
  image: HdrImage3D | TexturePixels3D,
  size: number,
  exposure: number,
  limit: number,
  name: string,
  progress: BakeProgress3D
): Generator<void, HdrCubeTexture3D, void> {
  const chain: Padded[] = [];
  for (let edge = size; edge >= 1; edge >>= 1)
    chain.push({ size: edge, faces: Array.from({ length: 6 }, () => new Float32Array((edge + 2) ** 2 * 3)) });
  const levelCount = Math.log2(size / LAST_EDGE) + 1;
  progress.total = 6 * size;
  for (let level = 1; level < levelCount; level++) progress.total += 6 * (size >> level) * rowWork(size >> level);

  yield* readPanorama(image, chain[0]!, exposure, limit, progress);
  let texels = 0;
  for (let level = 1; level < chain.length; level++) {
    const from = chain[level - 1]!,
      to = chain[level]!,
      row = to.size + 2,
      fromRow = from.size + 2;
    for (let face = 0; face < 6; face++) {
      const a = from.faces[face]!,
        b = to.faces[face]!;
      for (let y = 0; y < to.size; y++) {
        for (let x = 0; x < to.size; x++) {
          const o = ((y * 2 + 1) * fromRow + x * 2 + 1) * 3,
            p = o + fromRow * 3;
          for (let c = 0; c < 3; c++)
            b[((y + 1) * row + x + 1) * 3 + c] = (a[o + c]! + a[o + 3 + c]! + a[p + c]! + a[p + 3 + c]!) / 4;
        }
        if ((texels += to.size) >= TEXELS_A_PIECE) {
          texels = 0;
          yield;
        }
      }
    }
    pad(to);
  }
  const levels: HdrCubeLevel3D[] = [yield* halves(chain[0]!)];
  for (let level = 1; level < levelCount; level++) {
    const target: Padded = {
      size: size >> level,
      faces: Array.from({ length: 6 }, () => new Float32Array(((size >> level) + 2) ** 2 * 3))
    };
    yield* blurLevel(chain, target, level / (levelCount - 1), progress);
    levels.push(yield* halves(target));
  }
  const light = new SkyLight3D(),
    small = chain.find(level => level.size <= 32)!;
  projectLight(light, small.size, (face, x, y, out) => {
    const o = ((y + 1) * (small.size + 2) + x + 1) * 3;
    for (let c = 0; c < 3; c++) out[c] = small.faces[face]![o + c]!;
  });
  return new HdrCubeTexture3D(levels, name, light);
}

/** Averages every pixel of the panorama that a texel covers, so that a small sun keeps its energy. */
function* readPanorama(
  image: HdrImage3D | TexturePixels3D,
  target: Padded,
  exposure: number,
  limit: number,
  progress: BakeProgress3D
): Generator<void, void, void> {
  const { width, height, data: source } = image,
    float = source instanceof Float32Array,
    channels = float ? 3 : 4,
    { size } = target,
    row = size + 2;
  let decode: Float32Array | undefined;
  if (!float) {
    decode = new Float32Array(256);
    for (let i = 0; i < 256; i++) decode[i] = srgbToLinear(i / 255);
  }
  const taps = Math.min(Math.max(Math.ceil(width / 4 / size), 1), 8);
  let read = 0;
  for (let face = 0; face < 6; face++) {
    const out = target.faces[face]!;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const to = ((y + 1) * row + x + 1) * 3;
        for (let tap = 0; tap < taps * taps; tap++) {
          const s = ((x + ((tap % taps) + 0.5) / taps) / size) * 2 - 1,
            t = ((y + (Math.floor(tap / taps) + 0.5) / taps) / size) * 2 - 1;
          cubeFaceDirection3D(face, s, t, direction);
          const [dx, dy, dz] = direction;
          // Longitude wraps around +Y with -Z at the image centre, as createCubeTextureFromEquirect3D reads it.
          const u = (Math.atan2(dx, -dz) / (Math.PI * 2) + 0.5) * width - 0.5,
            v = (Math.acos(dy / Math.hypot(dx, dy, dz)) / Math.PI) * height - 0.5;
          const x0 = Math.floor(u),
            y0 = Math.floor(v),
            fx = u - x0,
            fy = v - y0;
          for (let corner = 0; corner < 4; corner++) {
            const right = corner & 1,
              low = corner >> 1,
              weight = ((right ? fx : 1 - fx) * (low ? fy : 1 - fy)) / (taps * taps);
            const column = (x0 + right + width) % width,
              line = Math.min(Math.max(y0 + low, 0), height - 1),
              o = (line * width + column) * channels;
            for (let c = 0; c < 3; c++) {
              const value = (decode ? decode[source[o + c]!]! : source[o + c]!) * exposure;
              // One pixel that is no number, as renderers leave some, would spoil every blurred level.
              if (value > 0) out[to + c]! += Math.min(value, limit) * weight;
            }
          }
        }
        if ((read += taps * taps) >= 1024) {
          read = 0;
          yield;
        }
      }
      progress.done++;
    }
  }
  pad(target);
}

/** Samples a texel of this level takes. Small levels are blurred widest and have the fewest texels. */
function samplesFor(size: number): number {
  return Math.min(Math.max(8192 / size, 48), 1024);
}
/** Work in a row, in the unit of a row of the panorama. */
function rowWork(size: number): number {
  return Math.max(Math.round((samplesFor(size) * size) / 2048), 1);
}

function* blurLevel(
  chain: readonly Padded[],
  target: Padded,
  roughness: number,
  progress: BakeProgress3D
): Generator<void, void, void> {
  const { size } = target,
    row = size + 2,
    count = samplesFor(size),
    alpha = roughness * roughness,
    alpha2 = alpha * alpha,
    sourceSize = chain[0]!.size;
  // The light directions a surface of this roughness reflects, about a normal along +Z that the eye looks down.
  const samples = new Float32Array(count * 4);
  let used = 0,
    total = 0;
  for (let i = 0; i < count; i++) {
    const u = (i + 0.5) / count,
      around = i * 2.399963229728653,
      cosine2 = (1 - u) / (1 + (alpha2 - 1) * u),
      cosine = Math.sqrt(cosine2),
      sine = Math.sqrt(Math.max(1 - cosine2, 0));
    const z = 2 * cosine2 - 1;
    if (z <= 0) continue;
    const d = cosine2 * (alpha2 - 1) + 1,
      density = alpha2 / (Math.PI * d * d) / 4;
    // Each sample reads the level whose texels are as large as the share of the sphere the sample stands for.
    const lod = 0.5 * Math.log2((6 * sourceSize * sourceSize) / (4 * Math.PI * count * density)) + 1;
    samples[used++] = 2 * cosine * sine * Math.cos(around);
    samples[used++] = 2 * cosine * sine * Math.sin(around);
    samples[used++] = z;
    samples[used++] = Math.min(Math.max(lod, 0), chain.length - 1);
    total += z;
  }
  const color = new Float64Array(3);
  let budget = 0;
  for (let face = 0; face < 6; face++) {
    const out = target.faces[face]!;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        cubeFaceDirection3D(face, ((x + 0.5) / size) * 2 - 1, ((y + 0.5) / size) * 2 - 1, direction);
        const length = Math.hypot(direction[0], direction[1], direction[2]),
          nx = direction[0] / length,
          ny = direction[1] / length,
          nz = direction[2] / length;
        // Duff et al., "Building an Orthonormal Basis, Revisited", 2017.
        const sign = nz >= 0 ? 1 : -1,
          a = -1 / (sign + nz),
          b = nx * ny * a;
        const tx = 1 + sign * nx * nx * a,
          ty = sign * b,
          tz = -sign * nx,
          by = sign + ny * ny * a;
        color.fill(0);
        for (let i = 0; i < used; i += 4) {
          const lx = samples[i]!,
            ly = samples[i + 1]!,
            lz = samples[i + 2]!;
          sampleChain(
            color,
            chain,
            tx * lx + b * ly + nx * lz,
            ty * lx + by * ly + ny * lz,
            tz * lx - ny * ly + nz * lz,
            samples[i + 3]!,
            lz
          );
        }
        const to = ((y + 1) * row + x + 1) * 3;
        out[to] = color[0]! / total;
        out[to + 1] = color[1]! / total;
        out[to + 2] = color[2]! / total;
        if ((budget += used) > 4096) {
          budget = 0;
          yield;
        }
      }
      progress.done += rowWork(size);
    }
  }
}

/** Adds `weight` times the colour in a direction, blended within and between two levels. */
function sampleChain(
  out: Float64Array,
  chain: readonly Padded[],
  x: number,
  y: number,
  z: number,
  lod: number,
  weight: number
): void {
  project(x, y, z);
  const low = Math.floor(lod),
    blend = lod - low;
  for (let step = 0; step < 2; step++) {
    const share = weight * (step ? blend : 1 - blend);
    if (share <= 0) continue;
    const level = chain[low + step]!,
      row = level.size + 2,
      data = level.faces[at.face]!;
    // The border holds the texel at -1, so places are counted from it.
    const u = at.s * level.size + 0.5,
      v = at.t * level.size + 0.5,
      x0 = Math.min(Math.floor(u), level.size),
      y0 = Math.min(Math.floor(v), level.size),
      fx = u - x0,
      fy = v - y0,
      o = (y0 * row + x0) * 3,
      p = o + row * 3;
    const w00 = (1 - fx) * (1 - fy) * share,
      w10 = fx * (1 - fy) * share,
      w01 = (1 - fx) * fy * share,
      w11 = fx * fy * share;
    out[0]! += data[o]! * w00 + data[o + 3]! * w10 + data[p]! * w01 + data[p + 3]! * w11;
    out[1]! += data[o + 1]! * w00 + data[o + 4]! * w10 + data[p + 1]! * w01 + data[p + 4]! * w11;
    out[2]! += data[o + 2]! * w00 + data[o + 5]! * w10 + data[p + 2]! * w01 + data[p + 5]! * w11;
  }
}

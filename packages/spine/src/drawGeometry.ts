// SPDX-License-Identifier: Apache-2.0
// Convert used Core buffers, never vendor pools or animation algorithms.
import { BlendMode, TextureFilter, TextureWrap } from '@esotericsoftware/spine-core';
import type { RenderCommand } from '@esotericsoftware/spine-core';
import { createSharedGeometry2D, createSharedMaterial2D, EgretError } from '@egret/engine';
import type { AssetLease, Texture, SharedGeometry2D, SharedMaterial2D } from '@egret/engine';
import type { SpineAssetPort } from './assetAuthority.js';
export interface SpineDrawLimits {
  commands: number;
  vertices: number;
  indices: number;
}
export interface SpineDrawRow {
  lease: AssetLease<Texture>;
  geometry: SharedGeometry2D;
  material: SharedMaterial2D;
  /** The extent of the geometry in display coordinates: least x and y, then greatest x and y. */
  bounds: readonly [number, number, number, number];
}
export function drawFault(code: string): EgretError {
  return new EgretError('SPINE_DISPLAY_' + code);
}
const modes = new Map<BlendMode, SharedMaterial2D['blend']>([
  [BlendMode.Normal, 'normal'],
  [BlendMode.Additive, 'add-accumulate'],
  [BlendMode.Multiply, 'multiply-factor'],
  [BlendMode.Screen, 'screen']
]);
type DrawScratchBuffers = {
  positions: Float32Array<ArrayBuffer>;
  uvs: Float32Array<ArrayBuffer>;
  lightColors: Float32Array<ArrayBuffer>;
  darkColors: Float32Array<ArrayBuffer>;
};
/** Private per-display, exact-size conversion staging. No published geometry borrows it. */
export class SpineDrawScratch {
  // 512 retained vertices x 11 f32 components = 22 KiB of typed payload per display,
  // plus at most 1,536 retained u16 indices (3 KiB) for resting-geometry comparison.
  // Larger or unusual sizes remain one-use rather than growing retained memory.
  #sizes = new Map<number, DrawScratchBuffers>();
  #indexSizes = new Map<number, Uint16Array<ArrayBuffer>>();
  #retainedVertices = 0;
  #retainedIndices = 0;
  forVertices(n: number): DrawScratchBuffers {
    const previous = this.#sizes.get(n);
    if (previous !== undefined) return previous;
    const buffers = {
      positions: new Float32Array(n * 2),
      uvs: new Float32Array(n * 2),
      lightColors: new Float32Array(n * 4),
      darkColors: new Float32Array(n * 3)
    };
    if (n <= 512 - this.#retainedVertices) {
      this.#sizes.set(n, buffers);
      this.#retainedVertices += n;
    }
    return buffers;
  }
  forIndices(k: number): Uint16Array<ArrayBuffer> {
    const previous = this.#indexSizes.get(k);
    if (previous !== undefined) return previous;
    const indices = new Uint16Array(k);
    if (k <= 1536 - this.#retainedIndices) {
      this.#indexSizes.set(k, indices);
      this.#retainedIndices += k;
    }
    return indices;
  }
  clear(): void {
    this.#sizes.clear();
    this.#indexSizes.clear();
    this.#retainedVertices = 0;
    this.#retainedIndices = 0;
  }
}

type CopySharedGeometry2D = (
  geometry: unknown,
  target: {
    readonly positions?: Float32Array;
    readonly uvs?: Float32Array;
    readonly lightColors?: Float32Array;
    readonly darkColors?: Float32Array;
    readonly indices?: Uint16Array;
  }
) => boolean;
const copySharedGeometry = (
  createSharedGeometry2D as unknown as { readonly [key: symbol]: CopySharedGeometry2D | undefined }
)[Symbol.for('egret.contracts.sharedGeometry2D.copy')];

const fround = Math.fround;
function sameGeometry(
  prev: SpineDrawRow,
  scratch: SpineDrawScratch,
  n: number,
  k: number,
  positions: Float32Array,
  uvs: Float32Array,
  colors: Uint32Array,
  darkColors: Uint32Array,
  indices: Uint16Array
): boolean {
  const g = prev.geometry;
  if (g.vertexCount !== n || g.indexCount !== k) return false;
  if (copySharedGeometry) {
    const { positions: gPositions, uvs: gUvs, lightColors: gLight, darkColors: gDark } = scratch.forVertices(n);
    // Copy only positions and UVs first so moving attachments reject without copying colors or indices,
    // and without materializing frozen JS Arrays on the previous SharedGeometry2D.
    if (copySharedGeometry(g, { positions: gPositions, uvs: gUvs })) {
      for (let i = 0; i < n; i++) {
        const p = i * 2,
          px = positions[p]!,
          py = -positions[p + 1]!;
        if ((px === 0 ? 0 : px) !== gPositions[p] || (py === 0 ? 0 : py) !== gPositions[p + 1]) return false;
        const u = uvs[p]!,
          v = uvs[p + 1]!;
        if ((u === 0 ? 0 : u) !== gUvs[p] || (v === 0 ? 0 : v) !== gUvs[p + 1]) return false;
      }
      const gIndices = scratch.forIndices(k);
      copySharedGeometry(g, { indices: gIndices, lightColors: gLight, darkColors: gDark });
      for (let i = 0; i < k; i++) if (indices[i] !== gIndices[i]) return false;
      for (let i = 0; i < n; i++) {
        const light = colors[i]!,
          dark = darkColors[i]!,
          li = i * 4,
          di = i * 3;
        if (
          fround(((light >>> 16) & 255) / 255) !== gLight[li] ||
          fround(((light >>> 8) & 255) / 255) !== gLight[li + 1] ||
          fround((light & 255) / 255) !== gLight[li + 2] ||
          fround((light >>> 24) / 255) !== gLight[li + 3] ||
          fround(((dark >>> 16) & 255) / 255) !== gDark[di] ||
          fround(((dark >>> 8) & 255) / 255) !== gDark[di + 1] ||
          fround((dark & 255) / 255) !== gDark[di + 2]
        )
          return false;
      }
      return true;
    }
  }
  // Fallback when running against a stubbed or non-slab geometry.
  const gPositions = g.positions,
    gUvs = g.uvs;
  for (let i = 0; i < n; i++) {
    const p = i * 2,
      px = positions[p]!,
      py = -positions[p + 1]!;
    if ((px === 0 ? 0 : px) !== gPositions[p] || (py === 0 ? 0 : py) !== gPositions[p + 1]) return false;
    const u = uvs[p]!,
      v = uvs[p + 1]!;
    if ((u === 0 ? 0 : u) !== gUvs[p] || (v === 0 ? 0 : v) !== gUvs[p + 1]) return false;
  }
  const gIndices = g.indices;
  for (let i = 0; i < k; i++) if (indices[i] !== gIndices[i]) return false;
  const gLight = g.lightColors,
    gDark = g.darkColors;
  for (let i = 0; i < n; i++) {
    const light = colors[i]!,
      dark = darkColors[i]!,
      li = i * 4,
      di = i * 3;
    if (
      fround(((light >>> 16) & 255) / 255) !== gLight[li] ||
      fround(((light >>> 8) & 255) / 255) !== gLight[li + 1] ||
      fround((light & 255) / 255) !== gLight[li + 2] ||
      fround((light >>> 24) / 255) !== gLight[li + 3] ||
      fround(((dark >>> 16) & 255) / 255) !== gDark[di] ||
      fround(((dark >>> 8) & 255) / 255) !== gDark[di + 1] ||
      fround((dark & 255) / 255) !== gDark[di + 2]
    )
      return false;
  }
  return true;
}

/** Premultiplied shared-frame output over straight pages; no reinterpretation of shared-frame/1. */
export function copySpineDraws(
  head: RenderCommand | undefined,
  asset: SpineAssetPort,
  limits: SpineDrawLimits,
  materials: Map<string, SharedMaterial2D>,
  scratch: SpineDrawScratch,
  previousRows?: readonly SpineDrawRow[]
): SpineDrawRow[] {
  const setup = asset.getSetup(),
    pages = setup.atlas.pages,
    leases = asset.getPages(),
    rows: SpineDrawRow[] = [],
    seen = new Set<RenderCommand>();
  let vertices = 0,
    indices = 0;
  for (let command = head; command; command = command.next) {
    if (seen.has(command) || rows.length >= limits.commands) throw drawFault('COMMAND_LIMIT');
    seen.add(command);
    const n = command.numVertices,
      k = command.numIndices;
    if (!Number.isSafeInteger(n) || !Number.isSafeInteger(k) || n < 3 || k < 3 || k % 3 !== 0)
      throw drawFault('GEOMETRY_INVALID');
    vertices += n;
    indices += k;
    if (vertices > limits.vertices || indices > limits.indices) throw drawFault('GEOMETRY_LIMIT');
    if (
      !(command.positions instanceof Float32Array) ||
      command.positions.length !== n * 2 ||
      !(command.uvs instanceof Float32Array) ||
      command.uvs.length !== n * 2 ||
      !(command.colors instanceof Uint32Array) ||
      command.colors.length !== n ||
      !(command.darkColors instanceof Uint32Array) ||
      command.darkColors.length !== n ||
      !(command.indices instanceof Uint16Array) ||
      command.indices.length !== k
    )
      throw drawFault('GEOMETRY_INVALID');
    let pageIndex = -1;
    for (let p = 0; p < pages.length; p++) {
      if (pages[p]!.texture === command.texture) {
        pageIndex = p;
        break;
      }
    }
    const page = pages[pageIndex],
      lease = leases[pageIndex],
      blend = modes.get(command.blendMode);
    if (!page || !lease || !blend) throw drawFault('PAGE_OR_BLEND_INVALID');
    const filter =
      page.minFilter === TextureFilter.Nearest
        ? 'nearest'
        : page.minFilter === TextureFilter.Linear
          ? 'linear'
          : undefined;
    // A premultiplied page is no exception here: its lease is of the straight copy the loader made.
    if (
      !filter ||
      page.magFilter !== page.minFilter ||
      page.uWrap !== TextureWrap.ClampToEdge ||
      page.vWrap !== TextureWrap.ClampToEdge
    )
      throw drawFault('SAMPLING_UNSUPPORTED');
    const key = blend + ':' + filter;
    let material = materials.get(key);
    if (!material) {
      material = createSharedMaterial2D({ blend, filter, samplingDomain: 'page' });
      materials.set(key, material);
    }
    const prev = previousRows?.[rows.length];
    if (
      prev !== undefined &&
      prev.lease === lease &&
      prev.material === material &&
      sameGeometry(
        prev,
        scratch,
        n,
        k,
        command.positions,
        command.uvs,
        command.colors,
        command.darkColors,
        command.indices
      )
    ) {
      rows.push(prev);
      continue;
    }
    // The factory below finishes copying before the next command can reuse this exact-size scratch.
    const { positions, lightColors, darkColors } = scratch.forVertices(n);
    let minX = Infinity,
      minY = Infinity,
      maxX = -Infinity,
      maxY = -Infinity;
    for (let i = 0; i < n; i++) {
      positions[i * 2] = command.positions[i * 2]!;
      positions[i * 2 + 1] = -command.positions[i * 2 + 1]!;
      // Measured on the stored values, so the extent is that of the geometry as it is drawn.
      const x = positions[i * 2]!,
        y = positions[i * 2 + 1]!;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      // Core emits packed ARGB8; shared vertices store straight light and dark coefficients.
      const light = command.colors[i]!,
        dark = command.darkColors[i]!;
      // Store directly in Float32 so each component retains the previous rounding
      // without allocating two temporary Arrays per vertex.
      const li = i * 4,
        di = i * 3;
      lightColors[li] = ((light >>> 16) & 255) / 255;
      lightColors[li + 1] = ((light >>> 8) & 255) / 255;
      lightColors[li + 2] = (light & 255) / 255;
      lightColors[li + 3] = (light >>> 24) / 255;
      darkColors[di] = ((dark >>> 16) & 255) / 255;
      darkColors[di + 1] = ((dark >>> 8) & 255) / 255;
      darkColors[di + 2] = (dark & 255) / 255;
    }
    rows.push({
      lease,
      material,
      bounds: [minX, minY, maxX, maxY],
      geometry: createSharedGeometry2D({
        positions,
        // Core owns these exact used-range views until its next render. The
        // synchronous shared-geometry factory validates, copies and freezes them
        // before returning; never retain a mutable Core view in a frame.
        uvs: command.uvs as Float32Array<ArrayBuffer>,
        lightColors,
        darkColors,
        indices: command.indices as Uint16Array<ArrayBuffer>
      })
    });
  }
  return rows;
}

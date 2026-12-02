// SPDX-License-Identifier: Apache-2.0
// Only a static texture preparation path, not another renderer or a retained display tree.
import { createSharedGeometry2D, isSharedGeometry2D } from '@egret/contracts';
import type { CancellationSignal, SharedGeometry2D, SharedRenderFrame2D } from '@egret/contracts';
import { EgretError } from '@egret/runtime';
import type { SharedDrawCommand2D, SharedPoint2D } from '../../rendering/prepareSharedDraws2D.js';
import { encodeSharedSRGB, sharedBlendSpace2D } from '../../rendering/sharedColor2D.js';

export interface StaticGraphicsTextureOptions {
  /** Logical bounds of the authored detached drawing, from (0,0). */
  readonly width: number;
  readonly height: number;
  /** Texture pixels per logical unit, from .25 to 4; default 1. */
  readonly density?: number;
  readonly signal?: CancellationSignal;
}
interface RasterExtent {
  readonly width: number;
  readonly height: number;
  readonly density: number;
  readonly pixelWidth: number;
  readonly pixelHeight: number;
  readonly signal: CancellationSignal | undefined;
}
const MAX_SIDE = 2048;
const MAX_PIXELS = 2097152;
const MAX_PIXEL_TESTS = 48 * 1024 * 1024;
const CHUNK_TRIANGLES = 2048;
function fail(code: string, cause?: unknown): never {
  throw new EgretError(code, { cause });
}
export function admitStaticGraphicsTextureOptions(options: StaticGraphicsTextureOptions): RasterExtent {
  if (!options || typeof options !== 'object') fail('STATIC_GRAPHICS_OPTIONS_INVALID');
  const { width, height, density = 1, signal } = options;
  if (
    ![width, height, density].every(value => typeof value === 'number' && Number.isFinite(value) && value > 0) ||
    density < 0.25 ||
    density > 4 ||
    (signal !== undefined &&
      (!signal ||
        typeof signal.aborted !== 'boolean' ||
        typeof signal.addEventListener !== 'function' ||
        typeof signal.removeEventListener !== 'function'))
  )
    fail('STATIC_GRAPHICS_OPTIONS_INVALID');
  const pixelWidth = Math.ceil(width * density),
    pixelHeight = Math.ceil(height * density);
  if (
    !Number.isSafeInteger(pixelWidth) ||
    !Number.isSafeInteger(pixelHeight) ||
    pixelWidth < 1 ||
    pixelHeight < 1 ||
    pixelWidth > MAX_SIDE ||
    pixelHeight > MAX_SIDE ||
    pixelWidth * pixelHeight > MAX_PIXELS
  )
    fail('STATIC_GRAPHICS_BUDGET', Error('Static texture extent exceeds 2048 pixels per side or 2097152 pixels'));
  return { width, height, density, pixelWidth, pixelHeight, signal };
}
function sourceDraws(frame: SharedRenderFrame2D): SharedDrawCommand2D[] {
  const out: SharedDrawCommand2D[] = [];
  for (const command of frame.commands) {
    if (command.kind === 'barrier') {
      if (command.effect !== undefined) fail('STATIC_GRAPHICS_UNSUPPORTED', Error('Display effects cannot be baked'));
      continue;
    }
    if (frame.materials[command.materialIndex]?.blend !== 'normal')
      fail('STATIC_GRAPHICS_UNSUPPORTED', Error('Only normal source-over materials can be baked'));
    if (
      command.kind === 'image' ||
      (command.kind === 'mesh' &&
        (frame.pages[frame.regions[command.regionIndex]!.pageIndex]?.builtin !== 'solid-white' ||
          !isSharedGeometry2D(frame.geometries[command.geometryIndex])))
    )
      fail('STATIC_GRAPHICS_UNSUPPORTED', Error('Only solid Graphics, not sampled images or meshes, can be baked'));
    out.push(command);
  }
  return out;
}
const copySharedGeometry = (
  createSharedGeometry2D as unknown as {
    readonly [key: symbol]:
      | ((
          geometry: unknown,
          target: {
            readonly positions?: Float32Array;
            readonly uvs?: Float32Array;
            readonly lightColors?: Float32Array;
            readonly darkColors?: Float32Array;
            readonly indices?: Uint16Array;
          }
        ) => boolean)
      | undefined;
  }
)[Symbol.for('egret.contracts.sharedGeometry2D.copy')];

/** Copy one bounded triangle range of the already admitted native geometry, preserving painter order and attributes. */
function geometryPart(geometry: SharedGeometry2D, offset: number, count: number): SharedGeometry2D {
  const vertices = count * 3;
  if (offset === 0 && count === geometry.triangleCount) return geometry;
  const positions = new Float32Array(vertices * 2),
    uvs = new Float32Array(vertices * 2),
    lightColors = new Float32Array(vertices * 4),
    darkColors = new Float32Array(vertices * 3),
    indices = new Uint16Array(vertices);
  let sourcePositions: ArrayLike<number>,
    sourceUvs: ArrayLike<number>,
    sourceLight: ArrayLike<number>,
    sourceDark: ArrayLike<number>,
    sourceIndices: ArrayLike<number>;
  const source =
    copySharedGeometry !== undefined
      ? {
          positions: new Float32Array(geometry.vertexCount * 2),
          uvs: new Float32Array(geometry.vertexCount * 2),
          lightColors: new Float32Array(geometry.vertexCount * 4),
          darkColors: new Float32Array(geometry.vertexCount * 3),
          indices: new Uint16Array(geometry.indexCount)
        }
      : undefined;
  if (source !== undefined && copySharedGeometry!(geometry, source)) {
    sourcePositions = source.positions;
    sourceUvs = source.uvs;
    sourceLight = source.lightColors;
    sourceDark = source.darkColors;
    sourceIndices = source.indices;
  } else {
    sourcePositions = geometry.positions;
    sourceUvs = geometry.uvs;
    sourceLight = geometry.lightColors;
    sourceDark = geometry.darkColors;
    sourceIndices = geometry.indices;
  }
  for (let vertex = 0; vertex < vertices; vertex++) {
    const from = sourceIndices[offset * 3 + vertex]!;
    indices[vertex] = vertex;
    for (let component = 0; component < 2; component++) {
      positions[vertex * 2 + component] = sourcePositions[from * 2 + component]!;
      uvs[vertex * 2 + component] = sourceUvs[from * 2 + component]!;
    }
    for (let component = 0; component < 4; component++)
      lightColors[vertex * 4 + component] = sourceLight[from * 4 + component]!;
    for (let component = 0; component < 3; component++)
      darkColors[vertex * 3 + component] = sourceDark[from * 3 + component]!;
  }
  return createSharedGeometry2D({ positions, uvs, lightColors, darkColors, indices });
}
/**
 * A private CPU input, never registered or submitted as a Host frame. Source geometry, limits and order remain
 * admitted by the real captured frame. Each piece is still checked by the common native preparation routine.
 */
function drawPart(
  frame: SharedRenderFrame2D,
  command: SharedDrawCommand2D,
  geometry?: SharedGeometry2D
): SharedRenderFrame2D {
  const region = command.kind === 'rect' ? undefined : frame.regions[command.regionIndex]!;
  return {
    ...frame,
    commands: [
      command.kind === 'rect'
        ? { ...command, ordinal: 0, materialIndex: 0 }
        : command.kind === 'mesh'
          ? { ...command, ordinal: 0, materialIndex: 0, regionIndex: 0, geometryIndex: 0 }
          : { ...command, ordinal: 0, materialIndex: 0, regionIndex: 0 }
    ],
    materials: [frame.materials[command.materialIndex]!],
    regions: region === undefined ? [] : [{ ...region, pageIndex: 0 }],
    pages: region === undefined ? [] : [frame.pages[region.pageIndex]!],
    geometries: geometry === undefined ? [] : [geometry]
  };
}
interface Corner {
  readonly x: number;
  readonly y: number;
  readonly r: number;
  readonly g: number;
  readonly b: number;
  readonly a: number;
}
const edge = (a: Corner, b: Corner, x: number, y: number): number => (b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x);
const topLeft = (a: Corner, b: Corner): boolean => b.y < a.y || (b.y === a.y && b.x > a.x);
const inside = (value: number, inclusive: boolean): boolean => value > 0 || (value === 0 && inclusive);
const clamp = (value: number): number => Math.max(0, Math.min(1, value));
const byte = (value: number): number => Math.round(clamp(value) * 255);
/**
 * Rasterize the captured solid geometry into ordinary top-down straight sRGB pixels. The target is a linear-light
 * or code-space premultiplied accumulator matching the captured material's blend space, not an offscreen canvas.
 * Capture quotas apply before this code; bounded slices of existing prepared polygons never relax live-frame quotas.
 */
export async function rasterizeStaticGraphics(
  frame: SharedRenderFrame2D,
  extent: RasterExtent,
  cancelled: () => boolean
): Promise<Uint8Array<ArrayBuffer>> {
  const draws = sourceDraws(frame);
  const space = sharedBlendSpace2D(frame)!;
  const srgb = space === 'srgb';
  const width = extent.pixelWidth,
    height = extent.pixelHeight,
    size = width * height;
  if (cancelled()) fail('STATIC_GRAPHICS_CANCELED');
  // Only a caller asking to bake Graphics needs the geometric preparation dependency. Ordinary BrowserGame and
  // Play imports (including 3D-only callers) retain their existing dependency boundary.
  const { prepareSharedDraws2D, SharedPreparationError } = await import('../../rendering/prepareSharedDraws2D.js');
  if (cancelled()) fail('STATIC_GRAPHICS_CANCELED');
  const target = new Float32Array(size * 4);
  let chargedPixels = 0,
    preparedVertices = 0,
    predicateTests = 0,
    tupleComparisons = 0,
    started = performance.now();
  const scheduler = (globalThis as { readonly scheduler?: { readonly yield?: () => Promise<void> } }).scheduler;
  const yieldToHost =
    typeof scheduler?.yield === 'function'
      ? () => scheduler.yield!()
      : () => new Promise<void>(resolve => setTimeout(resolve, 0));
  const shouldYield = (): boolean => performance.now() - started >= 4;
  const checkpoint = async (): Promise<void> => {
    if (cancelled()) fail('STATIC_GRAPHICS_CANCELED');
    // No parallel frame clock. Give the browser a chance to service the existing loop and input.
    await yieldToHost();
    if (cancelled()) fail('STATIC_GRAPHICS_CANCELED');
    started = performance.now();
  };
  const corner = (point: SharedPoint2D, opacity: number): Corner => ({
    x: Math.fround(point.x),
    y: Math.fround(point.y),
    r: point.r,
    g: point.g,
    b: point.b,
    a: point.a * opacity
  });
  for (const command of draws) {
    if (cancelled()) fail('STATIC_GRAPHICS_CANCELED');
    const full = command.kind === 'mesh' ? (frame.geometries[command.geometryIndex] as SharedGeometry2D) : undefined;
    const parts = full === undefined ? 1 : Math.ceil(full.triangleCount / CHUNK_TRIANGLES);
    for (let index = 0; index < parts; index++) {
      const part = drawPart(
        frame,
        command,
        full === undefined
          ? undefined
          : geometryPart(
              full,
              index * CHUNK_TRIANGLES,
              Math.min(CHUNK_TRIANGLES, full.triangleCount - index * CHUNK_TRIANGLES)
            )
      );
      let prepared: ReturnType<typeof prepareSharedDraws2D>;
      try {
        prepared = prepareSharedDraws2D(part, width, height, {
          pixelRatio: extent.density,
          maxCommands: 65536,
          maxClipRectangles: 262144,
          maxFrameGeometryBytes: 16777216,
          maxSourceTriangles: 65536,
          maxPreparedVertices: 1048576,
          maxClipEdgeTests: 4194304,
          maxTupleComparisons: 1048576
        });
      } catch (cause) {
        const reason =
          cause instanceof SharedPreparationError
            ? cause.reason
            : cause instanceof Error && 'reason' in cause
              ? String(cause.reason)
              : String(cause);
        fail(
          reason === 'budget' ? 'STATIC_GRAPHICS_BUDGET' : 'STATIC_GRAPHICS_UNSUPPORTED',
          Error('Native preparation refused draw ' + command.ordinal + ', part ' + index + ': ' + reason, { cause })
        );
      }
      const budget = prepared.budget.snapshot();
      preparedVertices += budget.preparedVerticesCharged;
      predicateTests += budget.predicatesCharged;
      tupleComparisons += budget.tupleComparisonsCharged;
      // The whole static bake has an explicit bound even when a large mesh is prepared in pieces.
      if (preparedVertices > 1048576 || predicateTests > 16777216 || tupleComparisons > 8388608)
        fail(
          'STATIC_GRAPHICS_BUDGET',
          Error(
            'Static preparation budget at draw ' +
              command.ordinal +
              ': vertices ' +
              preparedVertices +
              ', predicates ' +
              predicateTests +
              ', tuples ' +
              tupleComparisons
          )
        );
      if (shouldYield()) await checkpoint();
      for (const entry of prepared.entries) {
        if (entry.kind !== 'draw') continue;
        const light = entry.material.light,
          dark = entry.material.dark,
          opacity = entry.command.opacity * light[3];
        const tint = (value: number, channel: 0 | 1 | 2): number => {
          const mixed = clamp(value * light[channel] + (1 - value) * dark[channel]);
          return srgb ? encodeSharedSRGB(mixed) : mixed;
        };
        for (const polygon of entry.polygons) {
          const p0 = corner(polygon[0]!, opacity);
          for (let i = 1; i + 1 < polygon.length; i++) {
            const a = p0;
            let b = corner(polygon[i]!, opacity),
              c = corner(polygon[i + 1]!, opacity);
            let area = edge(a, b, c.x, c.y);
            if (area === 0) continue;
            if (area < 0) {
              const previous = b;
              b = c;
              c = previous;
              area = -area;
            }
            const x0 = Math.max(0, Math.ceil(Math.min(a.x, b.x, c.x) - 0.5)),
              x1 = Math.min(width - 1, Math.floor(Math.max(a.x, b.x, c.x) - 0.5)),
              y0 = Math.max(0, Math.ceil(Math.min(a.y, b.y, c.y) - 0.5)),
              y1 = Math.min(height - 1, Math.floor(Math.max(a.y, b.y, c.y) - 0.5));
            if (x1 < x0 || y1 < y0) continue;
            chargedPixels += (x1 - x0 + 1) * (y1 - y0 + 1);
            if (chargedPixels > MAX_PIXEL_TESTS)
              fail(
                'STATIC_GRAPHICS_BUDGET',
                Error('Static raster sample budget at draw ' + command.ordinal + ': ' + chargedPixels)
              );
            const ab = topLeft(a, b),
              bc = topLeft(b, c),
              ca = topLeft(c, a),
              invArea = 1 / area;
            const flat =
              a.r === b.r &&
              a.r === c.r &&
              a.g === b.g &&
              a.g === c.g &&
              a.b === b.b &&
              a.b === c.b &&
              a.a === b.a &&
              a.a === c.a;
            const red = flat ? tint(a.r, 0) * a.a : 0,
              green = flat ? tint(a.g, 1) * a.a : 0,
              blue = flat ? tint(a.b, 2) * a.a : 0;
            for (let y = y0; y <= y1; y++) {
              const py = y + 0.5;
              let at = 4 * (y * width + x0);
              for (let x = x0; x <= x1; x++, at += 4) {
                const px = x + 0.5,
                  ea = edge(b, c, px, py),
                  eb = edge(c, a, px, py),
                  ec = edge(a, b, px, py);
                if (!inside(ea, bc) || !inside(eb, ca) || !inside(ec, ab)) continue;
                const wa = ea * invArea,
                  wb = eb * invArea,
                  wc = ec * invArea;
                const alpha = flat ? a.a : clamp(a.a * wa + b.a * wb + c.a * wc);
                if (alpha <= 0) continue;
                const remain = 1 - alpha;
                target[at] = (flat ? red : tint(a.r * wa + b.r * wb + c.r * wc, 0) * alpha) + target[at]! * remain;
                target[at + 1] =
                  (flat ? green : tint(a.g * wa + b.g * wb + c.g * wc, 1) * alpha) + target[at + 1]! * remain;
                target[at + 2] =
                  (flat ? blue : tint(a.b * wa + b.b * wb + c.b * wc, 2) * alpha) + target[at + 2]! * remain;
                target[at + 3] = alpha + target[at + 3]! * remain;
              }
              if (shouldYield()) await checkpoint();
            }
          }
        }
      }
    }
  }
  const pixels = new Uint8Array(size * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const at = 4 * (y * width + x),
        a = target[at + 3]!;
      if (a <= 0) continue;
      const red = clamp(target[at]! / a),
        green = clamp(target[at + 1]! / a),
        blue = clamp(target[at + 2]! / a);
      pixels[at] = byte(srgb ? red : encodeSharedSRGB(red));
      pixels[at + 1] = byte(srgb ? green : encodeSharedSRGB(green));
      pixels[at + 2] = byte(srgb ? blue : encodeSharedSRGB(blue));
      pixels[at + 3] = byte(a);
    }
    if (shouldYield()) await checkpoint();
  }
  if (cancelled()) fail('STATIC_GRAPHICS_CANCELED');
  return pixels;
}

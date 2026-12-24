import {
  isCompressedImageData2D,
  isImageData2D,
  isSharedGeometry2D,
  isSharedMaterial2D,
  isTexturedGeometry2D
} from '@egret/contracts';
import { fitEffectTargets2D, prepareEffects2D } from './sharedEffects2D.js';
import type { PreparedEffects2D } from './sharedEffects2D.js';
import type {
  CompressedImageData2D,
  CompressedImageFormat2D,
  ImageData2D,
  SharedPage2D,
  SharedRenderFrame2D,
  SharedRenderCommand2D,
  SharedMaterial2D,
  SharedRegion2D,
  Matrix2D
} from '@egret/contracts';
import { Preparation, strictTurn2D, coordinate, clipPolygon2D, finishPolygonWinding2D } from './prepareRectangles2D.js';
import type {
  PolygonClipPolicy2D,
  CrossingAttributes,
  PreparedPoint2D,
  ClipRectanglePreparationContext2D
} from './prepareRectangles2D.js';
import { TexturedPreparationBudget2D } from './texturedPreparationBudget2D.js';
import type { TexturedPreparationLimits2D } from './texturedPreparationBudget2D.js';
import { noteOwnedPreparationFailure } from './ownedPreparationFailure2D.js';
import {
  decodeSharedSRGBByte,
  sharedBlendSpace2D,
  sharedPageChainBytes2D,
  sharedPageLevels2D
} from './sharedColor2D.js';
import { SharedShading2D } from './sharedShading2D.js';
import type { SharedShaderAdmission2D } from './sharedShading2D.js';
import type { RetainedSharedDraw2D, SharedPreparationRetention2D } from './sharedPreparationRetention2D.js';
import {
  expandSharedContainedQuad2D,
  writeSharedContainedQuad2D,
  type SharedContainedQuad2D
} from './sharedContainedQuad2D.js';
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
  isSharedGeometry2D as unknown as { readonly [key: symbol]: CopySharedGeometry2D | undefined }
)[Symbol.for('egret.contracts.sharedGeometry2D.copy')];
// Synchronous mesh preparation scratch; capped at 4,096 retained vertices (180 KiB) + 12,288 indices (24 KiB).
const MAX_RETAINED_MESH_VERTICES = 4096;
const MAX_RETAINED_MESH_INDICES = 12288;
let sharedMeshVertices = {
  capacity: 0,
  positions: new Float32Array(0),
  uvs: new Float32Array(0),
  lightColors: new Float32Array(0),
  darkColors: new Float32Array(0)
};
let sharedMeshIndices = new Uint16Array(0);
function scratchSharedMesh(
  vertexCount: number,
  indexCount: number
): {
  positions: Float32Array;
  uvs: Float32Array;
  lightColors: Float32Array;
  darkColors: Float32Array;
  indices: Uint16Array;
} {
  let vertices = sharedMeshVertices;
  if (vertexCount > vertices.capacity) {
    if (vertexCount <= MAX_RETAINED_MESH_VERTICES) {
      const capacity = Math.min(MAX_RETAINED_MESH_VERTICES, Math.max(64, 1 << (32 - Math.clz32(vertexCount - 1))));
      vertices = sharedMeshVertices = {
        capacity,
        positions: new Float32Array(capacity * 2),
        uvs: new Float32Array(capacity * 2),
        lightColors: new Float32Array(capacity * 4),
        darkColors: new Float32Array(capacity * 3)
      };
    } else {
      vertices = {
        capacity: vertexCount,
        positions: new Float32Array(vertexCount * 2),
        uvs: new Float32Array(vertexCount * 2),
        lightColors: new Float32Array(vertexCount * 4),
        darkColors: new Float32Array(vertexCount * 3)
      };
    }
  }
  let indices = sharedMeshIndices;
  if (indexCount > indices.length) {
    if (indexCount <= MAX_RETAINED_MESH_INDICES) {
      const capacity = Math.min(MAX_RETAINED_MESH_INDICES, Math.max(192, 1 << (32 - Math.clz32(indexCount - 1))));
      indices = sharedMeshIndices = new Uint16Array(capacity);
    } else {
      indices = new Uint16Array(indexCount);
    }
  }
  return {
    positions: vertices.positions,
    uvs: vertices.uvs,
    lightColors: vertices.lightColors,
    darkColors: vertices.darkColors,
    indices
  };
}

export class SharedPreparationError extends Error {
  public constructor(public readonly reason: 'frame' | 'profile' | 'precision' | 'budget') {
    super('Shared preparation ' + reason);
  }
}
export function sharedFailure(reason: SharedPreparationError['reason']): never {
  throw noteOwnedPreparationFailure(new SharedPreparationError(reason));
}
export interface SharedPoint2D {
  readonly x: number;
  readonly y: number;
  readonly u: number;
  readonly v: number;
  readonly r: number;
  readonly g: number;
  readonly b: number;
  readonly a: number;
  readonly dr: number;
  readonly dg: number;
  readonly db: number;
}
export type SharedDrawCommand2D = Exclude<SharedRenderCommand2D, { kind: 'barrier' }>;
export interface PreparedSharedDraw2D {
  readonly kind: 'draw';
  readonly command: SharedDrawCommand2D;
  readonly material: SharedMaterial2D;
  readonly region: SharedRegion2D | undefined;
  readonly pageIndex: number | undefined;
  readonly polygons: readonly (readonly SharedPoint2D[])[];
  readonly vertexReservation: number;
}
export interface PreparedSharedBarrier2D {
  readonly kind: 'barrier';
  readonly ordinal: number;
  readonly occurrenceId: number;
}
// Only the immediate internal Host submission uses this compact draw. The ordinary
// geometry entry point always returns plain records with fully materialized own polygon fields.
const placedQuadIssuer = Symbol();
class PreparedContainedQuad2D implements PreparedSharedDraw2D {
  public readonly kind = 'draw';
  public readonly vertexReservation = 6;
  #quad: SharedContainedQuad2D | undefined;
  #expanded: PreparedSharedDraw2D['polygons'] | undefined;
  public constructor(
    issuer: symbol,
    public readonly command: SharedDrawCommand2D,
    public readonly material: SharedMaterial2D,
    public readonly region: SharedRegion2D | undefined,
    public readonly pageIndex: number | undefined,
    quad: SharedContainedQuad2D
  ) {
    if (issuer !== placedQuadIssuer) sharedFailure('frame');
    this.#quad = quad;
  }
  public get polygons(): PreparedSharedDraw2D['polygons'] {
    if (this.#expanded === undefined) {
      this.#expanded = expandSharedContainedQuad2D(this.#quad!);
      this.#quad = undefined;
    }
    return this.#expanded;
  }
  public static has(draw: PreparedSharedDraw2D): boolean {
    return #quad in draw && draw.#quad !== undefined;
  }
  public static write(
    draw: PreparedSharedDraw2D,
    rows: Float32Array<ArrayBuffer>,
    offset: number,
    slot: number,
    opacity: number
  ): void {
    writeSharedContainedQuad2D((draw as PreparedContainedQuad2D).#quad!, rows, offset, slot, opacity);
  }
}
export const isPreparedContainedQuad = PreparedContainedQuad2D.has;
export const writePreparedContainedQuad = PreparedContainedQuad2D.write;
export type PreparedSharedEntry2D = PreparedSharedDraw2D | PreparedSharedBarrier2D;
/** What one shared frame may hold at most, whatever a Host is configured to admit. */
export const SHARED_FRAME_REGIONS_2D = 4096,
  SHARED_FRAME_PAGE_BYTES_2D = 1073741824;
/** A Host option may lower the two frame ceilings; an absent one leaves the profile's own: 1 GiB of pages is a guard. */
export interface SharedPreparationOptions2D extends TexturedPreparationLimits2D {
  readonly enableEffects?: boolean;
  readonly pixelRatio: number;
  readonly maxCommands: number;
  readonly maxClipRectangles: number;
  readonly maxFrameGeometryBytes: number;
  readonly maxFrameRegions?: number;
  readonly maxFramePageBytes?: number | undefined;
}
/**
 * `retention` is the Host's kept draws, when the frame was prepared with them, and `retained` names for each
 * entry the kept draw that packing may take its rows from or give them to.
 */
export interface PreparedSharedFrame2D {
  readonly effects: PreparedEffects2D;
  readonly frame: SharedRenderFrame2D;
  readonly width: number;
  readonly height: number;
  readonly entries: readonly PreparedSharedEntry2D[];
  readonly budget: TexturedPreparationBudget2D;
  readonly geometryBytes: number;
  readonly pageBytes: number;
  /** For each page of the frame, how many levels it is uploaded with: 1, or all of them when a draw samples its smaller copies. */
  readonly pageLevels: readonly number[];
  readonly upload: number;
  readonly retention?: SharedPreparationRetention2D;
  readonly retained?: readonly (RetainedSharedDraw2D | undefined)[];
  /** Present while a program of the frame runs: the table of parameters, once the frame is packed. */
  readonly shading?: SharedShading2D;
}
function unit(value: number): number {
  if (!Number.isFinite(value) || value < 0 || value > 1) sharedFailure('precision');
  return value === 0 ? 0 : value;
}
function uv(value: number): number {
  if (!Number.isFinite(value)) sharedFailure('precision');
  return value === 0 ? 0 : value;
}
function add(used: number, value: number, limit: number): number {
  if (!Number.isSafeInteger(value) || value < 0 || value > limit - used) sharedFailure('budget');
  return used + value;
}
/** What address qualification reads of a draw: the same for each of its corners, so it is found once a draw. */
export interface SharedUVDomain2D {
  readonly width: number;
  readonly height: number;
  readonly limit: number;
}

// Optional lookups must still reach the frame validator for an out-of-bounds region.
export function sharedPageImage(page: SharedPage2D): ImageData2D | CompressedImageData2D {
  return page.compressedSource ?? page.source;
}
function lookupPageImage(page: SharedPage2D | undefined) {
  return page === undefined ? undefined : sharedPageImage(page);
}
/** Undefined for a draw without a page, whose corners are not qualified. */
export function sharedUVDomain(
  draw: Pick<PreparedSharedDraw2D, 'region' | 'material' | 'pageIndex'>,
  frame: SharedRenderFrame2D
): SharedUVDomain2D | undefined {
  if (draw.pageIndex === undefined) return undefined;
  const region = draw.region!,
    page = sharedPageImage(frame.pages[draw.pageIndex]!),
    material = draw.material;
  const width = material.samplingDomain === 'page' ? page.width : region.logicalWidth;
  const height = material.samplingDomain === 'page' ? page.height : region.logicalHeight;
  // A page or a region that repeats is placed by the fraction of a coordinate, which holds to fewer texels.
  const periodic = material.addressU !== 'clamp-to-edge' || material.addressV !== 'clamp-to-edge';
  return { width, height, limit: periodic ? 8192 : 1048576 };
}
/** Check one corner using the resolved draw domain and f32 preparation without clamping or wrapping authored UVs. */
export function qualifySharedUVIn(pointU: number, pointV: number, domain: SharedUVDomain2D): void {
  const limit = domain.limit,
    u = Math.fround(pointU),
    v = Math.fround(pointV),
    x = Math.fround(u * domain.width),
    y = Math.fround(v * domain.height);
  if (
    !Number.isFinite(u) ||
    !Number.isFinite(v) ||
    !Number.isFinite(x) ||
    !Number.isFinite(y) ||
    Math.abs(x) > limit ||
    Math.abs(y) > limit
  )
    sharedFailure('precision');
}
/** The height, in backing pixels, under which a corner that turns against its polygon counts as collapsed. */
const SLIVER_HEIGHT = 1 / 1024;
function policyFor(budget: TexturedPreparationBudget2D) {
  const sameXY = (a: SharedPoint2D, b: SharedPoint2D): boolean => {
    budget.admitTupleComparison();
    return a.x === b.x && a.y === b.y;
  };
  const sameAttributes = (a: SharedPoint2D, b: SharedPoint2D): boolean => {
    budget.admitTupleComparison();
    return (
      a.u === b.u &&
      a.v === b.v &&
      a.r === b.r &&
      a.g === b.g &&
      a.b === b.b &&
      a.a === b.a &&
      a.dr === b.dr &&
      a.dg === b.dg &&
      a.db === b.db
    );
  };
  const assertAppend = (length: number): void => {
    if (!Number.isSafeInteger(length) || length < 0 || length >= 64) sharedFailure('budget');
  };
  const policy: PolygonClipPolicy2D<SharedPoint2D> = {
    maxCorners: 64,
    before(a, b) {
      budget.admitTupleComparison();
      return a.x < b.x || (a.x === b.x && a.y < b.y);
    },
    sameTuple(a, b) {
      return sameXY(a, b) && sameAttributes(a, b);
    },
    assertAppend
  };
  // `owned` marks corners this preparation created itself and nothing else reads: they are checked and
  // made canonical where they are, in the same order, instead of being copied into new objects.
  // What a clip gives back may be degenerate by a rounding error where a corner all but touches the clip's edge:
  // its two crossings of that edge land on one place with weights a rounding apart, or a hair to either side of
  // each other, which makes a turn against the polygon thinner than any pixel. Such a polygon is settled here
  // instead of refusing the frame. Corners the caller wrote are held to the exact rules as before.
  const settle = (preparation: Preparation, points: SharedPoint2D[]): void => {
    for (let again = true; again && points.length >= 3; ) {
      again = false;
      const n = points.length;
      const turn = (i: number): number => {
        const a = points[(i + n - 1) % n]!,
          b = points[i]!,
          c = points[(i + 1) % n]!;
        return (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
      };
      let widest = 0;
      for (let i = 1; i < n; i++) if (Math.abs(turn(i)) > Math.abs(turn(widest))) widest = i;
      if (turn(widest) === 0) return;
      let way: number | undefined;
      for (let i = 0; i < n; i++) {
        if (i === widest) continue;
        const a = points[(i + n - 1) % n]!,
          b = points[i]!,
          c = points[(i + 1) % n]!;
        // A spike out to one corner and back to the same place covers nothing.
        if (a.x === c.x && a.y === c.y) {
          points.splice(i, 1);
          again = true;
          break;
        }
        const longest = Math.sqrt(
          Math.max(
            (b.x - a.x) ** 2 + (b.y - a.y) ** 2,
            (c.x - b.x) ** 2 + (c.y - b.y) ** 2,
            (c.x - a.x) ** 2 + (c.y - a.y) ** 2
          )
        );
        if (!(Math.abs(turn(i)) <= longest * SLIVER_HEIGHT)) continue;
        // Only a thin corner is asked the exact question, and only one that turns against the polygon goes.
        way ??= preparation.sign(points[(widest + n - 1) % n]!, points[widest]!, points[(widest + 1) % n]!);
        const sign = preparation.sign(a, b, c);
        if (sign !== 0 && sign !== way) {
          points.splice(i, 1);
          again = true;
          break;
        }
      }
      // Taking a corner out may bring two crossings of one place together.
      for (let i = 0; !again && i < points.length; i++) {
        const next = (i + 1) % points.length;
        // Compared without the budget's count: an ordinary polygon is charged exactly what it was.
        if (next !== i && points[i]!.x === points[next]!.x && points[i]!.y === points[next]!.y) {
          points.splice(next, 1);
          again = true;
        }
      }
    }
  };
  const finish = (
    preparation: Preparation,
    input: readonly SharedPoint2D[],
    owned: boolean,
    clipped = false
  ): SharedPoint2D[] => {
    if (input.length > 64) sharedFailure('budget');
    const result: SharedPoint2D[] = [];
    for (const p of input) {
      let value: SharedPoint2D;
      if (owned) {
        const q = p as OwnedPoint;
        q.x = coordinate(q.x);
        q.y = coordinate(q.y);
        q.u = uv(q.u);
        q.v = uv(q.v);
        q.r = unit(q.r);
        q.g = unit(q.g);
        q.b = unit(q.b);
        q.a = unit(q.a);
        q.dr = unit(q.dr);
        q.dg = unit(q.dg);
        q.db = unit(q.db);
        value = q;
      } else {
        // Every surviving input and every interpolated crossing has already been
        // qualified. Only the result array is reordered or shortened by this stage.
        value = p;
      }
      const previous = result[result.length - 1];
      if (previous && sameXY(previous, value)) {
        // The comparison is made, and charged, as it always was; only its refusal is spared a clip's own corners.
        if (!sameAttributes(previous, value) && !clipped) sharedFailure('precision');
      } else {
        assertAppend(result.length);
        result.push(value);
      }
    }
    if (result.length > 1 && sameXY(result[0]!, result[result.length - 1]!)) {
      if (!sameAttributes(result[0]!, result[result.length - 1]!) && !clipped) sharedFailure('precision');
      result.pop();
    }
    if (!clipped) {
      for (let i = 0; i < result.length; i++)
        for (let j = i + 1; j < result.length; j++)
          if (sameXY(result[i]!, result[j]!)) {
            sameAttributes(result[i]!, result[j]!);
            sharedFailure('precision');
          }
      return result.length < 3 ? [] : finishPolygonWinding2D(preparation, result);
    }
    // A clip's own polygon is asked the same questions in the same order, so one that passes is charged exactly
    // what it always was. Where it would have been refused, it is settled first and asked again.
    let degenerate = false;
    search: for (let i = 0; i < result.length; i++)
      for (let j = i + 1; j < result.length; j++)
        if (sameXY(result[i]!, result[j]!)) {
          sameAttributes(result[i]!, result[j]!);
          degenerate = true;
          break search;
        }
    if (!degenerate) {
      if (result.length < 3) return [];
      let winding = 0;
      for (let i = 0; i < result.length; i++) {
        const sign = preparation.sign(result[i]!, result[(i + 1) % result.length]!, result[(i + 2) % result.length]!);
        if (sign !== 0) {
          if (winding !== 0 && winding !== sign) {
            degenerate = true;
            break;
          }
          winding = sign;
        }
      }
      if (!degenerate) {
        if (winding === 0) return [];
        if (winding < 0) result.reverse();
        return result;
      }
    }
    settle(preparation, result);
    for (let i = 0; i < result.length; i++)
      for (let j = i + 1; j < result.length; j++) if (sameXY(result[i]!, result[j]!)) sharedFailure('precision');
    return result.length < 3 ? [] : finishPolygonWinding2D(preparation, result);
  };
  // The clip's own normalization: its input is what the clip made.
  const normalize = (preparation: Preparation, input: SharedPoint2D[]): SharedPoint2D[] =>
    preparation.tryFinishClippedMesh(input) ?? finish(preparation, input, false, true);
  const normalizeOwned = (preparation: Preparation, input: readonly SharedPoint2D[]): SharedPoint2D[] =>
    finish(preparation, input, true);
  return { policy, normalize, normalizeOwned };
}
const attach: CrossingAttributes<SharedPoint2D> = (p, q, weight, complementary, x, y) => {
  // Use the smaller complementary weight directly, exactly as for the XY crossing.
  // Static property reads keep the UV and color channels on their ordinary numeric path.
  const start = complementary ? q : p,
    end = complementary ? p : q;
  return {
    x: coordinate(x),
    y: coordinate(y),
    u: uv(start.u + weight * (end.u - start.u)),
    v: uv(start.v + weight * (end.v - start.v)),
    r: unit(start.r + weight * (end.r - start.r)),
    g: unit(start.g + weight * (end.g - start.g)),
    b: unit(start.b + weight * (end.b - start.b)),
    a: unit(start.a + weight * (end.a - start.a)),
    dr: unit(start.dr + weight * (end.dr - start.dr)),
    dg: unit(start.dg + weight * (end.dg - start.dg)),
    db: unit(start.db + weight * (end.db - start.db))
  };
};
type OwnedPoint = { -readonly [K in keyof SharedPoint2D]: SharedPoint2D[K] };
/** Moves an authored corner this preparation owns to backing space; both coordinates are read before either is written. */
function transform(p: OwnedPoint, m: Matrix2D, ratio: number): void {
  const x = coordinate(coordinate(coordinate(m.a * p.x) + coordinate(m.c * p.y)) + m.tx);
  const y = coordinate(coordinate(coordinate(m.b * p.x) + coordinate(m.d * p.y)) + m.ty);
  const backingX = coordinate(x * ratio);
  p.y = coordinate(y * ratio);
  p.x = backingX;
}
const ORIGIN: PreparedPoint2D = { x: 0, y: 0 };
const NO_CLIPS: readonly (readonly PreparedPoint2D[])[] = [];
/**
 * Authentic completion is checked by Host; this helper still defends all table references. With `retention`,
 * a draw whose every input is the same as in the last frame takes the geometry kept for it, once the charges
 * recorded with that geometry fit what is left of the budget; any other draw is prepared here and kept.
 * The frame's tables, every command's own numbers and every frame-wide charge are checked for every frame.
 */
export function prepareSharedDraws2D(
  frame: SharedRenderFrame2D,
  width: number,
  height: number,
  options: SharedPreparationOptions2D,
  retention?: SharedPreparationRetention2D,
  engineOwned = false
): PreparedSharedFrame2D {
  return prepareSharedGeometry(frame, width, height, options, retention, engineOwned, false);
}
/**
 * The backing pixels a Host draws a frame into at its pixel ratio, or undefined when either side is not a positive
 * 32-bit extent or the area passes the Host's limit.
 */
export function sharedBackingExtent2D(
  frame: { readonly width: number; readonly height: number },
  pixelRatio: number,
  maxBackingPixels: number
): { readonly width: number; readonly height: number } | undefined {
  const width = Math.ceil(frame.width * pixelRatio),
    height = Math.ceil(frame.height * pixelRatio);
  if (
    !Number.isSafeInteger(width) ||
    !Number.isSafeInteger(height) ||
    width <= 0 ||
    height <= 0 ||
    width > 4294967295 ||
    height > 4294967295 ||
    width > Math.floor(maxBackingPixels / height)
  )
    return undefined;
  return { width, height };
}
/**
 * The browser Host consumes these private representations synchronously during submission. `compressedPageFormats`
 * are the compressed formats the Host samples now: a compressed page of another format is refused. `admitShader` says
 * which custom shaders run in this frame; without it none does, and every draw is an ordinary one.
 */
export function prepareSharedDrawsForSubmission2D(
  frame: SharedRenderFrame2D,
  width: number,
  height: number,
  options: SharedPreparationOptions2D,
  retention?: SharedPreparationRetention2D,
  compressedPageFormats: readonly CompressedImageFormat2D[] = [],
  admitShader?: SharedShaderAdmission2D
): PreparedSharedFrame2D {
  return prepareSharedGeometry(
    frame,
    width,
    height,
    options,
    retention,
    true,
    true,
    compressedPageFormats,
    admitShader
  );
}
function prepareSharedGeometry(
  frame: SharedRenderFrame2D,
  width: number,
  height: number,
  options: SharedPreparationOptions2D,
  retention: SharedPreparationRetention2D | undefined,
  engineOwned: boolean,
  forSubmission: boolean,
  compressedPageFormats: readonly CompressedImageFormat2D[] = [],
  admitShader?: SharedShaderAdmission2D
): PreparedSharedFrame2D {
  if (frame.profile !== 'egret.shared-frame2d/1' || sharedBlendSpace2D(frame) === undefined) sharedFailure('profile');
  if (
    frame.commands.length > options.maxCommands ||
    frame.commands.length > 65536 ||
    frame.pages.length > SHARED_FRAME_REGIONS_2D ||
    frame.regions.length > Math.min(SHARED_FRAME_REGIONS_2D, options.maxFrameRegions ?? SHARED_FRAME_REGIONS_2D) ||
    frame.materials.length > 256 ||
    frame.geometries.length > 4096
  )
    sharedFailure('budget');
  const pageLimit = Math.min(SHARED_FRAME_PAGE_BYTES_2D, options.maxFramePageBytes ?? SHARED_FRAME_PAGE_BYTES_2D);
  const effects = prepareEffects2D(frame, options.pixelRatio, options.enableEffects === true);
  const budget = new TexturedPreparationBudget2D(options);
  let geometryBytes = 0,
    pageBytes = 0,
    clipsCount = 0;
  for (const command of frame.commands)
    if (command.kind === 'barrier' && command.effect)
      clipsCount = add(clipsCount, command.effect.clips.length, options.maxClipRectangles);
  // A page sampled by a draw whose material asks for smaller copies is uploaded with all its levels.
  const pageLevels = frame.pages.map(() => 1);
  for (const command of frame.commands)
    if (
      (command.kind === 'image' || command.kind === 'mesh') &&
      frame.materials[command.materialIndex]?.mipmapFilter === 'linear'
    ) {
      const index = frame.regions[command.regionIndex]?.pageIndex,
        source = index === undefined ? undefined : lookupPageImage(frame.pages[index]);
      if (source !== undefined && isImageData2D(source))
        pageLevels[index!] = sharedPageLevels2D(source.width, source.height);
      // A compressed page has its one level only: the Host cannot make its smaller copies.
      else if (source !== undefined && isCompressedImageData2D(source)) sharedFailure('profile');
    }
  for (let index = 0; index < frame.pages.length; index++) {
    const page = frame.pages[index]!;
    const image = sharedPageImage(page);
    if (page.canonicalRepresentation !== 'egret.alpha8-capped-srgb-pma8/1') sharedFailure('frame');
    if (page.compressedSource !== undefined) {
      if (!isCompressedImageData2D(page.compressedSource) || page.builtin !== undefined) sharedFailure('frame');
      if (!compressedPageFormats.includes(page.compressedSource.format)) sharedFailure('profile');
    } else if (!isImageData2D(image) || page.sourceRepresentation !== 'egret.srgb-straight-rgba8/1') {
      sharedFailure('frame');
    }
    pageBytes = add(
      pageBytes,
      pageLevels[index] === 1
        ? image.byteLength
        : sharedPageChainBytes2D(image.width, image.height, pageLevels[index]!),
      pageLimit
    );
  }
  for (const material of frame.materials) {
    if (!isSharedMaterial2D(material)) sharedFailure('frame');
    if (material.blend === 'add-preserve' && frame.outputAlpha !== 'opaque') sharedFailure('profile');
  }
  for (const geometry of frame.geometries) {
    if (!isTexturedGeometry2D(geometry) && !isSharedGeometry2D(geometry)) sharedFailure('frame');
    geometryBytes = add(geometryBytes, geometry.logicalByteLength, options.maxFrameGeometryBytes);
  }
  for (const region of frame.regions) {
    const page = lookupPageImage(frame.pages[region.pageIndex]),
      p = region.packed;
    if (
      !Number.isSafeInteger(region.pageIndex) ||
      !page ||
      ![
        p.x,
        p.y,
        p.width,
        p.height,
        region.logicalWidth,
        region.logicalHeight,
        region.trimX,
        region.trimY,
        region.quarterTurn
      ].every(Number.isSafeInteger) ||
      p.x < 0 ||
      p.y < 0 ||
      p.width <= 0 ||
      p.height <= 0 ||
      p.x + p.width > page.width ||
      p.y + p.height > page.height ||
      region.logicalWidth <= 0 ||
      region.logicalHeight <= 0 ||
      region.logicalWidth > 1048576 ||
      region.logicalHeight > 1048576 ||
      region.trimX < 0 ||
      region.trimY < 0 ||
      region.quarterTurn < 0 ||
      region.quarterTurn > 3
    )
      sharedFailure('frame');
    const odd = region.quarterTurn === 1 || region.quarterTurn === 3;
    if (
      region.trimX + (odd ? p.height : p.width) > region.logicalWidth ||
      region.trimY + (odd ? p.width : p.height) > region.logicalHeight
    )
      sharedFailure('frame');
  }
  for (let i = 0; i < frame.commands.length; i++) {
    const command = frame.commands[i]!;
    if (command.ordinal !== i || !Number.isSafeInteger(command.occurrenceId) || command.occurrenceId < 0)
      sharedFailure('frame');
    if (command.kind === 'barrier') continue;
    if (!frame.materials[command.materialIndex]) sharedFailure('frame');
    clipsCount = add(clipsCount, command.clips.length, options.maxClipRectangles);
    if (command.kind !== 'rect' && !frame.regions[command.regionIndex]) sharedFailure('frame');
    if (command.kind === 'mesh') {
      const geometry = frame.geometries[command.geometryIndex];
      if (!geometry) sharedFailure('frame');
      budget.admitSourceTriangles(geometry.triangleCount);
    }
  }
  const shading = SharedShading2D.of(frame, width, height, options.pixelRatio, admitShader, () =>
    sharedFailure('frame')
  );
  const entries: PreparedSharedEntry2D[] = [];
  let upload = shading?.bytes ?? 0;
  const retained: (RetainedSharedDraw2D | undefined)[] | undefined = retention ? [] : undefined;
  retention?.begin(frame.commands.length, width, height, options.pixelRatio, options);
  // One clip policy and one predicate ledger serve every command; the ledger's per-command count restarts at each draw.
  // The inactive context only states that every polygon handed to clipping is owned by this call, so a
  // step that leaves a polygon unchanged returns it instead of a copy.
  const owned: ClipRectanglePreparationContext2D = { options, budget, active: false, entries: undefined };
  const { policy, normalize, normalizeOwned } = policyFor(budget),
    preparation = new Preparation(options, budget, true, owned);
  const axisX = { x: 0, y: 0 },
    axisY = { x: 0, y: 0 };
  let lastColor = -1,
    red = 0,
    green = 0,
    blue = 0;
  // `margin` is how far over the edge of the frame draws are cut: 0 unless a filter or moving corners need more.
  let viewport: PreparedPoint2D[] | undefined,
    margin = 0,
    ratio = 0;
  // The state of the command being prepared, read by `accept` below.
  let command: SharedDrawCommand2D,
    m: Matrix2D,
    clips: readonly (readonly PreparedPoint2D[])[] = NO_CLIPS,
    polygons: SharedPoint2D[][] = [],
    vertexReservation = 0;
  // The capture shares one immutable clip list among siblings. Keep only the most recent
  // qualified list in this call. Authored motion changes its numbers in the next frame.
  let previousClipList: SharedDrawCommand2D['clips'] | undefined,
    previousClips: typeof clips = NO_CLIPS,
    clipBounds: ReturnType<Preparation['containedClipStackBounds']>,
    submissionBounds: ReturnType<Preparation['containedClipStackBounds']>;
  const clipCost = { preparedVertices: 0, predicates: 0, tupleComparisons: 0 };
  // What the corners of the command's texture coordinates are qualified against; undefined for a draw without a page.
  let uvDomain: SharedUVDomain2D | undefined;
  // Both SHARED Hosts authenticate the frame before this private helper owns its budget.
  // Shared polygons retain attributed corners and charge the same XY comparisons as TEXTURED meshes.
  const intersect = (polygon: SharedPoint2D[], clip: readonly PreparedPoint2D[]): SharedPoint2D[] =>
    preparation.tryContainedClip(polygon, clip, 'mesh') ??
    clipPolygon2D(preparation, polygon, clip, normalize, attach, policy, 'mesh');
  // Only an authenticated stack of canonical rectangular clips reaches here. A
  // real cut keeps its original classified edge, ordered crossings, and attributes.
  // A run of inactive planes gets one exact debit against the current corner count.
  const intersectPartialStack = (input: SharedPoint2D[]): SharedPoint2D[] => {
    const last = (clips.length + 1) * 4;
    let polygon = input,
      span = 0,
      left = Infinity,
      right = -Infinity,
      top = Infinity,
      bottom = -Infinity;
    // A retained vertex comes from the input; every new crossing is checked to
    // lie between both segment endpoints. The original bounds therefore contain
    // every later polygon, including rounded crossings. They are only a proof
    // of containment: all other edges retain their ordinary classification.
    for (const point of polygon) {
      if (point.x < left) left = point.x;
      if (point.x > right) right = point.x;
      if (point.y < top) top = point.y;
      if (point.y > bottom) bottom = point.y;
    }
    const clipAt = (plane: number): readonly PreparedPoint2D[] =>
      plane < last - 4 ? clips[Math.floor(plane / 4)]! : viewport!;
    const applyEdge = (plane: number): void => {
      polygon = clipPolygon2D(preparation, polygon, clipAt(plane), normalize, attach, policy, 'mesh', plane % 4);
    };
    // Unpaid atomic spans have no side effects. Finish from the first unpaid
    // edge so an exhausted budget reports the original charge and first failure.
    const finishOrdinary = (from: number): SharedPoint2D[] => {
      for (let p = from; p < last && polygon.length; p++) applyEdge(p);
      return polygon;
    };
    for (let i = 0; i < last; i++) {
      const c = clipAt(i),
        edge = i % 4;
      const inside =
        edge === 0 ? top >= c[0]!.y : edge === 1 ? right <= c[1]!.x : edge === 2 ? bottom <= c[2]!.y : left >= c[0]!.x;
      if (inside) {
        span++;
        continue;
      }
      if (!preparation.tryReplayContainedMeshEdges(polygon.length, span)) return finishOrdinary(i - span);
      span = 0;
      applyEdge(i);
      if (polygon.length === 0) return polygon;
    }
    return preparation.tryReplayContainedMeshEdges(polygon.length, span) ? polygon : finishOrdinary(last - span);
  };
  // A quad of a matrix without rotation or shear, whose corners stay apart once placed, needs none of the general
  // path's tests to be known: its three signs agree and its four corners are distinct, so normalizing keeps them in
  // order, reversed when the placed winding is negative. The general path's charges for those tests (seven predicates
  // and ten corner comparisons) are made at once; when they do not fit, or anything else differs, the general path runs
  // instead and decides the first failure itself. The result is the same polygon, made of the same corner objects.
  const QUAD_COST = { preparedVertices: 0, predicates: 7, tupleComparisons: 10 };
  const TRIANGLE_COST = { preparedVertices: 0, predicates: 3, tupleComparisons: 6 };
  const axisQuad = (points: OwnedPoint[]): SharedPoint2D[] | undefined => {
    if (m.b !== 0 || m.c !== 0 || m.a === 0 || m.d === 0) return undefined;
    const p0 = points[0]!,
      p1 = points[1]!,
      p2 = points[2]!,
      p3 = points[3]!;
    // The corners as the rectangle path makes them: top-left, top-right, bottom-right, bottom-left, with x<right and y<bottom.
    if (!(p0.x < p1.x) || p1.x !== p2.x || p3.x !== p0.x || !(p0.y < p2.y) || p1.y !== p0.y || p3.y !== p2.y)
      return undefined;
    if (QUAD_COST.predicates > options.maxClipEdgeTests - preparation.edgeTests) return undefined;
    // Placed, the corners keep the same x for the same authored x and the same y for the same authored y.
    // A corner placed out of range is left to the general path, which reports it after the charges it makes first.
    let x0: number, x1: number, y0: number, y1: number;
    try {
      x0 = placeX(p0.x);
      x1 = placeX(p1.x);
      y0 = placeY(p0.y);
      y1 = placeY(p2.y);
    } catch {
      return undefined;
    }
    if (x0 === x1 || y0 === y1) return undefined;
    const sign = x1 > x0 === y1 > y0 ? 1 : -1,
      rank = m.a > 0 === m.d > 0 ? 1 : -1;
    if (sign !== rank || !budget.tryReplayStageCost(QUAD_COST)) return undefined;
    preparation.edgeTests += QUAD_COST.predicates;
    p0.x = x0;
    p0.y = y0;
    p1.x = x1;
    p1.y = y0;
    p2.x = x1;
    p2.y = y1;
    p3.x = x0;
    p3.y = y1;
    for (const q of points) {
      q.x = coordinate(q.x);
      q.y = coordinate(q.y);
      q.u = uv(q.u);
      q.v = uv(q.v);
      q.r = unit(q.r);
      q.g = unit(q.g);
      q.b = unit(q.b);
      q.a = unit(q.a);
      q.dr = unit(q.dr);
      q.dg = unit(q.dg);
      q.db = unit(q.db);
    }
    return sign < 0 ? [p3, p2, p1, p0] : [p0, p1, p2, p3];
  };
  // The same steps as `transform` for a matrix without rotation or shear: the cross terms are zero.
  const placeX = (x: number): number =>
    coordinate(coordinate(coordinate(coordinate(m.a * x) + coordinate(m.c * 0)) + m.tx) * ratio);
  const placeY = (y: number): number =>
    coordinate(coordinate(coordinate(coordinate(m.b * 0) + coordinate(m.d * y)) + m.ty) * ratio);
  // A completely contained, axis-aligned solid or unit-UV image has four independent placed coordinates.
  // Its fan can be encoded directly. A miss pays nothing; the ordinary route retains its exact failure order.
  const containedQuad = (
    x: number,
    y: number,
    right: number,
    bottom: number,
    alpha: number
  ): SharedContainedQuad2D | undefined => {
    if (command.opacity === 0 || m.b !== 0 || m.c !== 0 || m.a === 0 || m.d === 0 || !(x < right && y < bottom))
      return undefined;
    const bounds = submissionBounds;
    if (bounds === undefined) return undefined;
    if (uvDomain !== undefined && (uvDomain.width > uvDomain.limit || uvDomain.height > uvDomain.limit))
      return undefined;
    let x0: number, x1: number, y0: number, y1: number;
    try {
      x0 = placeX(x);
      x1 = placeX(right);
      y0 = placeY(y);
      y1 = placeY(bottom);
    } catch {
      return undefined;
    }
    if (
      Math.min(x0, x1) < bounds.left ||
      Math.max(x0, x1) > bounds.right ||
      Math.min(y0, y1) < bounds.top ||
      Math.max(y0, y1) > bounds.bottom ||
      Math.fround(x0) === Math.fround(x1) ||
      Math.fround(y0) === Math.fround(y1)
    )
      return undefined;
    const reversed = x1 > x0 !== y1 > y0;
    if (reversed !== (m.a > 0 !== m.d > 0)) return undefined;
    // Four distinct placed corners and four containing planes per rectangle. Packed orientation is charged later.
    const predicates = 7 + 32 * bounds.count;
    if (
      predicates > options.maxClipEdgeTests - preparation.edgeTests ||
      !budget.tryReplayStageCost({ preparedVertices: 6, predicates, tupleComparisons: 10 + 40 * bounds.count })
    )
      return undefined;
    preparation.edgeTests += predicates;
    return { x0, x1, y0, y1, reversed, red, green, blue, alpha };
  };
  // Submit a prefix of indexed triangles with no real cut. All corners are private, become
  // read-only once placed, and only the triangles of this command can share them.
  const prepareContainedMeshPrefix = (
    vertex: (n: number) => OwnedPoint,
    count: number,
    positions: ArrayLike<number>,
    indices: ArrayLike<number>,
    indexCount: number
  ): number => {
    const bounds = submissionBounds;
    if (
      bounds === undefined ||
      command.opacity === 0 ||
      m.b !== 0 ||
      m.c !== 0 ||
      coordinate(m.a) === 0 ||
      coordinate(m.d) === 0 ||
      count > indexCount ||
      count > MAX_RETAINED_MESH_VERTICES ||
      indexCount < 6
    )
      return 0;
    const rank = m.a > 0 === m.d > 0 ? 1 : -1;
    const domain = uvDomain!;
    // The authored turn, diagonal rank and placed turn, plus three turns in normalization.
    // Its six comparisons cost the same. Each containing rectangle adds four edges, each
    // with three classifications, three turns and six comparisons. Packing pays its own turn.
    const predicates = 6 + 24 * bounds.count;
    const cost = { preparedVertices: 3, predicates, tupleComparisons: predicates };
    // Bound the temporary table by both the source indices and the existing mesh scratch limit.
    const placed = new Array<OwnedPoint | undefined>(count).fill(undefined);
    const place = (n: number, p: OwnedPoint): boolean => {
      if (placed[n] !== undefined) return true;
      p.x = placeX(p.x);
      p.y = placeY(p.y);
      if (p.x < bounds.left || p.x > bounds.right || p.y < bounds.top || p.y > bounds.bottom) return false;
      placed[n] = p;
      return true;
    };
    let i = 0;
    for (; i < indexCount; i += 3) {
      if (predicates > options.maxClipEdgeTests - preparation.edgeTests) break;
      const ia = indices[i]!,
        ib = indices[i + 1]!,
        ic = indices[i + 2]!;
      const a = placed[ia] ?? vertex(ia),
        b = placed[ib] ?? vertex(ib),
        c = placed[ic] ?? vertex(ic);
      qualifySharedUVIn(a.u, a.v, domain);
      qualifySharedUVIn(b.u, b.v, domain);
      qualifySharedUVIn(c.u, c.v, domain);
      // A reused corner already holds its placed coordinates. Ask the authored question
      // on the same canonical local coordinates that vertex() would read for this index.
      const authored = strictTurn2D(
        coordinate(positions[ia * 2]!),
        coordinate(positions[ia * 2 + 1]!),
        coordinate(positions[ib * 2]!),
        coordinate(positions[ib * 2 + 1]!),
        coordinate(positions[ic * 2]!),
        coordinate(positions[ic * 2 + 1]!)
      );
      if (authored === 0) break;
      try {
        if (!place(ia, a) || !place(ib, b) || !place(ic, c)) break;
      } catch {
        // A range failure in placement comes after the authored and matrix charges.
        // Start the ordinary path at this unpaid triangle to determine the first refusal.
        break;
      }
      const sign = strictTurn2D(a.x, a.y, b.x, b.y, c.x, c.y);
      if (sign !== authored * rank || !budget.tryReplayStageCost(cost)) break;
      preparation.edgeTests += predicates;
      const ordered = sign > 0 ? [a, b, c] : [c, b, a];
      for (const point of ordered) qualifySharedUVIn(point.u, point.v, domain);
      polygons.push(ordered);
    }
    vertexReservation = i;
    return i;
  };
  // `points` are fresh authored corners; they become the backing-space corners in place.
  const accept = (points: OwnedPoint[]): void => {
    if (uvDomain !== undefined) for (const p of points) qualifySharedUVIn(p.u, p.v, uvDomain);
    let polygon = points.length === 4 ? axisQuad(points) : undefined;
    if (polygon === undefined) {
      const authored = preparation.sign(points[0]!, points[1]!, points[2]!);
      if (authored === 0) return;
      axisX.x = m.a;
      axisX.y = m.b;
      axisY.x = m.c;
      axisY.y = m.d;
      const rank = preparation.sign(ORIGIN, axisX, axisY);
      if (rank === 0) return;
      for (const p of points) transform(p, m, ratio);
      const sign = preparation.sign(points[0]!, points[1]!, points[2]!);
      if (sign === 0) return;
      if (sign !== authored * rank) {
        // A matrix that presses a shape thinner than any pixel, as a scale on its way through nothing does, leaves
        // triangles that the rounding of their corners turns over. Such a triangle covers nothing and is not drawn;
        // one with any height that has turned over is refused as before.
        const a = points[0]!,
          b = points[1]!,
          c = points[2]!,
          ux = b.x - a.x,
          uy = b.y - a.y,
          vx = c.x - a.x,
          vy = c.y - a.y,
          wx = c.x - b.x,
          wy = c.y - b.y,
          longest = Math.sqrt(Math.max(ux * ux + uy * uy, vx * vx + vy * vy, wx * wx + wy * wy));
        if (!(Math.abs(ux * vy - uy * vx) <= longest * SLIVER_HEIGHT)) sharedFailure('precision');
        return;
      }
      // A placed nondegenerate triangle already has canonical, distinct corners. The three cyclic exact signs
      // agree with its known winding. Replay the original normalization charges (two adjacent, one closing and
      // three pair comparisons, followed by three predicates) only as an atomic admission; a miss leaves the
      // original path to decide the first refusal. Clipping and both texture-domain checks still follow.
      if (
        points.length === 3 &&
        TRIANGLE_COST.predicates <= options.maxClipEdgeTests - preparation.edgeTests &&
        budget.tryReplayStageCost(TRIANGLE_COST)
      ) {
        preparation.edgeTests += TRIANGLE_COST.predicates;
        polygon = sign < 0 ? points.reverse() : points;
      } else polygon = normalizeOwned(preparation, points);
    }
    if (clipBounds === undefined) {
      for (const clip of clips) polygon = intersect(polygon, clip);
      polygon = intersect(polygon, viewport!);
    } else if (polygon.length !== 0 && !preparation.tryContainedClipStack(polygon, clipBounds, 'mesh')) {
      polygon = intersectPartialStack(polygon);
    }
    if (uvDomain !== undefined) for (const p of polygon) qualifySharedUVIn(p.u, p.v, uvDomain);
    if (polygon.length < 3 || command.opacity === 0) return;
    const count = (polygon.length - 2) * 3;
    budget.admitPreparedVertices(count);
    vertexReservation += count;
    polygons.push(polygon);
  };
  try {
    for (const entry of frame.commands) {
      if (entry.kind === 'barrier') {
        entries.push({ kind: 'barrier', ordinal: entry.ordinal, occurrenceId: entry.occurrenceId });
        retained?.push(undefined);
        continue;
      }
      command = entry;
      const material = frame.materials[command.materialIndex]!,
        region = command.kind === 'rect' ? undefined : frame.regions[command.regionIndex]!,
        pageIndex = region?.pageIndex;
      preparation.edgeTests = 0;
      m = command.matrix;
      ratio = coordinate(options.pixelRatio);
      coordinate(m.a);
      coordinate(m.b);
      coordinate(m.c);
      coordinate(m.d);
      coordinate(m.tx);
      coordinate(m.ty);
      unit(command.opacity);
      // A kept draw with these inputs gives its geometry, if its charges fit. Otherwise the draw is prepared below, as without retention.
      const page = pageIndex === undefined ? undefined : sharedPageImage(frame.pages[pageIndex]!),
        geometry = command.kind === 'mesh' ? frame.geometries[command.geometryIndex]! : undefined;
      const grid = command.kind === 'mesh' ? undefined : shading?.gridOf(command.ordinal),
        far = shading?.marginOf(command.ordinal) ?? 0,
        variant = far + (grid === undefined ? 0 : (grid[0] - 1 + 64 * (grid[1] - 1)) * 2097152);
      if (far !== margin) {
        margin = far;
        viewport = undefined;
        previousClipList = undefined;
      }
      const found = retention?.find(command.ordinal, command, material, region, page, geometry, variant);
      if (found !== undefined && found.polygons !== undefined && budget.tryReplayStageCost(found.geometryCost!)) {
        // The record of the last frame is given again while it would be the same in every field that is read.
        let kept = retention!.rest(found, command, pageIndex);
        if (kept === undefined) {
          kept = {
            kind: 'draw',
            command,
            material,
            region,
            pageIndex,
            polygons: found.polygons,
            vertexReservation: found.vertexReservation
          };
          retention!.give(found, kept);
        }
        retention!.carry(command.ordinal, found, command, region);
        retained!.push(found);
        upload = add(upload, 52 * found.vertexReservation + 128, Number.MAX_SAFE_INTEGER);
        entries.push(kept);
        continue;
      }
      const verticesBefore = budget.preparedVerticesCharged,
        predicatesBefore = budget.predicatesCharged,
        tuplesBefore = budget.tupleComparisonsCharged;
      const reuseClips =
        engineOwned &&
        command.clips === previousClipList &&
        clipCost.predicates <= options.maxClipEdgeTests - preparation.edgeTests &&
        budget.tryReplayStageCost(clipCost);
      if (reuseClips) {
        clips = previousClips;
        preparation.edgeTests += clipCost.predicates;
      } else {
        const edgeStart = preparation.edgeTests;
        clips = command.clips.length === 0 ? NO_CLIPS : command.clips.map(clip => preparation.rectangle(clip));
        clipCost.predicates = preparation.edgeTests - edgeStart;
      }
      // The viewport corners are the same for every command; they are checked when the first draw reaches them.
      viewport ??= [
        { x: 0 - margin, y: 0 - margin },
        { x: coordinate(width + margin), y: 0 - margin },
        { x: coordinate(width + margin), y: coordinate(height + margin) },
        { x: 0 - margin, y: coordinate(height + margin) }
      ];
      if (!reuseClips) {
        previousClipList = engineOwned ? command.clips : undefined;
        previousClips = clips;
        clipBounds = engineOwned ? preparation.containedClipStackBounds(clips, viewport) : undefined;
        submissionBounds =
          clipBounds ??
          (forSubmission && clips.length < 2 ? preparation.containedClipStackBounds(clips, viewport, 0) : undefined);
      }
      polygons = [];
      vertexReservation = 0;
      let compact: SharedContainedQuad2D | undefined;
      uvDomain = sharedUVDomain({ region, material, pageIndex }, frame);
      if (command.kind === 'mesh') {
        const g = frame.geometries[command.geometryIndex]!,
          shared = isSharedGeometry2D(g);
        let indices: ArrayLike<number>,
          positions: ArrayLike<number>,
          uvs: ArrayLike<number>,
          lightColors: ArrayLike<number>,
          darkColors: ArrayLike<number> | undefined;
        const target =
          shared && copySharedGeometry !== undefined ? scratchSharedMesh(g.vertexCount, g.indexCount) : undefined;
        if (target !== undefined && copySharedGeometry!(g, target)) {
          indices = target.indices;
          positions = target.positions;
          uvs = target.uvs;
          lightColors = target.lightColors;
          darkColors = target.darkColors;
        } else {
          indices = g.indices;
          positions = g.positions;
          uvs = g.uvs;
          lightColors = g.lightColors;
          darkColors = shared ? g.darkColors : undefined;
        }
        const vertex = (n: number): OwnedPoint => {
          const p = 2 * n,
            c = 4 * n,
            d = 3 * n;
          return {
            x: coordinate(positions[p]!),
            y: coordinate(positions[p + 1]!),
            u: uv(uvs[p]!),
            v: uv(uvs[p + 1]!),
            r: unit(lightColors[c]!),
            g: unit(lightColors[c + 1]!),
            b: unit(lightColors[c + 2]!),
            a: unit(lightColors[c + 3]!),
            dr: darkColors !== undefined ? unit(darkColors[d]!) : 0,
            dg: darkColors !== undefined ? unit(darkColors[d + 1]!) : 0,
            db: darkColors !== undefined ? unit(darkColors[d + 2]!) : 0
          };
        };
        const first =
          forSubmission && shared
            ? prepareContainedMeshPrefix(vertex, g.vertexCount, positions, indices, g.indexCount)
            : 0;
        for (let i = first; i < g.indexCount; i += 3) {
          accept([vertex(indices[i]!), vertex(indices[i + 1]!), vertex(indices[i + 2]!)]);
        }
      } else {
        const rect = command.rect,
          right = coordinate(rect.x + rect.width),
          bottom = coordinate(rect.y + rect.height);
        coordinate(rect.x);
        coordinate(rect.y);
        coordinate(rect.width);
        coordinate(rect.height);
        const color = command.kind === 'rect' ? command.fillColor : 0xffffff,
          a = command.kind === 'rect' ? unit(command.fillAlpha) : 1;
        // Decoding is a pure function of the colour; consecutive draws of one colour decode it once.
        if (color !== lastColor) {
          red = decodeSharedSRGBByte(color >>> 16);
          green = decodeSharedSRGBByte(color >>> 8);
          blue = decodeSharedSRGBByte(color);
          lastColor = color;
        }
        // A rotated or cropped page-domain atlas retains its authored UV conversion.
        if (
          forSubmission &&
          grid === undefined &&
          (!region ||
            material.samplingDomain !== 'page' ||
            (region.quarterTurn === 0 &&
              region.packed.x === 0 &&
              region.packed.y === 0 &&
              region.packed.width === page!.width &&
              region.packed.height === page!.height))
        )
          compact = containedQuad(rect.x, rect.y, right, bottom, a);
        if (compact !== undefined) vertexReservation = 6;
        else {
          const across = grid?.[0] ?? 1,
            cells = across * (grid?.[1] ?? 1);
          // A program that moves corners has the rectangle in cells, each a draw's own piece; any other in one.
          for (let cell = 0; cell < cells; cell++) {
            const column = cell % across,
              line = (cell - column) / across,
              down = cells / across,
              points: OwnedPoint[] = [];
            for (let corner = 0; corner < 4; corner++) {
              // Corner order: top-left, top-right, bottom-right, bottom-left.
              let u = corner === 1 || corner === 2 ? 1 : 0,
                v = corner >= 2 ? 1 : 0;
              let x = corner === 1 || corner === 2 ? right : rect.x,
                y = corner >= 2 ? bottom : rect.y;
              if (cells > 1) {
                // The edges of the rectangle stay the exact numbers they are, and cells beside each other share theirs.
                u = (column + u) / across;
                v = (line + v) / down;
                if (u !== 0 && u !== 1) x = rect.x + rect.width * u;
                if (v !== 0 && v !== 1) y = rect.y + rect.height * v;
                else y = v === 0 ? rect.y : bottom;
                if (u === 0 || u === 1) x = u === 0 ? rect.x : right;
              }
              if (region && material.samplingDomain === 'page') {
                const p = region.packed,
                  odd = region.quarterTurn === 1 || region.quarterTurn === 3,
                  w = odd ? p.height : p.width,
                  h = odd ? p.width : p.height,
                  s = u * w,
                  t = v * h;
                const px =
                  region.quarterTurn === 1
                    ? h - t
                    : region.quarterTurn === 2
                      ? w - s
                      : region.quarterTurn === 3
                        ? t
                        : s;
                const py =
                  region.quarterTurn === 1
                    ? s
                    : region.quarterTurn === 2
                      ? h - t
                      : region.quarterTurn === 3
                        ? w - s
                        : t;
                const page = sharedPageImage(frame.pages[pageIndex!]!);
                u = (p.x + px) / page.width;
                v = (p.y + py) / page.height;
              }
              points.push({
                x,
                y,
                u,
                v,
                r: red,
                g: green,
                b: blue,
                a,
                dr: 0,
                dg: 0,
                db: 0
              });
            }
            accept(points);
          }
        }
      }
      upload = add(upload, 52 * vertexReservation + 128, Number.MAX_SAFE_INTEGER);
      const made: PreparedSharedDraw2D =
        compact !== undefined
          ? new PreparedContainedQuad2D(placedQuadIssuer, command, material, region, pageIndex, compact)
          : {
              kind: 'draw',
              command,
              material,
              region,
              pageIndex,
              polygons,
              vertexReservation
            };
      const saved = retention?.keep(
        command.ordinal,
        found,
        command,
        material,
        region,
        page,
        geometry,
        made,
        budget.preparedVerticesCharged - verticesBefore,
        budget.predicatesCharged - predicatesBefore,
        budget.tupleComparisonsCharged - tuplesBefore,
        variant
      );
      retained?.push(saved);
      entries.push(saved?.prepared ?? made);
    }
  } catch (cause) {
    retention?.abandon();
    throw cause;
  }
  retention?.commit();
  // The region table is uploaded with the frame: 48 bytes for each of its regions.
  return {
    effects: fitEffectTargets2D(effects, entries, width, height, retention?.targets, shading),
    frame,
    width,
    height,
    entries,
    budget,
    geometryBytes,
    pageBytes,
    pageLevels,
    upload: upload + 48 * frame.regions.length + effects.uniformBytes,
    ...(retention ? { retention, retained: retained! } : {}),
    ...(shading ? { shading } : {})
  };
}

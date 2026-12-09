import { createTextValueFailure, requireOwnedTextRasterRequest, takeTextValueFailure } from './request.js';
import type { TextValueInvocation } from './request.js';
import type {
  TextBounds2D,
  TextLineMetrics,
  TextLineMetricsInput,
  TextPlanInput,
  TextRasterMetrics,
  TextRasterPlacement,
  TextRasterPlan,
  TextRasterRequest
} from './types.js';

declare const issuerBrand: unique symbol;

/** Private per-measure authority. Only the captured createPlan reaches the provider. */
export interface TextRasterPlanIssuer {
  readonly [issuerBrand]: true;
  readonly createPlan: (input: TextPlanInput) => TextRasterPlan;
}

interface IssuerState {
  readonly request: TextRasterRequest;
  readonly invocation: TextValueInvocation;
  closed: boolean;
  creating: boolean;
  issued: TextRasterPlan | undefined;
}
interface LineFields {
  readonly advance: unknown;
  readonly hasInk: unknown;
  readonly inkLeft: unknown;
  readonly inkTop: unknown;
  readonly inkRight: unknown;
  readonly inkBottom: unknown;
}

const apply = Reflect.apply;
const freeze = Object.freeze;
const TypeFault = TypeError;
const RangeFault = RangeError;
const finite = Number.isFinite;
const safeInteger = Number.isSafeInteger;
const isArray = Array.isArray;
const Lines = Array;
const abs = Math.abs;
const floor = Math.floor;
const ceil = Math.ceil;
const min = Math.min;
const max = Math.max;
const sqrt = Math.sqrt;
const weakGet = WeakMap.prototype.get;
const weakSet = WeakMap.prototype.set;
const issuers = new WeakMap<object, IssuerState>();
const plans = new WeakMap<object, IssuerState>();

/** Ceilings on the raster actually allocated, at whatever density it is drawn. */
const MAX_EDGE = 4096;
const MAX_PIXELS = 1048576;
const MAX_BYTES = 4194304;
/** Raster pixels of antialiasing guard on each side of the ink. */
const GUARD = 2;
/** A lowered density is a whole number of these steps per stage unit. */
const DENSITY_STEPS = 256;
/** A lowered density still gives the em of the font at least this many raster pixels. */
const MIN_EM_PIXELS = 12;

interface RasterEdges {
  readonly pixelLeft: number;
  readonly pixelTop: number;
  readonly width: number;
  readonly height: number;
}

function invalid(invocation: TextValueInvocation, message: string): never {
  throw createTextValueFailure(invocation, 'TEXT_PLAN_INVALID', new TypeFault(message));
}
function limit(invocation: TextValueInvocation, message: string): never {
  throw createTextValueFailure(invocation, 'TEXT_REQUEST_LIMIT', new RangeFault(message));
}
function coordinate(value: unknown, invocation: TextValueInvocation, label: string): number {
  if (typeof value !== 'number' || !finite(value) || abs(value) > 1048576) {
    invalid(invocation, label + ' must be a finite bounded coordinate');
  }
  return value === 0 ? 0 : value;
}
function bounds(
  left: number,
  top: number,
  right: number,
  bottom: number,
  invocation: TextValueInvocation
): TextBounds2D {
  const width = coordinate(right - left, invocation, 'Bounds width');
  const height = coordinate(bottom - top, invocation, 'Bounds height');
  return freeze({ x: left, y: top, width, height });
}
/** Guarded pixel edges of an ink union at a density, each checked against the coordinate envelope. */
function rasterEdges(
  left: number,
  top: number,
  right: number,
  bottom: number,
  density: number,
  invocation: TextValueInvocation
): RasterEdges {
  // Keep the original union endpoints rather than reconstructing right/bottom from widths.
  const scaledLeft = coordinate(left * density, invocation, 'Scaled ink left');
  const scaledTop = coordinate(top * density, invocation, 'Scaled ink top');
  const scaledRight = coordinate(right * density, invocation, 'Scaled ink right');
  const scaledBottom = coordinate(bottom * density, invocation, 'Scaled ink bottom');
  const pixelLeft = coordinate(floor(scaledLeft) - GUARD, invocation, 'Raster left');
  const pixelTop = coordinate(floor(scaledTop) - GUARD, invocation, 'Raster top');
  const pixelRight = coordinate(ceil(scaledRight) + GUARD, invocation, 'Raster right');
  const pixelBottom = coordinate(ceil(scaledBottom) + GUARD, invocation, 'Raster bottom');
  return { pixelLeft, pixelTop, width: pixelRight - pixelLeft, height: pixelBottom - pixelTop };
}
function withinCeilings(edges: RasterEdges): boolean {
  const { width, height } = edges;
  return (
    safeInteger(width) &&
    safeInteger(height) &&
    width > 0 &&
    height > 0 &&
    width <= MAX_EDGE &&
    height <= MAX_EDGE &&
    width * height <= MAX_PIXELS
  );
}
/**
 * The density to draw an ink union at when the requested one passes a ceiling: the largest whole number of 256ths
 * below the request at which the raster fits, but none that leaves the em fewer than 12 raster pixels. A request whose
 * em is already that small is not lowered. When nothing fits, the floor is returned and the ceilings refuse it there.
 */
function lowerDensity(
  left: number,
  top: number,
  right: number,
  bottom: number,
  requested: number,
  fontSize: number,
  invocation: TextValueInvocation
): number {
  const lowest = ceil((MIN_EM_PIXELS * DENSITY_STEPS) / fontSize);
  const highest = ceil(requested * DENSITY_STEPS) - 1;
  if (lowest > highest) return requested;
  // A raster spans at least the ink times the density plus both guards, so no density above this bound can fit.
  const spanX = right - left,
    spanY = bottom - top;
  const bound = min((MAX_EDGE - 2 * GUARD) / spanX, (MAX_EDGE - 2 * GUARD) / spanY, sqrt(MAX_PIXELS / (spanX * spanY)));
  // Edge widths are not monotonic in the density, so every step below the bound is tried in turn.
  for (let step = min(highest, floor(bound * DENSITY_STEPS) + 1); step >= lowest; step--) {
    const density = step / DENSITY_STEPS;
    if (withinCeilings(rasterEdges(left, top, right, bottom, density, invocation))) return density;
  }
  return lowest / DENSITY_STEPS;
}
function issuerState(value: TextRasterPlanIssuer): IssuerState {
  const state = apply(weakGet, issuers, [value]) as IssuerState | undefined;
  if (state === undefined) throw new TypeFault('Authentic private text plan issuer required');
  return state;
}
function lineFields(value: unknown, invocation: TextValueInvocation): LineFields {
  if (typeof value !== 'object' || value === null) invalid(invocation, 'Text plan line must be a record');
  let advance: unknown, hasInk: unknown, inkLeft: unknown, inkTop: unknown;
  let inkRight: unknown, inkBottom: unknown;
  try {
    const line = value as TextLineMetricsInput;
    advance = line.advance;
    hasInk = line.hasInk;
    inkLeft = line.inkLeft;
    inkTop = line.inkTop;
    inkRight = line.inkRight;
    inkBottom = line.inkBottom;
  } catch (cause) {
    throw createTextValueFailure(invocation, 'TEXT_PLAN_INVALID', cause);
  }
  return { advance, hasInk, inkLeft, inkTop, inkRight, inkBottom };
}

function createPlan(state: IssuerState, input: TextPlanInput): TextRasterPlan {
  const invocation = state.invocation;
  // These gates precede every descriptor read, including nested createPlan calls.
  if (state.closed) throw createTextValueFailure(invocation, 'TEXT_PLAN_SCOPE_CLOSED');
  if (state.issued !== undefined || state.creating) {
    throw createTextValueFailure(invocation, 'TEXT_PLAN_ALREADY_CREATED');
  }
  state.creating = true;
  try {
    if (typeof input !== 'object' || input === null) invalid(invocation, 'Text plan must be a record');
    let baselineValue: unknown, lineTable: unknown;
    try {
      baselineValue = input.baselineOffset;
      lineTable = input.lines;
    } catch (cause) {
      throw createTextValueFailure(invocation, 'TEXT_PLAN_INVALID', cause);
    }
    if (!isArray(lineTable)) invalid(invocation, 'Text plan lines must be an array');
    let lineCount: unknown;
    try {
      lineCount = lineTable.length;
    } catch (cause) {
      throw createTextValueFailure(invocation, 'TEXT_PLAN_INVALID', cause);
    }
    const request = state.request;
    const count = request.sourceLines.length;
    if (lineCount !== count) invalid(invocation, 'Text plan line count must match the owned request');
    const baselineOffset = coordinate(baselineValue, invocation, 'Baseline offset');
    const lines = new Lines<TextLineMetrics>(count);
    let maxAdvance = 0;
    let hasAnyInk = false;
    let unionLeft = 0,
      unionTop = 0,
      unionRight = 0,
      unionBottom = 0;
    for (let i = 0; i < count; i++) {
      let row: unknown;
      try {
        row = lineTable[i];
      } catch (cause) {
        throw createTextValueFailure(invocation, 'TEXT_PLAN_INVALID', cause);
      }
      const fields = lineFields(row, invocation);
      const advance = coordinate(fields.advance, invocation, 'Line advance');
      if (advance < 0) invalid(invocation, 'Line advance must be nonnegative');
      if (typeof fields.hasInk !== 'boolean') invalid(invocation, 'Line hasInk must be boolean');
      const left = coordinate(fields.inkLeft, invocation, 'Line ink left');
      const top = coordinate(fields.inkTop, invocation, 'Line ink top');
      const right = coordinate(fields.inkRight, invocation, 'Line ink right');
      const bottom = coordinate(fields.inkBottom, invocation, 'Line ink bottom');
      if (fields.hasInk) {
        if (!(left < right && top < bottom)) invalid(invocation, 'Real ink must have positive signed extents');
      } else if (left !== 0 || top !== 0 || right !== 0 || bottom !== 0) {
        invalid(invocation, 'An inkless line must have zero ink coordinates');
      }
      const baselineDelta = coordinate(i * request.lineHeight, invocation, 'Line baseline delta');
      const baselineY = coordinate(baselineOffset + baselineDelta, invocation, 'Line baseline');
      let inkBounds: TextBounds2D | undefined;
      if (fields.hasInk) {
        const absoluteTop = coordinate(baselineY + top, invocation, 'Absolute ink top');
        const absoluteBottom = coordinate(baselineY + bottom, invocation, 'Absolute ink bottom');
        inkBounds = bounds(left, absoluteTop, right, absoluteBottom, invocation);
        if (hasAnyInk) {
          unionLeft = min(unionLeft, left);
          unionTop = min(unionTop, absoluteTop);
          unionRight = max(unionRight, right);
          unionBottom = max(unionBottom, absoluteBottom);
        } else {
          unionLeft = left;
          unionTop = absoluteTop;
          unionRight = right;
          unionBottom = absoluteBottom;
          hasAnyInk = true;
        }
      }
      maxAdvance = max(maxAdvance, advance);
      lines[i] = freeze({ source: request.sourceLines[i]!, advance, baselineY, inkBounds });
    }
    const logicalHeight = coordinate(count * request.lineHeight, invocation, 'Logical height');
    const logicalBounds = bounds(0, 0, maxAdvance, logicalHeight, invocation);
    const inkBounds = hasAnyInk ? bounds(unionLeft, unionTop, unionRight, unionBottom, invocation) : undefined;
    const contentBounds = hasAnyInk
      ? bounds(
          min(0, unionLeft),
          min(0, unionTop),
          max(maxAdvance, unionRight),
          max(logicalHeight, unionBottom),
          invocation
        )
      : logicalBounds;
    let raster: TextRasterPlacement | undefined;
    if (hasAnyInk) {
      let density = request.density;
      let edges = rasterEdges(unionLeft, unionTop, unionRight, unionBottom, density, invocation);
      if (!withinCeilings(edges)) {
        // Too large at the requested density: draw it at a lower one, which the placement reports.
        density = lowerDensity(
          unionLeft,
          unionTop,
          unionRight,
          unionBottom,
          density,
          request.fontSize,
          invocation
        );
        edges = rasterEdges(unionLeft, unionTop, unionRight, unionBottom, density, invocation);
      }
      const { pixelLeft, pixelTop, width, height } = edges;
      // The ceilings stay hard limits on the allocation, at the density drawn.
      if (
        !safeInteger(width) ||
        !safeInteger(height) ||
        width <= 0 ||
        height <= 0 ||
        width > MAX_EDGE ||
        height > MAX_EDGE
      )
        limit(invocation, 'Raster edge limit');
      const pixels = width * height;
      if (!safeInteger(pixels) || pixels > MAX_PIXELS) limit(invocation, 'Raster pixel limit');
      const byteLength = 4 * pixels;
      if (!safeInteger(byteLength) || byteLength > MAX_BYTES) limit(invocation, 'Raster byte limit');
      const x = coordinate(pixelLeft / density, invocation, 'Raster x');
      const y = coordinate(pixelTop / density, invocation, 'Raster y');
      const logicalWidth = coordinate(width / density, invocation, 'Raster logical width');
      const rasterLogicalHeight = coordinate(height / density, invocation, 'Raster logical height');
      raster = freeze({
        pixelLeft,
        pixelTop,
        width,
        height,
        byteLength,
        density,
        x,
        y,
        logicalWidth,
        logicalHeight: rasterLogicalHeight
      });
    }
    const metrics: TextRasterMetrics = freeze({
      logicalBounds,
      inkBounds,
      contentBounds,
      lines: freeze(lines),
      raster
    });
    const plan = freeze({ request, metrics }) as TextRasterPlan;
    if (state.closed) throw createTextValueFailure(invocation, 'TEXT_PLAN_SCOPE_CLOSED');
    apply(weakSet, plans, [plan, state]);
    state.issued = plan;
    return plan;
  } finally {
    state.creating = false;
  }
}

export function createTextRasterPlanIssuer(
  request: TextRasterRequest,
  invocation: TextValueInvocation
): TextRasterPlanIssuer {
  const owned = requireOwnedTextRasterRequest(request, invocation);
  const state: IssuerState = { request: owned, invocation, closed: false, creating: false, issued: undefined };
  const issuer = freeze({ createPlan: (input: TextPlanInput) => createPlan(state, input) }) as TextRasterPlanIssuer;
  apply(weakSet, issuers, [issuer, state]);
  return issuer;
}

/** Close only after measure settles; closing never erases its own terminal-cleanup plan. */
export function closeTextRasterPlanIssuer(issuer: TextRasterPlanIssuer): void {
  issuerState(issuer).closed = true;
}
export function readIssuedTextRasterPlan(issuer: TextRasterPlanIssuer): TextRasterPlan | undefined {
  return issuerState(issuer).issued;
}
/** Exact private issuer/invocation/plan identities are checked before public plan fields. */
export function requireIssuedTextRasterPlan(
  issuer: TextRasterPlanIssuer,
  value: unknown,
  invocation: TextValueInvocation
): TextRasterPlan {
  const state = issuerState(issuer);
  // Authenticate the invocation without consuming a note or reopening its closed failure scope.
  takeTextValueFailure(invocation, undefined);
  const owner =
    typeof value === 'object' && value !== null
      ? (apply(weakGet, plans, [value]) as IssuerState | undefined)
      : undefined;
  if (state.invocation !== invocation || owner !== state || value !== state.issued) {
    invalid(invocation, 'The exact plan issued for this invocation is required');
  }
  return state.issued!;
}

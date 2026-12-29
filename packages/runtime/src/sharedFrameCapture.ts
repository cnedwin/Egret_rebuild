import { visualIndices } from './displayPickingState.js';
import {
  createSharedMaterial2D,
  isCompressedImageData2D,
  isSharedGeometry2D,
  isTexturedGeometry2D
} from '@egret/contracts';
import type {
  ClipRectangle2D,
  ImageData2D,
  Matrix2D,
  Rectangle2D,
  SharedBarrierCommand2D,
  SharedGlow2D,
  SharedGeometry2D,
  SharedMaterial2D,
  SharedPage2D,
  SharedRegion2D,
  SharedRenderCommand2D,
  SharedShader2D,
  SharedShaderCall2D,
  SharedShaderFilter2D,
  SharedShaderUse2D,
  TexturedGeometry2D,
  TextureRegion2D,
  TextureViewRegion2D
} from '@egret/contracts';
import type { Stage } from './Stage.js';
import type { DisplayObject } from './DisplayObject.js';
import type { DisplayObjectContainer } from './DisplayObjectContainer.js';
import type { EngineContext } from './ownership.js';
import type { MovingFrame, Primitive, VisualState } from './displayVisualState.js';
import type { BitmapCaptureState, BitmapCaptureView } from './bitmapDisplayState.js';
import type { MeshCaptureState } from './meshDisplayState.js';
import type { TextureImage2D } from './Texture.js';
import type { TextFieldDisplayState } from './textDisplayState.js';
import { assertLive, childAtOf, childCountOf, isDisplayNode, isStageRoot, parentOf } from './displayTreeState.js';
import { engineOf } from './ownership.js';
import {
  bitmapCacheOwners,
  expectMovingFrame,
  finite,
  recordMovingFrame,
  shaderProgramRevision,
  visualOf
} from './displayVisualState.js';
import { shaderPortOf } from './displayShader.js';
import { ShaderCapture } from './sharedShaderCapture.js';
import type { Shade } from './sharedShaderCapture.js';
import { composeDisplayTransform } from './displayTransform.js';
import { readBitmapState as bitmapCaptureState } from './bitmapDisplayState.js';
import { readBitmapImage, readBitmapSource } from './bitmapImage.js';
import { readMeshState } from './meshDisplayState.js';
import { SHAPE_PAGE, SHAPE_REGION, resolveShape, shapeMaskImage } from './graphicsShape.js';
import type { ResolvedShape } from './graphicsShape.js';
import { readMeshCaptureImage, readMeshCaptureSource } from './meshCaptureSnapshot.js';
import { assertTextFieldScope, readTextFieldState } from './textDisplayState.js';
import { EgretError } from './EgretError.js';

export interface CapturedSharedContent2D {
  readonly targetProfile?: 'egret.target2d/1';
  readonly commands: readonly SharedRenderCommand2D[];
  readonly pages: readonly SharedPage2D[];
  readonly regions: readonly SharedRegion2D[];
  readonly materials: readonly SharedMaterial2D[];
  readonly geometries: readonly (TexturedGeometry2D | SharedGeometry2D)[];
  /** All three together, for a frame with custom shaders alone. */
  readonly shaders?: readonly SharedShader2D[];
  readonly shaderUses?: readonly SharedShaderUse2D[];
  readonly shaderRows?: Float32Array<ArrayBuffer>;
  readonly shadersReading?: true;
}

type Geometry = TexturedGeometry2D | SharedGeometry2D;
interface StageBounds {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
}
/** `charged` is the number of the capture that last charged every clip of the chain. */
interface ClipChain {
  readonly previous: ClipChain | undefined;
  readonly clip: ClipRectangle2D;
  readonly depth: number;
  readonly bounds: StageBounds | undefined;
  flat: readonly ClipRectangle2D[] | undefined;
  charged: number;
}
interface Boundary {
  readonly occurrenceId: number;
  readonly boundaryId: number;
}
/** One node of the walk. `drawn` is false below a node that is not drawn and after a refusal of visible content. */
interface Cursor {
  readonly node: DisplayObject;
  readonly children: number;
  readonly child: TreeView['child'];
  nextChild: number;
  readonly drawn: boolean;
  readonly matrix: Matrix2D;
  readonly alpha: number;
  readonly clips: ClipChain | undefined;
  readonly material: SharedMaterial2D;
  readonly shade: Shade | undefined;
  readonly explicit: Boundary | undefined;
  readonly clip: Boundary | undefined;
  readonly effect: Boundary | undefined;
}
/**
 * What the capture keeps of one node between frames: records it derived from values that have not changed
 * since. Each record is kept with the very values it was derived from, and is used again only while they are
 * the same values, so a frame captured with kept records holds what a frame captured without them holds.
 * Nothing kept stands for a check: every node is admitted, charged and read for every frame.
 *
 * A node is at rest when everything its commands were derived from is as it was when it last gave them: no
 * change was recorded for it, what it inherits is the same, its first command has the same place, and the
 * tables hold its material and its region at the same places. A node at rest gives those commands again
 * and nothing is derived for it. It is still counted, checked and charged, and its lease is still read.
 */
interface NodeCapture {
  // The matrix of the node, from its parent's matrix and its own seven numbers.
  parentMatrix: Matrix2D | undefined;
  x: number;
  y: number;
  scaleX: number;
  scaleY: number;
  rotation: number;
  skewX: number;
  skewY: number;
  anchorOffsetX: number;
  anchorOffsetY: number;
  matrix: Matrix2D | undefined;
  // The clip of the node, from its clip rectangle, its matrix and the clips above it; null for a rectangle without area.
  clipSource: Rectangle2D | undefined;
  clipMatrix: Matrix2D | undefined;
  clipAbove: ClipChain | undefined;
  clipChain: ClipChain | null;
  // The rectangles of its primitives, from the list of primitives, which only grows or is replaced, and its matrix.
  primitives: readonly Primitive[] | undefined;
  rectsMatrix: Matrix2D | undefined;
  rects: Rectangle2D[];
  // The rectangle and the region of its bitmap, from the bitmap's state, which is replaced when it changes.
  bitmap: BitmapCaptureState | undefined;
  bitmapMatrix: Matrix2D | undefined;
  bitmapDomain: string | undefined;
  bitmapRect: Rectangle2D | undefined;
  regionOf: BitmapCaptureState | undefined;
  region: TextureViewRegion2D | undefined;
  regionHash: number;
  mesh: MeshCaptureState | undefined;
  meshRegion: TextureViewRegion2D | undefined;
  meshRegionHash: number;
  // The commands it last gave, in order. One is given again when every value in it would be the same.
  commands: SharedRenderCommand2D[];
  // How it last called its custom shader.
  shaderCall: SharedShaderCall2D | undefined;
  // The rest of the node: the count of recorded changes at which it last gave `restCount` draws and nothing else,
  // -1 when it has not; what it inherited, with `parentMatrix`; the place of its first command; and what it gave on.
  restChanges: number;
  /** The revision of the custom shader programs then: a node without a program may have one now. */
  restPrograms: number;
  restParentAlpha: number;
  restClips: ClipChain | undefined;
  restInherited: SharedMaterial2D | undefined;
  restOrdinal: number;
  restOccurrence: number;
  restCount: number;
  restUnits: number;
  restChildless: boolean;
  restAlpha: number;
  restMaterial: SharedMaterial2D | undefined;
  // The places of its material and its region in the tables, with the values the tables held there. No image is kept.
  restMaterialIndex: number;
  restTableMaterial: SharedMaterial2D | undefined;
  restRegionIndex: number;
  restTableRegion: TextureViewRegion2D | undefined;
}
function nodeCapture(): NodeCapture {
  return {
    parentMatrix: undefined,
    x: 0,
    y: 0,
    scaleX: 0,
    scaleY: 0,
    rotation: 0,
    skewX: 0,
    skewY: 0,
    anchorOffsetX: 0,
    anchorOffsetY: 0,
    matrix: undefined,
    clipSource: undefined,
    clipMatrix: undefined,
    clipAbove: undefined,
    clipChain: null,
    primitives: undefined,
    rectsMatrix: undefined,
    rects: [],
    bitmap: undefined,
    bitmapMatrix: undefined,
    bitmapDomain: undefined,
    bitmapRect: undefined,
    regionOf: undefined,
    region: undefined,
    regionHash: 0,
    mesh: undefined,
    meshRegion: undefined,
    meshRegionHash: 0,
    commands: [],
    shaderCall: undefined,
    restChanges: -1,
    restPrograms: 0,
    restParentAlpha: 0,
    restClips: undefined,
    restInherited: undefined,
    restOrdinal: 0,
    restOccurrence: 0,
    restCount: 0,
    restUnits: 0,
    restChildless: false,
    restAlpha: 0,
    restMaterial: undefined,
    restMaterialIndex: -1,
    restTableMaterial: undefined,
    restRegionIndex: -1,
    restTableRegion: undefined
  };
}
const is = Object.is;
const freeze = Object.freeze;
const defaultMaterial = createSharedMaterial2D({});
// The material of a shape's image fill: the node's own, sampling the image as a whole page that repeats or is held at its edge.
const shapeFillMaterials = new WeakMap<
  SharedMaterial2D,
  [SharedMaterial2D | undefined, SharedMaterial2D | undefined]
>();
function shapeFillMaterial(base: SharedMaterial2D, repeat: boolean): SharedMaterial2D {
  let pair = shapeFillMaterials.get(base);
  if (pair === undefined) shapeFillMaterials.set(base, (pair = [undefined, undefined]));
  const address = repeat ? 'repeat' : 'clamp-to-edge';
  return (pair[repeat ? 0 : 1] ??= createSharedMaterial2D({
    light: base.light,
    dark: base.dark,
    blend: base.blend,
    samplingDomain: 'page',
    filter: base.filter,
    addressU: address,
    addressV: address,
    minFilter: base.minFilter,
    magFilter: base.magFilter,
    mipmapFilter: base.mipmapFilter
  }));
}
// The material of a shape's fill of a part of an atlas: the node's own, sampling the part as its region, which repeats
// with the period of its untrimmed size or is held at its edge. A page-domain node material keeps bounded isolation.
const regionFillMaterials = new WeakMap<
  SharedMaterial2D,
  [SharedMaterial2D | undefined, SharedMaterial2D | undefined]
>();
function regionFillMaterial(base: SharedMaterial2D, repeat: boolean): SharedMaterial2D {
  let pair = regionFillMaterials.get(base);
  if (pair === undefined) regionFillMaterials.set(base, (pair = [undefined, undefined]));
  const address = repeat ? 'repeat' : 'clamp-to-edge';
  return (pair[repeat ? 0 : 1] ??= createSharedMaterial2D({
    light: base.light,
    dark: base.dark,
    blend: base.blend,
    samplingDomain: 'region',
    filter: base.filter,
    addressU: address,
    addressV: address,
    regionIsolation: base.samplingDomain === 'region' ? base.regionIsolation : 'bounded',
    minFilter: base.minFilter,
    magFilter: base.magFilter,
    mipmapFilter: base.mipmapFilter
  }));
}
// The material of a picture that a source written for Egret 5 draws. Such a source counts over the whole image a picture
// is cut from, reads past the picture into its neighbours and past the image into its last texels, and got the codes
// that are stored, mixed as they are and without smaller levels. A view of a page counts over itself: whoever packed the
// picture there, the game knows it as a whole one.
const legacyMaterials: readonly WeakMap<SharedMaterial2D, SharedMaterial2D>[] = [new WeakMap(), new WeakMap()];
function legacyMaterial(base: SharedMaterial2D, view: boolean): SharedMaterial2D {
  const held = !view && base.addressU === 'clamp-to-edge' && base.addressV === 'clamp-to-edge',
    known = legacyMaterials[view ? 1 : 0]!;
  let made = known.get(base);
  if (made === undefined)
    known.set(
      base,
      (made = createSharedMaterial2D({
        light: base.light,
        dark: base.dark,
        blend: base.blend,
        // Egret 5 smoothed a picture that nobody told otherwise.
        filter: base.filter === 'nearest' && base !== defaultMaterial ? 'nearest' : 'linear-srgb',
        ...(held
          ? { samplingDomain: 'page' }
          : {
              samplingDomain: base.samplingDomain,
              addressU: base.addressU,
              addressV: base.addressV,
              regionIsolation: base.regionIsolation
            })
      }))
    );
  return made;
}
/** The glow or outline of an effect as the frame carries it: one kind of spread from the alpha of the group. */
type Effect = NonNullable<VisualState['renderEffect']>;
const NO_EFFECT: Effect = freeze({});
const IDENTITY_MATRIX = freeze([1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0]);
/** A colour matrix that also multiplies the alpha it gives. */
function fadedMatrix(matrix: readonly number[] = IDENTITY_MATRIX, opacity: number): readonly number[] {
  return opacity === 1 ? matrix : freeze(matrix.map((value, i) => (i < 15 ? value : value * opacity)));
}
const glows = new WeakMap<Effect, SharedGlow2D | undefined>();
function effectGlow(settings: Effect): SharedGlow2D | undefined {
  if (glows.has(settings)) return glows.get(settings);
  const g = settings.glow,
    o = settings.outline;
  const value =
    g !== undefined
      ? freeze({
          kind: 'glow' as const,
          color: g.color,
          alpha: g.alpha ?? 1,
          spread: g.blur ?? 6,
          strength: g.strength ?? 2,
          inner: g.inner === true,
          knockout: g.knockout === true,
          offsetX: g.offsetX ?? 0,
          offsetY: g.offsetY ?? 0
        })
      : o !== undefined
        ? freeze({
            kind: 'outline' as const,
            color: o.color,
            alpha: o.alpha ?? 1,
            spread: o.width,
            strength: 1,
            inner: false,
            knockout: false,
            offsetX: 0,
            offsetY: 0
          })
        : undefined;
  glows.set(settings, value);
  return value;
}
const identity: Matrix2D = freeze({ a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0 });
/** Where a node is on the stage, or undefined when it is not on one. */
function stagePlacement(node: DisplayObject, root?: DisplayObject): Matrix2D | undefined {
  const chain: DisplayObject[] = [];
  let at: DisplayObject | undefined = node;
  while (at !== undefined && at !== root && !isStageRoot(at)) {
    chain.push(at);
    at = parentOf(at) as DisplayObject | undefined;
  }
  if (root && at !== root) throw new EgretError('RENDER_TARGET_DEPENDENCY');
  if (at === undefined) return undefined;
  let matrix = root ? identity : composeDisplayTransform(identity, visualOf(at));
  for (let i = chain.length - 1; i >= 0; i--) matrix = composeDisplayTransform(matrix, visualOf(chain[i]!));
  return matrix;
}
/**
 * Where a shape mask is in the masked node's units: where it is on the stage when both are on it, as Egret places a
 * mask on the display list, and otherwise as if it were a child of the node.
 */
function maskPlacement(
  node: DisplayObject,
  mask: DisplayObject,
  maskState: VisualState,
  root?: DisplayObject
): Matrix2D {
  const own = stagePlacement(mask, root),
    of = own === undefined ? undefined : stagePlacement(node, root);
  if (own === undefined || of === undefined) return composeDisplayTransform(identity, maskState);
  const det = of.a * of.d - of.b * of.c;
  if (det === 0 || !Number.isFinite(det)) return composeDisplayTransform(identity, maskState);
  // The inverse of the node's placement, times the mask's.
  const a = of.d / det,
    b = -of.b / det,
    c = -of.c / det,
    d = of.a / det,
    tx = (of.c * of.ty - of.d * of.tx) / det,
    ty = (of.b * of.tx - of.a * of.ty) / det;
  return {
    a: a * own.a + c * own.b,
    b: b * own.a + d * own.b,
    c: a * own.c + c * own.d,
    d: b * own.c + d * own.d,
    tx: a * own.tx + c * own.ty + tx,
    ty: b * own.tx + d * own.ty + ty
  };
}

function debit(used: number, count: number, limit: number, code = 'FRAME_BUDGET_EXCEEDED'): number {
  if (!Number.isSafeInteger(count) || count < 0 || count > limit - used) throw new EgretError(code);
  return used + count;
}

/** Call-local logical charges are independent of visibility and actual allocation. */
class CaptureBudget {
  private nodes = 0;
  private units = 0;
  private triangles = 0;
  private geometryBytes = 0;
  private sourceBytes = 0;
  private commands = 0;
  private effects = 0;
  private clipReferences = 0;
  // Header plus all five empty table arrays are charged even for a clear-only frame.
  private metadata = 256 + 5 * 24;
  private readonly geometryOwners = new Set<Geometry>();
  private readonly sourceOwners = new Set<TextureImage2D>();
  private readonly clipOwners = new Set<ClipRectangle2D>();
  /** `capture` is the number of the capture this budget is for. */
  public constructor(private readonly capture: number) {}

  // A cached picture can hide atlas regions, or add two isolation commands. Check dense frames directly.
  public dense(regions: number): boolean {
    return this.units + regions >= 4096 || this.commands > 65530 || this.metadata >= 30 * 1024 * 1024;
  }
  public node(): void {
    this.nodes = debit(this.nodes, 1, 65536);
  }
  public authoring(count: number): void {
    this.units = debit(this.units, count, 65536);
  }
  public geometry(value: Geometry): void {
    if (!isTexturedGeometry2D(value) && !isSharedGeometry2D(value)) throw new EgretError('MESH_GEOMETRY_INVALID');
    this.triangles = debit(this.triangles, value.triangleCount, 65536);
    if (this.geometryOwners.has(value)) return;
    // A frame's table of geometries is as long as its table of regions. What they cost is held by the triangles and bytes above.
    debit(this.geometryOwners.size, 1, 4096);
    this.geometryBytes = debit(this.geometryBytes, value.logicalByteLength, 16777216);
    this.geometryOwners.add(value);
  }
  public source(value: TextureImage2D): void {
    if (this.sourceOwners.has(value)) return;
    // Naming an image uploads nothing: what a frame draws from again costs it nothing, and only the Host knows what is
    // new to it. This is a guard against a frame that no device holds, 1 GiB; the regions of a frame bound their number.
    this.sourceBytes = debit(this.sourceBytes, value.byteLength, 1073741824, 'FRAME_IMAGE_BUDGET');
    this.sourceOwners.add(value);
  }
  /** One more effect group, inside `outer` others: a frame has at most 32, nested at most 4 deep. */
  public effect(outer: number): void {
    debit(outer, 1, 4, 'FRAME_EFFECT_BUDGET');
    this.effects = debit(this.effects, 1, 32, 'FRAME_EFFECT_BUDGET');
  }
  public metadataBytes(bytes: number): void {
    this.metadata = debit(this.metadata, bytes, 33554432);
  }
  public emission(clips: ClipChain | undefined, barrier: boolean): void {
    const count = barrier ? 0 : (clips?.depth ?? 0);
    this.commands = debit(this.commands, 1, 65536);
    this.clipReferences = debit(this.clipReferences, count, 262144);
    this.metadataBytes(8 + (barrier ? 64 : 192 + 24 + 8 * count));
    if (!barrier && clips !== undefined && clips.charged !== this.capture) {
      for (let cursor: ClipChain | undefined = clips; cursor !== undefined; cursor = cursor.previous) {
        if (this.clipOwners.has(cursor.clip)) continue;
        this.metadataBytes(80);
        this.clipOwners.add(cursor.clip);
      }
      clips.charged = this.capture;
    }
  }
  /**
   * The charges of `count` draws under one clip chain, as `emission` makes them one by one: all of them, or
   * none and false when one would not fit, so that the draws are then charged one by one and refuse where they do.
   */
  public draws(count: number, clips: ClipChain | undefined): boolean {
    const depth = clips?.depth ?? 0;
    let owners = 0;
    if (clips !== undefined && clips.charged !== this.capture)
      for (let cursor: ClipChain | undefined = clips; cursor !== undefined; cursor = cursor.previous)
        if (!this.clipOwners.has(cursor.clip)) owners++;
    const references = count * depth,
      bytes = count * (8 + 192 + 24 + 8 * depth) + 80 * owners;
    if (count > 65536 - this.commands || references > 262144 - this.clipReferences || bytes > 33554432 - this.metadata)
      return false;
    this.commands += count;
    this.clipReferences += references;
    this.metadata += bytes;
    if (clips !== undefined && clips.charged !== this.capture) {
      for (let cursor: ClipChain | undefined = clips; cursor !== undefined; cursor = cursor.previous)
        this.clipOwners.add(cursor.clip);
      clips.charged = this.capture;
    }
    return true;
  }
}

interface TreeView {
  count(node: DisplayObject): number;
  child(node: DisplayObject, index: number): DisplayObject | undefined;
  parent(node: DisplayObject): DisplayObjectContainer | undefined;
}
const liveTree: TreeView = { count: childCountOf, child: childAtOf, parent: parentOf };

// Only a sorted container needs an index lookup. Keep its closure out of ordinary cursor construction.
function orderedChild(read: TreeView['child'], order: Uint32Array): TreeView['child'] {
  return (node, index) => read(node, order[index]!);
}

// Every capture has a number of its own, which it leaves on each node it visits.
let captures = 0;
/** The checks of one node, and its state. `capture` is the number of this capture: a node it has left that number on was visited before. */
function checkNode(
  node: DisplayObject,
  parent: DisplayObjectContainer | undefined,
  engine: EngineContext,
  capture: number,
  tree: TreeView
): VisualState {
  if (!isDisplayNode(node)) throw new EgretError('DISPLAY_TREE_INVARIANT');
  const state = visualOf(node);
  if (state.seenBy === capture || tree.parent(node) !== parent) throw new EgretError('DISPLAY_TREE_INVARIANT');
  assertLive(node);
  if (engineOf(node) !== engine) throw new EgretError('ENGINE_MISMATCH');
  state.seenBy = capture;
  return state;
}

function checkedMatrix(matrix: Matrix2D): Matrix2D {
  if (
    !finite(matrix.a) ||
    !finite(matrix.b) ||
    !finite(matrix.c) ||
    !finite(matrix.d) ||
    !finite(matrix.tx) ||
    !finite(matrix.ty)
  )
    throw new EgretError('FRAME_TRANSFORM_INVALID');
  return freeze(matrix);
}
function point(matrix: Matrix2D, x: number, y: number): void {
  if (
    !finite(x) ||
    !finite(y) ||
    !finite(matrix.a * x + matrix.c * y + matrix.tx) ||
    !finite(matrix.b * x + matrix.d * y + matrix.ty)
  )
    throw new EgretError('FRAME_TRANSFORM_INVALID');
}
/** The checks of `rectangle`: the four corners of `rect` placed by `matrix` are finite. */
function checkRectangle(matrix: Matrix2D, rect: Rectangle2D): void {
  const right = rect.x + rect.width,
    bottom = rect.y + rect.height;
  if (!finite(right) || !finite(bottom)) throw new EgretError('FRAME_TRANSFORM_INVALID');
  point(matrix, rect.x, rect.y);
  point(matrix, right, rect.y);
  point(matrix, right, bottom);
  point(matrix, rect.x, bottom);
}
function rectangle(matrix: Matrix2D, rect: Rectangle2D): Rectangle2D {
  checkRectangle(matrix, rect);
  return freeze({ x: rect.x, y: rect.y, width: rect.width, height: rect.height });
}
const PREPARATION_COORDINATE_LIMIT = 2 ** 20;
const PROJECTION_MARGIN = 4 * Number.EPSILON * PREPARATION_COORDINATE_LIMIT;

/** A conservative stage-space rectangle for a qualified draw or clip, before the Host applies pixel ratio. */
function projectedBounds(matrix: Matrix2D, rect: Rectangle2D): StageBounds | undefined {
  const { a, b, c, d, tx, ty } = matrix,
    { x, y, width, height } = rect;
  const right = x + width,
    bottom = y + height;
  const reachX = Math.max(Math.abs(x), Math.abs(right)),
    reachY = Math.max(Math.abs(y), Math.abs(bottom));
  // Leave unusual coordinates and intermediate products to Host preparation's range and precision checks.
  if (
    Math.max(
      reachX,
      reachY,
      width,
      height,
      Math.abs(a),
      Math.abs(b),
      Math.abs(c),
      Math.abs(d),
      Math.abs(a) * reachX + Math.abs(c) * reachY + Math.abs(tx),
      Math.abs(b) * reachX + Math.abs(d) * reachY + Math.abs(ty)
    ) > PREPARATION_COORDINATE_LIMIT
  )
    return undefined;
  // The Host snaps very small intermediate values to zero. Pad the proof so that comparison close to an
  // edge goes through its ordinary polygon clip, including with reflected or skewed transforms.
  return {
    left: Math.min(a * x, a * right) + Math.min(c * y, c * bottom) + tx - PROJECTION_MARGIN,
    right: Math.max(a * x, a * right) + Math.max(c * y, c * bottom) + tx + PROJECTION_MARGIN,
    top: Math.min(b * x, b * right) + Math.min(d * y, d * bottom) + ty - PROJECTION_MARGIN,
    bottom: Math.max(b * x, b * right) + Math.max(d * y, d * bottom) + ty + PROJECTION_MARGIN
  };
}
function clipBounds(matrix: Matrix2D, rect: Rectangle2D, above: ClipChain | undefined): StageBounds | undefined {
  const here = projectedBounds(matrix, rect);
  if (here === undefined || above === undefined) return here;
  const parent = above.bounds;
  if (parent === undefined) return undefined;
  return {
    left: Math.max(here.left, parent.left),
    right: Math.min(here.right, parent.right),
    top: Math.max(here.top, parent.top),
    bottom: Math.min(here.bottom, parent.bottom)
  };
}
function clippedImage(matrix: Matrix2D, rect: Rectangle2D, clips: ClipChain | undefined): boolean {
  const clip = clips?.bounds;
  if (clip === undefined) return false;
  const draw = projectedBounds(matrix, rect);
  return (
    draw !== undefined &&
    (Math.max(clip.left, draw.left) > Math.min(clip.right, draw.right) ||
      Math.max(clip.top, draw.top) > Math.min(clip.bottom, draw.bottom))
  );
}
// Authentic SharedGeometry2D positions are f32-roundtrip numbers (|x|, |y| <= 3.4028235e38).
// Under any finite matrix whose entries lie within 1e100, |a*x + c*y + tx| < 1e139 << Number.MAX_VALUE,
// so every transformed vertex is guaranteed finite without scanning indices.
// Textured positions can be doubles. Remember only the proof that all referenced coordinates of
// an immutable, admitted mesh fit the same bound. Neither geometry nor resources are kept alive.
const SAFE_SHARED_MATRIX_ENTRY = 1e100;
const SAFE_POSITION = 3.4028235e38;
const boundedPositions = new WeakSet<TexturedGeometry2D>(),
  positionsFit = boundedPositions.has.bind(boundedPositions),
  rememberFit = boundedPositions.add.bind(boundedPositions);
const copySharedGeometry = (
  isSharedGeometry2D as unknown as {
    readonly [key: symbol]:
      | ((geometry: unknown, target: { readonly positions?: Float32Array; readonly indices?: Uint16Array }) => boolean)
      | undefined;
  }
)[Symbol.for('egret.contracts.sharedGeometry2D.copy')];

function referencedTuples(matrix: Matrix2D, geometry: Geometry, keeping = false): void {
  const { a, b, c, d, tx, ty } = matrix;
  const shared = isSharedGeometry2D(geometry);
  if (
    (shared || (keeping && positionsFit(geometry))) &&
    Math.abs(a) <= SAFE_SHARED_MATRIX_ENTRY &&
    Math.abs(b) <= SAFE_SHARED_MATRIX_ENTRY &&
    Math.abs(c) <= SAFE_SHARED_MATRIX_ENTRY &&
    Math.abs(d) <= SAFE_SHARED_MATRIX_ENTRY &&
    Math.abs(tx) <= SAFE_SHARED_MATRIX_ENTRY &&
    Math.abs(ty) <= SAFE_SHARED_MATRIX_ENTRY
  )
    return;
  const count = geometry.indexCount;
  if (shared && copySharedGeometry !== undefined) {
    const positions = new Float32Array(geometry.vertexCount * 2),
      indices = new Uint16Array(count);
    if (copySharedGeometry(geometry, { positions, indices })) {
      for (let offset = 0; offset < count; offset++) {
        const p = 2 * indices[offset]!;
        point(matrix, positions[p]!, positions[p + 1]!);
      }
      return;
    }
  }
  const positions = geometry.positions,
    indices = geometry.indices;
  let bounded = true;
  for (let offset = 0; offset < count; offset++) {
    const p = 2 * indices[offset]!,
      x = positions[p]!,
      y = positions[p + 1]!;
    point(matrix, x, y);
    if (Math.abs(x) > SAFE_POSITION || Math.abs(y) > SAFE_POSITION) bounded = false;
  }
  if (keeping && !shared && bounded) rememberFit(geometry);
  // GPU page-q and periodic precision admission belongs to Host preparation.
}
const noClips: readonly ClipRectangle2D[] = freeze([]);
/** Draws under one clip chain share one frozen list; draws under none share the empty one. */
function flattenClips(chain: ClipChain | undefined): readonly ClipRectangle2D[] {
  if (chain === undefined) return noClips;
  if (chain.flat !== undefined) return chain.flat;
  const result = new Array<ClipRectangle2D>(chain.depth);
  for (let cursor: ClipChain | undefined = chain; cursor !== undefined; cursor = cursor.previous)
    result[cursor.depth - 1] = cursor.clip;
  return (chain.flat = freeze(result));
}
function materialKey(material: SharedMaterial2D): string {
  const light = material.light,
    dark = material.dark;
  return (
    light[0] +
    ',' +
    light[1] +
    ',' +
    light[2] +
    ',' +
    light[3] +
    ';' +
    dark[0] +
    ',' +
    dark[1] +
    ',' +
    dark[2] +
    ';' +
    material.blend +
    ';' +
    material.samplingDomain +
    ';' +
    material.filter +
    ';' +
    material.addressU +
    ';' +
    material.addressV +
    ';' +
    material.regionIsolation +
    ';' +
    material.mipLevel +
    ';' +
    material.minFilter +
    ';' +
    material.magFilter +
    ';' +
    material.maxAnisotropy +
    ';' +
    material.mipmapFilter
  );
}
/** Two numbers that print the same: equal, or both not a number. Either zero prints as "0". */
function sameNumber(a: number, b: number): boolean {
  return a === b || (a !== a && b !== b);
}
/** Regions with the same nine numbers get the same value; the table compares the numbers themselves. */
function regionHash(region: TextureViewRegion2D): number {
  const packed = region.packed;
  let hash = packed.x | 0;
  hash = Math.imul(hash, 31) + (packed.y | 0);
  hash = Math.imul(hash, 31) + (packed.width | 0);
  hash = Math.imul(hash, 31) + (packed.height | 0);
  hash = Math.imul(hash, 31) + (region.logicalWidth | 0);
  hash = Math.imul(hash, 31) + (region.logicalHeight | 0);
  hash = Math.imul(hash, 31) + (region.trimX | 0);
  hash = Math.imul(hash, 31) + (region.trimY | 0);
  return (Math.imul(hash, 31) + (region.quarterTurn | 0)) | 0;
}
function sameRegion(recorded: SharedRegion2D, value: TextureViewRegion2D): boolean {
  const a = recorded.packed,
    b = value.packed;
  return (
    sameNumber(a.x, b.x) &&
    sameNumber(a.y, b.y) &&
    sameNumber(a.width, b.width) &&
    sameNumber(a.height, b.height) &&
    sameNumber(recorded.logicalWidth, value.logicalWidth) &&
    sameNumber(recorded.logicalHeight, value.logicalHeight) &&
    sameNumber(recorded.trimX, value.trimX) &&
    sameNumber(recorded.trimY, value.trimY) &&
    sameNumber(recorded.quarterTurn, value.quarterTurn)
  );
}
function plainRegion(sourceRect: TextureRegion2D): TextureViewRegion2D {
  return {
    packed: sourceRect,
    logicalWidth: sourceRect.width,
    logicalHeight: sourceRect.height,
    trimX: 0,
    trimY: 0,
    quarterTurn: 0
  };
}
function bitmapRegion(bitmap: BitmapCaptureState): TextureViewRegion2D {
  if (bitmap.viewRegion !== null) return bitmap.viewRegion;
  const layout = bitmap.layout;
  if (layout === undefined) return plainRegion(bitmap.sourceRect);
  // This is a new-profile representation boundary, after current entitlement.
  // Legacy atlas commits/captures retain their broader safe-integer dimensions.
  if (
    layout.sourceWidth > 1048576 ||
    layout.sourceHeight > 1048576 ||
    layout.trimX > 1048576 ||
    layout.trimY > 1048576
  ) {
    throw new EgretError('FRAME_PROFILE_METADATA_UNSUPPORTED');
  }
  return {
    packed: bitmap.sourceRect,
    logicalWidth: layout.sourceWidth,
    logicalHeight: layout.sourceHeight,
    trimX: layout.trimX,
    trimY: layout.trimY,
    quarterTurn: layout.packedRotation === 0 ? 0 : 1
  };
}
function bitmapRect(bitmap: BitmapCaptureState, material: SharedMaterial2D): Rectangle2D {
  if (material.samplingDomain === 'region') return { x: 0, y: 0, width: bitmap.width, height: bitmap.height };
  const view = bitmap.viewRegion,
    layout = bitmap.layout;
  const turn = view?.quarterTurn ?? (layout?.packedRotation === 90 ? 1 : 0);
  return {
    x: view?.trimX ?? layout?.trimX ?? 0,
    y: view?.trimY ?? layout?.trimY ?? 0,
    width: turn === 1 || turn === 3 ? bitmap.sourceRect.height : bitmap.sourceRect.width,
    height: turn === 1 || turn === 3 ? bitmap.sourceRect.width : bitmap.sourceRect.height
  };
}

/**
 * Iterative capture. All mutable owners stay inside this invocation, except what each node keeps of its own
 * derived records.
 */
export function collectSharedFrameContent(stage: Stage): CapturedSharedContent2D {
  return collectStageContent(stage, false);
}

/** Only a real draw may schedule and sample a disposable bitmap cache. */
export function collectStageContent(stage: Stage, render: boolean): CapturedSharedContent2D {
  const content = captureSharedContent(
    stage,
    bitmapCaptureState,
    liveTree,
    true,
    undefined,
    undefined,
    undefined,
    render
  );
  recordMovingFrame(engineOf(stage)!, moving);
  moving = undefined;
  return content;
}

// What the last capture found out about whether its frame moves by itself, for its caller alone.
let moving: MovingFrame | undefined;

/** Runtime-private Stage-owned detached capture; never forwarded from the runtime root. */
export function collectLocalSharedFrameContent(
  stage: Stage,
  root: DisplayObject,
  transform: Matrix2D,
  crop?: Rectangle2D
): CapturedSharedContent2D {
  return captureSharedContent(stage, bitmapCaptureState, liveTree, false, root, transform, crop);
}

export function collectDetachedSharedFrameContent(stage: Stage, root: DisplayObject): CapturedSharedContent2D {
  return captureSharedContent(stage, bitmapCaptureState, liveTree, false, root);
}

/** The same capture with nothing kept read or written: every record is derived anew. Never forwarded by a package root. */
export function collectFreshSharedFrameContent(stage: Stage): CapturedSharedContent2D {
  return captureSharedContent(stage, bitmapCaptureState);
}

/** Runtime-private fixed Bitmap assembly; never forwarded by a package root. */
export function collectPreparedSharedFrameContent(stage: Stage, view: BitmapCaptureView): CapturedSharedContent2D {
  return captureSharedContent(stage, view.read);
}

/** Private single-edge overlay; ordinary capture always uses the unchanged live readers. */
export function collectSubtreeSharedFrameContent(
  stage: Stage,
  target: DisplayObjectContainer,
  candidate: DisplayObject
): CapturedSharedContent2D {
  const tree: TreeView = {
    count: node => (node === target ? 1 : childCountOf(node)),
    child: (node, index) => (node === target ? (index === 0 ? candidate : undefined) : childAtOf(node, index)),
    parent: node => (node === candidate ? target : parentOf(node))
  };
  return captureSharedContent(stage, bitmapCaptureState, tree);
}

/**
 * One walk of the whole tree. Each node is first admitted: counted, checked and charged whether or not it is
 * drawn. A node that is drawn then contributes its commands. A refusal of visible content does not end the
 * walk: the rest of the tree is still admitted, because an admission refusal anywhere outranks it, and the
 * first refusal of visible content is reported only once the whole tree has been admitted.
 */
function captureSharedContent(
  stage: Stage,
  readBitmap: BitmapCaptureView['read'],
  tree: TreeView = liveTree,
  keeping = false,
  detachedRoot?: DisplayObject,
  localTransform?: Matrix2D,
  crop?: Rectangle2D,
  render = false
): CapturedSharedContent2D {
  if (!isStageRoot(stage)) throw new EgretError('FRAME_STAGE_INVALID');
  const engine = engineOf(stage)!;
  engine.assertOpen();
  expectMovingFrame(engine);
  render = render && !!bitmapCacheOwners?.get(engine);
  // A detached display capture is isolated from the Stage and its inherited state. Every admitted node still
  // uses the genuine bound tree and the same capture quotas, including hidden descendants.
  if (detachedRoot !== undefined) {
    if (
      !isDisplayNode(detachedRoot) ||
      isStageRoot(detachedRoot) ||
      (!localTransform && parentOf(detachedRoot) !== undefined)
    )
      throw new EgretError('FRAME_STAGE_INVALID');
    assertLive(detachedRoot);
    if (engineOf(detachedRoot) !== engine) throw new EgretError('ENGINE_MISMATCH');
  }
  // Captures are numbered from one; a node or a clip chain that no capture has reached holds zero.
  const capture = ++captures,
    budget = new CaptureBudget(capture);
  const commands: SharedRenderCommand2D[] = [],
    pages: SharedPage2D[] = [],
    regions: SharedRegion2D[] = [];
  const materials: SharedMaterial2D[] = [],
    geometries: Geometry[] = [];
  // A standalone page uses one region. Allocate collision buckets only for additional atlas regions.
  const firstRegions = new Map<TextureImage2D, number>(),
    extraRegions = new Map<TextureImage2D, Map<number, number[]>>();
  // The value each region of the table was made from: a kept value met again is that region, with no number compared.
  const regionValues: TextureViewRegion2D[] = [];
  const materialIndexes = new Map<string, number>(),
    materialObjects = new Map<SharedMaterial2D, number>(),
    geometryIndexes = new Map<Geometry, number>();
  const stack: Cursor[] = [];
  // Custom shaders, and the pages of their extra pictures: those read as data, and pictures no region names yet.
  const programs = shaderProgramRevision();
  let shaders: ShaderCapture | undefined,
    dataPages: Map<TextureImage2D, number> | undefined,
    extraPages: Map<TextureImage2D, number> | undefined;
  let nextOccurrence = 0,
    nextBoundary = 0,
    openEffects = 0,
    samples = false,
    cached: (() => void)[] | undefined,
    cacheLimit: number | undefined,
    refused = false,
    refusal: unknown;

  function materialIndex(material: SharedMaterial2D): number {
    // The same object within one capture has the same complete value, so its key is built once.
    const known = materialObjects.get(material);
    if (known !== undefined) return known;
    const key = materialKey(material),
      found = materialIndexes.get(key);
    if (found !== undefined) {
      materialObjects.set(material, found);
      return found;
    }
    debit(materials.length, 1, 256);
    budget.metadataBytes(192 + 8);
    const index = materials.length;
    materials.push(material);
    materialIndexes.set(key, index);
    materialObjects.set(material, index);
    return index;
  }
  function addPage(image: TextureImage2D, data: boolean): number {
    budget.metadataBytes(96 + 8);
    pages.push(
      isCompressedImageData2D(image)
        ? freeze({
            compressedSource: image,
            // Keep the 7.3 pixel contract. A Host must never take GPU blocks for RGBA pixels.
            get source(): never {
              throw new EgretError('TEXTURE_IMAGE_COMPRESSED');
            },
            get sourceRepresentation(): never {
              throw new EgretError('TEXTURE_IMAGE_COMPRESSED');
            },
            canonicalRepresentation: 'egret.alpha8-capped-srgb-pma8/1'
          })
        : freeze({
            source: image,
            ...(image === SHAPE_PAGE ? { builtin: 'solid-white' as const } : {}),
            sourceRepresentation: 'egret.srgb-straight-rgba8/1',
            canonicalRepresentation: 'egret.alpha8-capped-srgb-pma8/1',
            ...(data ? { encoding: 'data' as const } : {})
          })
    );
    return pages.length - 1;
  }
  /** The page of an extra picture of a custom shader. A picture read as data has a page apart from the same one drawn. */
  function extraPage(image: TextureImage2D, data: boolean): number {
    budget.source(image);
    const first = data ? undefined : firstRegions.get(image);
    if (first !== undefined) return regions[first]!.pageIndex;
    const known = data ? (dataPages ??= new Map()) : (extraPages ??= new Map());
    let page = known.get(image);
    if (page === undefined) {
      debit(pages.length, 1, 4096, 'FRAME_IMAGE_BUDGET');
      known.set(image, (page = addPage(image, data)));
    }
    return page;
  }
  const shaderCapture = (): ShaderCapture =>
    (shaders ??= new ShaderCapture(engine, extraPage, bytes => budget.metadataBytes(bytes), !!localTransform));
  function regionIndex(image: TextureImage2D, value: TextureViewRegion2D, hash?: number): number {
    const first = firstRegions.get(image);
    if (first !== undefined && (regionValues[first] === value || sameRegion(regions[first]!, value))) return first;
    const owner = first === undefined ? undefined : extraRegions.get(image),
      key = hash ?? (first === undefined ? 0 : regionHash(value)),
      bucket = owner?.get(key);
    if (bucket !== undefined)
      for (let position = 0; position < bucket.length; position++) {
        const candidate = bucket[position]!;
        if (regionValues[candidate] === value || sameRegion(regions[candidate]!, value)) return candidate;
      }
    // 4,096 distinct regions in one frame. A Host may be configured to admit fewer.
    debit(regions.length, 1, 4096, 'FRAME_IMAGE_BUDGET');
    let pageIndex: number;
    if (first === undefined) pageIndex = extraPages?.get(image) ?? addPage(image, false);
    else pageIndex = regions[first]!.pageIndex;
    budget.metadataBytes(128 + 8);
    const packed = freeze({
      x: value.packed.x,
      y: value.packed.y,
      width: value.packed.width,
      height: value.packed.height
    });
    const index = regions.length;
    regions.push(
      freeze({
        pageIndex,
        packed,
        logicalWidth: value.logicalWidth,
        logicalHeight: value.logicalHeight,
        trimX: value.trimX,
        trimY: value.trimY,
        quarterTurn: value.quarterTurn
      })
    );
    regionValues.push(value);
    if (first === undefined) firstRegions.set(image, index);
    else if (bucket !== undefined) bucket.push(index);
    else {
      const entries = owner ?? new Map<number, number[]>();
      entries.set(key, [index]);
      if (owner === undefined) extraRegions.set(image, entries);
    }
    return index;
  }
  function geometryIndex(geometry: Geometry): number {
    const found = geometryIndexes.get(geometry);
    if (found !== undefined) return found;
    budget.metadataBytes(8);
    const index = geometries.length;
    geometries.push(geometry);
    geometryIndexes.set(geometry, index);
    return index;
  }
  function barrier(reason: SharedBarrierCommand2D['reason'], pair: Boundary): void {
    budget.emission(undefined, true);
    commands.push(
      freeze({
        kind: 'barrier',
        ordinal: commands.length,
        occurrenceId: pair.occurrenceId,
        boundaryId: pair.boundaryId,
        reason
      })
    );
  }
  function open(reason: 'explicit-enter' | 'clip-enter'): Boundary {
    const pair = { occurrenceId: nextOccurrence++, boundaryId: nextBoundary++ };
    barrier(reason, pair);
    return pair;
  }
  function close(explicit: Boundary | undefined, clip: Boundary | undefined, effect?: Boundary): void {
    if (effect !== undefined) {
      barrier('effect-exit', effect);
      openEffects--;
    }
    if (clip !== undefined) barrier('clip-exit', clip);
    if (explicit !== undefined) barrier('explicit-exit', explicit);
  }
  function empty(occurrenceId: number): void {
    barrier('empty', { occurrenceId, boundaryId: nextBoundary++ });
  }
  function push(
    node: DisplayObject,
    drawn: boolean,
    matrix: Matrix2D,
    alpha: number,
    clips: ClipChain | undefined,
    material: SharedMaterial2D,
    shade: Shade | undefined,
    explicit: Boundary | undefined,
    clip: Boundary | undefined,
    effect: Boundary | undefined
  ): number {
    // Leaves still pass admission and draw in full. Only an open boundary needs an exit visit.
    const children = tree.count(node);
    if (children === 0 && explicit === undefined && clip === undefined && effect === undefined) return 0;
    const order = children > 1 && visualIndices(node, children);
    stack.push({
      node,
      children,
      child: order ? orderedChild(tree.child, order) : tree.child,
      nextChild: 0,
      drawn,
      matrix,
      alpha,
      clips,
      material,
      shade,
      explicit,
      clip,
      effect
    });
    return children;
  }
  /** Whether a node draws exactly one image, mesh or text, itself or in the one node inside it, as Egret 5 counted. */
  function drawsOnePicture(node: DisplayObject): boolean {
    for (let at = node; ; ) {
      const state = visualOf(at),
        count = tree.count(at),
        content =
          readBitmap(at) !== undefined || readMeshState(at) !== undefined || readTextFieldState(at) !== undefined;
      if (state.primitives.length !== 0 || state.shape !== undefined) return false;
      if (count === 0) return content;
      if (count > 1 || content) return false;
      at = tree.child(at, 0)!;
      const inner = visualOf(at);
      if (inner.shading !== undefined || inner.renderEffect !== undefined || inner.clipRect !== undefined) return false;
    }
  }
  /** The commands of one drawn node. Returns false when the node and everything below it are not drawn. */
  function draw(
    node: DisplayObject,
    state: ReturnType<typeof visualOf>,
    primitives: readonly Primitive[],
    primitiveCount: number,
    bitmap: BitmapCaptureState | undefined,
    mesh: MeshCaptureState | undefined,
    text: TextFieldDisplayState | undefined,
    shape: ResolvedShape | undefined,
    parentMatrix: Matrix2D,
    parentAlpha: number,
    inheritedClips: ClipChain | undefined,
    inheritedMaterial: SharedMaterial2D,
    inheritedShade: Shade | undefined
  ): boolean {
    const firstOrdinal = commands.length,
      firstOccurrence = nextOccurrence;
    const view = state.renderView;
    const explicit = view || state.renderBoundary === 'isolate' ? open('explicit-enter') : undefined;
    let alpha = parentAlpha * state.alpha;
    // A node that is some node's shape mask is not drawn itself, as Egret hid a mask.
    if (!state.visible || state.maskUsers !== undefined || state.alpha === 0 || alpha === 0) {
      close(explicit, undefined);
      return false;
    }
    if (view && !view.ready) {
      close(explicit, undefined);
      if (localTransform) throw new EgretError('RENDER_TARGET_STALE');
      return false;
    }
    if (!finite(alpha)) throw new EgretError('FRAME_TRANSFORM_INVALID');
    const material = state.sharedMaterial ?? inheritedMaterial;
    let kept = keeping ? (state.sharedCapture as NodeCapture | undefined) : undefined;
    const matrix = localTransform && node === detachedRoot ? localTransform : nodeMatrix(state, kept, parentMatrix);
    // A node that keeps its capture has one now.
    if (keeping && kept === undefined) kept = state.sharedCapture as NodeCapture | undefined;
    let clips = inheritedClips,
      clip: Boundary | undefined;
    if (state.clipRect !== undefined) {
      const chain = clipChainOf(state, kept, matrix, clips);
      clip = open('clip-enter');
      if (chain === null) {
        close(explicit, clip);
        return false;
      }
      clips = chain;
    }
    let effect: Boundary | undefined,
      shade = inheritedShade,
      filters: readonly SharedShaderFilter2D[] | undefined;
    const shading = state.shading;
    if (shading !== undefined) {
      shade = shaderCapture().node(shading, shade, matrix, kept?.shaderCall);
      if (shading.filters !== null) {
        const alone = shading.filters.length === 1 ? shaderPortOf(shading.filters[0]!)! : undefined,
          single = alone !== undefined && alone.padding === 0 && state.renderEffect === undefined,
          picture = single && alone.legacy ? drawsOnePicture(node) : false;
        // One filter that asks nothing of its surroundings colours the picture as it is drawn, without a group.
        if (
          single &&
          shade === undefined &&
          alone.simple &&
          (alone.legacy
            ? picture
            : (bitmap !== undefined || text !== undefined) &&
              primitiveCount === 0 &&
              shape === undefined &&
              tree.count(node) === 0 &&
              material.blend === 'normal' &&
              material.samplingDomain === 'region')
        )
          shade = shaderCapture().direct(alone, matrix, [], kept?.shaderCall);
        else filters = shaderCapture().filters(shading.filters, matrix, single && tree.count(node) === 0);
      }
    }
    if (kept !== undefined) kept.shaderCall = shade?.call;
    if (state.renderEffect !== undefined || filters !== undefined) {
      // The filters see the picture as it is without the alpha of its node, which then fades what they made of it.
      effect = enterEffect(node, state, matrix, clips, filters, filters === undefined ? 1 : alpha);
      if (filters !== undefined) alpha = 1;
      clips = undefined;
    } else if (shade?.shader.vertex === true && clips !== undefined) {
      // Corners that a shader moves are not known here, so the clip cuts their picture instead of them.
      effect = enterEffect(node, state, matrix, clips, undefined, 1);
      clips = undefined;
    }
    const call = shade?.call;
    if (view && (call || material !== defaultMaterial)) throw new EgretError('RENDER_TARGET_SHADER_UNSUPPORTED');
    // The place of the next command among those this node gives, and whether it has given draws alone.
    let given = 0,
      plain =
        explicit === undefined &&
        clip === undefined &&
        effect === undefined &&
        mesh === undefined &&
        text === undefined &&
        shape === undefined &&
        shade === undefined;
    // The places in the tables of the material and the region of its draws.
    let usedMaterial = -1,
      usedRegion = -1;
    let rects: Rectangle2D[] | undefined;
    // A rectangle's value is its primitive's own; only its checks depend on the matrix. The kept values of the same
    // primitives are given again, each checked under a matrix it was not checked under.
    let rectsChecked = true;
    if (kept !== undefined && primitiveCount !== 0) {
      if (kept.primitives !== primitives) {
        kept.primitives = primitives;
        kept.rectsMatrix = matrix;
        kept.rects = [];
      } else if (kept.rectsMatrix !== matrix) rectsChecked = false;
      rects = kept.rects;
    }
    for (let index = 0; index < primitiveCount; index++) {
      const primitive = primitives[index]!,
        occurrenceId = nextOccurrence++;
      let rect = rects?.[index];
      if (rect === undefined) {
        rect = rectangle(matrix, primitive.rect);
        if (rects !== undefined) rects[index] = rect;
      } else if (!rectsChecked) checkRectangle(matrix, rect);
      const effective = alpha * primitive.alpha;
      if (rect.width === 0 || rect.height === 0 || effective === 0) {
        empty(occurrenceId);
        plain = false;
        continue;
      }
      if (view) samples = true;
      budget.emission(clips, false);
      const material2 = materialIndex(material),
        flat = flattenClips(clips),
        last = kept?.commands[given];
      usedMaterial = material2;
      if (
        last !== undefined &&
        last.kind === 'rect' &&
        last.ordinal === commands.length &&
        last.occurrenceId === occurrenceId &&
        last.materialIndex === material2 &&
        last.shader === call &&
        last.matrix === matrix &&
        is(last.opacity, alpha) &&
        last.clips === flat &&
        last.rect === rect &&
        last.fillColor === primitive.color &&
        last.target2D === view?.token &&
        last.fillAlpha === primitive.alpha
      )
        commands.push(last);
      else {
        const base = {
          kind: 'rect' as const,
          ordinal: commands.length,
          occurrenceId,
          materialIndex: material2,
          matrix,
          opacity: alpha,
          clips: flat,
          rect,
          fillColor: primitive.color,
          fillAlpha: primitive.alpha
        };
        const command = freeze(
          view ? { ...base, target2D: view.token } : call === undefined ? base : { ...base, shader: call }
        );
        commands.push(command);
        if (kept !== undefined) kept.commands[given] = command;
      }
      given++;
    }
    // Only once every kept rectangle has been checked under it does the matrix become theirs.
    if (!rectsChecked) kept!.rectsMatrix = matrix;
    if (shape !== undefined) shapeCommands(shape, matrix, alpha, clips, material, call);
    if (bitmap !== undefined) {
      const occurrenceId = nextOccurrence++,
        drawn = shade?.shader.appliesTint === true ? legacyMaterial(material, bitmap.viewRegion !== null) : material;
      let rect: Rectangle2D;
      if (
        kept !== undefined &&
        kept.bitmap === bitmap &&
        kept.bitmapMatrix === matrix &&
        kept.bitmapDomain === drawn.samplingDomain
      )
        rect = kept.bitmapRect!;
      else if (
        kept !== undefined &&
        kept.bitmap === bitmap &&
        kept.bitmapDomain === drawn.samplingDomain &&
        kept.bitmapRect !== undefined
      ) {
        // The same bitmap in the same domain has the same rectangle; it is checked under the new matrix.
        rect = kept.bitmapRect;
        checkRectangle(matrix, rect);
        kept.bitmapMatrix = matrix;
      } else {
        rect = rectangle(matrix, bitmapRect(bitmap, drawn));
        if (kept !== undefined) {
          kept.bitmap = bitmap;
          kept.bitmapMatrix = matrix;
          kept.bitmapDomain = drawn.samplingDomain;
          kept.bitmapRect = rect;
        }
      }
      const snapshot = readBitmapImage(bitmap.lease);
      let region: TextureViewRegion2D, hash: number;
      if (kept !== undefined && kept.regionOf === bitmap) {
        region = kept.region!;
        hash = kept.regionHash;
      } else {
        region = bitmapRegion(bitmap);
        hash = regionHash(region);
        if (kept !== undefined) {
          kept.regionOf = bitmap;
          kept.region = region;
          kept.regionHash = hash;
        }
      }
      if (clippedImage(matrix, rect, clips)) {
        // An empty occurrence still orders neighbouring draws. Recheck the lease on future captures.
        empty(occurrenceId);
        plain = false;
      } else {
        budget.source(snapshot.image);
        const sharedRegionIndex = regionIndex(snapshot.image, region, hash);
        budget.emission(clips, false);
        const material2 = materialIndex(drawn),
          flat = flattenClips(clips),
          last = kept?.commands[given];
        usedMaterial = material2;
        usedRegion = sharedRegionIndex;
        if (
          last !== undefined &&
          last.kind === 'image' &&
          last.ordinal === commands.length &&
          last.occurrenceId === occurrenceId &&
          last.materialIndex === material2 &&
          last.shader === call &&
          last.matrix === matrix &&
          is(last.opacity, alpha) &&
          last.clips === flat &&
          last.rect === rect &&
          last.regionIndex === sharedRegionIndex
        )
          commands.push(last);
        else {
          const command = freeze({
            kind: 'image' as const,
            ordinal: commands.length,
            occurrenceId,
            materialIndex: material2,
            matrix,
            opacity: alpha,
            clips: flat,
            rect,
            regionIndex: sharedRegionIndex,
            ...(call === undefined ? undefined : { shader: call })
          });
          commands.push(command);
          if (kept !== undefined) kept.commands[given] = command;
        }
        given++;
      }
    }
    if (mesh !== undefined) given = meshCommand(mesh, matrix, alpha, clips, material, call, kept, given);
    if (text !== undefined) textCommand(text, matrix, alpha, clips, material, call);
    // A node that gave draws alone may rest in the next frame: this is everything those draws were derived from.
    if (kept !== undefined) {
      if (plain) {
        kept.restChanges = state.changes;
        kept.restPrograms = programs;
        kept.restParentAlpha = parentAlpha;
        kept.restClips = inheritedClips;
        kept.restInherited = inheritedMaterial;
        kept.restOrdinal = firstOrdinal;
        kept.restOccurrence = firstOccurrence;
        kept.restCount = given;
        kept.restUnits = primitiveCount + (bitmap === undefined ? 0 : 1);
        kept.restAlpha = alpha;
        kept.restMaterial = material;
        kept.restMaterialIndex = usedMaterial;
        kept.restTableMaterial = usedMaterial < 0 ? undefined : materials[usedMaterial];
        kept.restRegionIndex = usedRegion;
        kept.restTableRegion = usedRegion < 0 ? undefined : regionValues[usedRegion];
      } else kept.restChanges = -1;
    }
    const children = push(node, true, matrix, alpha, clips, material, shade, explicit, clip, effect);
    if (kept !== undefined && plain) kept.restChildless = children === 0;
    return true;
  } /** The matrix of a node under its parent's: the one it kept while nothing it is made from has changed. */
  function nodeMatrix(
    state: ReturnType<typeof visualOf>,
    kept: NodeCapture | undefined,
    parentMatrix: Matrix2D
  ): Matrix2D {
    let matrix: Matrix2D;
    if (
      kept !== undefined &&
      kept.parentMatrix === parentMatrix &&
      is(kept.x, state.x) &&
      is(kept.y, state.y) &&
      is(kept.scaleX, state.scaleX) &&
      is(kept.scaleY, state.scaleY) &&
      is(kept.rotation, state.rotation) &&
      is(kept.skewX, state.skewX) &&
      is(kept.skewY, state.skewY) &&
      is(kept.anchorOffsetX, state.anchorOffsetX) &&
      is(kept.anchorOffsetY, state.anchorOffsetY)
    )
      matrix = kept.matrix!;
    else {
      matrix = checkedMatrix(composeDisplayTransform(parentMatrix, state));
      if (keeping) {
        if (kept === undefined) state.sharedCapture = kept = nodeCapture();
        kept.parentMatrix = parentMatrix;
        kept.x = state.x;
        kept.y = state.y;
        kept.scaleX = state.scaleX;
        kept.scaleY = state.scaleY;
        kept.rotation = state.rotation;
        kept.skewX = state.skewX;
        kept.skewY = state.skewY;
        kept.anchorOffsetX = state.anchorOffsetX;
        kept.anchorOffsetY = state.anchorOffsetY;
        kept.matrix = matrix;
      }
    }
    return matrix;
  }
  /** The chain of clips under a node's own clip rectangle, or null when that rectangle is empty on the screen. */
  function clipChainOf(
    state: ReturnType<typeof visualOf>,
    kept: NodeCapture | undefined,
    matrix: Matrix2D,
    clips: ClipChain | undefined
  ): ClipChain | null {
    let chain: ClipChain | null;
    if (
      kept !== undefined &&
      kept.clipSource === state.clipRect &&
      kept.clipMatrix === matrix &&
      kept.clipAbove === clips
    )
      chain = kept.clipChain;
    else {
      const rect = rectangle(matrix, state.clipRect!);
      chain =
        rect.width === 0 || rect.height === 0
          ? null
          : {
              previous: clips,
              clip: freeze({ matrix, rect }),
              depth: (clips?.depth ?? 0) + 1,
              bounds: clipBounds(matrix, rect, clips),
              flat: undefined,
              charged: 0
            };
      if (kept !== undefined) {
        kept.clipSource = state.clipRect;
        kept.clipMatrix = matrix;
        kept.clipAbove = clips;
        kept.clipChain = chain;
      }
    }
    return chain;
  }
  /** Enters a node's render effect: its mask read or drawn, and the barrier that opens the effect. */
  function enterEffect(
    node: DisplayObject,
    state: ReturnType<typeof visualOf>,
    matrix: Matrix2D,
    clips: ClipChain | undefined,
    filters: readonly SharedShaderFilter2D[] | undefined,
    opacity: number
  ): Boundary {
    // Before its mask is drawn, which is work a refused frame would lose.
    budget.effect(openEffects++);
    const settings = state.renderEffect ?? NO_EFFECT,
      mask = settings.alphaMask;
    let maskPageIndex: number | undefined;
    if (mask !== undefined) {
      if (localTransform) stagePlacement(mask, detachedRoot);
      assertLive(mask);
      if (engineOf(mask) !== engine) throw new EgretError('ENGINE_MISMATCH');
      const binding = readBitmap(mask);
      if (!binding) throw new EgretError('DISPLAY_EFFECT_MASK_INVALID');
      const image = readBitmapImage(binding.lease).image,
        region = bitmapRegion(binding),
        packed = region.packed;
      if (
        packed.x !== 0 ||
        packed.y !== 0 ||
        packed.width !== image.width ||
        packed.height !== image.height ||
        region.quarterTurn !== 0 ||
        region.trimX !== 0 ||
        region.trimY !== 0 ||
        region.logicalWidth !== image.width ||
        region.logicalHeight !== image.height
      )
        throw new EgretError('DISPLAY_EFFECT_MASK_UNSUPPORTED');
      budget.source(image);
      maskPageIndex = regions[regionIndex(image, region)]!.pageIndex;
    }
    // A mask of shapes is drawn as an image of its alpha at the size the node is seen at, twice over for a dense
    // screen, and then masks as an image does.
    let maskRect = settings.maskRect;
    const shapeMask = settings.shapeMask;
    if (shapeMask !== undefined) {
      assertLive(shapeMask);
      if (engineOf(shapeMask) !== engine) throw new EgretError('ENGINE_MISMATCH');
      // On the stage it masks where it is, as in Egret; off it, it is placed as if it were a child of the node. Only
      // its own drawing counts, not its alpha or visibility.
      const maskState = visualOf(shapeMask),
        drawn = shapeMaskImage(
          shapeMask,
          maskState.primitives,
          maskState.shape === undefined ? undefined : resolveShape(maskState.shape),
          maskPlacement(node, shapeMask, maskState, localTransform && detachedRoot),
          2 * Math.sqrt(Math.abs(matrix.a * matrix.d - matrix.b * matrix.c))
        );
      budget.source(drawn.image);
      maskPageIndex = regions[regionIndex(drawn.image, drawn.region)]!.pageIndex;
      maskRect = drawn.rect;
    }
    const effect: Boundary = { occurrenceId: nextOccurrence++, boundaryId: nextBoundary++ };
    const glow = effectGlow(settings);
    budget.emission(undefined, true);
    budget.metadataBytes(128 + 80 * (clips?.depth ?? 0));
    commands.push(
      freeze({
        kind: 'barrier',
        ordinal: commands.length,
        ...effect,
        reason: 'effect-enter',
        effect: freeze({
          blurRadius: settings.blurRadius ?? 0,
          maskPageIndex,
          maskRect,
          matrix,
          clips: flattenClips(clips),
          ...(settings.colorMatrix === undefined && opacity === 1
            ? {}
            : { colorMatrix: fadedMatrix(settings.colorMatrix, opacity) }),
          ...(glow === undefined ? {} : { glow }),
          ...(filters === undefined ? {} : { shaders: filters })
        })
      })
    );
    // Parent clips apply to the composited result, not intermediate blur taps.
    return effect;
  }
  /** The commands of a node's shapes, each part a mesh over the white pixel or the image it is filled with. */
  function shapeCommands(
    shape: ResolvedShape,
    matrix: Matrix2D,
    alpha: number,
    clips: ClipChain | undefined,
    material: SharedMaterial2D,
    call: SharedShaderCall2D | undefined
  ): void {
    for (const part of shape.parts) {
      // A node's shapes are geometries of coloured triangles in the place of its rectangles, each over the one white
      // pixel or over the image it is filled with. An image is sampled as a whole page, or a part of an atlas as its
      // region, repeating or held at its edge.
      const occurrenceId = nextOccurrence++,
        fill = part.bitmap;
      referencedTuples(matrix, part.geometry);
      let image: TextureImage2D = SHAPE_PAGE,
        region: Parameters<typeof regionIndex>[1] = SHAPE_REGION,
        drawn = material;
      if (fill !== undefined) {
        const snapshot = readMeshCaptureImage({ lease: fill.lease } as MeshCaptureState),
          rect = snapshot.sourceRect;
        image = snapshot.image;
        // A part of an atlas is sampled as its region, which repeats by itself; a whole image as its page.
        if (
          snapshot.viewRegion !== null ||
          rect.x !== 0 ||
          rect.y !== 0 ||
          rect.width !== image.width ||
          rect.height !== image.height
        ) {
          region = snapshot.viewRegion ?? plainRegion(rect);
          drawn = regionFillMaterial(material, fill.repeat);
        } else {
          region = plainRegion(rect);
          drawn = shapeFillMaterial(material, fill.repeat);
        }
      }
      budget.source(image);
      const sharedRegionIndex = regionIndex(image, region),
        sharedGeometryIndex = geometryIndex(part.geometry);
      budget.emission(clips, false);
      commands.push(
        freeze({
          kind: 'mesh',
          ordinal: commands.length,
          occurrenceId,
          materialIndex: materialIndex(drawn),
          matrix,
          opacity: alpha,
          clips: flattenClips(clips),
          regionIndex: sharedRegionIndex,
          geometryIndex: sharedGeometryIndex,
          ...(call === undefined ? undefined : { shader: call })
        })
      );
    }
  }
  /** The command of a node's mesh, or an empty occurrence when it has no triangles. */
  function meshCommand(
    mesh: MeshCaptureState,
    matrix: Matrix2D,
    alpha: number,
    clips: ClipChain | undefined,
    material: SharedMaterial2D,
    call: SharedShaderCall2D | undefined,
    kept: NodeCapture | undefined,
    given: number
  ): number {
    const occurrenceId = nextOccurrence++,
      image = readMeshCaptureSource(mesh);
    if (mesh.regionOnly && material.samplingDomain !== 'region') throw new EgretError('SHARED_MATERIAL_UNSUPPORTED');
    referencedTuples(matrix, mesh.geometry, keeping);
    budget.source(image);
    if (mesh.geometry.indexCount === 0) {
      empty(occurrenceId);
      return given;
    }
    let region: TextureViewRegion2D, hash: number;
    if (kept !== undefined && kept.mesh === mesh && kept.meshRegion !== undefined) {
      region = kept.meshRegion;
      hash = kept.meshRegionHash;
    } else {
      region = mesh.viewRegion ?? plainRegion(mesh.sourceRect);
      hash = regionHash(region);
      if (kept !== undefined) {
        kept.mesh = mesh;
        kept.meshRegion = region;
        kept.meshRegionHash = hash;
      }
    }
    const sharedRegionIndex = regionIndex(image, region, hash);
    const sharedGeometryIndex = geometryIndex(mesh.geometry);
    budget.emission(clips, false);
    const material2 = materialIndex(material),
      flat = flattenClips(clips),
      last = kept?.commands[given];
    if (
      last !== undefined &&
      last.kind === 'mesh' &&
      last.ordinal === commands.length &&
      last.occurrenceId === occurrenceId &&
      last.materialIndex === material2 &&
      last.shader === call &&
      last.matrix === matrix &&
      is(last.opacity, alpha) &&
      last.clips === flat &&
      last.regionIndex === sharedRegionIndex &&
      last.geometryIndex === sharedGeometryIndex
    )
      commands.push(last);
    else {
      const command = freeze({
        kind: 'mesh' as const,
        ordinal: commands.length,
        occurrenceId,
        materialIndex: material2,
        matrix,
        opacity: alpha,
        clips: flat,
        regionIndex: sharedRegionIndex,
        geometryIndex: sharedGeometryIndex,
        ...(call === undefined ? undefined : { shader: call })
      });
      commands.push(command);
      if (kept !== undefined) kept.commands[given] = command;
    }
    return given + 1;
  }
  /** The command of a text field's committed raster, or an empty occurrence when it has none to show. */
  function textCommand(
    text: TextFieldDisplayState,
    matrix: Matrix2D,
    alpha: number,
    clips: ClipChain | undefined,
    material: SharedMaterial2D,
    call: SharedShaderCall2D | undefined
  ): void {
    assertTextFieldScope(text.scope);
    const committed = text.committed;
    if (committed !== undefined) {
      const occurrenceId = nextOccurrence++;
      if (committed.lease === undefined || committed.raster === undefined || committed.sourceRect === undefined)
        empty(occurrenceId);
      else {
        const rect = rectangle(matrix, committed.raster),
          snapshot = readBitmapImage(committed.lease);
        const clipped = clippedImage(matrix, rect, clips);
        if (!clipped) budget.source(snapshot.image);
        if (clipped || rect.width === 0 || rect.height === 0) empty(occurrenceId);
        else {
          const sharedRegionIndex = regionIndex(
            snapshot.image,
            snapshot.viewRegion ?? plainRegion(committed.sourceRect)
          );
          budget.emission(clips, false);
          commands.push(
            freeze({
              kind: 'image',
              ordinal: commands.length,
              occurrenceId,
              materialIndex: materialIndex(material),
              matrix,
              opacity: alpha,
              clips: flattenClips(clips),
              rect,
              regionIndex: sharedRegionIndex,
              ...(call === undefined ? undefined : { shader: call })
            })
          );
        }
      }
    }
  }

  /**
   * The commands of a node at rest, given again. False when a table does not hold its material, or the region
   * of the image its lease now names, at their places yet, when its lease cannot be read, or when the charges
   * of its draws do not fit: nothing has then been done, and the node is drawn as if it had not rested.
   */
  function rest(node: DisplayObject, kept: NodeCapture, exactPlace: boolean): boolean {
    const firstOrdinal = commands.length,
      firstOccurrence = nextOccurrence,
      count = kept.restCount,
      clips = kept.restClips;
    if (count !== 0) {
      if (materials[kept.restMaterialIndex] !== kept.restTableMaterial) return false;
      const place = kept.restRegionIndex;
      if (place >= 0) {
        let image: TextureImage2D;
        try {
          image = readBitmapSource(kept.bitmap!.lease);
        } catch {
          return false;
        }
        // The region of the table at that place is the node's region of this image: the command names the place alone.
        const region = regions[place];
        if (
          region === undefined ||
          (pages[region.pageIndex]!.compressedSource ?? pages[region.pageIndex]!.source) !== image ||
          (regionValues[place] !== kept.restTableRegion && !sameRegion(region, kept.region!))
        )
          return false;
      }
      if (!budget.draws(count, clips)) return false;
      const given = kept.commands;
      if (exactPlace) {
        for (let index = 0; index < count; index++) commands.push(given[index]!);
        nextOccurrence += count;
      } else {
        // Reindex in place when an earlier node added or removed draws without moving the region/material tables.
        for (let index = 0; index < count; index++) {
          const previous = given[index]!;
          const reindexed = freeze({
            ...previous,
            ordinal: commands.length,
            occurrenceId: nextOccurrence++
          });
          commands.push(reindexed);
          given[index] = reindexed;
        }
        kept.restOrdinal = firstOrdinal;
        kept.restOccurrence = firstOccurrence;
      }
    } else if (!exactPlace) {
      kept.restOrdinal = firstOrdinal;
      kept.restOccurrence = firstOccurrence;
    }
    if (!kept.restChildless)
      push(
        node,
        true,
        kept.matrix!,
        kept.restAlpha,
        clips,
        kept.restMaterial!,
        undefined,
        undefined,
        undefined,
        undefined
      );
    return true;
  }
  function enter(
    node: DisplayObject,
    parent: DisplayObjectContainer | undefined,
    drawn: boolean,
    parentMatrix: Matrix2D,
    parentAlpha: number,
    inheritedClips: ClipChain | undefined,
    inheritedMaterial: SharedMaterial2D,
    inheritedShade: Shade | undefined
  ): void {
    // Admission: every node, in walk order, independent of visibility.
    budget.node();
    const state = checkNode(node, parent, engine, capture, tree);
    const kept = keeping && drawn && !refused ? (state.sharedCapture as NodeCapture | undefined) : undefined;
    if (render && state.bitmapCache && drawn && !refused && !budget.dense(regions.length)) {
      const matrix =
        kept && kept.restChanges === state.changes && kept.parentMatrix === parentMatrix && kept.matrix
          ? kept.matrix
          : composeDisplayTransform(parentMatrix, state);
      const cache = state.bitmapCache;
      const view = cache.read(
        matrix,
        parentAlpha !== 1 ||
          !!inheritedShade ||
          !!inheritedClips ||
          inheritedMaterial !== defaultMaterial ||
          openEffects !== 0,
        budget,
        capture
      );
      if (view) {
        (cached ??= []).push(view.accept);
        cacheLimit = view.maxCommands;
        samples = true;
        const explicit = open('explicit-enter');
        budget.emission(undefined, false);
        commands.push(
          cache.command(view, commands.length, nextOccurrence++, materialIndex(defaultMaterial), matrix, noClips)
        );
        close(explicit, undefined);
        return;
      }
    }
    // At rest, the node is a sprite or a bitmap as it was, with as many primitives: its units are those it had.
    // Publishing a render view changes the node and its explicit boundary keeps it out of the plain draw path.
    // A node masked by shapes is captured anew: its mask may have changed without it.
    const resting =
      kept !== undefined &&
      state.renderEffect?.shapeMask === undefined &&
      kept.restChanges === state.changes &&
      kept.restPrograms === programs &&
      inheritedShade === undefined &&
      kept.parentMatrix === parentMatrix &&
      is(kept.restParentAlpha, parentAlpha) &&
      kept.restClips === inheritedClips &&
      kept.restInherited === inheritedMaterial;
    if (resting) {
      budget.authoring(kept.restUnits);
      const exactPlace = kept.restOrdinal === commands.length && kept.restOccurrence === nextOccurrence;
      if (rest(node, kept, exactPlace)) return;
    }
    const primitives = state.primitives,
      primitiveCount = primitives.length;
    const bitmap = readBitmap(node),
      mesh = resting ? undefined : readMeshState(node),
      text = resting ? undefined : readTextFieldState(node);
    const shape = state.shape === undefined ? undefined : resolveShape(state.shape);
    if (!resting) {
      budget.authoring(primitiveCount);
      if (bitmap !== undefined) budget.authoring(1);
      if (mesh !== undefined) {
        budget.authoring(1);
        budget.geometry(mesh.geometry);
      }
      if (shape !== undefined)
        for (const part of shape.parts) {
          budget.authoring(1);
          budget.geometry(part.geometry);
        }
      if (text?.committed !== undefined) budget.authoring(1);
    }
    if (drawn && !refused) {
      try {
        if (
          draw(
            node,
            state,
            primitives,
            primitiveCount,
            bitmap,
            mesh,
            text,
            shape,
            parentMatrix,
            parentAlpha,
            inheritedClips,
            inheritedMaterial,
            inheritedShade
          )
        )
          return;
      } catch (cause) {
        refused = true;
        refusal = cause;
      }
    }
    push(node, false, identity, 0, undefined, defaultMaterial, undefined, undefined, undefined, undefined);
  }

  // Clip the fractional part of the last texel independently of the integer backing allocation.
  const outer = crop && open('clip-enter');
  const area = crop && {
    previous: undefined,
    clip: freeze({ matrix: identity, rect: crop }),
    depth: 1,
    bounds: clipBounds(identity, crop, undefined),
    flat: undefined,
    charged: 0
  };
  enter(
    detachedRoot ?? stage,
    localTransform ? parentOf(detachedRoot!) : undefined,
    true,
    identity,
    1,
    area,
    defaultMaterial,
    undefined
  );
  while (stack.length !== 0) {
    const cursor = stack[stack.length - 1]!;
    if (cursor.nextChild === cursor.children) {
      if (cursor.drawn && !refused) {
        try {
          close(cursor.explicit, cursor.clip, cursor.effect);
        } catch (cause) {
          refused = true;
          refusal = cause;
        }
      }
      stack.pop();
      continue;
    }
    const child = cursor.child(cursor.node, cursor.nextChild++);
    if (child === undefined) throw new EgretError('DISPLAY_TREE_INVARIANT');
    enter(
      child,
      cursor.node as DisplayObjectContainer,
      cursor.drawn,
      cursor.matrix,
      cursor.alpha,
      cursor.clips,
      cursor.material,
      cursor.shade
    );
  }
  // The whole tree is admitted. This is where the visible pass used to begin.
  engine.assertOpen();
  // A cached quad and its two barriers share the stage's host budget with all later siblings.
  // Decide once the entire frame is known, before counting a hit or submitting any commands.
  if (cached && (refused || budget.dense(regions.length) || (cacheLimit !== undefined && commands.length > cacheLimit)))
    return captureSharedContent(stage, bitmapCaptureState);
  if (refused) throw refusal;
  cached?.forEach(accept => accept());
  engine.assertOpen();
  if (outer) close(undefined, outer);
  moving = shaders?.moving();
  return freeze({
    ...(samples ? { targetProfile: 'egret.target2d/1' as const } : undefined),
    commands: freeze(commands),
    pages: freeze(pages),
    regions: freeze(regions),
    materials: freeze(materials),
    geometries: freeze(geometries),
    ...(shaders === undefined || shaders.uses.length === 0
      ? undefined
      : { shaders: freeze(shaders.shaders), shaderUses: freeze(shaders.uses), shaderRows: shaders.rows() }),
    ...(shaders?.reading === true ? { shadersReading: true } : undefined)
  });
}

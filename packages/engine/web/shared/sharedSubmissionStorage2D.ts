import type { PreparedSharedFrame2D } from '../../rendering/prepareSharedDraws2D.js';
import { copySharedPagePixels, sharedHalfPage2D } from '../../rendering/sharedColor2D.js';
import type { SharedPageCopyDiagnostics2D } from '../../rendering/sharedColor2D.js';
import { noteOwnedPreparationFailure } from '../../rendering/ownedPreparationFailure2D.js';
import type { ProjectionPlan2D } from './imageProjections2D.js';
import type { SharedPageNeed2D, SharedPagePlan2D } from './sharedPageResidency2D.js';

/** Private logical limits; native capabilities remain in each concrete wrapper. */
export interface SharedStorageLimits2D {
  readonly maxUploadBytes: number;
  readonly maxPendingUploadBytes: number;
  readonly maxPendingFrames: number;
  readonly maxReadbackBytes: number;
  readonly maxPendingGeometryBytes: number;
}

const waitForWork = 'Submit or dispose held uploads and wait for outstanding submissions to complete.';
const hints = {
  color: 'Lower pixelRatio, shrink the backing surface or reduce the area and nesting of effects.',
  upload: 'Reduce draws or split the work across frames to fit maxUploadBytes.',
  readback: 'Reduce the readback surface or disable readback if it is unused.',
  'pending-frames': waitForWork,
  'pending-upload': waitForWork + ' Reduce draws if one frame exceeds maxPendingUploadBytes.',
  'pending-readback': waitForWork,
  'pending-geometry': waitForWork + ' Reduce geometry if one frame exceeds maxPendingGeometryBytes.',
  'pending-color': waitForWork
};

// Retain only the scalar inputs of the first failed check, never a prepared frame or its pages.
function budgetDetails(prepared: PreparedSharedFrame2D, reason: keyof typeof hints, requested: number, limit: number) {
  const { width, height } = prepared,
    depth = prepared.effects.depth,
    hint = hints[reason];
  return reason === 'pending-frames'
    ? Object.freeze({ reason, width, height, depth, hint, requestedFrames: requested, limitFrames: limit })
    : Object.freeze({ reason, width, height, depth, hint, requestedBytes: requested, limitBytes: limit });
}

export class SharedStorageError2D extends Error {
  public constructor(
    public readonly reason: 'budget' | 'device' | 'backpressure' | 'serial',
    public readonly details?: ReturnType<typeof budgetDetails>
  ) {
    super('Shared storage ' + reason);
  }
}
function fail(reason: SharedStorageError2D['reason'], details?: ReturnType<typeof budgetDetails>): never {
  throw noteOwnedPreparationFailure(new SharedStorageError2D(reason, details));
}
export interface SharedOwnerSnapshot2D {
  readonly pendingFrames: number;
  readonly pendingUploadBytes: number;
  readonly pendingReadbackBytes: number;
  readonly pendingTextureBytes: number;
  readonly pendingGeometryBytes: number;
  readonly pendingColorBytes: number;
  readonly pendingCanonicalBytes: number;
  readonly serial: number;
}
export interface SharedStorageFees2D {
  readonly prepared: PreparedSharedFrame2D;
  readonly options: SharedStorageLimits2D;
  readonly upload: number;
  readonly colorBytes: number;
  readonly effectBytes: number;
}
/** Concrete amounts authored by the backend after the shared logical fee check. */
export interface SharedReadbackLayout2D {
  readonly rowPitch: number;
  readonly staging: number;
  readonly output: number;
}
export interface SharedStoragePlan2D extends SharedStorageFees2D, SharedReadbackLayout2D {}
export interface SharedSubmissionStorage2D extends SharedStoragePlan2D {
  readonly projectionPlan: ProjectionPlan2D;
}

/** Joint logical fees precede readback layout, native limits, pending checks and payloads. */
export function planSharedStorageFees2D(
  prepared: PreparedSharedFrame2D,
  options: SharedStorageLimits2D
): SharedStorageFees2D {
  const { width, height } = prepared,
    colorBytes = 4 * width * height,
    effectBytes =
      prepared.effects.depth === 0
        ? 0
        : prepared.effects.levels.reduce((bytes, level) => bytes + 2 * 4 * level.width * level.height, 0),
    upload = prepared.upload;
  const totalColor = colorBytes + effectBytes;
  if (!Number.isSafeInteger(colorBytes) || totalColor > 67108864)
    fail('budget', budgetDetails(prepared, 'color', totalColor, 67108864));
  if (!Number.isSafeInteger(upload) || upload > options.maxUploadBytes)
    fail('budget', budgetDetails(prepared, 'upload', upload, options.maxUploadBytes));
  return { prepared, options, upload, colorBytes, effectBytes };
}
/** No allocator or callback is accepted; the caller supplies its already computed layout. */
export function withSharedReadbackLayout2D(
  fees: SharedStorageFees2D,
  layout: SharedReadbackLayout2D
): SharedStoragePlan2D {
  const { rowPitch, staging, output } = layout;
  if (!Number.isSafeInteger(staging) || staging + output > fees.options.maxReadbackBytes)
    fail('budget', budgetDetails(fees.prepared, 'readback', staging + output, fees.options.maxReadbackBytes));
  return { ...fees, rowPitch, staging, output };
}
/**
 * The bytes of pages are no part of these: a frame that waits on them would wait on pages it draws again and never
 * uploads. A Host lets pages go to make room, and draws without those the device refuses.
 */
export function checkSharedCapacity2D(storage: SharedStoragePlan2D, owner: SharedOwnerSnapshot2D): void {
  const { options, prepared } = storage;
  const check = (reason: keyof typeof hints, used: number, amount: number, limit: number): void => {
    if (!Number.isSafeInteger(used) || used < 0 || !Number.isSafeInteger(amount) || amount < 0 || amount > limit - used)
      fail('backpressure', budgetDetails(prepared, reason, used + amount, limit));
  };
  check('pending-frames', owner.pendingFrames, 1, options.maxPendingFrames);
  check('pending-upload', owner.pendingUploadBytes, storage.upload, options.maxPendingUploadBytes);
  check('pending-readback', owner.pendingReadbackBytes, storage.staging + storage.output, options.maxReadbackBytes);
  check('pending-geometry', owner.pendingGeometryBytes, prepared.geometryBytes, options.maxPendingGeometryBytes);
  check('pending-color', owner.pendingColorBytes, storage.colorBytes + storage.effectBytes, 134217728);
  if (!Number.isSafeInteger(owner.serial) || owner.serial < 0 || owner.serial >= Number.MAX_SAFE_INTEGER)
    fail('serial');
}
/**
 * What the draws and masks of a frame ask of the residence of a Host: each page they sample, once, and each image of
 * data, which is in a frame only for the shaders that read it. `sampled` may name pages the shaders read beside those.
 */
export function sharedPageNeeds2D(
  storage: SharedSubmissionStorage2D,
  sampled: Iterable<number | undefined>
): SharedPageNeed2D[] {
  const needs = new Map<number, SharedPageNeed2D>();
  const add = (index: number | undefined): void => {
    if (index === undefined || needs.has(index)) return;
    const { image, byteLength, levels = 1, encoding = 'page' } = storage.projectionPlan.views[index]!;
    // Numbers have no half: a shader that reads a table would read other entries.
    const halfBytes = encoding === 'data' ? 0 : (sharedHalfPage2D(image, levels)?.bytes ?? 0);
    needs.set(index, { index, source: image, encoding, levels, bytes: byteLength, halfBytes });
  };
  for (const index of sampled) add(index);
  for (const group of storage.prepared.effects.groups) add(group.maskPageIndex);
  storage.projectionPlan.views.forEach(({ encoding }, index) => {
    if (encoding === 'data') add(index);
  });
  return [...needs.values()];
}
/**
 * Writes the rows of the region table again for pages the device had no room for: a region of a page held at half
 * its size is read at half its place and size, and one of a page left out reads a page of one transparent texel. The
 * vertices, blocks and batches of the frame stay as they are, since a draw scales its coordinates by its row.
 */
export function substituteSharedRegions2D(
  rows: Uint32Array<ArrayBuffer>,
  frame: PreparedSharedFrame2D['frame'],
  plan: Pick<SharedPagePlan2D<object>, 'hits' | 'made' | 'missing'>
): void {
  for (let i = 0; i < frame.regions.length; i++) {
    const region = frame.regions[i]!,
      { pageIndex } = region,
      row = 12 * i;
    if (plan.missing.has(pageIndex)) {
      rows.set([1, 1, 0, 0, 1, 1, 0, 0, 0, pageIndex, 1, 1], row);
      continue;
    }
    if ((plan.hits.get(pageIndex) ?? plan.made.get(pageIndex))?.grade !== 'half') continue;
    const { x, y, width, height } = region.packed,
      odd = region.quarterTurn === 1 || region.quarterTurn === 3,
      pageWidth = rows[row + 10]! >> 1,
      pageHeight = rows[row + 11]! >> 1,
      left = Math.min(x >> 1, pageWidth - 1),
      top = Math.min(y >> 1, pageHeight - 1),
      across = Math.max(1, Math.min(pageWidth, (x + width + 1) >> 1) - left),
      down = Math.max(1, Math.min(pageHeight, (y + height + 1) >> 1) - top),
      contentWidth = odd ? down : across,
      contentHeight = odd ? across : down,
      trimX = region.trimX >> 1,
      trimY = region.trimY >> 1;
    rows.set(
      [
        Math.max(trimX + contentWidth, (region.logicalWidth + 1) >> 1),
        Math.max(trimY + contentHeight, (region.logicalHeight + 1) >> 1),
        trimX,
        trimY,
        contentWidth,
        contentHeight,
        left,
        top,
        region.quarterTurn,
        pageIndex,
        pageWidth,
        pageHeight
      ],
      row
    );
  }
}
/** An image that keeps no pixels of its own and could not be read again. */
export interface UnreadSharedPage2D {
  readonly index: number;
  readonly cause: unknown;
}
/**
 * Converts the pages a frame has to upload; the residence of the Host says which. Each is read once. One that keeps
 * no pixels and cannot be read again is told of in `unread`, and the frame is drawn without it.
 */
export function materializeSharedPages2D(
  storage: SharedSubmissionStorage2D,
  cold: { readonly has: (index: number) => boolean },
  diagnostics?: SharedPageCopyDiagnostics2D
): {
  projections: (Uint8Array<ArrayBuffer> | undefined)[];
  canonicalBytes: number;
  unread: readonly UnreadSharedPage2D[];
} {
  const unread: UnreadSharedPage2D[] = [];
  let canonicalBytes = 0;
  storage.projectionPlan.views.forEach((view, index) => {
    if (cold.has(index)) canonicalBytes += view.byteLength;
  });
  const before = diagnostics?.canonicalBytes;
  try {
    const projections = storage.projectionPlan.views.map((view, index) => {
      if (!cold.has(index)) return undefined;
      try {
        return copySharedPagePixels(view.image, diagnostics, view.levels ?? 1, view.encoding);
      } catch (cause) {
        if ((cause as { code?: unknown } | undefined)?.code !== 'IMAGE_DATA_UNREADABLE') throw cause;
        canonicalBytes -= view.byteLength;
        unread.push({ index, cause });
        return undefined;
      }
    });
    return { projections, canonicalBytes, unread };
  } catch (cause) {
    // No returned projection array owns the earlier completed copies on this exit.
    if (diagnostics) diagnostics.canonicalBytes = before!;
    throw cause;
  }
}

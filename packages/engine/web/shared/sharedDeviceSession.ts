// SPDX-License-Identifier: Apache-2.0
/** Shared Host lifecycle metadata. Native ownership remains in each Host. */
export type SharedDeviceSessionState =
  | 'new'
  | 'starting'
  | 'ready'
  | 'stopped'
  | 'lost'
  | 'restoring'
  | 'failed'
  | 'closing'
  | 'closed';

/** A frozen observation of one Host, with historical and current failures separate. */
export interface SharedDeviceSessionStatus<Failure> {
  readonly state: SharedDeviceSessionState;
  readonly generation: number;
  readonly attempt: number;
  readonly firstFailure: Failure | null;
  readonly generationFailure: Failure | null;
}

/** Logical ownership gauges. Credits and overlapping subsets are not additive memory. */
interface SharedHostResourceCurrent {
  readonly pending: {
    readonly frames: number;
    readonly uploadCreditBytes: number;
    readonly pageCreditBytes: number;
    readonly readbackCreditBytes: number;
    readonly geometryCreditBytes: number;
    readonly colorCreditBytes: number;
  };
  readonly cpu: { readonly canonicalBytes: number; readonly scratchBytes: number; readonly temporaryBytes: number };
  readonly images: {
    readonly readyBytes: number;
    readonly readyEntries: number;
    readonly pinnedReadyBytes: number;
    readonly pinnedReadyEntries: number;
    readonly allocatedLogicalBytes: number;
    readonly reservedCreditBytes: number;
  };
  readonly reusable: {
    readonly idleBytes: number;
    readonly idleEntries: number;
    readonly leasedBytes: number;
    readonly leasedEntries: number;
    readonly reservedBytes: number;
    readonly reservedEntries: number;
    readonly detachedBytes: number;
    readonly detachedEntries: number;
    readonly unknownBytes: number;
    readonly unknownEntries: number;
  };
  readonly unknownNative: { readonly knownLogicalBytes: number; readonly objects: number };
}
/**
 * Where the memory of 2D images is, and how the device's part of it is kept. Each number answers a question of its own;
 * none stands in for another. Counts are of the Host's whole life, but where the last frame is named.
 */
export interface SharedTextureStatus {
  /** Bytes, each counted in one place. */
  readonly bytes: {
    /** Pixels in memory of the images this Host has drawn or prepared, and that something still holds. */
    readonly sources: number;
    /** Textures the last frame drew from. */
    readonly drawn: number;
    /** What the last frame had to send: new images, and pixels replaced in others. */
    readonly uploaded: number;
    /** Images that wait to be sent before a frame draws them. */
    readonly waiting: number;
    /** Textures on the device, smaller copies included, that frames can draw from. */
    readonly resident: number;
    /** Textures no frame will draw again, kept until the frames that drew them have finished. */
    readonly releasing: number;
    /** Render targets of the frames that have not finished. */
    readonly targets: number;
    /** Buffers and targets no frame uses, kept for the next one. */
    readonly idle: number;
  };
  /** What images that nothing draws may fill beside those that are drawn, now. It follows the scene and the device. */
  readonly budgetBytes: number;
  /** The most the device was found to hold, or undefined while it has refused nothing. */
  readonly deviceLimitBytes: number | undefined;
  /** The most any of the last 120 frames drew from. */
  readonly peakDrawnBytes: number;
  /** Images found on the device when a frame drew them, and images a frame had to send. */
  readonly hits: number;
  readonly misses: number;
  /** `hits` of both, from 0 to 1; 1 before any frame. */
  readonly hitRate: number;
  /** Images waiting to be sent, and images sent before a frame drew them. */
  readonly waiting: number;
  readonly prepared: number;
  /** Images let go to keep to the budget, and those of them that a frame drew again within 300 frames. */
  readonly evictions: number;
  readonly returns: number;
  /** Times the device had no room for an image. */
  readonly allocationFailures: number;
  /** Images of the last frame drawn at half their size, and images left out of it, for want of room. */
  readonly halved: number;
  readonly missing: number;
}
/** Fresh immutable data; reads do no native work. Lifetime maxima may peak at different times. */
export interface SharedHostResourceStatus {
  readonly current: SharedHostResourceCurrent;
  readonly highWater: SharedHostResourceCurrent;
  readonly totals: {
    readonly pageWriteCalls: number;
    readonly pageWriteBytes: number;
    readonly readyCapacityEvictions: number;
  };
  /** A saturated lifetime observation cannot prove an exact quantitative row. */
  readonly saturated: boolean;
  /** What the Host knows of the custom 2D shaders it was given; absent until there is one. */
  readonly shaders?: {
    /** Compiled programs, one for each way a shader is drawn. */
    readonly programs: number;
    readonly compiling: number;
    /** Shaders that are off, each told to the application once. */
    readonly refused: number;
    /** How often what was drawn was copied for shaders that read `screen`. */
    readonly screenCopies: number;
    /** How often such a shader read an older copy, because the frame had reached its limit of copies. */
    readonly screenCopiesSkipped: number;
  };
}

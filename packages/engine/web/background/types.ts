// SPDX-License-Identifier: Apache-2.0
/** Backing pixels, including both old and new coverage of changed content. */
export interface BackgroundPatch {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}
/** Canvas 2D on the page or in a module worker. */
export type BackgroundPaintContext = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/** A retained painter owns any decoder resources it creates. */
export interface BackgroundPainter<Record> {
  /** Update the entire retained image. Return null for no change, or the regions to transfer.
   * The first draw must be complete, including any transparent pixels. */
  draw(ctx: BackgroundPaintContext, record: Record): BackgroundPatch | readonly BackgroundPatch[] | null | undefined;
  /** Local resources or an old working surface being replaced. A terminated worker may not run JS cleanup. */
  dispose?(): void;
}
/** A projection on the page and a painter factory shared with the worker. */
export interface BackgroundAdapter<Input, Record> {
  /** Additional full-sized working surfaces held only on the worker. */
  readonly extraSurfaces?: number;
  /** Project every pixel-affecting input, including transforms and asset revisions, to plain JSON data. */
  capture(ctx: CanvasRenderingContext2D, input: Input): Record;
  create(inWorker: boolean): BackgroundPainter<Record> | Promise<BackgroundPainter<Record>>;
}
/** Limits and browser capabilities of one layer. */
export interface BackgroundLayerOptions {
  /** A trusted, same-origin module. Omit to use the local painter. */
  readonly workerURL?: string | URL | null;
  /** Retained surfaces and transferred pixels, excluding the front canvas and decoded assets. Default 80 MiB. */
  readonly budgetBytes?: number;
  /** Worker response or local initialization deadline. Default 15000 ms. */
  readonly deadlineMs?: number;
  /** Lifetime in milliseconds of one completed prediction. Default 5000. */
  readonly warmTTL?: number;
  /** Browser capabilities, resolved only when the layer is used. Defaults to globalThis. */
  readonly host?: Partial<
    Pick<
      typeof globalThis,
      'Worker' | 'OffscreenCanvas' | 'createImageBitmap' | 'requestIdleCallback' | 'cancelIdleCallback'
    >
  >;
}
/** CPU milliseconds for a single delivery and the number of pixels it moved. */
export interface BackgroundTiming {
  readonly initMs: number;
  readonly paintMs: number;
  readonly snapshotMs: number;
  readonly transportMs: number;
  readonly pixels: number;
}
/** A detached snapshot of demand, speculative work, memory reservations and delivery times. */
export interface BackgroundLayerStatus {
  readonly mode: 'idle' | 'local' | 'worker' | 'disposed';
  readonly active: number;
  readonly requested: number;
  readonly presented: number;
  readonly pending: boolean;
  readonly hasPrediction: boolean;
  readonly reason: string;
  readonly requests: number;
  readonly coalesced: number;
  readonly hits: number;
  readonly promotions: number;
  readonly wasted: number;
  readonly pixels: number;
  readonly copiedPixels: number;
  readonly bytesReserved: number;
  readonly peakReserved: number;
  readonly last:
    | (BackgroundTiming & {
        readonly id: number;
        readonly hit: boolean;
        readonly mode: BackgroundLayerStatus['mode'];
        readonly queueMs: number;
        readonly presentMs: number;
        /** Request to canvas commit. A cached hit excludes the work measured under lastWarm. */
        readonly readyMs: number;
      })
    | null;
  readonly lastWarm: (BackgroundTiming & { readonly elapsedMs: number }) | null;
}
/** One independently owned background layer with at most one queued replacement. */
export interface BackgroundLayer<Input> {
  /** Replace any uncommitted request. True when this request was presented. */
  paint(input: Input): Promise<boolean>;
  /** Speculate without updating the visible surface. Predictions can be cancelled, promoted or evicted. */
  prepare(input: Input): Promise<boolean>;
  /** Follow superseding visible requests until the latest one settles. */
  ready(): Promise<boolean>;
  status(): BackgroundLayerStatus;
  /** Release background work and cached pixels. The visible canvas remains owned by the caller. */
  trim(): void;
  dispose(): void;
}

export type Duration = Omit<BackgroundTiming, 'pixels' | 'transportMs'>;
export type Timing = Omit<BackgroundTiming, 'pixels'>;
export type Transfer = BackgroundPatch & { bitmap: ImageBitmap };
export type Delivery = { id: number; parts: Transfer[]; cost: Duration; cancelled?: boolean; error?: string };
export interface Task<Record> {
  id: number;
  width: number;
  height: number;
  warm: boolean;
  record: Record;
  visible: number;
}

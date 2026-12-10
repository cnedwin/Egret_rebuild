// SPDX-License-Identifier: Apache-2.0
import type { CancellationSignal, ImageData2D } from '@egret/contracts';
import type { AssetLease } from '../AssetLease.js';
import type { EventType } from '../Event.js';
import type { Texture } from '../Texture.js';
import type { DisplayObjectContainer } from '../DisplayObjectContainer.js';
import type { TextShadow } from '../text/types.js';
export type { TextShadow } from '../text/types.js';

export type ParagraphTextAffinity = 'upstream' | 'downstream';
export interface ParagraphTextBox {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}
export interface ParagraphTextCluster extends ParagraphTextBox {
  readonly start: number;
  readonly end: number;
  readonly lineIndex: number;
  readonly direction: 'ltr' | 'rtl';
}
export interface ParagraphTextLine extends ParagraphTextBox {
  readonly start: number;
  readonly end: number;
}
/** Provider data is copied before it acquires cache or committed-display authority. */
export interface ParagraphTextGeometryData {
  readonly lines: readonly ParagraphTextLine[];
  readonly clusters: readonly ParagraphTextCluster[];
}
export interface ParagraphTextCaret {
  readonly offset: number;
  readonly affinity: ParagraphTextAffinity;
  readonly lineIndex: number;
  readonly x: number;
  readonly top: number;
  readonly bottom: number;
}
export interface ParagraphTextHit extends ParagraphTextCaret {
  readonly inside: boolean;
}
export interface ParagraphTextSelection extends ParagraphTextBox {
  readonly start: number;
  readonly end: number;
  readonly lineIndex: number;
  readonly direction: 'ltr' | 'rtl';
}
/** Detached logical coordinates, independent of raster guards and density. */
export interface ParagraphTextGeometry extends ParagraphTextGeometryData {
  readonly text: string;
  readonly storageBytes: number;
  hitTest(x: number, y: number): ParagraphTextHit | undefined;
  getCaret(offset: number, affinity?: ParagraphTextAffinity): ParagraphTextCaret | undefined;
  getSelectionRects(start: number, end: number): readonly ParagraphTextSelection[];
}

export type ParagraphTextAlign = 'left' | 'right' | 'center' | 'start' | 'end' | 'justify';
/** Explicit opt-in: older providers continue to accept the original requests. */
export interface ParagraphProviderCapabilities {
  readonly fontSets?: boolean;
  readonly styledRuns?: boolean;
  readonly textAlign?: boolean;
  readonly textGeometry?: boolean;
  readonly maxLines?: boolean;
  /** Draws a request's `shadow`, at its density. The cache refuses a shadow for a provider that does not say so. */
  readonly shadow?: boolean;
}
/** Sorted, nonoverlapping UTF-16 [start, end); omitted fields inherit paragraph defaults. */
export interface ParagraphStyleRun {
  readonly start: number;
  readonly end: number;
  readonly fontFamilies?: readonly string[];
  readonly fontSize?: number;
  readonly fillColor?: number;
  /**
   * Makes the run a link: 1 to 2048 UTF-16 units, no control characters. A tap or a click on its text dispatches
   * `TextEvent.LINK` on the paragraph; runs next to each other with the same href are one link. The engine never opens
   * it: what it means is the game's. Providers never see it, and it is not part of the cache key.
   */
  readonly href?: string;
}
export interface ParagraphRequestInput {
  /** Immutable session key from a font-set provider; omission preserves fixed-font APIs. */
  readonly fontSet?: string;
  /** At most 256 nonempty ranges; gaps use paragraph defaults. Empty arrays are omitted. */
  readonly runs?: readonly ParagraphStyleRun[];
  readonly text: string;
  readonly width: number;
  readonly fontFamilies: readonly string[];
  readonly fontSize: number;
  /** Optional minimum logical line height; larger natural font metrics still win. */
  readonly lineHeight?: number;
  readonly locale: string;
  readonly direction: 'ltr' | 'rtl';
  readonly fillColor: number;
  readonly density: number;
  /** Omission preserves physical left alignment; start/end follow base direction. */
  readonly textAlign?: ParagraphTextAlign;
  /** At most this many lines; overflowing text uses the fixed U+2026 marker. */
  readonly maxLines?: number;
  /** Opt in to source hit/selection/caret geometry; omission keeps the old cache key. A request with a link has it. */
  readonly textGeometry?: boolean;
  /**
   * A shadow under the text, as a text raster's: distances in stage units, scaled by the density, and its extent part
   * of the image. Alpha 0 is no shadow. Needs a provider with `capabilities.shadow`.
   */
  readonly shadow?: TextShadow;
}
export interface ParagraphRequest extends ParagraphRequestInput {}
/** Source ranges are UTF16 [start, end), never glyph or UTF8 byte indices. */
export interface ParagraphLine {
  readonly start: number;
  readonly end: number;
  readonly baseline: number;
  readonly ascent: number;
  readonly descent: number;
  readonly height: number;
  readonly width: number;
}
export interface ParagraphMetrics {
  /** Logical wrapping width and layout height, independent of raster guards/density. */
  readonly width: number;
  readonly height: number;
  readonly lines: readonly ParagraphLine[];
  /** Present for a maxLines request; observed from the prepared native layout. */
  readonly truncated?: boolean;
}
export interface ParagraphRaster {
  readonly metrics: ParagraphMetrics;
  readonly geometry?: ParagraphTextGeometryData;
  readonly image: ImageData2D | undefined;
  /** Logical placement of the density-scaled image, including signed ink bearings. */
  readonly offsetX: number;
  readonly offsetY: number;
  /**
   * Image pixels per stage unit, when the provider drew the image at a lower density than the request's so that it
   * fits its image limits. Omitted means the request's; more than the request's is refused.
   */
  readonly density?: number;
}
export interface ParagraphProvider {
  /** Immutable backend identity. Fixed providers also include their immutable fonts. */
  readonly identity: string;
  readonly capabilities?: ParagraphProviderCapabilities;
  /** Required with fontSets; retired keys refuse even warm-cache demand. */
  hasFontSet?(key: string): boolean;
  prepare(request: ParagraphRequest, context: Readonly<{ signal: CancellationSignal }>): Promise<ParagraphRaster>;
}
export interface ParagraphCacheOptions {
  readonly provider: ParagraphProvider;
  /** Cached/current unique request slots, 1–128; defaults to 32. */
  readonly maxEntries?: number;
  readonly maxImageBytes?: number;
  /** Logical metadata accounting; independent from raster image bytes. */
  readonly maxGeometryBytes?: number;
  /** Concurrent provider preparations, 1–128; defaults to 32. */
  readonly maxPendingJobs?: number;
}
/** The genuine lease may be used by Bitmap; release it once the display retires. */
export interface PreparedParagraph {
  readonly lease: AssetLease<Texture>;
  readonly geometry?: ParagraphTextGeometry;
  readonly metrics: ParagraphMetrics;
  readonly offsetX: number;
  readonly offsetY: number;
  /** Image pixels per stage unit: the request's, or lower when the provider lowered it to fit its image limits. */
  readonly density: number;
}
declare const cacheBrand: unique symbol;
export interface ParagraphCache {
  readonly [cacheBrand]: true;
  readonly profile: 'readonly-paragraph-v1';
  acquire(
    request: ParagraphRequestInput,
    options?: Readonly<{ signal?: CancellationSignal }>
  ): Promise<PreparedParagraph>;
  /** Retire cached generations without invalidating already borrowed images. */
  invalidate(): void;
  getStatus(): Readonly<{
    closed: boolean;
    generation: number;
    entries: number;
    imageBytes: number;
    geometryBytes: number;
    pendingJobs: number;
    callerLeases: number;
  }>;
  dispose(): void;
}
declare const paragraphBrand: unique symbol;
export interface ParagraphStatus {
  readonly state: 'unprepared' | 'ready' | 'disposed';
  readonly desiredRevision: number;
  readonly committedRevision: number | undefined;
  readonly pending: boolean;
  readonly metrics: ParagraphMetrics | undefined;
  readonly geometry?: ParagraphTextGeometry;
}
/**
 * A link of the paragraph on the stage: what the event of its activation carries. Its boxes are where its text was laid
 * out, in the paragraph's own units: one for each line it is on, as wide as its characters there and as tall as the
 * line. A link that a line cap hides has none.
 */
export interface ParagraphLink {
  readonly href: string;
  /** The text of the link, hidden part included: its accessible name. */
  readonly text: string;
  /** UTF-16 [start, end) of the source text. */
  readonly start: number;
  readonly end: number;
  readonly boxes: readonly ParagraphTextBox[];
}
/** Where an activation happened on the stage: what a pointer tap and a mouse activation both carry. */
export interface ParagraphActivationPoint {
  readonly globalX: number;
  readonly globalY: number;
}
/** The events of rich text, by their Egret names. */
export interface ParagraphTextEvents {
  /** Dispatched on a paragraph, once for each activation of one of its links. It does not bubble. */
  readonly LINK: EventType<ParagraphLink>;
}
/** Scope-owned, readonly display container. UI bindings prepare it while detached. */
export interface Paragraph extends DisplayObjectContainer {
  readonly [paragraphBrand]: true;
  setRequest(request: ParagraphRequestInput): void;
  prepare(): Promise<ParagraphMetrics>;
  getStatus(): ParagraphStatus;
  /** The links of the paragraph on the stage, in source order; they change when a prepared request is shown. */
  getLinks(): readonly ParagraphLink[];
  /** The link drawn at a point in the paragraph's own units. */
  linkAt(x: number, y: number): ParagraphLink | undefined;
  /**
   * Activates a link of `getLinks()`, as for a key or an assistive action: `TextEvent.LINK` is dispatched once. False,
   * and nothing dispatched, for a link the paragraph no longer shows.
   */
  activateLink(link: ParagraphLink): boolean;
  /**
   * Activates the link under each event of this type that reaches the paragraph as its target, such as a pointer
   * input's `events.tap` or a mouse input's `events.activate`. The paragraph is picked only where its `hitArea` is, as
   * every node is. One listener serves however many calls give the same type; it ends when every returned function
   * has been called, or their signals aborted, or the paragraph is disposed.
   */
  activateLinksWith<T extends ParagraphActivationPoint>(
    type: EventType<T>,
    options?: Readonly<{ signal?: CancellationSignal }>
  ): () => void;
}
